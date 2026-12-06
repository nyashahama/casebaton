SET LOCAL search_path = casebaton, pg_catalog;

-- A valid correction is a current, fresh, complete publication and lists the case facts.
CREATE FUNCTION matched_clinical_list_row(o booking_observation) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, casebaton, pg_temp AS $$
    SELECT EXISTS (
        SELECT FROM booking b
        JOIN operative_case c ON (c.facility_id,c.id) = (b.facility_id,b.case_id)
        JOIN theatre_session s ON (s.facility_id,s.id) = (o.facility_id,o.session_id)
        JOIN roster_import p ON (p.facility_id,p.id) = (s.facility_id,s.published_import_id)
        JOIN source_epoch ep ON (ep.facility_id,ep.id) = (p.facility_id,p.epoch_id) AND ep.active
        JOIN source_system src ON (src.facility_id,src.id) = (s.facility_id,s.source_id)
        WHERE (b.facility_id,b.id,b.current_observation_id) = (o.facility_id,o.booking_id,o.id)
          AND p.id = o.import_id AND p.state = 'published' AND p.kind = 'full'
          AND p.extracted_at <= statement_timestamp()
          AND p.extracted_at + src.list_max_age > statement_timestamp()
          AND (o.listed_procedure,o.listed_side) = (c.procedure_code,c.side)
    )
$$;
REVOKE ALL ON FUNCTION matched_clinical_list_row(booking_observation) FROM PUBLIC;

-- Preserve the separate source-owner review. A replacement may resolve every applicable hold.
CREATE FUNCTION clinical_list_review_ready(o booking_observation) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, casebaton, pg_temp AS $$
    SELECT matched_clinical_list_row(o) AND NOT EXISTS (
        SELECT FROM source_issue i
        JOIN roster_import p ON (p.facility_id,p.id) = (o.facility_id,o.import_id)
        WHERE (i.facility_id,i.session_id) = (o.facility_id,o.session_id)
          AND (i.booking_id IS NULL OR i.booking_id = o.booking_id)
          AND (i.resolved_at IS NULL OR (i.reason = 'booking_clinical_mismatch'
               AND (i.import_id = p.id OR p.extracted_at < i.opened_at)))
    )
$$;
REVOKE ALL ON FUNCTION clinical_list_review_ready(booking_observation) FROM PUBLIC;

-- Time and source changes can invalidate evidence between staff actions.
-- Keep the recorded closure in history while presenting the work due now.
CREATE OR REPLACE FUNCTION effective_task_state(t work_task) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, casebaton, pg_temp AS $$
    SELECT CASE
        WHEN t.state <> 'resolved' THEN t.state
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
REVOKE ALL ON FUNCTION effective_task_state(work_task) FROM PUBLIC;
