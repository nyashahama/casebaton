-- Run as the database owner for an existing, dedicated service role.
-- psql -X -v ON_ERROR_STOP=1 -v runtime_role=casebaton_app -f db/grant_runtime.sql
\set ON_ERROR_STOP on
BEGIN;
-- Pass the role name into the block below. This setting lasts until commit.
SELECT set_config('casebaton.grantee', :'runtime_role', true);
DO $check$
DECLARE
    -- regrole looks up the role by name. A misspelled name fails here.
    target regrole := current_setting('casebaton.grantee')::regrole;
BEGIN
    -- An app login could also use the powers of a role it belongs to.
    IF EXISTS (SELECT FROM pg_roles r WHERE pg_has_role(target,r.oid,'MEMBER')
                   AND (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole
                        OR r.rolname IN ('pg_read_all_data','pg_write_all_data')))
       OR EXISTS (SELECT FROM pg_namespace n WHERE n.nspname = 'casebaton' AND pg_has_role(target,n.nspowner,'MEMBER'))
       OR has_schema_privilege(target,'casebaton','CREATE') THEN
        RAISE EXCEPTION 'Use a separate unprivileged runtime role';
    END IF;
END
$check$;
GRANT USAGE ON SCHEMA casebaton TO :"runtime_role";
SET LOCAL search_path = casebaton, pg_catalog;
GRANT EXECUTE ON FUNCTION require_site_action(uuid,text,text) TO :"runtime_role";
GRANT SELECT, INSERT, DELETE ON staff_login_challenge TO :"runtime_role";
-- The API may lock a matching grant or import session without gaining the right to edit it.
GRANT EXECUTE ON FUNCTION staff_allowed(uuid,text,text,uuid), lock_import_session(uuid,uuid),
    lock_import_links(uuid,uuid,text,jsonb) TO :"runtime_role";
GRANT EXECUTE ON FUNCTION source_reviewer_allowed(uuid,uuid), lock_source_identity(uuid,uuid,uuid), lock_readiness_source(text), has_task_role(uuid,text,uuid) TO :"runtime_role";
GRANT EXECUTE ON FUNCTION effective_task_state(work_task), matched_clinical_list_row(booking_observation),
    clinical_list_review_ready(booking_observation) TO :"runtime_role";
GRANT SELECT, INSERT ON roster_upload TO :"runtime_role";
-- Hold the current booking, site policy and source settings during a funding decision.
GRANT EXECUTE ON FUNCTION lock_funding_list(uuid,uuid,text) TO :"runtime_role";
GRANT EXECUTE ON FUNCTION lock_opening_funding(uuid,text) TO :"runtime_role";
GRANT EXECUTE ON FUNCTION lock_offer_context(uuid,uuid,uuid),
    has_other_current_booking(uuid,uuid,uuid) TO :"runtime_role";
GRANT EXECUTE ON FUNCTION ensure_release_follow_up(uuid,uuid,uuid,boolean) TO :"runtime_role";
GRANT EXECUTE ON FUNCTION lock_outcome_source_epoch(uuid) TO :"runtime_role";
GRANT EXECUTE ON FUNCTION lock_intake_source(uuid,uuid,timestamptz) TO :"runtime_role";
GRANT SELECT ON opening_review TO :"runtime_role";

-- The service reads the site rules. A site administrator makes changes to them.
GRANT SELECT ON finance_reversal_balance, facility, staff, staff_grant, site_policy, site_control, practice, source_system, source_epoch,
    facility_resource, funding_authority, case_revision, task_revision, funding_worklist TO :"runtime_role";
-- Record a correction as a new entry so an earlier decision can still be read.
GRANT SELECT, INSERT ON person, source_entity, identity_link_revision, source_observation, booking_observation,
    readiness_evidence, reserve_permission, booking_endpoint, capacity_release, eligibility_decision,
    eligibility_evidence, offer_response, move_attempt, effect_marker_reference, move_handoff,
    move_reconciliation, contact_hold, contact_hold_release, contact_attempt, contact_outcome,
    operative_register_entry, operative_register_revision, case_displacement, slot_disposition,
    reporting_cohort, reporting_cohort_session, reporting_cohort_case, report_run, report_measure, finance_posting, command_receipt,
    finance_settlement, inbox_event TO :"runtime_role";
GRANT SELECT, INSERT, UPDATE ON operative_case, case_assignment, work_task, source_issue, opening, offer,
    booking_move, offer_person_claim, offer_resource_claim, outcome_discrepancy TO :"runtime_role";
GRANT SELECT, INSERT, UPDATE (revoked_at) ON staff_session TO :"runtime_role";
GRANT SELECT, INSERT, UPDATE (released_by,released_at,release_ref) ON offer_pause TO :"runtime_role";
GRANT SELECT, INSERT, UPDATE (object_ref,revoked_at,revocation_reason) ON restricted_export TO :"runtime_role";
GRANT SELECT ON retention_rule TO :"runtime_role";
-- Recovery records are scoped to the current site. Keep the common point and effect keys fixed.
GRANT SELECT, INSERT, UPDATE (released_by,released_at,source_review_ref) ON recovery_gate TO :"runtime_role";
GRANT SELECT, INSERT, UPDATE (version,disposition_ref,reconciled_at) ON recovery_review TO :"runtime_role";
-- The app writes audit events. Reading them takes a separate role.
GRANT INSERT ON audit_event TO :"runtime_role";
GRANT SELECT, INSERT, UPDATE (state,problem_code,problem_record,problem_field) ON roster_import TO :"runtime_role";
GRANT SELECT, INSERT (facility_id,id,case_id), UPDATE (current_observation_id) ON booking TO :"runtime_role";
-- The list publisher sets published_import_id after it has checked the file.
GRANT SELECT, INSERT (facility_id,id,source_id,session_ref,room_id,surgeon_id,slot,registration_observation_id) ON theatre_session TO :"runtime_role";
-- A worker can claim a job and finish it. It cannot rewrite the saved payload.
GRANT SELECT, INSERT, UPDATE (state,available_at,lease_owner,lease_until) ON outbox_event TO :"runtime_role";
GRANT SELECT, INSERT, UPDATE (ended_at,outcome,result_ref) ON delivery_attempt TO :"runtime_role";

-- Site administration changes membership only through these checked functions.
GRANT EXECUTE ON FUNCTION role_capabilities(text), assign_member_role(uuid,uuid,text,uuid),
    remove_member_role(uuid,uuid,text), set_member_active(uuid,uuid,boolean),
    save_member_profile(uuid,uuid,text,text), invite_member(uuid,text,text,text,uuid),
    withdraw_invitation(uuid,uuid), accept_invitation(text,text,text),
    read_audit(uuid,timestamptz,uuid,integer) TO :"runtime_role";
GRANT SELECT ON staff_profile, staff_invitation TO :"runtime_role";
-- The notice worker moves its cursor forward. Names and addresses stay with the administrator.
GRANT UPDATE (work_noticed_until) ON staff_profile TO :"runtime_role";
GRANT SELECT, INSERT ON duty_assignment, handover_note, finance_query TO :"runtime_role";
GRANT UPDATE (answer,answered_by,answered_at) ON finance_query TO :"runtime_role";
GRANT SELECT, INSERT, UPDATE (version,decision,decision_note,decided_by,decided_at,offer_id) ON priority_departure TO :"runtime_role";

-- PostgreSQL needs an UPDATE grant to lock this row. A trigger still blocks edits to the decision.
GRANT UPDATE (id) ON eligibility_decision TO :"runtime_role";
COMMIT;
