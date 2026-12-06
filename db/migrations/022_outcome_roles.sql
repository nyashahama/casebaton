SET LOCAL search_path = casebaton, pg_catalog;

-- Finance and register reviewers record the ledger or register evidence their commands cite,
-- so their bundles include record_outcome_observation. A register reviewer role joins the list.
-- Report reviewers choose the cases in a cohort, which needs case access.
-- Grants assigned earlier keep their capabilities. Reassign the role to add the new ones.
CREATE OR REPLACE FUNCTION role_capabilities(role text)
RETURNS TABLE (capability text, scope_kind text) LANGUAGE sql IMMUTABLE AS $$
    SELECT c, CASE WHEN role = 'funding_liaison' THEN 'practice' ELSE 'facility' END
    FROM unnest(CASE role
        WHEN 'theatre_clerk' THEN ARRAY['view_worklist','view_case','import_list','record_reserve_permission',
            'review_opening_candidates','create_offer','record_offer_response','authorise_patient_contact',
            'record_patient_contact','register_intake_session','register_intake_case','register_booking_identity',
            'record_waiting_observation']
        WHEN 'theatre_lead' THEN ARRAY['view_worklist','view_case','manage_task','record_release_follow_up',
            'approve_opening','withdraw_opening','manage_duty','review_priority_departure']
        WHEN 'hospital_booker' THEN ARRAY['view_case','submit_booking_move','issue_booking_instruction',
            'reconcile_booking_move','withdraw_prepared_move','register_intake_case','register_booking_identity',
            'link_existing_intake_identity']
        WHEN 'funding_liaison' THEN ARRAY['view_worklist','view_case','verify_funding','manage_task']
        WHEN 'surgeon' THEN ARRAY['view_case','manage_task','verify_clinical']
        WHEN 'anaesthetist' THEN ARRAY['view_case','manage_task','verify_anaesthesia']
        WHEN 'pharmacy' THEN ARRAY['manage_task','verify_resources']
        WHEN 'finance_reviewer' THEN ARRAY['record_finance_posting','record_slot_disposition','manage_finance_query',
            'record_outcome_observation']
        WHEN 'register_reviewer' THEN ARRAY['view_case','record_register_outcome','record_outcome_observation',
            'record_slot_disposition']
        WHEN 'report_reviewer' THEN ARRAY['view_case','manage_report_cohort','prepare_session_report','view_session_report']
        WHEN 'site_administrator' THEN ARRAY['manage_membership','view_audit']
    END) c
$$;
