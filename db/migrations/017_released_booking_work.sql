SET LOCAL search_path = casebaton, public;

CREATE FUNCTION ensure_release_follow_up(facility_key uuid, observation_key uuid, actor uuid, new_release boolean)
RETURNS work_task LANGUAGE plpgsql SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    released booking_observation;
    source source_system;
    task work_task;
BEGIN
    SELECT o.* INTO STRICT released
    FROM booking_observation o
    JOIN booking b ON (b.facility_id,b.current_observation_id)=(o.facility_id,o.id)
    WHERE (o.facility_id,o.id)=(facility_key,observation_key) AND o.disposition IN ('cancelled','deferred');

    SELECT src.* INTO STRICT source
    FROM source_observation proof
    JOIN source_epoch ep ON (ep.facility_id,ep.id)=(proof.facility_id,proof.epoch_id)
    JOIN source_system src ON (src.facility_id,src.id)=(ep.facility_id,ep.source_id)
    WHERE (proof.facility_id,proof.id)=(released.facility_id,released.source_observation_id);

    SELECT * INTO task
    FROM work_task t
    WHERE (t.facility_id,t.booking_id)=(released.facility_id,released.booking_id)
      AND t.context_kind='booking' AND t.requirement_kind IN ('displacement_follow_up','patient_follow_up')
    ORDER BY t.requirement_kind LIMIT 1;
    IF NOT FOUND THEN
        INSERT INTO work_task (facility_id,case_id,requirement_kind,context_kind,booking_id,owner_staff_id,
                               escalation_owner_id,due_at,changed_by,reason)
        VALUES (released.facility_id,released.case_id,'displacement_follow_up','booking',released.booking_id,
                source.owner_id,source.deputy_id,clock_timestamp(),actor,released.disposition)
        RETURNING * INTO task;
    ELSIF new_release AND task.state IN ('resolved','withdrawn') THEN
        UPDATE work_task SET state='open',owner_staff_id=source.owner_id,owner_role=NULL,
            escalation_owner_id=source.deputy_id,due_at=clock_timestamp(),evidence_id=NULL,
            changed_by=actor,reason=released.disposition
        WHERE (facility_id,id)=(task.facility_id,task.id) AND state IN ('resolved','withdrawn')
        RETURNING * INTO task;
    END IF;
    RETURN task;
END;
$$;
REVOKE ALL ON FUNCTION ensure_release_follow_up(uuid,uuid,uuid,boolean) FROM PUBLIC;

-- The old importer and release command used different kinds for the same booking work.
-- Archive the active duplicate, but retain both IDs and earlier revisions.
-- Only the owner needs to enumerate facilities. All patient and task rows retain forced RLS.
ALTER TABLE facility NO FORCE ROW LEVEL SECURITY;
DO $$
DECLARE
    site uuid;
BEGIN
    FOR site IN SELECT id FROM facility
    LOOP
        PERFORM set_config('app.facility',site::text,true);

        PERFORM ensure_release_follow_up(site,o.id,proof.observed_by,false)
        FROM booking b
        JOIN booking_observation o ON (o.facility_id,o.id)=(b.facility_id,b.current_observation_id)
        JOIN source_observation proof ON (proof.facility_id,proof.id)=(o.facility_id,o.source_observation_id)
        WHERE b.facility_id=site AND o.disposition IN ('cancelled','deferred')
          AND NOT EXISTS (SELECT FROM work_task t WHERE (t.facility_id,t.booking_id)=(b.facility_id,b.id)
              AND t.requirement_kind IN ('displacement_follow_up','patient_follow_up'));

        UPDATE work_task legacy SET state='withdrawn',changed_by=NULL,reason='duplicate release follow-up'
        WHERE legacy.facility_id=site AND legacy.context_kind='booking'
          AND legacy.requirement_kind='patient_follow_up'
          AND legacy.state IN ('open','in_progress','awaiting_evidence')
          AND EXISTS (
              SELECT FROM work_task current
              WHERE (current.facility_id,current.booking_id)=(legacy.facility_id,legacy.booking_id)
                AND current.requirement_kind='displacement_follow_up' AND current.context_kind='booking'
          );

        -- Old imports gave both responsibilities to the source owner. Keep any manual handover.
        UPDATE work_task legacy SET escalation_owner_id=src.deputy_id
        FROM booking b
        JOIN booking_observation o ON (o.facility_id,o.id)=(b.facility_id,b.current_observation_id)
        JOIN source_observation proof ON (proof.facility_id,proof.id)=(o.facility_id,o.source_observation_id)
        JOIN source_epoch ep ON (ep.facility_id,ep.id)=(proof.facility_id,proof.epoch_id)
        JOIN source_system src ON (src.facility_id,src.id)=(ep.facility_id,ep.source_id)
        JOIN task_revision first ON first.facility_id=b.facility_id AND first.version=1
        WHERE (legacy.facility_id,legacy.booking_id,legacy.id)=(b.facility_id,b.id,first.task_id)
          AND legacy.facility_id=site AND legacy.requirement_kind='patient_follow_up'
          AND legacy.state IN ('open','in_progress','awaiting_evidence')
          AND legacy.escalation_owner_id=first.owner_staff_id
          AND legacy.escalation_owner_id IS DISTINCT FROM src.deputy_id;

        UPDATE work_task t SET state='withdrawn',changed_by=NULL,reason='booking_released'
        FROM booking b
        JOIN booking_observation o ON (o.facility_id,o.id)=(b.facility_id,b.current_observation_id)
        WHERE (t.facility_id,t.booking_id)=(b.facility_id,b.id) AND t.facility_id=site
          AND t.requirement_kind IN ('funding','clinical','anaesthesia','resources') AND t.state<>'withdrawn'
          AND o.disposition IN ('cancelled','deferred');
    END LOOP;
END
$$;
ALTER TABLE facility FORCE ROW LEVEL SECURITY;

CREATE FUNCTION apply_released_booking_work() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    before_state text;
    after_state text;
    observed_by uuid;
    after_due timestamptz;
BEGIN
    SELECT o.disposition INTO before_state FROM booking_observation o
    WHERE (o.facility_id,o.id)=(OLD.facility_id,OLD.current_observation_id);
    SELECT o.disposition,proof.observed_by,lower(o.slot) INTO STRICT after_state,observed_by,after_due
    FROM booking_observation o
    JOIN source_observation proof ON (proof.facility_id,proof.id)=(o.facility_id,o.source_observation_id)
    WHERE (o.facility_id,o.id)=(NEW.facility_id,NEW.current_observation_id);

    IF after_state IN ('cancelled','deferred') THEN
        PERFORM ensure_release_follow_up(NEW.facility_id,NEW.current_observation_id,observed_by,before_state='booked');
        UPDATE work_task SET state='withdrawn',changed_by=NULL,reason='booking_released'
        WHERE (facility_id,booking_id)=(NEW.facility_id,NEW.id)
          AND requirement_kind IN ('funding','clinical','anaesthesia','resources')
          AND state<>'withdrawn';
    ELSIF after_state='booked' AND before_state IN ('cancelled','deferred') THEN
        UPDATE work_task SET state='open',evidence_id=NULL,due_at=after_due,reason='booking_reinstated'
        WHERE (facility_id,booking_id)=(NEW.facility_id,NEW.id)
          AND requirement_kind IN ('funding','clinical','anaesthesia','resources')
          AND state='withdrawn' AND reason='booking_released' AND changed_by IS NULL;
    END IF;
    RETURN NULL;
END;
$$;

-- Suspend released booking work before the funding and clinical evidence rechecks run.
CREATE TRIGGER booking_release_work AFTER UPDATE OF current_observation_id ON booking
FOR EACH ROW WHEN (OLD.current_observation_id IS DISTINCT FROM NEW.current_observation_id)
EXECUTE FUNCTION apply_released_booking_work();
