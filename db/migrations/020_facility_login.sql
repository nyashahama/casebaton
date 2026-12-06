SET LOCAL search_path = casebaton, pg_catalog;

-- Only the browser receives the PKCE verifier. Both lookup values are one-way digests.
CREATE TABLE staff_login_challenge (
    facility_id uuid NOT NULL REFERENCES facility,
    state_digest bytea NOT NULL CHECK (octet_length(state_digest)=32),
    browser_digest bytea NOT NULL CHECK (octet_length(browser_digest)=32),
    nonce text NOT NULL,
    expires_at timestamptz NOT NULL DEFAULT (clock_timestamp() + interval '5 minutes'),
    PRIMARY KEY (facility_id,state_digest)
);
CREATE INDEX expired_login_challenge ON staff_login_challenge (facility_id,expires_at);
ALTER TABLE staff_login_challenge ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_login_challenge FORCE ROW LEVEL SECURITY;
CREATE POLICY facility_scope ON staff_login_challenge
    USING (facility_id=(SELECT current_facility())) WITH CHECK (facility_id=(SELECT current_facility()));
