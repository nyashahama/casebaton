SET LOCAL search_path = casebaton, pg_catalog;

ALTER TABLE source_issue ADD COLUMN version bigint NOT NULL DEFAULT 1 CHECK (version > 0);
CREATE TRIGGER version_source_issue BEFORE UPDATE ON source_issue
    FOR EACH ROW EXECUTE FUNCTION advance_version();

-- An administrator must finish a source owner change before another review can rely on it.
CREATE FUNCTION source_reviewer_allowed(source_key uuid, actor uuid) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, casebaton, pg_temp AS $$
    SELECT EXISTS (
        SELECT FROM source_system
        WHERE (facility_id,id)=(current_facility(),source_key) AND actor IN (owner_id,deputy_id)
        FOR SHARE
    )
$$;
REVOKE ALL ON FUNCTION source_reviewer_allowed(uuid,uuid) FROM PUBLIC;

-- A replacement and an import must read or write the same identity history in sequence.
CREATE FUNCTION lock_source_identity(source_key uuid, entity_key uuid, active_epoch_key uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE site uuid := current_facility();
BEGIN
    PERFORM FROM source_epoch
    WHERE (facility_id,source_id,id)=(site,source_key,active_epoch_key) AND active
    FOR SHARE;
    IF NOT FOUND THEN RETURN false; END IF;
    PERFORM FROM source_entity e
    JOIN source_epoch ep ON (ep.facility_id,ep.id)=(e.facility_id,e.epoch_id)
    WHERE (e.facility_id,ep.source_id,e.id)=(site,source_key,entity_key)
    FOR UPDATE OF e;
    RETURN FOUND;
END
$$;
REVOKE ALL ON FUNCTION lock_source_identity(uuid,uuid,uuid) FROM PUBLIC;

CREATE FUNCTION lock_readiness_source(issuer_key text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE site uuid := current_facility();
DECLARE epoch_key uuid;
BEGIN
    PERFORM FROM site_control WHERE facility_id=site FOR SHARE;
    SELECT ep.id INTO epoch_key FROM source_system s
    JOIN source_epoch ep ON (ep.facility_id,ep.source_id)=(s.facility_id,s.id)
    WHERE s.facility_id=site AND s.namespace=issuer_key AND ep.active
    FOR SHARE OF ep,s;
    RETURN epoch_key;
END
$$;
REVOKE ALL ON FUNCTION lock_readiness_source(text) FROM PUBLIC;

-- Clinical or scheduling changes reopen historical readiness checks without editing their proof.
CREATE FUNCTION reopen_scoped_readiness() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE before_row booking_observation;
DECLARE after_row booking_observation;
BEGIN
    IF TG_TABLE_NAME = 'booking' THEN
        SELECT * INTO before_row FROM booking_observation
        WHERE (facility_id,id)=(OLD.facility_id,OLD.current_observation_id);
        SELECT * INTO after_row FROM booking_observation
        WHERE (facility_id,id)=(NEW.facility_id,NEW.current_observation_id);
        IF (after_row.slot,after_row.surgeon_id,after_row.listed_procedure,after_row.listed_side,after_row.disposition)
           IS NOT DISTINCT FROM
           (before_row.slot,before_row.surgeon_id,before_row.listed_procedure,before_row.listed_side,before_row.disposition)
        THEN RETURN NULL; END IF;
        UPDATE work_task SET state='open',evidence_id=NULL,changed_by=NULL,reason='booking facts changed'
        WHERE (facility_id,booking_id)=(NEW.facility_id,NEW.id) AND state='resolved'
          AND requirement_kind IN ('clinical','anaesthesia','resources');
    ELSE
        UPDATE work_task SET state='open',evidence_id=NULL,changed_by=NULL,reason='case facts changed'
        WHERE (facility_id,case_id)=(NEW.facility_id,NEW.id) AND state='resolved'
          AND requirement_kind IN ('clinical','anaesthesia','resources');
    END IF;
    RETURN NULL;
END
$$;
CREATE TRIGGER reopen_booking_readiness AFTER UPDATE OF current_observation_id ON booking
    FOR EACH ROW WHEN (OLD.current_observation_id IS DISTINCT FROM NEW.current_observation_id)
    EXECUTE FUNCTION reopen_scoped_readiness();
CREATE TRIGGER reopen_case_readiness AFTER UPDATE OF procedure_code,side ON operative_case
    FOR EACH ROW WHEN ((OLD.procedure_code,OLD.side) IS DISTINCT FROM (NEW.procedure_code,NEW.side))
    EXECUTE FUNCTION reopen_scoped_readiness();

-- The service can hold a role grant without receiving permission to update it.
CREATE FUNCTION has_task_role(actor uuid, task_role text, case_key uuid) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, casebaton, pg_temp AS $$
    SELECT EXISTS (
        SELECT FROM staff_grant g JOIN operative_case c ON (c.facility_id,c.id)=(g.facility_id,case_key)
        WHERE (g.facility_id,g.staff_id,g.role_code,g.capability)=(current_facility(),actor,task_role,'manage_task')
          AND g.revoked_at IS NULL AND g.valid_from<=clock_timestamp()
          AND (g.valid_until IS NULL OR g.valid_until>clock_timestamp())
          AND (g.scope_kind='facility' OR g.case_id=c.id OR g.practice_id=c.practice_id)
          AND (g.scope_kind='facility' OR EXISTS (
             SELECT FROM case_assignment a WHERE (a.facility_id,a.case_id,a.staff_id)=(c.facility_id,c.id,actor)
               AND a.assigned_at<=clock_timestamp() AND a.ended_at IS NULL FOR SHARE
          ))
        FOR SHARE OF g
    )
$$;
REVOKE ALL ON FUNCTION has_task_role(uuid,text,uuid) FROM PUBLIC;
