# Clear Package Completion Flow Implementation Plan

> **For agentic workers:** Implement this plan task-by-task on `codex/dev-rep-workflow`. Preserve existing appointment and send logic.

**Goal:** Guide reps through package creation, email sending, and package download with consistent numbered actions.

**Architecture:** Keep the existing appointment form and package API. Update the UI copy, order the main package actions, group individual file saves as fallback options, and refresh offline cached assets.

**Tech Stack:** Static HTML/CSS, browser JavaScript, Vercel service worker, Markdown user guidance.

**Spec:** `docs/superpowers/specs/2026-12-08-clear-package-completion-design.md`

## Global Constraints

- Main action order: 1 Create package, 2 Send Email, 3 Download Package.
- Preserve package creation, Gmail sender/recipients, retry, file download, and validation behavior.
- Do not send real email while verifying.
- Do not include secrets or client data.

## Review Focus

- Waiver-only mode has a single PDF and must use accurate create/download labels.
- Email busy, retry, and resend-confirmation button states keep the step number and label consistent.
- Individual download fallback stays reachable on small screens.
- Privacy text does not claim generated package files remain only on the device.
- Offline clients fetch the updated page and app scripts after deployment.

## Files

- Modify `index.html`: landing/privacy copy; numbered generate/send/download controls; group individual file actions.
- Modify `js/app.js`: mode-aware labels, completion instructions, and send busy-state labels.
- Modify `css/app.css`: accessible styling for secondary download disclosure.
- Modify rep guide and mobile readiness checklist: update stale Prepare Email instructions.
- Modify `service-worker.js`: increment cache version.

## Tasks

### Task 1: Update the rep-facing completion UI

- [ ] Make landing and privacy text accurately distinguish local drafts/photos from stored packages.
- [ ] Rename both generate controls using the numbered step 1 label, including waiver mode.
- [ ] Place step 2 Send Email before step 3 Download Package.
- [ ] Move Save PDF and Save ZIP under an accessible, secondary disclosure.
- [ ] Keep waiver-only download label accurate.
- [ ] Update generated/sent/fallback status copy to reference the numbered actions.

### Task 2: Align help content and offline cache

- [ ] Update rep guide and mobile checks to describe Gmail sending and optional downloads.
- [ ] Bump service-worker cache to v2.7.0-alpha.38.

### Task 3: Verify and publish

- [ ] Run the app build and JavaScript syntax check; review changed paths.
- [ ] Confirm preview HTML, app script, and cache version without issuing email POST requests.
- [ ] Open/merge the PR to main and confirm the production deployment becomes READY.
