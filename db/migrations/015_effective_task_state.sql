SET LOCAL search_path = casebaton, public;

-- Time and source changes can invalidate evidence between staff actions.
-- Keep the recorded closure in history while presenting the work due now.
CREATE FUNCTION effective_task_state(t work_task) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, casebaton, pg_temp AS $$
    SELECT CASE
        WHEN t.state <> 'resolved' THEN t.state
        WHEN t.requirement_kind = 'funding' AND NOT funding_applies(t,t.evidence_id) THEN 'open'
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
REVOKE ALL ON FUNCTION effective_task_state(work_task) FROM PUBLIC;

CREATE OR REPLACE FUNCTION reopen_scoped_readiness() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    before_row booking_observation;
    after_row booking_observation;
    scope_changed boolean;
    room_changed boolean;
BEGIN
    IF TG_TABLE_NAME = 'operative_case' THEN
        UPDATE work_task SET state='open',evidence_id=NULL,changed_by=NULL,reason='case facts changed'
        WHERE (facility_id,case_id)=(NEW.facility_id,NEW.id) AND state='resolved'
          AND requirement_kind IN ('clinical','anaesthesia','resources');
        RETURN NULL;
    END IF;

    SELECT * INTO before_row FROM booking_observation
    WHERE (facility_id,id)=(OLD.facility_id,OLD.current_observation_id);
    SELECT * INTO STRICT after_row FROM booking_observation
    WHERE (facility_id,id)=(NEW.facility_id,NEW.current_observation_id);
    scope_changed := (after_row.slot,after_row.surgeon_id,after_row.listed_procedure,after_row.listed_side,after_row.disposition)
        IS DISTINCT FROM (before_row.slot,before_row.surgeon_id,before_row.listed_procedure,before_row.listed_side,before_row.disposition);
    room_changed := (after_row.session_id,after_row.room_id) IS DISTINCT FROM (before_row.session_id,before_row.room_id);
    IF NOT scope_changed AND NOT room_changed THEN RETURN NULL; END IF;

    UPDATE work_task SET
        state=CASE WHEN state='resolved' THEN 'open' ELSE state END,
        evidence_id=CASE WHEN state='resolved' THEN NULL ELSE evidence_id END,
        due_at=CASE WHEN due_at=lower(before_row.slot) THEN lower(after_row.slot) ELSE due_at END,
        changed_by=NULL,reason='booking facts changed'
    WHERE (facility_id,booking_id)=(NEW.facility_id,NEW.id)
      AND requirement_kind IN ('clinical','anaesthesia','resources')
      AND ((state='resolved' AND (scope_changed OR requirement_kind='resources'))
           OR (state IN ('open','in_progress','awaiting_evidence') AND due_at=lower(before_row.slot)
               AND due_at IS DISTINCT FROM lower(after_row.slot)));
    RETURN NULL;
END
$$;
