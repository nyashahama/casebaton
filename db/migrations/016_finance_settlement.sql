SET LOCAL search_path = casebaton, pg_catalog;

CREATE TABLE finance_settlement (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    posting_id uuid NOT NULL,
    source_observation_id uuid NOT NULL,
    settled_on date NOT NULL,
    verified_by_staff_id uuid NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,posting_id),
    FOREIGN KEY (facility_id,posting_id) REFERENCES finance_posting,
    FOREIGN KEY (facility_id,source_observation_id) REFERENCES source_observation,
    FOREIGN KEY (facility_id,verified_by_staff_id) REFERENCES staff
);

ALTER TABLE finance_settlement ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_settlement FORCE ROW LEVEL SECURITY;
CREATE POLICY facility_scope ON finance_settlement
    USING (facility_id = (SELECT current_facility()))
    WITH CHECK (facility_id = (SELECT current_facility()));

CREATE FUNCTION check_finance_settlement() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, casebaton, pg_temp AS $$
BEGIN
    IF NOT EXISTS (
        SELECT FROM finance_posting p
        LEFT JOIN finance_posting original ON (original.facility_id,original.id)=(p.facility_id,p.reverses_posting_id)
        JOIN facility f ON f.id=p.facility_id
        JOIN source_observation o ON (o.facility_id,o.id)=(p.facility_id,NEW.source_observation_id)
        JOIN source_epoch ep ON (ep.facility_id,ep.id)=(o.facility_id,o.epoch_id)
        JOIN source_system s ON (s.facility_id,s.id)=(ep.facility_id,ep.source_id)
        WHERE (p.facility_id,p.id)=(NEW.facility_id,NEW.posting_id)
          AND o.observation_kind='outcome_finance' AND s.namespace=p.ledger_namespace
          AND o.id<>p.source_observation_id AND o.observed_at<=clock_timestamp()
          AND p.settled_on IS NULL AND coalesce(original.kind,p.kind)='collection'
          AND NEW.settled_on BETWEEN p.posted_on AND (o.observed_at AT TIME ZONE f.timezone)::date
    ) THEN
        RAISE EXCEPTION 'settlement requires a matching witness for an unsettled collection posting'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER validate_finance_settlement BEFORE INSERT ON finance_settlement
    FOR EACH ROW EXECUTE FUNCTION check_finance_settlement();
CREATE TRIGGER keep_history BEFORE UPDATE OR DELETE ON finance_settlement
    FOR EACH ROW EXECUTE FUNCTION reject_change();
