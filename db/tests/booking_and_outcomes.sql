\set ON_ERROR_STOP on
BEGIN;
SET LOCAL app.facility = '00000000-0000-4000-8000-000000000001';
-- The site administrator has qualified a staff-mediated booking run.
UPDATE casebaton.site_control SET offers_enabled=true, booking_mode='staff_mediated', booking_enabled=true,
    contact_enabled=true WHERE facility_id=fixture.id(1);
SET LOCAL ROLE casebaton_test_runtime;
SET LOCAL search_path = casebaton, public;

DO $test$
DECLARE
    f uuid := fixture.id(1);
    monday tstzrange := (SELECT slot FROM booking_observation WHERE (facility_id, id) = (fixture.id(1), fixture.id(70)));
    wednesday tstzrange := (SELECT slot FROM booking_observation WHERE (facility_id, id) = (fixture.id(1), fixture.id(71)));
    scheduled_day date := (lower(monday) AT TIME ZONE 'Africa/Johannesburg')::date;
    clerk uuid := fixture.id(10);
    booker uuid := fixture.id(12);
    patient_case uuid := fixture.id(41);
    opening_key uuid := fixture.id(205);
    offer_key uuid := fixture.id(208);
    move_key uuid := fixture.id(211);
    operation_key uuid := fixture.id(212);
BEGIN
    INSERT INTO reserve_permission (
        facility_id, id, case_id, version, decision, respondent_ref, authority_ref,
        channel, verified_channel_ref, captured_by_staff_id
    ) VALUES (f, fixture.id(200), patient_case, 1, 'opted_in', 'verified-patient',
        'source/authority/1', 'phone', 'source/channel/1', clerk);

    INSERT INTO booking_observation (
        facility_id, id, booking_id, case_id, session_id, room_id, surgeon_id, slot,
        listed_procedure, listed_side, disposition, source_observation_id
    ) SELECT f, fixture.id(260), booking_id, case_id, session_id, room_id, surgeon_id, slot,
        listed_procedure, listed_side, 'cancelled', fixture.id(82)
      FROM booking_observation WHERE (facility_id, id) = (f, fixture.id(70));
    UPDATE booking SET current_observation_id = fixture.id(260)
    WHERE (facility_id, id) = (f, fixture.id(60));

    INSERT INTO booking_endpoint (
        facility_id, id, source_observation_id, verifier_staff_id, observed_at,
        disposition, session_id, room_id, slot, case_id, booking_id, booking_observation_id
    ) VALUES
        (f, fixture.id(201), fixture.id(80), booker, clock_timestamp(),
            'vacant', fixture.id(50), fixture.id(110), monday, NULL, NULL, NULL),
        (f, fixture.id(202), fixture.id(81), booker, clock_timestamp(),
            'booked', fixture.id(51), fixture.id(110), wednesday, patient_case, fixture.id(61), fixture.id(71));

    BEGIN
        INSERT INTO booking_endpoint (
            facility_id, source_observation_id, verifier_staff_id, observed_at, disposition,
            session_id, room_id, slot, case_id, booking_id, booking_observation_id
        ) VALUES (f, fixture.id(81), booker, clock_timestamp(), 'booked',
            fixture.id(51), fixture.id(110), wednesday, fixture.id(40), fixture.id(61), fixture.id(71));
        RAISE EXCEPTION 'endpoint linked another case to the booking';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;

    INSERT INTO booking_endpoint (
        facility_id, id, source_observation_id, verifier_staff_id, disposition,
        session_id, room_id, slot, case_id, booking_id, booking_observation_id
    ) VALUES (f, fixture.id(263), fixture.id(82), booker, 'released', fixture.id(50),
        fixture.id(110), monday, fixture.id(40), fixture.id(60), fixture.id(260));

    BEGIN
        INSERT INTO capacity_release (
            facility_id, endpoint_id, source_observation_id, released_by_staff_id, reason_code,
            displaced_case_id, displaced_endpoint_id, follow_up_task_id
        ) VALUES (f, fixture.id(201), fixture.id(80), booker, 'patient_cancelled',
            patient_case, fixture.id(263), fixture.id(101));
        RAISE EXCEPTION 'release substituted a different displaced case';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    INSERT INTO capacity_release (
        facility_id, id, endpoint_id, source_observation_id, released_by_staff_id, reason_code,
        displaced_case_id, displaced_endpoint_id, follow_up_task_id
    ) VALUES (f, fixture.id(204), fixture.id(201), fixture.id(80), booker,
        'patient_cancelled', fixture.id(40), fixture.id(263), fixture.id(100));

    INSERT INTO opening (
        facility_id, id, release_id, destination_endpoint_id, approved_by_staff_id,
        usable_until, resource_check_ref
    ) VALUES (f, opening_key, fixture.id(204), fixture.id(201), booker,
        clock_timestamp() + interval '3 hours', 'resources/checked/50');

    INSERT INTO readiness_evidence (
        facility_id, id, case_id, opening_id, kind, status, policy_id, verified_by,
        source_observation_id, issuer, procedure_code, side, plan_ref, provider_id, valid_dates
    ) SELECT f, CASE case_id WHEN patient_case THEN fixture.id(270) ELSE fixture.id(271) END,
        case_id, opening_key, kind, status, policy_id, verified_by, fixture.id(84),
        issuer, procedure_code, side, plan_ref, provider_id, daterange(scheduled_day, scheduled_day, '[]')
      FROM readiness_evidence WHERE facility_id = f AND id IN (fixture.id(90), fixture.id(91));

    INSERT INTO eligibility_decision (
        facility_id, id, case_id, opening_id, policy_id, permission_id, gate,
        evaluated_by_staff_id, reason_code
    ) VALUES (f, fixture.id(206), patient_case, opening_key, fixture.id(20),
        fixture.id(200), 'offer', clerk, 'ready');

    BEGIN
        INSERT INTO eligibility_evidence (facility_id, decision_id, case_id, evidence_id)
        VALUES (f, fixture.id(206), patient_case, fixture.id(90));
        RAISE EXCEPTION 'eligibility pinned evidence for a different case';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;

    INSERT INTO eligibility_evidence (facility_id, decision_id, case_id, evidence_id)
    VALUES (f, fixture.id(206), patient_case, fixture.id(270));

    INSERT INTO offer_pause (facility_id, id, session_id, placed_by, reason)
        VALUES (f, fixture.id(278), fixture.id(50), booker, 'theatre lead reviewing staffing');
    BEGIN
        INSERT INTO offer (
            facility_id, id, case_id, person_id, opening_id, eligibility_id, origin_endpoint_id,
            destination_endpoint_id, clerk_staff_id, expires_at
        ) VALUES (f, offer_key, patient_case, fixture.id(31), opening_key, fixture.id(206),
            fixture.id(202), fixture.id(201), clerk, clock_timestamp() + interval '1 hour');
        RAISE EXCEPTION 'paused session allowed a new offer';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    UPDATE offer_pause SET released_at=clock_timestamp(),released_by=booker,release_ref='staffing/reviewed'
        WHERE (facility_id,id) = (f,fixture.id(278));
    INSERT INTO offer (
        facility_id, id, case_id, person_id, opening_id, eligibility_id, origin_endpoint_id,
        destination_endpoint_id, clerk_staff_id, expires_at
    ) VALUES (f, offer_key, patient_case, fixture.id(31), opening_key, fixture.id(206),
        fixture.id(202), fixture.id(201), clerk, clock_timestamp() + interval '1 hour');

    IF NOT EXISTS (SELECT FROM offer_person_claim WHERE facility_id = f AND offer_id = offer_key AND released_at IS NULL)
       OR (SELECT count(*) FROM offer_resource_claim WHERE facility_id = f AND offer_id = offer_key
           AND released_at IS NULL AND resource_kind = 'room') <> 2
       OR (SELECT count(*) FROM offer_resource_claim WHERE facility_id = f AND offer_id = offer_key
           AND released_at IS NULL AND resource_kind = 'surgeon' AND resource_id = fixture.id(112)) <> 2 THEN
        RAISE EXCEPTION 'offer did not acquire the patient, room and named surgeon for both slots';
    END IF;

    -- Roll back a simulated capacity withdrawal to continue the original move.
    BEGIN
        UPDATE opening SET state = 'withdrawn', version = version + 1,
            withdrawn_by_staff_id = booker, withdrawn_at = clock_timestamp(), withdrawal_reason = 'emergency'
        WHERE (facility_id, id) = (f, opening_key);
        INSERT INTO effect_marker_reference (
            facility_id, effect_key, effect_kind, recovery_generation, executor_staff_id, journal_reference
        ) VALUES (f, fixture.id(265), 'contact', 1, clerk, 'independent/contact/265');
        BEGIN
            INSERT INTO contact_attempt (
                facility_id, case_id, offer_id, purpose, owner_staff_id, channel, verified_channel_ref,
                recipient_authority_ref, effect_key, recovery_generation
            ) VALUES (f, patient_case, offer_key, 'provisional_offer', clerk, 'phone', 'source/channel/1',
                'source/authority/1', fixture.id(265), 1);
            RAISE EXCEPTION 'capacity withdrawal allowed provisional outreach';
        EXCEPTION WHEN check_violation THEN NULL;
        END;
        RAISE SQLSTATE 'P7001';
    EXCEPTION WHEN SQLSTATE 'P7001' THEN NULL;
    END;

    -- A second episode for the same person conflicts even when its case ID differs.
    INSERT INTO operative_case (
        facility_id, id, person_id, practice_id, clinical_owner_id, procedure_code,
        side, plan_ref, priority, waiting_since, waiting_list_ref
    ) VALUES (f, fixture.id(230), fixture.id(31), fixture.id(21), fixture.id(13),
        'CATARACT', 'right', 'A', 'routine', clock_timestamp(), 'W3');

    INSERT INTO reserve_permission (
        facility_id, id, case_id, version, decision, respondent_ref, authority_ref,
        channel, verified_channel_ref, captured_by_staff_id
    ) VALUES
        (f, fixture.id(231), fixture.id(230), 1, 'opted_in', 'verified-patient',
            'source/authority/1', 'phone', 'source/channel/1', clerk),
        (f, fixture.id(232), fixture.id(40), 1, 'opted_in', 'other-patient',
            'source/authority/2', 'phone', 'source/channel/2', clerk);

    INSERT INTO booking_endpoint (
        facility_id, id, source_observation_id, verifier_staff_id, disposition,
        case_id, waiting_list_ref
    ) VALUES
        (f, fixture.id(233), fixture.id(81), booker, 'waiting', fixture.id(230), 'W3'),
        (f, fixture.id(234), fixture.id(81), booker, 'waiting', fixture.id(40), 'W1');

    INSERT INTO eligibility_decision (
        facility_id, id, case_id, opening_id, policy_id, permission_id, gate,
        evaluated_by_staff_id, reason_code
    ) VALUES
        (f, fixture.id(235), fixture.id(230), opening_key, fixture.id(20),
            fixture.id(231), 'offer', clerk, 'ready'),
        (f, fixture.id(236), fixture.id(40), opening_key, fixture.id(20),
            fixture.id(232), 'offer', clerk, 'ready');

    INSERT INTO readiness_evidence (
        facility_id, id, case_id, opening_id, kind, status, policy_id, verified_by,
        source_observation_id, issuer, procedure_code, side, plan_ref, provider_id, valid_dates
    ) SELECT f, fixture.id(237), fixture.id(230), opening_key, kind, status, policy_id, verified_by,
        source_observation_id, issuer, procedure_code, 'right', plan_ref, provider_id, valid_dates
      FROM readiness_evidence WHERE (facility_id, id) = (f, fixture.id(270));

    INSERT INTO eligibility_evidence (facility_id, decision_id, case_id, evidence_id) VALUES
        (f, fixture.id(235), fixture.id(230), fixture.id(237)),
        (f, fixture.id(236), fixture.id(40), fixture.id(271));

    BEGIN
        INSERT INTO offer (
            facility_id, id, case_id, person_id, opening_id, eligibility_id, origin_endpoint_id,
            destination_endpoint_id, clerk_staff_id, expires_at
        ) VALUES (f, fixture.id(238), fixture.id(230), fixture.id(31), opening_key, fixture.id(235),
            fixture.id(233), fixture.id(201), clerk, clock_timestamp() + interval '1 hour');
        RAISE EXCEPTION 'person acquired a claim for another operative case';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO offer (
            facility_id, id, case_id, person_id, opening_id, eligibility_id, origin_endpoint_id,
            destination_endpoint_id, clerk_staff_id, expires_at
        ) VALUES (f, fixture.id(239), fixture.id(40), fixture.id(30), opening_key, fixture.id(236),
            fixture.id(234), fixture.id(201), clerk, clock_timestamp() + interval '1 hour');
        RAISE EXCEPTION 'another person acquired the same room interval';
    EXCEPTION WHEN exclusion_violation THEN NULL;
    END;

    IF EXISTS (
        SELECT FROM offer_person_claim WHERE facility_id = f AND person_id = fixture.id(30)
    ) THEN
        RAISE EXCEPTION 'failed acquisition left a partial patient claim';
    END IF;

    BEGIN
        DELETE FROM offer_person_claim WHERE facility_id = f AND offer_id = offer_key;
        RAISE EXCEPTION 'active patient claim was deleted';
    EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL;
    END;

    INSERT INTO offer_response (
        facility_id, id, offer_id, decision, respondent_ref, authority_ref, witnessed_by_staff_id
    ) VALUES (f, fixture.id(210), offer_key, 'accepted', 'verified-patient', 'source/authority/1', clerk);

    UPDATE offer SET state = 'accepted', version = version + 1, response_id = fixture.id(210)
    WHERE facility_id = f AND id = offer_key AND version = 1;

    INSERT INTO booking_move (
        facility_id, id, offer_id, case_id, operation_key, reconciliation_owner_staff_id
    ) VALUES (f, move_key, offer_key, patient_case, operation_key, booker);

    INSERT INTO booking_endpoint (
        facility_id, id, source_observation_id, verifier_staff_id, observed_at,
        disposition, session_id, room_id, slot, case_id, booking_id, booking_observation_id
    ) VALUES
        (f, fixture.id(213), fixture.id(82), booker, clock_timestamp(), 'vacant',
            fixture.id(50), fixture.id(110), monday, NULL, NULL, NULL),
        (f, fixture.id(214), fixture.id(83), booker, clock_timestamp(), 'booked',
            fixture.id(51), fixture.id(110), wednesday, patient_case, fixture.id(61), fixture.id(71));

    INSERT INTO eligibility_decision (
        facility_id, id, case_id, opening_id, policy_id, permission_id, gate,
        evaluated_by_staff_id, reason_code
    ) VALUES (f, fixture.id(215), patient_case, opening_key, fixture.id(20),
        fixture.id(200), 'submit', booker, 'ready');
    INSERT INTO eligibility_evidence (facility_id, decision_id, case_id, evidence_id)
    VALUES (f, fixture.id(215), patient_case, fixture.id(270));

    UPDATE booking_move
    SET state = 'submitted', version = version + 1, executor_staff_id = booker,
        execution_mode = 'staff', submission_eligibility_id = fixture.id(215),
        expected_origin_endpoint_id = fixture.id(214), expected_destination_endpoint_id = fixture.id(213)
    WHERE facility_id = f AND id = move_key AND version = 1;

    INSERT INTO move_attempt (facility_id, id, move_id, operation_key, executor_staff_id)
    VALUES (f, fixture.id(216), move_key, operation_key, booker);
    INSERT INTO effect_marker_reference (
        facility_id, effect_key, effect_kind, recovery_generation, executor_staff_id, journal_reference
    ) VALUES (f, operation_key, 'booking', 1, booker, 'independent/booking/212');
    INSERT INTO move_handoff (
        facility_id, attempt_id, operation_key, executor_staff_id, recovery_generation, usable_until
    ) VALUES (f, fixture.id(216), operation_key, booker, 1, clock_timestamp() + interval '10 minutes');

    UPDATE booking_move SET state = 'unknown', version = version + 1
    WHERE facility_id = f AND id = move_key;

    BEGIN
        UPDATE offer_resource_claim SET released_at = clock_timestamp()
        WHERE facility_id = f AND offer_id = offer_key;
        RAISE EXCEPTION 'uncertainty allowed room claim release';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        UPDATE booking_move SET state = 'confirmed', version = version + 1
        WHERE facility_id = f AND id = move_key;
        RAISE EXCEPTION 'move confirmed without proof of both endpoints';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    INSERT INTO booking_endpoint (
        facility_id, id, source_observation_id, verifier_staff_id, observed_at,
        disposition, session_id, room_id, slot, case_id, booking_id, booking_observation_id
    ) VALUES
        (f, fixture.id(218), fixture.id(84), booker, clock_timestamp(), 'booked',
            fixture.id(51), fixture.id(110), wednesday, patient_case, fixture.id(61), fixture.id(71)),
        (f, fixture.id(219), fixture.id(85), booker, clock_timestamp(), 'vacant',
            fixture.id(50), fixture.id(110), monday, NULL, NULL, NULL);

    INSERT INTO move_reconciliation (
        facility_id, id, move_id, outcome, origin_endpoint_id, destination_endpoint_id,
        verified_by_staff_id, finality_ref
    ) VALUES (f, fixture.id(220), move_key, 'not_applied', fixture.id(218), fixture.id(219),
        booker, 'source/final-refusal/212');

    UPDATE booking_move SET state = 'not_applied', version = version + 1,
        reconciliation_id = fixture.id(220)
    WHERE facility_id = f AND id = move_key;

    IF EXISTS (SELECT FROM offer_person_claim WHERE facility_id = f AND offer_id = offer_key AND released_at IS NULL)
       OR EXISTS (SELECT FROM offer_resource_claim WHERE facility_id = f AND offer_id = offer_key AND released_at IS NULL) THEN
        RAISE EXCEPTION 'verified non-application kept enforcing claims';
    END IF;

    -- The formerly blocked unbooked case can now use the slot, without an origin room claim.
    INSERT INTO offer (
        facility_id, id, case_id, person_id, opening_id, eligibility_id, origin_endpoint_id,
        destination_endpoint_id, clerk_staff_id, expires_at
    ) VALUES (f, fixture.id(239), fixture.id(40), fixture.id(30), opening_key, fixture.id(236),
        fixture.id(234), fixture.id(201), clerk, clock_timestamp() + interval '1 hour');
    IF (SELECT count(*) FROM offer_resource_claim WHERE (facility_id, offer_id, endpoint_id) =
        (f, fixture.id(239), fixture.id(201))) <> 2
       OR EXISTS (SELECT FROM offer_resource_claim WHERE (facility_id, offer_id, endpoint_id) =
           (f, fixture.id(239), fixture.id(234))) THEN
        RAISE EXCEPTION 'unbooked patient should claim only the destination resources';
    END IF;

    INSERT INTO offer_response (
        facility_id, id, offer_id, decision, respondent_ref, authority_ref, witnessed_by_staff_id
    ) VALUES (f, fixture.id(240), fixture.id(239), 'accepted', 'other-patient', 'source/authority/2', clerk);
    UPDATE offer SET state = 'accepted', version = version + 1, response_id = fixture.id(240)
    WHERE (facility_id, id) = (f, fixture.id(239));
    INSERT INTO booking_move (
        facility_id, id, offer_id, case_id, operation_key, reconciliation_owner_staff_id
    ) VALUES (f, fixture.id(241), fixture.id(239), fixture.id(40), fixture.id(242), booker);

    INSERT INTO booking_endpoint (
        facility_id, id, source_observation_id, verifier_staff_id, disposition,
        case_id, waiting_list_ref
    ) VALUES (f, fixture.id(243), fixture.id(83), booker, 'waiting', fixture.id(40), 'W1');
    INSERT INTO booking_endpoint (
        facility_id, id, source_observation_id, verifier_staff_id, disposition,
        session_id, room_id, slot
    ) VALUES (f, fixture.id(244), fixture.id(82), booker,
        'vacant', fixture.id(50), fixture.id(110), monday);

    INSERT INTO eligibility_decision (
        facility_id, id, case_id, opening_id, policy_id, permission_id, gate,
        evaluated_by_staff_id, reason_code
    ) VALUES (f, fixture.id(245), fixture.id(40), opening_key, fixture.id(20),
        fixture.id(232), 'submit', booker, 'ready');
    INSERT INTO eligibility_evidence (facility_id, decision_id, case_id, evidence_id)
    VALUES (f, fixture.id(245), fixture.id(40), fixture.id(271));
    UPDATE booking_move
    SET state = 'submitted', version = version + 1, executor_staff_id = booker, execution_mode = 'staff',
        submission_eligibility_id = fixture.id(245), expected_origin_endpoint_id = fixture.id(243),
        expected_destination_endpoint_id = fixture.id(244)
    WHERE (facility_id, id) = (f, fixture.id(241));
    INSERT INTO move_attempt (facility_id, id, move_id, operation_key, executor_staff_id)
    VALUES (f, fixture.id(246), fixture.id(241), fixture.id(242), booker);

    INSERT INTO booking (facility_id, id, case_id) VALUES (f, fixture.id(261), fixture.id(40));
    INSERT INTO booking_observation (
        facility_id, id, booking_id, case_id, session_id, room_id, surgeon_id, slot,
        listed_procedure, listed_side, disposition, source_observation_id
    ) SELECT f, fixture.id(262), fixture.id(261), case_id, session_id, room_id, surgeon_id, slot,
        listed_procedure, listed_side, 'booked', fixture.id(85)
      FROM booking_observation WHERE (facility_id, id) = (f, fixture.id(70));

    INSERT INTO booking_endpoint (
        facility_id, id, source_observation_id, verifier_staff_id, disposition, case_id,
        waiting_list_ref, no_duplicate_booking
    ) VALUES
        (f, fixture.id(247), fixture.id(84), booker, 'placed', fixture.id(40), 'W1', false),
        (f, fixture.id(248), fixture.id(84), booker, 'placed', fixture.id(40), 'W1', true);
    INSERT INTO booking_endpoint (
        facility_id, id, source_observation_id, verifier_staff_id, disposition,
        session_id, room_id, slot, case_id, booking_id, booking_observation_id
    ) VALUES (f, fixture.id(249), fixture.id(85), booker, 'booked',
        fixture.id(50), fixture.id(110), monday, fixture.id(40), fixture.id(261), fixture.id(262));

    INSERT INTO move_reconciliation (
        facility_id, id, move_id, outcome, origin_endpoint_id, destination_endpoint_id,
        verified_by_staff_id, finality_ref
    ) VALUES
        (f, fixture.id(250), fixture.id(241), 'confirmed', fixture.id(247), fixture.id(249), booker, 'source/ref-242'),
        (f, fixture.id(251), fixture.id(241), 'confirmed', fixture.id(248), fixture.id(249), booker, 'source/ref-242');
    BEGIN
        UPDATE booking_move SET state = 'confirmed', version = version + 1, reconciliation_id = fixture.id(251)
        WHERE (facility_id, id) = (f, fixture.id(241));
        RAISE EXCEPTION 'authoritative readback released claims before publishing the booking';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    UPDATE booking SET current_observation_id = fixture.id(262)
    WHERE (facility_id, id) = (f, fixture.id(261));

    BEGIN
        UPDATE booking_move SET state = 'confirmed', version = version + 1, reconciliation_id = fixture.id(250)
        WHERE (facility_id, id) = (f, fixture.id(241));
        RAISE EXCEPTION 'confirmed without a duplicate-booking check';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    UPDATE booking_move SET state = 'confirmed', version = version + 1, reconciliation_id = fixture.id(251)
    WHERE (facility_id, id) = (f, fixture.id(241));

    BEGIN
        INSERT INTO offer (
            facility_id, id, case_id, person_id, opening_id, eligibility_id, origin_endpoint_id,
            destination_endpoint_id, clerk_staff_id, expires_at
        ) VALUES (f, fixture.id(238), fixture.id(230), fixture.id(31), opening_key, fixture.id(235),
            fixture.id(233), fixture.id(201), clerk, clock_timestamp() + interval '1 hour');
        RAISE EXCEPTION 'a confirmed booking left old capacity offerable';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    INSERT INTO effect_marker_reference (
        facility_id, effect_key, effect_kind, recovery_generation, executor_staff_id, journal_reference
    ) VALUES (f, fixture.id(252), 'contact', 1, clerk, 'independent/contact/252');
    INSERT INTO contact_hold (
        facility_id, id, case_id, move_id, hold_kind, recorded_by_staff_id, evidence_ref, follow_up_task_id
    ) VALUES (f, fixture.id(253), fixture.id(40), fixture.id(241), 'clinical', booker, 'hold/253', fixture.id(100));
    BEGIN
        INSERT INTO contact_attempt (
            facility_id, case_id, move_id, booking_id, booking_observation_id, purpose,
            owner_staff_id, channel, verified_channel_ref, recipient_authority_ref, effect_key, recovery_generation
        ) VALUES (f, fixture.id(40), fixture.id(241), fixture.id(261), fixture.id(262), 'official_confirmation',
            clerk, 'phone', 'source/channel/2', 'source/authority/2', fixture.id(252), 1);
        RAISE EXCEPTION 'clinical hold allowed routine confirmation';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    INSERT INTO operative_register_entry (
        facility_id, id, case_id, epoch_id, register_namespace, operation_ref, linked_by_staff_id
    ) VALUES (f, fixture.id(221), fixture.id(40), fixture.id(23), 'hospital-register', 'op-17', booker);
    INSERT INTO operative_register_revision (
        facility_id, id, register_entry_id, case_id, revision, source_observation_id, session_id,
        booking_id, procedure_code, side, disposition, happened_at, verified_by_staff_id
    ) VALUES (f, fixture.id(222), fixture.id(221), fixture.id(40), 1, fixture.id(84),
        fixture.id(50), fixture.id(261), 'CATARACT', 'left', 'completed', lower(monday), booker);

    BEGIN
        INSERT INTO operative_register_entry (
            facility_id, case_id, epoch_id, register_namespace, operation_ref, linked_by_staff_id
        ) VALUES (f, patient_case, fixture.id(23), 'hospital-register', 'op-17', booker);
        RAISE EXCEPTION 'duplicate operation was linked to another case';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;

    INSERT INTO finance_posting (
        facility_id, id, case_id, epoch_id, ledger_namespace, posting_ref, source_observation_id,
        kind, currency, amount_minor, posted_on, settled_on
    ) VALUES (f, fixture.id(223), fixture.id(40), fixture.id(23), 'hospital-ledger', 'post-21', fixture.id(85),
        'collection', 'ZAR', 400000, scheduled_day + 9, scheduled_day + 9);

    BEGIN
        INSERT INTO finance_posting (
            facility_id, case_id, epoch_id, ledger_namespace, posting_ref, source_observation_id,
            kind, currency, amount_minor, posted_on, settled_on
        ) VALUES (f, patient_case, fixture.id(23), 'hospital-ledger', 'post-21', fixture.id(85),
            'collection', 'ZAR', 400000, scheduled_day + 9, scheduled_day + 9);
        RAISE EXCEPTION 'duplicate financial posting counted twice';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO finance_posting (
            facility_id, case_id, epoch_id, ledger_namespace, posting_ref, source_observation_id,
            kind, currency, amount_minor, posted_on, reverses_posting_id
        ) VALUES (f, patient_case, fixture.id(23), 'hospital-ledger', 'post-22', fixture.id(85),
            'reversal', 'ZAR', -400000, scheduled_day + 10, fixture.id(223));
        RAISE EXCEPTION 'reversal could change episode';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;
    INSERT INTO finance_posting (
        facility_id, case_id, epoch_id, ledger_namespace, posting_ref, source_observation_id,
        kind, currency, amount_minor, posted_on, reverses_posting_id
    ) VALUES (f, fixture.id(40), fixture.id(23), 'hospital-ledger', 'post-reversal', fixture.id(85),
        'reversal', 'ZAR', -400000, scheduled_day + 10, fixture.id(223));

    BEGIN
        INSERT INTO finance_posting (
            facility_id, case_id, epoch_id, ledger_namespace, posting_ref, source_observation_id,
            kind, currency, amount_minor, posted_on, reverses_posting_id
        ) VALUES (f, fixture.id(40), fixture.id(23), 'hospital-ledger', 'post-reversal-again', fixture.id(85),
            'reversal', 'ZAR', -400000, scheduled_day + 11, fixture.id(223));
        RAISE EXCEPTION 'posting was reversed twice';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
END;
$test$;

SET CONSTRAINTS ALL IMMEDIATE;
COMMIT;
