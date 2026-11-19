-- Instagram briefs built from the best Threads posts; published by hand (2026-11-19).
CREATE TABLE IF NOT EXISTS instagram_briefs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 post_id uuid NOT NULL UNIQUE REFERENCES posts(id),
 status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','used','dismissed')),
 content jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
