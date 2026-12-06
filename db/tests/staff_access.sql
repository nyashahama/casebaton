-- One practice grant lets the liaison read the cases assigned to them.
BEGIN;
SET LOCAL search_path = casebaton, fixture, public;
SET LOCAL app.facility = '00000000-0000-4000-8000-000000000001';
INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,practice_id,granted_by,valid_from)
VALUES (id(1),id(11),'view_case','funding_liaison','practice',id(21),id(13),now());
INSERT INTO case_assignment (facility_id,case_id,staff_id,duty,assigned_by)
VALUES (id(1),id(40),id(11),'funding',id(13));
SET LOCAL ROLE casebaton_test_runtime;
SELECT require(staff_allowed(id(11),'view_case','case',id(40)),'missing assigned case');
SELECT require(NOT staff_allowed(id(11),'view_case','case',id(41)),'unassigned case was visible');
SELECT require(staff_allowed(id(11),'verify_funding','case',id(40)),'missing funding grant');
-- A source grant must not mean a facility-wide grant.
SELECT require(NOT staff_allowed(id(11),'view_case','facility',id(1)),'scope was widened');
RESET ROLE;
UPDATE staff_grant SET revoked_at=clock_timestamp(),revoked_by=id(13)
 WHERE staff_id=id(11) AND capability='verify_funding';
SET LOCAL ROLE casebaton_test_runtime;
SELECT require(NOT staff_allowed(id(11),'verify_funding','case',id(40)),'a revoked grant could still save');
SET LOCAL app.facility = '00000000-0000-4000-8000-000000000002';
SELECT require(NOT staff_allowed(id(11),'view_case','case',id(40)),'a different site could see the case');
ROLLBACK;
