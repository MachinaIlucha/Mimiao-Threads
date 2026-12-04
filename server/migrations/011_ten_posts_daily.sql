-- Owner decision 2026-11-19: ten posts every day, including weekends.
UPDATE settings SET value=value||'{"dailyCount":10,"weeklyCount":7,"adaptive":false}'::jsonb,updated_at=now();
