-- Give every workspace role its own rehearsal sign-in. Rerunning keeps earlier changes.
-- The caller runs this in the private rehearsal database, inside the seed transaction.
SET LOCAL search_path = casebaton, fixture, public;
SET LOCAL app.facility = '00000000-0000-4000-8000-000000000001';

-- The email worker leases jobs under its own audit identity. It cannot sign in.
INSERT INTO staff (facility_id,issuer,subject,principal_kind)
VALUES (id(1),'urn:casebaton:service','notifier','service')
ON CONFLICT (facility_id,issuer,subject) DO NOTHING;

-- Staff 14 to 19 join the four shared fixture accounts.
INSERT INTO staff (facility_id,id,issuer,subject)
SELECT id(1),id(n),'urn:fixture',subject
FROM (VALUES (14,'manager'),(15,'surgeon'),(16,'anaesthetist'),(17,'pharmacy'),(18,'finance'),(19,'admin')) v(n,subject)
ON CONFLICT DO NOTHING;

-- Each new account starts with its role's standard bundle. A later revocation stays revoked.
INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
SELECT id(1),id(v.n),r.capability,v.role,r.scope_kind,id(13),now()
FROM (VALUES (14,'theatre_lead'),(15,'surgeon'),(16,'anaesthetist'),(17,'pharmacy'),
             (18,'finance_reviewer'),(18,'report_reviewer'),(19,'site_administrator'),(13,'register_reviewer')) v(n,role)
CROSS JOIN LATERAL role_capabilities(v.role) r
WHERE NOT EXISTS (
    SELECT FROM staff_grant g
    WHERE (g.facility_id,g.staff_id,g.capability,g.role_code)=(id(1),id(v.n),r.capability,v.role)
);
-- The manager also reviews source identity, like the shared lead account.
INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,source_id,granted_by,valid_from)
SELECT id(1),id(14),'review_source_identity','source_reviewer','source',id(22),id(13),now()
WHERE NOT EXISTS (SELECT FROM staff_grant WHERE (facility_id,staff_id,capability)=(id(1),id(14),'review_source_identity'));
-- The supervisor approves departures from priority order and keeps the duty roster in the rehearsal.
INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
SELECT id(1),id(13),cap,'theatre_supervisor','facility',id(13),now()
FROM unnest(ARRAY['manage_duty','review_priority_departure']) cap
WHERE NOT EXISTS (SELECT FROM staff_grant WHERE (facility_id,staff_id,capability)=(id(1),id(13),cap));

-- Ensure older local rehearsal databases have the supervised rehearsal switches and export retention rule.
INSERT INTO retention_rule (facility_id,policy_id,data_class,start_event,retain_for,disposal_method,accountable_staff_id)
SELECT id(1),id(26),'case_export','created',interval '7 days','expire_access',id(13)
WHERE EXISTS (SELECT FROM site_policy WHERE (facility_id,id)=(id(1),id(26)))
ON CONFLICT (facility_id,policy_id,data_class) DO NOTHING;
UPDATE site_control
SET offers_enabled=true,booking_mode='staff_mediated',booking_enabled=true,contact_enabled=true,export_enabled=true
WHERE facility_id=id(1) AND policy_id=id(26) AND booking_mode='readiness_only';

-- Fictional names and addresses on a reserved test domain.
INSERT INTO staff_profile (facility_id,staff_id,display_name,email,updated_by)
SELECT id(1),id(n),name,subject || '@rehearsal.casebaton.test',id(13)
FROM (VALUES (10,'clerk','Thandi M.'),(11,'liaison','Anele D.'),(12,'booker','Sipho K.'),(13,'supervisor','Lerato N.'),
             (14,'manager','Nomsa B.'),(15,'surgeon','Dr L. Botha'),(16,'anaesthetist','Dr R. Pillay'),
             (17,'pharmacy','Joseph T.'),(18,'finance','Marike V.'),(19,'admin','Kabelo R.')) v(n,subject,name)
ON CONFLICT DO NOTHING;
