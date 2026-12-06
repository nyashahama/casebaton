SET LOCAL search_path = casebaton, public;

-- Only the independent journal can advance the generation. This row records the site's review.
CREATE TABLE recovery_gate (
    facility_id uuid NOT NULL REFERENCES facility,
    generation bigint NOT NULL CHECK (generation > 1),
    common_point timestamptz NOT NULL,
    opened_by uuid NOT NULL,
    opened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    released_by uuid,
    released_at timestamptz,
    source_review_ref nonblank,
    PRIMARY KEY (facility_id, generation),
    FOREIGN KEY (facility_id,opened_by) REFERENCES staff,
    FOREIGN KEY (facility_id,released_by) REFERENCES staff,
    CHECK (common_point <= opened_at),
    CHECK (num_nonnulls(released_by,released_at,source_review_ref) IN (0,3)),
    CHECK (released_at >= opened_at)
);

ALTER TABLE recovery_gate ENABLE ROW LEVEL SECURITY;
ALTER TABLE recovery_gate FORCE ROW LEVEL SECURITY;
CREATE POLICY facility_scope ON recovery_gate
    USING (facility_id=(SELECT current_facility()))
    WITH CHECK (facility_id=(SELECT current_facility()));

ALTER TABLE recovery_review ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version IN (1,2));
ALTER TABLE restricted_export ADD COLUMN revocation_reason nonblank;
