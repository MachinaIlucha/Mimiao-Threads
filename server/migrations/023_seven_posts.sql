-- Owner decision 2026-12-15: seven posts every day, three of them about the product. Own posts fell from a median of
-- 50 views a post (week of 2026-11-16) to 5-10 while the account published 13-14 posts a day.
UPDATE settings SET value=value||'{"dailyCount":7}'::jsonb,updated_at=now();
