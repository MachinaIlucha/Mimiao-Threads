-- Reply drafts for other people's threads, posted by hand (2026-11-19).
ALTER TABLE replies ADD COLUMN IF NOT EXISTS draft_alt text NOT NULL DEFAULT '';
ALTER TABLE replies ADD COLUMN IF NOT EXISTS discovered_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE replies ADD COLUMN IF NOT EXISTS replied_at timestamptz;
CREATE INDEX IF NOT EXISTS replies_discovered_idx ON replies(kind,discovered_at);
