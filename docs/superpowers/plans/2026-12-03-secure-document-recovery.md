# Secure Document Recovery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add staff PIN sign-in, Garry's Admin console, 30-day private package recovery, and automatic Gmail sending for generated PDF + ZIP packages.

**Architecture:** Keep client-side PDF generation. Add Vercel Node functions, Neon Postgres for accounts/sessions/package metadata, private Vercel Blob for file bytes, and Gmail API OAuth for sending. The browser requests an authenticated Blob upload token, uploads the PDF and ZIP directly, finalizes the package server-side, and then requests automatic email delivery.

**Tech Stack:** Existing HTML/CSS/vanilla JavaScript PWA; Vercel Node Functions; `@neondatabase/serverless`; `@vercel/blob` and `@vercel/blob/client`; `esbuild` to bundle the browser upload client; Google OAuth 2.0 and Gmail API; Node `crypto` for PIN hashing, sessions, token encryption, and timing-safe password comparison.

**Spec:** `docs/superpowers/specs/2026-12-03-secure-document-recovery-design.md`

## Global Constraints

- Keep PDF rendering and draft storage local; do not upload ungenerated drafts or raw photos.
- Store only salted PIN verifiers, never raw PINs; Admin can reset but not view PINs.
- Four-digit PINs require server-side lockouts and rate limits.
- Admin identity is `gar2lew@gmail.com`; Admin password comes only from server environment variable `ADMIN_PASSWORD`.
- Gmail sender must be verified as `repamplify@gmail.com`; request `gmail.send`, `openid`, and `email` with offline access.
- Recipients are server-managed and default to `receptionwa@amplifysolutionsgroup.com.au`.
- Store files in a private Vercel Blob store and metadata in Neon Postgres; cloud recovery retention is 30 days.
- Build ZIP and PDF after the normal **Generate PDF** action, upload both before emailing.
- Use direct client-to-private-Blob uploads with an authenticated token endpoint. Never proxy large file bodies through a Vercel Function.
- If combined attachment bytes exceed 18 MiB, keep the cloud package and mark email delivery failed with a clear size explanation; Gmail's personal account attachment limit is 25 MB and MIME encoding adds overhead.
- Email copies are outside app retention and cannot be deleted by the app.
- Require HTTPS, secure HTTP-only `SameSite=Lax` session cookies for the top-level OAuth callback, CSRF protection for state-changing calls, and authorization on every protected endpoint.
- Do not print secrets, run tests, commit, deploy, or provision paid resources as part of this plan.

## Review Focus

- Unauthenticated and staff sessions cannot list or download another staff member's packages — Task 4 and Task 6 manual permission checks.
- A staff PIN is never returned from APIs or logs, and repeated wrong PINs cause server-side cooldown — Task 2 manual auth checks.
- Missing/offline Blob upload or DB finalization never produces a success state or sends email — Task 5 manual failure-path checks.
- Revoked or misconfigured Gmail OAuth does not delete stored files and does not report sent — Task 6 manual Gmail failure checks.
- Expired packages are removed from Blob and Postgres, while recent packages remain — Task 7 manual retention checks.

---

## File Map

| Path | Responsibility |
|---|---|
| `api/_lib/db.js` | Neon query helper and database availability checks. |
| `api/_lib/http.js` | JSON responses, body validation, safe error mapping, request origin/CSRF checks. |
| `api/_lib/auth.js` | Staff/Admin session creation, cookie parsing, role checks, session revocation, and rate limits. |
| `api/_lib/gmail.js` | OAuth client, encrypted refresh-token access, MIME message construction, and Gmail send call. |
| `api/auth/staff-list.js` | Public-to-work-device list of active names only. |
| `api/auth/staff-login.js` | First-time PIN setup, existing PIN login, and lockout behavior. |
| `api/auth/staff-pin.js` | Authenticated staff PIN change. |
| `api/auth/admin-login.js` | Admin email/password login. |
| `api/auth/logout.js` | Session revocation and cookie clearing. |
| `api/admin/staff.js` | Admin list/import/activate/deactivate/reset-PIN operations. |
| `api/admin/recipients.js` | Admin-managed allowed email recipients. |
| `api/admin/gmail-connect.js` | Admin-only Gmail OAuth initiation and callback. |
| `api/admin/packages.js` | Staff-own/Admin-all package listing, filters, and delete action. |
| `api/packages/upload-token.js` | Authenticated Vercel Blob client-upload token generation. |
| `api/packages/upload-token.js` | Authenticated Vercel Blob client-upload token generation and completion callback validation. |
| `api/packages/start.js` | Create short-lived pending package row and server-defined upload paths. |
| `api/packages/finalize.js` | Verify both uploaded objects and persist package metadata. |
| `api/packages/[id]/download.js` | Role-checked private PDF/ZIP stream and audit record. |
| `api/packages/[id]/send.js` | Send/retry using stored files and current authorized recipients. |
| `api/cron/cleanup.js` | Daily protected cleanup for expired Blob objects and rows. |
| `db/migrations/001_document_recovery.sql` | Staff accounts, sessions, login throttles, pending/final package metadata, recipients, Gmail token, audit tables/indexes. |
| `index.html` | PIN controls, Admin entry point, Admin/recovery UI containers, status areas. |
| `css/app.css` | Landing PIN and Admin/recovery layouts. |
| `js/recovery.js` | API client, login state, package recovery UI, Admin actions, Gmail connect. |
| `js/recovery.bundle.js` | Build output bundling the Vercel Blob browser upload client for the static PWA. |
| `js/app.js` | Central staff options hydration and PDF/ZIP upload/email integration after generation. |
| `service-worker.js` | Cache version bump and network-only exclusions for `/api/*`. |
| `api/auth/session.js` | Return the current authenticated session role and staff identity. |
| `vercel.json` | Daily cleanup cron and API response headers as needed. |
| `package.json` / `package-lock.json` | Add server SDKs, `esbuild`, and a build script for the browser upload client. |
| `docs/DEPLOYMENT.txt` | Provisioning, environment variable names, Google OAuth setup, initial staff import, preview verification, launch sequence. |
| `USER_GUIDE.md` | Staff PIN setup/sign-in, auto-send status, retry, and package recovery instructions. |

## Task 1: Backend and database foundation

**Files:** create `api/_lib/db.js`, `api/_lib/http.js`, `db/migrations/001_document_recovery.sql`; modify `package.json`, `package-lock.json`, `vercel.json`.

**Interfaces:** `db.query(text, params) -> rows`; `http.sendJson(res, status, value)`; `http.requireJson(req, maxBytes)`; migration defines tables `staff_accounts`, `auth_sessions`, `login_throttles`, `document_packages`, `package_recipients`, `gmail_credentials`, and `audit_events`.

- [ ] Add `@neondatabase/serverless`, `@vercel/blob`, and Gmail/OAuth dependencies needed by the following tasks; preserve CommonJS module mode.
- [ ] Add idempotent SQL schema with primary keys, unique normalized staff names, expiry/delivery fields, and indexes for owner/date/status lookups.
- [ ] Add Neon query helper requiring `DATABASE_URL`; return generic service errors without connection strings or SQL values.
- [ ] Add shared HTTP validation and consistent JSON error responses.
- [ ] Document migration execution command and required environment variable names without values.
- [ ] Manually verify functions fail closed with missing database configuration and migration can be applied twice without losing data.

## Task 2: Server-side staff and Admin authentication

**Files:** create `api/_lib/auth.js`, `api/auth/staff-list.js`, `api/auth/staff-login.js`, `api/auth/staff-pin.js`, `api/auth/admin-login.js`, `api/auth/logout.js`.

**Interfaces:** session cookie `sac_session`; 12-hour expiry; `auth.requireStaff(req)` and `auth.requireAdmin(req)`; staff login accepts `{staffId, pin}` or first-use `{staffId, newPin}`; Admin login accepts `{email, password}`.

- [ ] Hash PINs with Node `crypto.scrypt` and a fresh random salt; compare verifiers without returning them.
- [ ] Limit PIN to exactly four numeric digits, permit setup only when account PIN is unset, and implement a per-account/per-IP cooldown after five failures in a rolling 15-minute window.
- [ ] Generate opaque random session tokens, store only token hashes in Postgres, set Secure/HttpOnly/SameSite=Lax cookies, and revoke on logout.
- [ ] Read `ADMIN_EMAIL` (default constant `gar2lew@gmail.com`) and `ADMIN_PASSWORD` only in the function; use timing-safe comparison and generic login errors.
- [ ] Staff list returns only active `{id, displayName, pinSet}` records and contains no credential or rate-limit fields.
- [ ] Manually verify no raw PIN/password appears in API responses or errors; invalid, locked, reset, and logged-out sessions are rejected.

## Task 3: Central staff list and Admin console

**Files:** create `api/admin/staff.js`, `api/admin/recipients.js`; create `js/recovery.js`; modify `index.html`, `css/app.css`, `js/app.js`.

**Interfaces:** Admin API imports `{names:[string]}` from existing local settings and supports create, rename, deactivate, and reset-PIN actions. Recipient API supports read/add/remove for Admin only.

- [ ] Add Admin button at the bottom of the landing gate and separate staff PIN setup/login controls.
- [ ] On first Admin login, import names from `salesAppointmentAdminSettings.staff.options`; normalize and deduplicate names, show a review/confirmation screen, and create PIN-unset accounts.
- [ ] Make central active staff records the landing dropdown source; sync authenticated central records back into existing local staff settings for compatibility with form fields.
- [ ] Add Admin management for account activation, name changes, reset PIN, configured recipients, package navigation, and logout.
- [ ] Add self-service PIN change for authenticated staff and redirect to gate when session expires.
- [ ] Manually verify first setup, subsequent sign-in, central list update, account deactivation, Admin-only actions, and mobile layout.

## Task 4: Private package upload, recovery, and retention records

**Files:** create `api/packages/upload-token.js`, `api/packages/finalize.js`, `api/admin/packages.js`, `api/packages/[id]/download.js`, `api/cron/cleanup.js`; modify `vercel.json`.

**Interfaces:** Start creates a pending package UUID and server-defined `packages/{id}/appointment.pdf` and `packages/{id}/documents.zip` paths. Upload token binds authenticated `staffId`, package UUID, file role, expected content type, and upload size. Finalize verifies both private Blob objects exist and belong to the pending owner before persisting final metadata. Download is role-checked and streams private object bytes.

- [ ] Create Vercel Private Blob store and Neon Marketplace database in the linked project; do not create public Blob URLs.
- [ ] Authorize staff session before issuing `handleUpload` client token; allow only PDF and ZIP MIME types, random server-defined paths, and configured maximum file size.
- [ ] Create pending package rows with a two-hour expiry; keep incomplete uploads out of the staff/Admin recovery listing.
- [ ] Validate upload completion callback and finalization; reject missing pair, mismatched creator, path traversal, duplicate finalization, unexpected MIME, and expired upload token.
- [ ] Persist metadata and `stored` delivery state after both objects exist; include owner, client/property labels, filenames, byte lengths, created/expiry timestamps, and Blob pathnames.
- [ ] Implement owner-only package listing for staff and all-package filtering for Admin; stream individual downloads through server after authorization and log each access.
- [ ] Implement idempotent daily cleanup at `/api/cron/cleanup`; check Vercel cron authorization and delete Blob objects before rows, retaining retryable cleanup failures.
- [ ] Manually verify cross-account denial, incomplete-upload recovery, private download authorization, 30-day expiry selection, and repeat cleanup safety.

## Task 5: Gmail OAuth and reliable auto-send

**Files:** create `api/_lib/gmail.js`, `api/admin/gmail-connect.js`, `api/packages/[id]/send.js`; update `db/migrations/001_document_recovery.sql` only if schema additions are needed.

**Interfaces:** OAuth start/callback uses state tied to Admin session and redirects only to configured origin. Persist refresh token AES-256-GCM encrypted with `GMAIL_TOKEN_ENCRYPTION_KEY`. Send endpoint accepts `{packageId, resendConfirmed}` and uses stored files, never browser-provided file bytes.

- [ ] Implement offline OAuth flow requesting exactly `gmail.send`, `openid`, and `email`; validate ID token email is verified and equals `repamplify@gmail.com`.
- [ ] Encrypt refresh token before storing; never log tokens, authorization codes, message bodies, or file bytes.
- [ ] Build RFC 2822 MIME messages with both attachments, dynamic appointment subject/body, and current Admin-managed recipients.
- [ ] Reject automatic attachment send above 18 MiB combined raw file size, preserve stored package, and set actionable failed status.
- [ ] Persist sent timestamp/message ID or sanitized failure category; retry reads package from Blob and warns before duplicate resend.
- [ ] Manually verify OAuth denial/revocation, wrong Gmail account, successful send, attachment names/content, duplicate confirmation, oversize package, and no token leakage.

## Task 6: Integrate generation and recovery experience

**Files:** modify `js/app.js`, `js/recovery.js`, `index.html`, `css/app.css`, and `service-worker.js`.

**Interfaces:** `Recovery.uploadAndSend({pdf, zip, metadata}) -> {packageId, storageStatus, emailStatus, message}`; `Recovery.listPackages()`; `Recovery.downloadPackageFile(id, kind)`; `Recovery.retryEmail(id)`.

- [ ] Extend Generate PDF success flow to build/cached ZIP, upload PDF and ZIP, finalize server metadata, then trigger email; preserve separate Download PDF and Download Package behavior.
- [ ] Prevent duplicate auto-send for the same generated output by retaining package ID and idempotency state until source form data changes or output is cleared.
- [ ] Show distinct generating, stored/sent, stored/send-failed, offline/not-backed-up, and retrying states. Never report cloud/email success from an optimistic client event.
- [ ] Add staff recovery list with only own packages and Admin search/list for all packages; offer PDF and ZIP downloads.
- [ ] Exclude `/api/*` from service-worker cache and bump cache version so old installed clients reload updated scripts.
- [ ] Manually verify normal Generate PDF, repeated clicks, edits after generation, offline failure/retry, staff recovery, Admin recovery, and downloads.

## Task 7: Setup documentation and launch readiness

**Files:** modify `docs/DEPLOYMENT.txt`, `USER_GUIDE.md`, and `docs/KNOWN_LIMITATIONS.md`.

- [ ] Document Vercel Blob Private store and Neon provisioning, SQL migration, environment variable names, secure Admin password setup, allowed app origin, and preview-first rollout.
- [ ] Document Google Cloud OAuth project/API enablement, exact callback URI, test/production consent configuration, one-time Admin consent as `repamplify@gmail.com`, and reconnect procedure.
- [ ] Explain 30-day cloud retention, that email copies are outside app retention, offline limitations, 18 MiB auto-attachment threshold, and what staff do when a send fails.
- [ ] Manually verify deployment setup instructions against a preview project and ensure no environment variable value or OAuth token appears in documentation.
- [ ] Do not deploy production or provision paid infrastructure until target project and billing impact are confirmed.

## Manual Verification Sequence

1. Configure Preview environment variables, private Blob, Neon database, schema, and test Gmail OAuth.
2. Import names and verify staff first-use PIN setup, rate limits, session expiration, and Admin PIN reset.
3. Generate a sample package on a work device; confirm private upload, automatic Gmail send, and both downloads.
4. Verify staff sees only own packages and Admin sees all packages; attempt direct unauthenticated and cross-staff downloads.
5. Simulate upload failure, Gmail authorization failure, and over-limit attachment; verify truthful statuses and recoverable stored files.
6. Exercise daily cleanup with controlled expired metadata in a non-production database; verify only expired objects and rows are removed.
7. Review Preview logs and deployment environment for accidental credential or client document output before any production decision.
