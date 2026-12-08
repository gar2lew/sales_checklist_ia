# Project decisions

- Use Neon Postgres for the recovery app's server-side database.
- Use Vercel Blob for stored appointment document packages.
- Google Sheets is a possible later destination for post-sale tracking; it is not the current database or document archive.
- Admin sign-in uses a six-digit numeric PIN stored in Vercel's server-only `ADMIN_PASSWORD` setting, with both per-IP and account-wide 15-minute lockouts.
- Staff sign-in uses name selection without a PIN on work devices; central staff records still scope stored document packages by selected account.
- Keep database and storage credentials in environment variables, never in source control or project memory.
