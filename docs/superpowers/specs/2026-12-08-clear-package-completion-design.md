# Clear Appointment Package Completion Flow

## Intent

Make the last part of an appointment easier for representatives to complete by giving the package action a clear first step and presenting sending and downloading as the next numbered actions. Correct the copy that currently implies all client data stays on the device.

## Goals

- Label document creation as step 1.
- After creation, show step 2 **Send Email** and step 3 **Download Package** in that order.
- Keep individual PDF and ZIP saves available as a fallback without competing with the main three actions.
- Explain that generated packages are stored privately for 30 days and are emailed only when Send Email is selected.
- Align the rep guide and mobile readiness checks with the current Gmail send workflow.

## Non-goals

- Rebuild the entire appointment form as a multi-screen wizard.
- Change required-field logic, output generation, recipients, email sender, package storage, or retention.
- Change staff or Admin authentication.

## Approaches

1. Convert all intake sections into a one-card-at-a-time wizard. This could reduce initial clutter but risks disrupting the established data entry controls and is larger than the finalization confusion identified.
2. Keep the current appointment sections and simplify the finish sequence with consistent step numbers, a primary email action, and a tucked-away individual-download fallback. Selected as the smallest useful change that retains existing appointment logic.
3. Keep all package buttons equally prominent and add a block of instructions. Rejected because it leaves the current choice overload intact.

## Selected behavior

- The generate controls say **1. Create Document Package** (waiver mode uses **1. Create Waiver PDF**).
- A successful package-ready panel shows **2. Send Email** before **3. Download Package** (waiver mode says **3. Download Waiver PDF**).
- Separate Save PDF and Save ZIP actions remain under a secondary “More download options” disclosure for browser fallback.
- Landing and privacy copy distinguishes device-local drafts/source photos from privately stored generated packages.
- Existing Send Email behavior and configured recipients remain unchanged.
- No email is sent during verification.

## Constraints

- Preserve all existing element IDs that application logic or tests use unless there is a clear need to change them.
- Bump the service-worker cache version because the installed app caches its scripts and HTML shell.
