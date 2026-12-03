# Secure Document Recovery and Email Design

## Intent

Keep generated appointment PDFs and ZIP packages recoverable if a representative forgets to email them. Representatives use their existing staff names and four digit PINs on work devices. Garry Lewis (`gar2lew@gmail.com`) has a separate Admin login, can manage staff access, reset PINs, and retrieve every stored package. The app sends generated packages through `repamplify@gmail.com` to configured recipients, defaulting to Indya at `receptionwa@amplifysolutionsgroup.com.au`.

## Goals

- Sign staff in by centrally managed name and a four digit PIN; require each account to set a PIN on first use.
- Store only salted PIN verifiers. Admins can reset PINs but cannot view them.
- Rate limit failed PIN attempts and temporarily lock accounts after repeated failures.
- Authenticate the Admin button with Garry's email and a password read only by server functions from a Vercel environment variable.
- Store each generated PDF and its ZIP in private cloud storage for 30 days; allow staff to retrieve their own packages and Garry to retrieve all packages.
- After the normal **Generate PDF** action succeeds, build the ZIP, upload both files, then automatically email them; show clear upload and delivery status and preserve retry/re-send paths.
- Audit administrator PIN resets and package downloads, and automatically delete expired files and metadata.

## Non-goals

- Storing ungenerated form drafts or raw photos as a cloud backup.
- Sending email from browser code or exposing Gmail tokens, database credentials, Blob tokens, or the Admin password to clients.
- Allowing administrators to read staff PINs.
- Claiming a package was backed up or emailed while the app is offline or a service call failed.

## Constraints

- The current app is a static, offline-capable PWA. Drafts and staff settings are device-local; PDF and ZIP generation currently happens in the browser.
- Server endpoints are required to validate environment secrets, enforce PIN attempt limits, authorize private file access, and call Gmail.
- The staff dropdown must become a centrally managed account list. The first Admin session must import the existing local staff names or allow Garry to add them.
- PIN setup is first-use and name-based as requested; it relies on the trust boundary of company work devices. Four digit PINs are low entropy, so server-side lockouts and rate limits are mandatory.
- Cloud save and automatic email require connectivity. If unavailable, the app must say the package is not backed up/sent and provide a retry action after reconnection.
- Use authenticated direct-to-private-Blob uploads to avoid the normal Vercel Function request body limit. If PDF + ZIP exceed a conservative 18 MiB email attachment threshold (to leave room for MIME encoding under Gmail's 25 MB limit), store them successfully but mark automatic email as failed and provide recovery downloads.
- Default retention is 30 days, as agreed.
- The 30-day deletion policy applies to cloud recovery copies and metadata. Gmail and recipient mailboxes may retain sent attachments longer; the app cannot delete those copies.
- Gmail authorization must use OAuth 2.0 server-side with offline access, requesting the narrow `gmail.send` permission plus `openid email` to verify the connected account. Google classifies `gmail.send` as sensitive; consent-screen publication/verification status can affect ongoing use. Google's OAuth docs state external apps in testing have refresh tokens that expire after seven days. Production setup must account for this before relying on unattended sending.
- No secrets are committed or printed. Garry will configure the Admin password and Google OAuth credentials in Vercel environment variables.

## Approaches considered

1. **Keep static files and use email only.** Lowest effort, but no cross-device recovery and still fails when a representative forgets to send.
2. **Client-side PIN checks plus public or shared-link file storage.** Fast to prototype, but does not protect IDs or reliably enforce role access. Rejected for client ID documents.
3. **Vercel Functions + private Vercel Blob + managed Postgres + Gmail API.** Recommended and selected. Functions enforce staff/Admin sessions and authorization; Postgres stores account verifiers, package metadata, send state, and audit events; private Blob stores the PDF and ZIP; Gmail API sends from the authorized account. This fits the existing Vercel deployment while keeping secrets and authorization on the server.

## Design

### Staff sign-in

- The landing gate loads the central staff account list and asks for a name.
- On first use of a staff account, show PIN setup; otherwise request its four digit PIN.
- Store a salted, slow password verifier, never the PIN. Enforce four numeric digits.
- Apply server-side rate limits and cooldown lockouts to PIN verification. Do not rely on browser-only throttling.
- Issue short-lived, secure, HTTP-only, `SameSite=Lax` session cookies so the Admin session is available on Google's top-level OAuth callback. OAuth state is single-use and bound to the Admin session. Provide logout and expire sessions after inactivity.
- Keep existing appointment staff autofill behavior after successful sign-in.

### Admin access

- Add an **Admin** button at the bottom of the landing gate.
- Admin login accepts `gar2lew@gmail.com` and the password configured by Garry in a server-only Vercel environment variable. Do not hardcode or transmit the password to browser JavaScript except over the protected login request.
- Admin console manages the central staff list, initializes PIN setup, resets PINs, manages recipient addresses, and lists/downloads/deletes packages.
- Import existing staff names from the current device-local staff list during initial setup.
- Admin actions and package downloads are recorded in an audit table.

### Package storage and sending

- After **Generate PDF** completes successfully, build the separated-document ZIP and upload it with the compiled PDF to an authenticated endpoint. Do not report completion as backed up or sent until the respective server operations succeed.
- Server verifies the staff session, validates size/type/name metadata, stores both files in a private Blob store, and creates a Postgres record with creator, client/property labels, creation time, expiry, filenames, storage identifiers, and delivery state.
- On successful durable storage, server sends both files as MIME attachments through Gmail API from `repamplify@gmail.com`. Recipients come from a centrally managed allowlist initialized with Indya's address.
- Persist Gmail's send result/message identifier and timestamp. The UI distinguishes stored, sent, send failed, and retrying states. A send failure must not delete the stored package.
- Staff can list and download only packages they created. Garry can search and download all packages.
- Do not create public Blob URLs or email files via unauthenticated links.
- A retry action reuses the stored files and records another attempt; warn about duplicates before a manual re-send.
- A scheduled cleanup endpoint deletes Blob objects and metadata after 30 days. It must be protected from public invocation and safe to run repeatedly.

### Gmail authorization and setup

- Provide a server-side OAuth connect/callback flow for the Admin to authorize `repamplify@gmail.com` with `gmail.send`, `openid`, and `email` and offline access.
- Store OAuth client credentials and refresh token only in Vercel environment variables or another server-only secret store; redact them from logs and UI.
- Verify the authorized Gmail identity is exactly `repamplify@gmail.com` before enabling auto-send.
- If authorization expires or is revoked, keep stored packages, mark email delivery unavailable, and show an Admin reconnection action.
- Configure the Google OAuth consent screen, production status/verification as applicable, approved redirect URI, and Gmail API enablement before launch.

## Calls left to the builder

- Choose and document a Vercel Marketplace Postgres provider and compatible serverless driver based on the linked project's available integrations.
- Set exact API request/response contracts, rate-limit thresholds, session lifetimes, upload size limits, and deployment setup instructions.
- Keep the recovery UI small and consistent with the existing landing gate and app styling.
- Do not provision paid infrastructure or deploy to production without confirming the target and billing implications.
