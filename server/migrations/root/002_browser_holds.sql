-- The server browser is held for one profile while the owner logs in through the remote window.
CREATE TABLE IF NOT EXISTS browser_holds (
 profile text PRIMARY KEY CHECK (profile ~ '^[a-z0-9-]{1,40}$'),
 account_key text NOT NULL,
 until timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
