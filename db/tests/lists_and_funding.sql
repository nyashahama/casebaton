-- Run the list and funding checks with the app role.
BEGIN;
SET LOCAL ROLE casebaton_test_runtime;
SET LOCAL search_path = casebaton, fixture, public;
SET LOCAL app.facility = '00000000-0000-4000-8000-000000000001';

-- Give the Monday session five files with different versions.
INSERT INTO roster_import (facility_id,id,source_id,epoch_id,session_id,file_key,revision,schema_version,kind,coverage,
    extracted_at,submitted_by,expected_rows,declared_file_sha256,file_sha256,object_ref)
SELECT id(1),id(i),id(22),id(23),s.id,'S11-' || rev,rev,1,'full',s.slot,clock_timestamp(),id(10),n,
       sha256(('file-' || rev)::bytea),sha256(('file-' || rev)::bytea),'staged/' || rev
FROM theatre_session s CROSS JOIN (VALUES (120,7,1),(121,8,1),(122,9,1),(123,10,0),(124,6,0)) v(i,rev,n)
WHERE (s.facility_id,s.id) = (id(1),id(50));

-- Stage rows for versions 7 and 9. Version 9 names a new surgeon.
INSERT INTO booking_observation (facility_id,id,booking_id,case_id,session_id,source_observation_id,import_id,record_number,
                                 room_id,surgeon_id,slot,listed_procedure,listed_side,disposition)
-- Row 1 is the CSV header, so the first booking is row 2.
SELECT b.facility_id,id(o),b.booking_id,b.case_id,b.session_id,id(80),id(i),2,b.room_id,id(provider),b.slot,
       b.listed_procedure,b.listed_side,b.disposition
FROM booking_observation b CROSS JOIN (VALUES (130,120,112),(131,122,113)) v(o,i,provider)
WHERE (b.facility_id,b.id) = (id(1),id(70));
-- Staging should leave the old booking visible.
SELECT require((SELECT current_observation_id = id(70) FROM booking WHERE id = id(60)), 'staging exposed a booking');
-- The app cannot skip publication by setting the session pointer.
SELECT reject($q$UPDATE theatre_session SET published_import_id = id(120) WHERE id = id(50)$q$,'42501');
-- 23514 means a rule blocked the change to the live booking.
SELECT reject($q$UPDATE booking SET current_observation_id = id(130) WHERE id = id(60)$q$,'23514');

-- Publish the first good file.
UPDATE roster_import SET state = 'published' WHERE id = id(120);
SELECT require((SELECT published_import_id = id(120) FROM theatre_session WHERE id = id(50)), 'first publication failed');
-- Reject version 8 for a bad end time and keep version 7 live.
UPDATE roster_import SET state = 'rejected', problem_code = 'invalid_interval',problem_field = 'endsAt',problem_record = 2
    WHERE id = id(121);
SELECT require((SELECT published_import_id = id(120) FROM theatre_session WHERE id = id(50)), 'rejection displaced good data');
SELECT require(EXISTS (SELECT FROM source_issue WHERE import_id = id(121) AND resolved_at IS NULL), 'missing source hold');
-- Try the rejected file and version 6, which is older than the live list.
SELECT reject($q$UPDATE roster_import SET state = 'published' WHERE id = id(121)$q$,'55000');
SELECT reject($q$UPDATE roster_import SET state = 'published' WHERE id = id(124)$q$,'23514');
-- Wednesday cover cannot close the task for Monday.
SELECT reject($q$UPDATE work_task SET state='resolved',evidence_id=id(90) WHERE id=id(100)$q$,'23514');

-- Version 9 fixes the list and should clear the hold from version 8.
UPDATE roster_import SET state = 'published' WHERE id = id(122);
SELECT require((SELECT current_observation_id = id(131) FROM booking WHERE id = id(60)), 'new surgeon missing');
SELECT require(NOT EXISTS (SELECT FROM source_issue WHERE import_id = id(121) AND resolved_at IS NULL), 'corrected full file left its interval hold');
SELECT reject($q$UPDATE work_task SET state='resolved',evidence_id=id(90) WHERE id=id(100)$q$,'23514');
-- Swapping the room and surgeon IDs should fail the link check.
SELECT reject($q$INSERT INTO booking_observation (facility_id,booking_id,case_id,session_id,source_observation_id,
  room_id,surgeon_id,slot,listed_procedure,listed_side,disposition)
  SELECT facility_id,booking_id,case_id,session_id,source_observation_id,surgeon_id,room_id,slot,listed_procedure,listed_side,disposition
  FROM booking_observation WHERE id=id(131)$q$,'23503');
-- The existing task cannot move to another booking.
SELECT reject($q$UPDATE work_task SET booking_id=id(61) WHERE id=id(100)$q$,'23514');
-- 23505 means that booking already has a funding task.
SELECT reject($q$INSERT INTO work_task(facility_id,case_id,requirement_kind,context_kind,booking_id,owner_staff_id,due_at)
    VALUES (id(1),id(40),'funding','booking',id(60),id(11),now())$q$,'23505');

-- The liaison records cover for Monday and the new surgeon.
INSERT INTO readiness_evidence (facility_id,id,case_id,booking_id,kind,status,policy_id,verified_by,source_observation_id,
                                issuer,procedure_code,side,plan_ref,provider_id,valid_dates)
VALUES (id(1),id(140),id(40),id(60),'funding','approved',id(20),id(11),id(82),'SCHEME','CATARACT','left','A',id(113),
        daterange((slot_start(0) AT TIME ZONE 'Africa/Johannesburg')::date,(slot_start(0) AT TIME ZONE 'Africa/Johannesburg')::date,'[]'));
UPDATE work_task SET state='resolved', evidence_id=id(140),changed_by=id(11) WHERE id=id(100);
-- Keep the saved result and its audit record with the task change.
INSERT INTO command_receipt (facility_id,id,principal_id,operation,idempotency_key,request_sha256,target_ref,case_id,result)
    VALUES (id(1),id(141),id(11),'record_case_evidence','one-save',sha256('one-save'::bytea),'case/D',id(40),'{"taskState":"resolved"}');
INSERT INTO audit_event (facility_id,principal_id,purpose,action,object_kind,object_ref,outcome,command_id,correlation_id)
    VALUES (id(1),id(11),'funding','verify','case','D','recorded',id(141),id(142));
SELECT require((SELECT funding_status = 'verified' FROM funding_worklist WHERE task_id = id(100)), 'applicable Monday evidence failed');
-- Reusing the same key with a new payload cannot save a second receipt.
SELECT reject($q$INSERT INTO command_receipt(facility_id,principal_id,operation,idempotency_key,request_sha256,target_ref,result)
  VALUES (id(1),id(11),'record_case_evidence','one-save',sha256('other'::bytea),'case/D','{}')$q$,'23505');

-- The booker changes the surgeon and keeps the Monday time.
INSERT INTO booking_observation (facility_id,id,booking_id,case_id,session_id,source_observation_id,room_id,surgeon_id,slot,
                                 listed_procedure,listed_side,disposition)
SELECT facility_id,id(132),booking_id,case_id,session_id,id(82),room_id,id(112),slot,listed_procedure,listed_side,disposition
FROM booking_observation WHERE id = id(131);
-- The same task reopens and the earlier save stays in history.
UPDATE booking SET current_observation_id = id(132) WHERE id = id(60);
SELECT require((SELECT state = 'open' AND evidence_id IS NULL FROM work_task WHERE id = id(100)), 'same task did not reopen');
SELECT require((SELECT count(*) = 3 FROM task_revision WHERE task_id = id(100)), 'task history lost an open or closure');
SELECT require((SELECT result->>'taskState' = 'resolved' FROM command_receipt WHERE id = id(141)), 'receipt no longer historical');
SELECT require((SELECT count(*) = 2 FROM readiness_evidence WHERE case_id = id(40)), 'funding history changed');
-- An empty full list should flag the missing booking and keep its last details.
UPDATE roster_import SET state = 'published' WHERE id = id(123);
SELECT require(EXISTS (SELECT FROM source_issue WHERE booking_id=id(60) AND reason='missing_booking' AND resolved_at IS NULL), 'empty list silently removed booking');
SELECT require((SELECT current_observation_id = id(132) FROM booking WHERE id = id(60)), 'missing booking lost prior observation');
ROLLBACK;
