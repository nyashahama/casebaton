SET LOCAL search_path = casebaton, public;

-- Hold the active epoch through the witness write without allowing the app to edit epochs.
CREATE FUNCTION lock_outcome_source_epoch(source_key uuid) RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, casebaton, pg_temp AS $$
    SELECT e.id FROM source_epoch e
    WHERE (e.facility_id,e.source_id)=(current_facility(),source_key) AND e.active
    FOR SHARE
$$;
REVOKE ALL ON FUNCTION lock_outcome_source_epoch(uuid) FROM PUBLIC;
