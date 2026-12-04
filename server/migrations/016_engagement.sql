CREATE TABLE engagements (code text PRIMARY KEY, author text NOT NULL, reply_code text, replied_at timestamptz NOT NULL, source text NOT NULL CHECK (source IN ('observed','studio','studio-unconfirmed')));
CREATE INDEX engagements_author_time ON engagements(author,replied_at);
