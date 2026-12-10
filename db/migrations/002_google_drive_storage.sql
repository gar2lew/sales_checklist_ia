BEGIN;

CREATE TABLE IF NOT EXISTS drive_credentials (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  email text NOT NULL,
  refresh_token_ciphertext bytea NOT NULL,
  refresh_token_iv bytea NOT NULL,
  refresh_token_tag bytea NOT NULL,
  root_folder_id text,
  client_upload_folder_id text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE pending_packages ADD COLUMN IF NOT EXISTS drive_pdf_file_id text;
ALTER TABLE pending_packages ADD COLUMN IF NOT EXISTS drive_zip_file_id text;
ALTER TABLE pending_packages ADD COLUMN IF NOT EXISTS drive_pdf_folder_id text;
ALTER TABLE pending_packages ADD COLUMN IF NOT EXISTS drive_zip_folder_id text;

CREATE INDEX IF NOT EXISTS pending_packages_drive_files_idx ON pending_packages(drive_pdf_file_id,drive_zip_file_id);

COMMIT;
