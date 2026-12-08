SET search_path = casebaton, pg_catalog;

-- A receipt keeps the same command ID on retry. Each HTTP attempt has its own ID.
-- Historical records and background work have no originating HTTP request.
ALTER TABLE audit_event ADD COLUMN request_id uuid;
ALTER TABLE audit_event ALTER COLUMN request_id SET DEFAULT
    nullif(current_setting('app.request_id', true), '')::uuid;
