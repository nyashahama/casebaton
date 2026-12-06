SET LOCAL search_path = casebaton, public;

-- Sessions registered through intake retain the original source witness.
-- Older sessions keep their existing publication and provenance.
ALTER TABLE theatre_session ADD COLUMN registration_observation_id uuid;
ALTER TABLE theatre_session ADD FOREIGN KEY (facility_id,registration_observation_id) REFERENCES source_observation;

-- Hold the selected epoch and its freshness configuration through the write.
CREATE FUNCTION lock_intake_source(source_key uuid, epoch_key uuid, observed timestamptz)
RETURNS TABLE(namespace text, fresh boolean) LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, casebaton, pg_temp AS $$
    SELECT s.namespace,coalesce(observed<=clock_timestamp() AND observed+s.list_max_age>clock_timestamp(),false)
    FROM source_system s JOIN source_epoch e ON (e.facility_id,e.source_id)=(s.facility_id,s.id)
    WHERE (s.facility_id,s.id,e.id)=(current_facility(),$1,$2) AND e.active
    FOR SHARE OF e,s
$$;
REVOKE ALL ON FUNCTION lock_intake_source(uuid,uuid,timestamptz) FROM PUBLIC;
