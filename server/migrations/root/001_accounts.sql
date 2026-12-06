-- Registry of the social accounts this studio runs (applied to schema public only).
CREATE TABLE IF NOT EXISTS accounts (
 key text PRIMARY KEY CHECK (key ~ '^[a-z0-9-]{1,40}$'),
 platform text NOT NULL CHECK (platform IN ('threads','x')),
 handle text NOT NULL DEFAULT '',
 pack text NOT NULL,
 schema_name text NOT NULL UNIQUE CHECK (schema_name ~ '^(public|acct_[a-z0-9_]{1,40})$'),
 browser_profile text NOT NULL CHECK (browser_profile ~ '^[a-z0-9-]{1,40}$'),
 lock_slot integer NOT NULL UNIQUE CHECK (lock_slot BETWEEN 0 AND 99),
 cron_offset integer NOT NULL DEFAULT 0 CHECK (cron_offset BETWEEN 0 AND 14),
 slot_offset_minutes integer NOT NULL DEFAULT 0 CHECK (slot_offset_minutes BETWEEN 0 AND 89),
 enabled boolean NOT NULL DEFAULT false,
 provision_error text,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO accounts(key,platform,handle,pack,schema_name,browser_profile,lock_slot,cron_offset,slot_offset_minutes,enabled) VALUES
 ('mimiao-threads','threads','mimiao.crm','mimiao-uk','public','mimiao',0,0,0,true),
 ('mimiao-x','x','','mimiao-en','acct_mimiao_x','mimiao',1,0,10,false),
 ('zibao-threads','threads','','zibao-en','acct_zibao_threads','zibao',2,5,30,false),
 ('zibao-x','x','','zibao-en','acct_zibao_x','zibao',3,5,40,false),
 ('zibao-threads-uk','threads','','zibao-uk','acct_zibao_threads_uk','zibao-uk',4,10,60,false)
ON CONFLICT (key) DO NOTHING;
