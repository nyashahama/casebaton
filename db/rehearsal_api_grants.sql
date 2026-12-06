-- Give the synthetic clerk and theatre lead access to the new API commands.
-- Run in the private rehearsal database. Keep decisions to revoke a grant.
SET LOCAL search_path = casebaton, fixture, public;
SET LOCAL app.facility = '00000000-0000-4000-8000-000000000001';

-- Give expiry its own audit identity. This account cannot sign in as staff.
INSERT INTO staff (facility_id,issuer,subject,principal_kind)
VALUES (id(1),'urn:casebaton:service','offer-expiry','service')
ON CONFLICT (facility_id,issuer,subject) DO NOTHING;

INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
SELECT id(1),id(g.staff_number),g.capability,g.role_code,'facility',id(13),now()
FROM (VALUES
    (10,'record_reserve_permission','theatre_clerk'),
    (10,'review_opening_candidates','theatre_clerk'),
    (10,'create_offer','theatre_clerk'),
    (10,'record_offer_response','theatre_clerk'),
    (12,'manage_task','theatre_lead'),
    (10,'authorise_patient_contact','theatre_clerk'),
    (10,'record_patient_contact','theatre_clerk'),
    (13,'record_patient_contact','theatre_supervisor'),
    (13,'supervise_patient_contact','theatre_supervisor'),
    (12,'record_release_follow_up','theatre_lead'),
    (12,'approve_opening','theatre_lead'),
    (12,'withdraw_opening','theatre_lead'),
    (12,'submit_booking_move','hospital_booker'),
    (12,'issue_booking_instruction','hospital_booker'),
    (12,'reconcile_booking_move','hospital_booker'),
    (12,'withdraw_prepared_move','hospital_booker'),
    (13,'manage_task','theatre_supervisor'),
    (13,'verify_clinical','theatre_supervisor'),
    (13,'verify_anaesthesia','theatre_supervisor'),
    (13,'verify_resources','theatre_supervisor'),
    (13,'reconcile_booking_move','theatre_supervisor'),
    (13,'supervise_booking_move','theatre_supervisor'),
    (13,'manage_recovery','theatre_supervisor'),
    (13,'export_case','theatre_supervisor'),
    (13,'view_case','theatre_supervisor'),
    (13,'record_register_outcome','register_reviewer'),
    (13,'record_slot_disposition','theatre_supervisor'),
    (13,'manage_report_cohort','report_reviewer'),
    (13,'prepare_session_report','report_reviewer'),
    (13,'view_session_report','report_reviewer'),
    (11,'record_finance_posting','finance_reviewer'),
    (12,'view_worklist','theatre_lead'),
    (12,'view_case','theatre_lead')
) g(staff_number,capability,role_code)
WHERE NOT EXISTS (
    SELECT FROM staff_grant existing
    WHERE (existing.facility_id,existing.staff_id,existing.capability)=(id(1),id(g.staff_number),g.capability)
);

INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,source_id,granted_by,valid_from)
SELECT id(1),id(actor),'review_source_identity','source_reviewer','source',id(22),id(13),now()
FROM (VALUES (12),(13)) staff_number(actor)
WHERE NOT EXISTS (
    SELECT FROM staff_grant g
    WHERE (g.facility_id,g.staff_id,g.capability,g.source_id)=(id(1),id(actor),'review_source_identity',id(22))
);

INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,source_id,granted_by,valid_from)
SELECT id(1),id(g.staff_number),'record_outcome_observation',g.role_code,'source',id(22),id(13),now()
FROM (VALUES (11,'finance_reviewer'),(13,'register_reviewer')) g(staff_number,role_code)
WHERE NOT EXISTS (
    SELECT FROM staff_grant existing
    WHERE (existing.facility_id,existing.staff_id,existing.capability,existing.source_id)=
          (id(1),id(g.staff_number),'record_outcome_observation',id(22))
);

-- Mirror the intake duties in the example site. An existing revocation remains effective.
INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,source_id,granted_by,valid_from)
SELECT id(1),id(g.staff_number),g.capability,g.role_code,'source',id(22),id(13),now()
FROM (VALUES
    (10,'register_intake_session','theatre_clerk'),
    (10,'register_intake_case','theatre_clerk'),
    (10,'register_booking_identity','theatre_clerk'),
    (10,'record_waiting_observation','theatre_clerk'),
    (12,'register_intake_case','hospital_booker'),
    (12,'register_booking_identity','hospital_booker'),
    (12,'link_existing_intake_identity','hospital_booker')
) g(staff_number,capability,role_code)
WHERE NOT EXISTS (
    SELECT FROM staff_grant existing
    WHERE (existing.facility_id,existing.staff_id,existing.capability,existing.source_id)=
          (id(1),id(g.staff_number),g.capability,id(22))
);
