-- Run the first staff workflow as the service role. Staff authorization stays in the command transaction.
BEGIN;
SET LOCAL ROLE casebaton_test_runtime;
SET LOCAL search_path = casebaton, fixture, public;
SET LOCAL app.facility = '00000000-0000-4000-8000-000000000001';

INSERT INTO roster_import (facility_id,id,source_id,epoch_id,session_id,file_key,revision,schema_version,kind,coverage,
    extracted_at,submitted_by,expected_rows,declared_file_sha256,file_sha256,object_ref)
SELECT id(1),id(i),id(22),id(23),s.id,'S11-' || rev,rev,1,'full',s.slot,clock_timestamp(),id(10),n,
       sha256(('file-' || rev)::bytea),sha256(('file-' || rev)::bytea),'staged/' || rev
FROM theatre_session s CROSS JOIN (VALUES (120,7,1),(121,8,1),(122,9,1),(123,10,0),(124,6,0)) v(i,rev,n)
WHERE (s.facility_id,s.id) = (id(1),id(50));

INSERT INTO booking_observation (facility_id,id,booking_id,case_id,session_id,source_observation_id,import_id,record_number,
                                 room_id,surgeon_id,slot,listed_procedure,listed_side,disposition)
SELECT b.facility_id,id(o),b.booking_id,b.case_id,b.session_id,id(80),id(i),2,b.room_id,id(provider),b.slot,
       b.listed_procedure,b.listed_side,b.disposition
FROM booking_observation b CROSS JOIN (VALUES (130,120,112),(131,122,113)) v(o,i,provider)
WHERE (b.facility_id,b.id) = (id(1),id(70));
SELECT require((SELECT current_observation_id = id(70) FROM booking WHERE id = id(60)), 'staging exposed a booking');
SELECT reject($q$UPDATE theatre_session SET published_import_id = id(120) WHERE id = id(50)$q$,'42501');
SELECT reject($q$UPDATE booking SET current_observation_id = id(130) WHERE id = id(60)$q$,'23514');

UPDATE roster_import SET state = 'published' WHERE id = id(120);
SELECT require((SELECT published_import_id = id(120) FROM theatre_session WHERE id = id(50)), 'first publication failed');
UPDATE roster_import SET state = 'rejected', problem_code = 'invalid_interval',problem_field = 'endsAt',problem_record = 2
    WHERE id = id(121);
SELECT require((SELECT published_import_id = id(120) FROM theatre_session WHERE id = id(50)), 'rejection displaced good data');
SELECT require(EXISTS (SELECT FROM source_issue WHERE import_id = id(121) AND resolved_at IS NULL), 'missing source hold');
SELECT reject($q$UPDATE roster_import SET state = 'published' WHERE id = id(121)$q$,'55000');
SELECT reject($q$UPDATE roster_import SET state = 'published' WHERE id = id(124)$q$,'23514');
SELECT reject($q$UPDATE work_task SET state='resolved',evidence_id=id(90) WHERE id=id(100)$q$,'23514');

UPDATE roster_import SET state = 'published' WHERE id = id(122);
SELECT require((SELECT current_observation_id = id(131) FROM booking WHERE id = id(60)), 'new surgeon missing');
SELECT require(NOT EXISTS (SELECT FROM source_issue WHERE import_id = id(121) AND resolved_at IS NULL), 'corrected full file left its interval hold');
SELECT reject($q$UPDATE work_task SET state='resolved',evidence_id=id(90) WHERE id=id(100)$q$,'23514');
SELECT reject($q$INSERT INTO booking_observation (facility_id,booking_id,case_id,session_id,source_observation_id,
  room_id,surgeon_id,slot,listed_procedure,listed_side,disposition)
  SELECT facility_id,booking_id,case_id,session_id,source_observation_id,surgeon_id,room_id,slot,listed_procedure,listed_side,disposition
  FROM booking_observation WHERE id=id(131)$q$,'23503');
SELECT reject($q$UPDATE work_task SET booking_id=id(61) WHERE id=id(100)$q$,'23514');
SELECT reject($q$INSERT INTO work_task(facility_id,case_id,requirement_kind,context_kind,booking_id,owner_staff_id,due_at)
    VALUES (id(1),id(40),'funding','booking',id(60),id(11),now())$q$,'23505');

INSERT INTO readiness_evidence (facility_id,id,case_id,booking_id,kind,status,policy_id,verified_by,source_observation_id,
                                issuer,procedure_code,side,plan_ref,provider_id,valid_dates)
VALUES (id(1),id(140),id(40),id(60),'funding','approved',id(20),id(11),id(82),'SCHEME','CATARACT','left','A',id(113),
        daterange((slot_start(0) AT TIME ZONE 'Africa/Johannesburg')::date,(slot_start(0) AT TIME ZONE 'Africa/Johannesburg')::date,'[]'));
UPDATE work_task SET state='resolved', evidence_id=id(140),changed_by=id(11) WHERE id=id(100);
INSERT INTO command_receipt (facility_id,id,principal_id,operation,idempotency_key,request_sha256,target_ref,case_id,result)
    VALUES (id(1),id(141),id(11),'record_case_evidence','one-save',sha256('one-save'::bytea),'case/D',id(40),'{"taskState":"resolved"}');
INSERT INTO audit_event (facility_id,principal_id,purpose,action,object_kind,object_ref,outcome,command_id,correlation_id)
    VALUES (id(1),id(11),'funding','verify','case','D','recorded',id(141),id(142));
SELECT require((SELECT funding_status = 'verified' FROM funding_worklist WHERE task_id = id(100)), 'applicable Monday evidence failed');
SELECT reject($q$INSERT INTO command_receipt(facility_id,principal_id,operation,idempotency_key,request_sha256,target_ref,result)
  VALUES (id(1),id(11),'record_case_evidence','one-save',sha256('other'::bytea),'case/D','{}')$q$,'23505');

-- A new manual provider is material even though this appointment remains on Monday.
INSERT INTO booking_observation (facility_id,id,booking_id,case_id,session_id,source_observation_id,room_id,surgeon_id,slot,
                                 listed_procedure,listed_side,disposition)
SELECT facility_id,id(132),booking_id,case_id,session_id,id(82),room_id,id(112),slot,listed_procedure,listed_side,disposition
FROM booking_observation WHERE id = id(131);
UPDATE booking SET current_observation_id = id(132) WHERE id = id(60);
SELECT require((SELECT state = 'open' AND evidence_id IS NULL FROM work_task WHERE id = id(100)), 'same task did not reopen');
SELECT require((SELECT count(*) = 3 FROM task_revision WHERE task_id = id(100)), 'task history lost an open or closure');
SELECT require((SELECT result->>'taskState' = 'resolved' FROM command_receipt WHERE id = id(141)), 'receipt no longer historical');
SELECT require((SELECT count(*) = 2 FROM readiness_evidence WHERE case_id = id(40)), 'funding history changed');
UPDATE roster_import SET state = 'published' WHERE id = id(123);
SELECT require(EXISTS (SELECT FROM source_issue WHERE booking_id=id(60) AND reason='missing_booking' AND resolved_at IS NULL), 'empty list silently removed booking');
SELECT require((SELECT current_observation_id = id(132) FROM booking WHERE id = id(60)), 'missing booking lost prior observation');
ROLLBACK;
