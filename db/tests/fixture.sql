-- Use these made-up rows only in the test database.
CREATE SCHEMA fixture;
-- The short number is the last part of a fixed test UUID.
CREATE FUNCTION fixture.id(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
    SELECT ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
-- Use a future Monday unless a timed rehearsal needs to cross the S11 start and end.
CREATE FUNCTION fixture.slot_start(days_after_monday integer) RETURNS timestamptz LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN days_after_monday=0 AND nullif(current_setting('fixture.workspace_minutes',true),'') IS NOT NULL
           THEN date_trunc('minute', now()) + make_interval(mins => current_setting('fixture.workspace_minutes')::int)
           ELSE (date_trunc('week',now() AT TIME ZONE 'Africa/Johannesburg')::date
                 + 14 + days_after_monday + time '08:00') AT TIME ZONE 'Africa/Johannesburg' END
$$;
CREATE FUNCTION fixture.slot_duration(session_ref text, regular_duration interval) RETURNS interval LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN session_ref='S11' AND nullif(current_setting('fixture.workspace_minutes',true),'') IS NOT NULL
           THEN interval '15 seconds' ELSE regular_duration END
$$;
-- Even a missing result fails this check.
CREATE FUNCTION fixture.require(ok boolean, message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION '%', message; END IF;
END
$$;
-- The statement must fail with the exact error code the test names.
CREATE FUNCTION fixture.reject(statement text, expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    BEGIN
        EXECUTE statement;
    EXCEPTION WHEN OTHERS THEN
        IF SQLSTATE = expected THEN RETURN; END IF;
        RAISE;
    END;
    RAISE EXCEPTION 'Expected SQLSTATE %, statement succeeded: %', expected, statement;
END
$$;

SET search_path = casebaton, fixture, public;
SET app.facility = '00000000-0000-4000-8000-000000000001';
INSERT INTO facility (id, code, timezone) VALUES
    (id(1), 'F1', 'Africa/Johannesburg'), (id(2), 'F2', 'Africa/Johannesburg');
-- Clerk 10, liaison 11, booker 12, and supervisor 13 do different jobs.
INSERT INTO staff (facility_id, id, issuer, subject) VALUES
    (id(1), id(10), 'urn:fixture', 'clerk'), (id(1), id(11), 'urn:fixture', 'liaison'),
    (id(1), id(12), 'urn:fixture', 'booker'), (id(1), id(13), 'urn:fixture', 'supervisor'),
    (id(2), id(10), 'urn:fixture', 'clerk');
-- The email worker's audit identity. Provisioning adds it for every real facility.
INSERT INTO staff (facility_id, issuer, subject, principal_kind)
VALUES (id(1), 'urn:casebaton:service', 'notifier', 'service');
INSERT INTO site_policy (facility_id, id, revision, approved_by, effective_from, rules)
    VALUES (id(1), id(20), 1, id(13), now() - interval '30 days', '{"fundingFreshnessHours":24}');
-- Start with list imports enabled. Keep booking and patient contact switched off.
INSERT INTO site_control (facility_id,policy_id,imports_enabled,changed_by) VALUES (id(1),id(20),true,id(13));
INSERT INTO practice (facility_id, id, reference) VALUES (id(1), id(21), 'PRACTICE');
-- Use patient ID 30 in both sites to test the site boundary.
INSERT INTO person (facility_id, id) VALUES (id(1), id(30)), (id(1), id(31)), (id(2), id(30));
-- Cases 40 and 41 belong to patients 30 and 31.
INSERT INTO operative_case (facility_id,id,person_id,practice_id,clinical_owner_id,procedure_code,side,plan_ref,priority,waiting_since,waiting_list_ref)
    SELECT id(1),id(c),id(p),id(21),id(13),'CATARACT','left','A','routine',now() - interval '30 days',w
    FROM (VALUES (40,30,'W1'),(41,31,'W2')) v(c,p,w);
-- The liaison has a funding grant for case 40.
INSERT INTO staff_grant (facility_id, staff_id, capability, role_code, scope_kind, case_id, granted_by, valid_from)
    VALUES (id(1),id(11),'verify_funding','funding_liaison','case',id(40),id(13),now() - interval '30 days');
INSERT INTO source_system (facility_id,id,namespace,owner_id,deputy_id,list_max_age)
    VALUES (id(1),id(22),'theatre',id(12),id(13),interval '2 days');
INSERT INTO funding_authority (facility_id,policy_id,source_id,issuer,max_age)
    VALUES (id(1),id(20),id(22),'SCHEME',interval '24 hours');
-- Epoch 23 groups records from this run of the theatre system.
INSERT INTO source_epoch (facility_id,id,source_id,epoch_key,active,approved_by)
    VALUES (id(1),id(23),id(22),'E1',true,id(13));
INSERT INTO facility_resource (facility_id,id,resource_kind,source_ref) VALUES
    (id(1),id(110),'room','R1'),(id(1),id(111),'room','R2'),
    (id(1),id(112),'surgeon','DR4'),(id(1),id(113),'surgeon','DR5');
-- Sessions 50 and 51 use the same room and surgeon on different days.
INSERT INTO theatre_session (facility_id,id,source_id,session_ref,room_id,surgeon_id,slot)
    SELECT id(1),id(s),id(22),ref,id(110),id(112),tstzrange(start_at,start_at + slot_duration(ref, interval '4 hours'),'[)')
    FROM (VALUES (50,'S11',slot_start(0)),(51,'S13',slot_start(2))) v(s,ref,start_at);
INSERT INTO booking (facility_id,id,case_id) VALUES (id(1),id(60),id(40)),(id(1),id(61),id(41));
INSERT INTO source_observation (facility_id,id,epoch_id,observation_kind,source_locator,observed_at,observed_by)
    SELECT id(1),id(n),id(23),'manual','fixture-' || n,now() - interval '1 hour',id(12)
    FROM generate_series(80,85) n;
-- Start with a 40-minute booking in each four-hour session.
INSERT INTO booking_observation (facility_id,id,booking_id,case_id,session_id,room_id,surgeon_id,slot,
                                 listed_procedure,listed_side,disposition,source_observation_id)
    SELECT id(1),id(o),id(b),id(c),s.id,id(110),id(112),tstzrange(lower(s.slot),least(lower(s.slot)+interval '40 minutes',upper(s.slot)),'[)'),
           'CATARACT','left','booked',id(obs)
    FROM (VALUES (70,60,40,50,80),(71,61,41,51,81)) v(o,b,c,session_num,obs)
    JOIN theatre_session s ON (s.facility_id,s.id)=(id(1),id(v.session_num));
UPDATE booking SET current_observation_id = id(70) WHERE (facility_id,id) = (id(1),id(60));
UPDATE booking SET current_observation_id = id(71) WHERE (facility_id,id) = (id(1),id(61));
-- Both funding records cover Wednesday. Monday needs a new check.
INSERT INTO readiness_evidence (facility_id,id,case_id,booking_id,kind,status,policy_id,verified_by,
                                source_observation_id,issuer,procedure_code,side,plan_ref,provider_id,valid_dates)
    SELECT id(1),id(e),id(c),id(b),'funding','approved',id(20),id(11),id(82),'SCHEME','CATARACT','left',
           'A',id(112),daterange((slot_start(2) AT TIME ZONE 'Africa/Johannesburg')::date,
                                 (slot_start(2) AT TIME ZONE 'Africa/Johannesburg')::date,'[]')
    FROM (VALUES (90,40,60),(91,41,61)) v(e,c,b);
-- Tasks 100 and 101 track funding for their own bookings.
INSERT INTO work_task (facility_id,id,case_id,requirement_kind,context_kind,booking_id,owner_staff_id,due_at)
    VALUES (id(1),id(100),id(40),'funding','booking',id(60),id(11),slot_start(0) - interval '3 days'),
           (id(1),id(101),id(41),'funding','booking',id(61),id(11),slot_start(2) - interval '3 days');
