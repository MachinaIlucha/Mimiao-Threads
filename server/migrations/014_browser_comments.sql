-- Comments under own posts are read through the browser at most every two hours per post (2026-11-19).
ALTER TABLE posts ADD COLUMN IF NOT EXISTS replies_checked_at timestamptz;
