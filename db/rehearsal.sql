-- Add local staff roles and hospital IDs to the shared synthetic cases.
-- The caller runs this once in the private rehearsal database, in the seed transaction.
SET LOCAL search_path = casebaton, fixture, public;
SET LOCAL app.facility = '00000000-0000-4000-8000-000000000001';

INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,source_id,granted_by,valid_from)
VALUES (id(1),id(10),'import_list','theatre_clerk','source',id(22),id(13),now());
INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
SELECT id(1),id(10),cap,'theatre_clerk','facility',id(13),now() FROM unnest(ARRAY['view_worklist','view_case']) cap;
INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,practice_id,granted_by,valid_from)
SELECT id(1),id(11),cap,'funding_liaison','practice',id(21),id(13),now() FROM unnest(ARRAY['view_worklist','view_case','verify_funding','manage_task']) cap;
INSERT INTO case_assignment (facility_id,case_id,staff_id,duty,assigned_by)
VALUES (id(1),id(40),id(11),'funding',id(13)), (id(1),id(41),id(11),'funding',id(13));
INSERT INTO funding_authority (facility_id,policy_id,source_id,issuer,max_age)
VALUES (id(1),id(20),id(22),'SCHEME1',interval '24 hours');

-- A new rehearsal can review candidates. Keep this example policy out of production migrations.
INSERT INTO site_policy (facility_id,id,revision,effective_from,approved_by,rules)
SELECT facility_id,fixture.id(26),2,now(),approved_by,rules || '{
    "offerWindowMinutes": 30,
    "readinessIssuers": {"clinical": ["theatre"], "anaesthesia": ["theatre"], "resources": ["theatre"]},
    "reportingMinimumCellSize": 2,
    "reportingSettlementLagDays": 0,
    "reportingCurrency": "ZAR",
    "candidateReview": {
        "priorityOrder": ["urgent", "routine"],
        "requirements": [
            {"kind": "clinical", "maxAgeHours": 24},
            {"kind": "anaesthesia", "maxAgeHours": 24},
            {"kind": "resources", "maxAgeHours": 24}
        ]
    }
}'::jsonb
FROM site_policy WHERE (facility_id,site_policy.id)=(id(1),id(20));
INSERT INTO funding_authority (facility_id,policy_id,source_id,issuer,max_age)
SELECT facility_id,id(26),source_id,issuer,max_age FROM funding_authority WHERE (facility_id,policy_id)=(id(1),id(20));
INSERT INTO retention_rule (facility_id,policy_id,data_class,start_event,retain_for,disposal_method,accountable_staff_id)
VALUES (id(1),id(26),'case_export','created',interval '7 days','expire_access',id(13))
ON CONFLICT (facility_id,policy_id,data_class) DO NOTHING;
UPDATE site_control
SET policy_id=id(26),offers_enabled=true,booking_mode='staff_mediated',booking_enabled=true,contact_enabled=true,export_enabled=true
WHERE facility_id=id(1);

-- The same source names the booking and the case. H1 issued the patient number.
INSERT INTO source_entity (facility_id,id,epoch_id,entity_kind,issuer,external_key) VALUES
    (id(1),id(501),id(23),'patient','H1','P4'),
    (id(1),id(502),id(23),'case','theatre','C731'),
    (id(1),id(503),id(23),'booking','theatre','B440');
INSERT INTO identity_link_revision (facility_id,entity_id,entity_kind,revision,state,person_id,case_id,booking_id,source_observation_id,verified_by) VALUES
    (id(1),id(501),'patient',1,'verified',id(30),NULL,NULL,id(80),id(12)),
    (id(1),id(502),'case',1,'verified',NULL,id(40),NULL,id(80),id(12)),
    (id(1),id(503),'booking',1,'verified',NULL,NULL,id(60),id(80),id(12));
