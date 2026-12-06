SET LOCAL search_path = casebaton, public;

-- Reuse the same test on a save, on the worklist, and when a fact is superseded.
CREATE FUNCTION funding_applies(t work_task, evidence_key uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, casebaton, pg_temp AS $$
    WITH target AS (
        SELECT b.session_id,b.slot,b.surgeon_id,b.source_observation_id,b.listed_procedure,b.listed_side
          FROM booking k JOIN booking_observation b ON (b.facility_id,b.id) = (k.facility_id,k.current_observation_id)
         WHERE (k.facility_id,k.id,k.case_id) = (t.facility_id,t.booking_id,t.case_id) AND b.disposition = 'booked'
        UNION ALL
        SELECT ep.session_id,ep.slot,s.surgeon_id,ep.source_observation_id,c.procedure_code,c.side
          FROM opening o JOIN booking_endpoint ep ON (ep.facility_id,ep.id) = (o.facility_id,o.destination_endpoint_id)
          JOIN theatre_session s ON (s.facility_id,s.id) = (ep.facility_id,ep.session_id)
          JOIN operative_case c ON (c.facility_id,c.id) = (t.facility_id,t.case_id)
         WHERE (o.facility_id,o.id) = (t.facility_id,t.opening_id) AND o.state = 'staffed' AND o.usable_until > now()
    )
    SELECT EXISTS (
        SELECT FROM target b
        JOIN facility f ON f.id = t.facility_id
        JOIN operative_case c ON (c.facility_id,c.id) = (f.id,t.case_id)
        JOIN site_control sc ON sc.facility_id = f.id
        JOIN readiness_evidence e ON (e.facility_id,e.id,e.case_id,e.policy_id) = (f.id,evidence_key,c.id,sc.policy_id)
        JOIN source_observation proof ON (proof.facility_id,proof.id) = (f.id,e.source_observation_id)
        JOIN source_epoch ep ON (ep.facility_id,ep.id) = (f.id,proof.epoch_id)
        JOIN funding_authority a ON (a.facility_id,a.policy_id,a.source_id,a.issuer) = (f.id,sc.policy_id,ep.source_id,e.issuer)
        JOIN source_observation list ON (list.facility_id,list.id) = (f.id,b.source_observation_id)
        JOIN source_epoch list_epoch ON (list_epoch.facility_id,list_epoch.id) = (f.id,list.epoch_id)
        JOIN source_system s ON (s.facility_id,s.id) = (f.id,list_epoch.source_id)
        WHERE e.kind = 'funding' AND e.status IN ('approved','verified') AND ep.active AND list_epoch.active
          AND (e.booking_id IS NULL OR e.booking_id = t.booking_id) AND (e.opening_id IS NULL OR e.opening_id = t.opening_id)
          AND (e.plan_ref,e.provider_id,e.procedure_code,e.side) = (c.plan_ref,b.surgeon_id,c.procedure_code,c.side)
          AND (c.procedure_code,c.side) = (b.listed_procedure,b.listed_side)
          AND e.valid_dates @> (lower(b.slot) AT TIME ZONE f.timezone)::date
          AND proof.observed_at <= now() AND proof.observed_at + a.max_age > now()
          AND list.observed_at <= now() AND list.observed_at + s.list_max_age > now()
          AND NOT EXISTS (SELECT FROM readiness_evidence n WHERE (n.facility_id,n.supersedes_id) = (f.id,e.id))
          AND NOT EXISTS (SELECT FROM source_issue i WHERE (i.facility_id,i.session_id) = (f.id,b.session_id)
            AND i.resolved_at IS NULL AND (i.booking_id IS NULL OR i.booking_id = t.booking_id))
    )
$$;

CREATE FUNCTION check_funding_resolution() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, casebaton, pg_temp AS $$
BEGIN
    IF NOT funding_applies(NEW,NEW.evidence_id) THEN
        RAISE EXCEPTION 'Funding evidence does not cover the current decision' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER check_funding BEFORE INSERT OR UPDATE ON work_task FOR EACH ROW
    WHEN (NEW.requirement_kind = 'funding' AND NEW.state = 'resolved') EXECUTE FUNCTION check_funding_resolution();

CREATE FUNCTION recheck_funding(f uuid, c uuid) RETURNS void LANGUAGE sql
SET search_path = pg_catalog, casebaton, pg_temp AS $$
    UPDATE work_task t SET state = 'open', evidence_id = NULL, changed_by = NULL, reason = 'funding_scope_changed'
    WHERE (t.facility_id,t.case_id) = (f,c) AND t.requirement_kind = 'funding' AND t.state = 'resolved'
      AND NOT funding_applies(t,t.evidence_id)
$$;
CREATE FUNCTION recheck_case_funding() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, casebaton, pg_temp AS $$
BEGIN
    IF TG_TABLE_NAME = 'operative_case' THEN
        PERFORM recheck_funding(NEW.facility_id,NEW.id);
    ELSE
        PERFORM recheck_funding(NEW.facility_id,NEW.case_id);
    END IF;
    RETURN NULL;
END
$$;
CREATE TRIGGER recheck_booking AFTER UPDATE OF current_observation_id ON booking
    FOR EACH ROW EXECUTE FUNCTION recheck_case_funding();
CREATE TRIGGER recheck_case AFTER UPDATE OF plan_ref,procedure_code,side ON operative_case
    FOR EACH ROW EXECUTE FUNCTION recheck_case_funding();

CREATE FUNCTION admit_evidence() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, casebaton, pg_temp AS $$
BEGIN
    -- A compare-and-save command locks this case before it inserts evidence.
    UPDATE operative_case SET version = version + 1 WHERE (facility_id,id) = (NEW.facility_id,NEW.case_id);
    IF NEW.supersedes_id IS NOT NULL THEN PERFORM recheck_funding(NEW.facility_id,NEW.case_id); END IF;
    RETURN NULL;
END
$$;
CREATE TRIGGER evidence_changed AFTER INSERT ON readiness_evidence FOR EACH ROW EXECUTE FUNCTION admit_evidence();

-- A result that expired while the worker was offline must already read as outstanding.
CREATE VIEW funding_worklist WITH (security_invoker = true) AS
    SELECT t.facility_id,t.case_id,t.id AS task_id,t.booking_id,t.opening_id,c.version AS case_version,
           CASE WHEN t.state = 'resolved' AND NOT v.applies THEN 'open' ELSE t.state END AS task_state,
           CASE WHEN v.applies AND t.state = 'resolved' THEN 'verified' ELSE 'needs_verification' END AS funding_status,
           t.due_at,t.owner_staff_id,t.owner_role
      FROM work_task t JOIN operative_case c ON (c.facility_id,c.id) = (t.facility_id,t.case_id)
      CROSS JOIN LATERAL (SELECT funding_applies(t,t.evidence_id) AS applies) v
     WHERE t.requirement_kind = 'funding';

-- Only publication may advance the visible session, even when the service can write ordinary booking facts.
ALTER FUNCTION finish_import() SECURITY DEFINER;
ALTER FUNCTION record_case_revision() SECURITY DEFINER;
ALTER FUNCTION record_task_revision() SECURITY DEFINER;
REVOKE EXECUTE ON FUNCTION finish_import(), record_case_revision(), record_task_revision() FROM PUBLIC;

-- The migration identity owns the schema. Runtime/worker identities are granted separately for each environment.
DO $security$
DECLARE
    tbl text;
    tenant_key text;
BEGIN
    FOR tbl IN SELECT tablename FROM pg_tables WHERE schemaname = 'casebaton' LOOP
        tenant_key := CASE WHEN tbl = 'facility' THEN 'id' ELSE 'facility_id' END;
        EXECUTE format('ALTER TABLE casebaton.%I ENABLE ROW LEVEL SECURITY',tbl);
        EXECUTE format('ALTER TABLE casebaton.%I FORCE ROW LEVEL SECURITY',tbl);
        EXECUTE format('CREATE POLICY facility_scope ON casebaton.%I USING (%I = (SELECT casebaton.current_facility())) WITH CHECK (%I = (SELECT casebaton.current_facility()))',
                       tbl,tenant_key,tenant_key);
    END LOOP;

    FOREACH tbl IN ARRAY ARRAY[
        'site_policy','funding_authority','source_entity','identity_link_revision','source_observation',
        'booking_observation','case_revision','readiness_evidence','task_revision',
        'reserve_permission','booking_endpoint','capacity_release','eligibility_decision','eligibility_evidence',
        'offer_response','move_attempt','effect_marker_reference','move_handoff','move_reconciliation',
        'contact_hold','contact_hold_release','contact_attempt','contact_outcome','operative_register_entry',
        'operative_register_revision','case_displacement','slot_disposition','reporting_cohort',
        'reporting_cohort_session','reporting_cohort_case','report_run','report_measure','finance_posting','command_receipt','audit_event',
        'inbox_event','retention_rule','erasure_suppression','release_record'
    ] LOOP
        EXECUTE format('CREATE TRIGGER keep_history BEFORE UPDATE OR DELETE ON casebaton.%I FOR EACH ROW EXECUTE FUNCTION casebaton.reject_change()',tbl);
    END LOOP;
END
$security$;
REVOKE ALL ON SCHEMA casebaton FROM PUBLIC;
