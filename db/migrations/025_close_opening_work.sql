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

-- A resolved task normally reopens when its evidence stops applying. Funding evidence for an
-- opening stops applying once the opening is filled, so a filled opening's resolved tasks came
-- back as open work. Keep resolved opening work resolved once the opening has closed.
CREATE OR REPLACE FUNCTION effective_task_state(t work_task) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, casebaton, pg_temp AS $$
    SELECT CASE
        WHEN t.state <> 'resolved' THEN t.state
        -- Evidence for an opening that is no longer staffed can't go stale: nothing will use it.
        WHEN t.context_kind = 'opening' AND NOT EXISTS (
            SELECT FROM opening n WHERE (n.facility_id,n.id) = (t.facility_id,t.opening_id) AND n.state = 'staffed'
        ) THEN t.state
        WHEN t.requirement_kind = 'funding' AND NOT funding_applies(t,t.evidence_id) THEN 'open'
        WHEN t.requirement_kind = 'clinical_list_review' AND NOT EXISTS (
            SELECT FROM readiness_evidence e
            JOIN booking b ON (b.facility_id,b.id,b.case_id)=(e.facility_id,e.booking_id,e.case_id)
            JOIN booking_observation o ON (o.facility_id,o.id)=(b.facility_id,b.current_observation_id)
            WHERE (e.facility_id,e.id,e.case_id,e.kind,e.booking_id) =
                  (t.facility_id,t.evidence_id,t.case_id,t.requirement_kind,t.booking_id)
              AND e.status = 'verified' AND e.item_ref = o.id::text
              AND (e.source_observation_id,e.procedure_code,e.side) =
                  (o.source_observation_id,o.listed_procedure,o.listed_side)
              AND clinical_list_review_ready(o)
        ) THEN 'open'
        WHEN t.requirement_kind IN ('clinical','anaesthesia','resources') AND NOT EXISTS (
            SELECT FROM readiness_evidence e
            JOIN source_observation o ON (o.facility_id,o.id) = (e.facility_id,e.source_observation_id)
            JOIN source_epoch ep ON (ep.facility_id,ep.id) = (o.facility_id,o.epoch_id) AND ep.active
            JOIN site_control sc ON (sc.facility_id,sc.policy_id) = (e.facility_id,e.policy_id)
            JOIN site_policy p ON (p.facility_id,p.id) = (sc.facility_id,sc.policy_id)
            CROSS JOIN JSON_TABLE(p.rules, '$.candidateReview.requirements[*]' COLUMNS (
                kind text PATH '$.kind', max_age_hours integer PATH '$.maxAgeHours' NULL ON ERROR
            )) rule
            WHERE (e.facility_id,e.id,e.case_id,e.kind) = (t.facility_id,t.evidence_id,t.case_id,t.requirement_kind)
              AND e.status = 'verified' AND rule.kind = e.kind AND rule.max_age_hours BETWEEN 1 AND 8760
              AND o.observed_at <= statement_timestamp()
              AND o.observed_at + make_interval(hours => rule.max_age_hours) > statement_timestamp()
              AND NOT EXISTS (SELECT FROM readiness_evidence newer
                  WHERE (newer.facility_id,newer.supersedes_id) = (e.facility_id,e.id))
        ) THEN 'open'
        ELSE t.state
    END
$$;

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
