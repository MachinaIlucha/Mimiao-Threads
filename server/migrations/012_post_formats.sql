-- Posts written from briefs record their format, theme and angle (2026-11-19).
ALTER TABLE posts ADD COLUMN IF NOT EXISTS format text CHECK (format IS NULL OR format IN ('dilemma','question','story','opinion','useful','product'));
ALTER TABLE posts ADD COLUMN IF NOT EXISTS theme text;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS angle text;
CREATE INDEX IF NOT EXISTS posts_theme_idx ON posts(theme) WHERE theme IS NOT NULL;
-- From 2026-11-11 the categories of generated posts stood for fixed formats; keep them comparable.
UPDATE posts SET format=CASE category WHEN 'teaching' THEN 'story' WHEN 'life' THEN 'dilemma' WHEN 'founder' THEN 'opinion' WHEN 'product' THEN 'product' END
 WHERE format IS NULL AND generated AND root_id IS NULL AND created_at>='2026-11-11';
