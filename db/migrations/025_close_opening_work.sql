SET LOCAL search_path = casebaton, public;

-- Evidence requested for an opening only matters while the opening is staffed. Once the
-- opening is filled or withdrawn, withdraw its unfinished tasks so owners stop seeing work
-- that can no longer change an offer. Resolved tasks and their evidence stay as they are.
-- The winning patient's current booking keeps its own booking-context tasks.
CREATE FUNCTION close_opening_work() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, casebaton, pg_temp AS $$
BEGIN
    UPDATE work_task SET state='withdrawn',
        changed_by=CASE WHEN NEW.state='withdrawn' THEN NEW.withdrawn_by_staff_id END,
        reason='opening ' || NEW.state
    WHERE (facility_id,opening_id)=(NEW.facility_id,NEW.id) AND context_kind='opening'
      AND state IN ('open','in_progress','awaiting_evidence');
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION close_opening_work() FROM PUBLIC;

CREATE TRIGGER close_opening_work AFTER UPDATE OF state ON opening
FOR EACH ROW WHEN (OLD.state = 'staffed' AND NEW.state IN ('filled','withdrawn'))
EXECUTE FUNCTION close_opening_work();

-- Close the work left open by openings that were filled or withdrawn before this migration.
DO $$
DECLARE
    site uuid;
BEGIN
    FOR site IN SELECT id FROM facility
    LOOP
        PERFORM set_config('app.facility',site::text,true);
        UPDATE work_task t SET state='withdrawn',
            changed_by=CASE WHEN n.state='withdrawn' THEN n.withdrawn_by_staff_id END,
            reason='opening ' || n.state
        FROM opening n
        WHERE t.facility_id=site AND (n.facility_id,n.id)=(t.facility_id,t.opening_id)
          AND t.context_kind='opening' AND n.state IN ('filled','withdrawn')
          AND t.state IN ('open','in_progress','awaiting_evidence');
    END LOOP;
END
$$;
