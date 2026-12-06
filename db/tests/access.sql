-- The app role uses the same grants as the installed service.
BEGIN;
SET LOCAL ROLE casebaton_test_runtime;
SET LOCAL search_path = casebaton, fixture, public;
-- Without a facility set, the app sees no patients.
SELECT require(NOT EXISTS (SELECT FROM person), 'missing facility context exposed patients');
-- Facility 1 has two patients. Facility 2 has its own row for ID 30.
SELECT set_config('app.facility',id(1)::text,true);
SELECT require((SELECT count(*) = 2 FROM person WHERE id IN (id(30),id(31))), 'active facility scope failed');
SELECT require(NOT EXISTS (SELECT FROM person WHERE facility_id = id(2)), 'other facility disclosed');
-- 42501 means the app lacks permission for the write or read.
SELECT reject($q$INSERT INTO person(facility_id,id) VALUES (id(2),id(390))$q$, '42501');
-- Try to change evidence and make a task history row by hand.
SELECT reject($q$UPDATE readiness_evidence SET issuer = 'replacement' WHERE id = id(90)$q$,'42501');
SELECT reject($q$INSERT INTO task_revision(facility_id,task_id,version,state,due_at)
                    VALUES (id(1),id(100),50,'resolved',now())$q$,'42501');
-- The app has write-only access to audit records.
SELECT reject($q$SELECT * FROM audit_event$q$,'42501');
SELECT reject($q$TRUNCATE operative_case$q$,'42501');
-- The app cannot give the liaison clinical privileges.
SELECT reject($q$INSERT INTO staff_grant(facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
    VALUES (id(1),id(11),'clinical_approval','clinician','facility',id(11),now())$q$, '42501');
SELECT require(NOT has_function_privilege(current_user,'casebaton.finish_import()','execute'), 'runtime can attach private trigger');
SELECT set_config('app.facility',id(2)::text,true);
SELECT require((SELECT count(*) = 1 FROM person), 'same external patient id leaked across facilities');
COMMIT;
-- Reuse the connection after commit to check that the facility setting cleared.
SET ROLE casebaton_test_runtime;
SELECT fixture.require(NOT EXISTS (SELECT FROM casebaton.person), 'reused connection retained its facility');
RESET ROLE;

BEGIN;
SET LOCAL search_path = casebaton, fixture, public;
-- The history rule blocks an edit even with more database rights.
SELECT reject($q$UPDATE readiness_evidence SET issuer = 'replacement' WHERE id = id(90)$q$,'55000');
-- 23503 means a linked row is missing in facility 2.
SELECT reject($q$INSERT INTO operative_case(facility_id,person_id,practice_id,clinical_owner_id,procedure_code,side,priority,
                                          waiting_since,waiting_list_ref)
    VALUES (id(2),id(31),id(21),id(13),'CATARACT','left','routine',now(),'X')$q$,'23503');
-- Check that every app table has forced row security.
SELECT require(NOT EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                 WHERE n.nspname='casebaton' AND c.relkind='r' AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity)),
               'a facility table is missing forced row security');
ROLLBACK;
