SET LOCAL search_path = casebaton, public;

-- The service serializes commands on the case and uses an expected version in
-- each state update. Commands also lock the opening before transitions on
-- existing offers or moves. The service validates grants, policy and evidence freshness,
-- queue order, provider finality, and the independently committed effect marker.
-- Every staffed endpoint claims its room and named session surgeon. The service
-- inserts any additional exclusive resources in a stable order in the same
-- transaction, using the approved site policy and capacity assessment.
-- Local constraints protect even direct writes from breaking the claim lifecycle.

CREATE TABLE reserve_permission (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    case_id uuid NOT NULL,
    version integer NOT NULL CHECK (version > 0),
    previous_id uuid,
    previous_version integer GENERATED ALWAYS AS (version - 1) STORED,
    decision text NOT NULL CHECK (decision IN ('opted_in', 'withdrawn')),
    respondent_ref text NOT NULL CHECK (btrim(respondent_ref) <> ''),
    authority_ref text NOT NULL CHECK (btrim(authority_ref) <> ''),
    channel text CHECK (channel IN ('phone', 'in_person', 'approved_message')),
    verified_channel_ref text CHECK (btrim(verified_channel_ref) <> ''),
    preferred_dates daterange CHECK (NOT isempty(preferred_dates)),
    restrictions_ref text,
    captured_by_staff_id uuid NOT NULL,
    captured_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, case_id, version),
    UNIQUE (facility_id, id, case_id),
    UNIQUE (facility_id, id, case_id, version),
    FOREIGN KEY (facility_id, case_id) REFERENCES operative_case (facility_id, id),
    FOREIGN KEY (facility_id, captured_by_staff_id) REFERENCES staff (facility_id, id),
    FOREIGN KEY (facility_id, previous_id, case_id, previous_version)
        REFERENCES reserve_permission (facility_id, id, case_id, version),
    CHECK ((version = 1) = (previous_id IS NULL)),
    CHECK (decision <> 'opted_in' OR (channel IS NOT NULL AND verified_channel_ref IS NOT NULL))
);

-- One observation covers one endpoint. A verified waiting-list entry is an
-- origin without a staffed interval. Theatre endpoints never use that shape.
CREATE TABLE booking_endpoint (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    source_observation_id uuid NOT NULL,
    verifier_staff_id uuid NOT NULL,
    observed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    disposition text NOT NULL CHECK (
        disposition IN ('booked', 'vacant', 'unavailable', 'released', 'waiting', 'placed')
    ),
    session_id uuid,
    room_id uuid,
    slot tstzrange CHECK (finite_slot(slot)),
    case_id uuid,
    booking_id uuid,
    booking_observation_id uuid,
    waiting_list_ref text CHECK (btrim(waiting_list_ref) <> ''),
    native_revision text,
    no_duplicate_booking boolean,
    PRIMARY KEY (facility_id, id),
    FOREIGN KEY (facility_id, source_observation_id) REFERENCES source_observation (facility_id, id),
    FOREIGN KEY (facility_id, verifier_staff_id) REFERENCES staff (facility_id, id),
    FOREIGN KEY (facility_id, session_id) REFERENCES theatre_session (facility_id, id),
    FOREIGN KEY (facility_id, case_id) REFERENCES operative_case (facility_id, id),
    FOREIGN KEY (facility_id, booking_id, case_id) REFERENCES booking (facility_id, id, case_id),
    FOREIGN KEY (facility_id, booking_observation_id, booking_id)
        REFERENCES booking_observation (facility_id, id, booking_id),
    CHECK (
        (disposition IN ('waiting', 'placed') AND case_id IS NOT NULL
            AND waiting_list_ref IS NOT NULL AND session_id IS NULL AND room_id IS NULL AND slot IS NULL
            AND booking_id IS NULL AND booking_observation_id IS NULL)
        OR (disposition IN ('booked', 'released') AND case_id IS NOT NULL AND booking_id IS NOT NULL
            AND booking_observation_id IS NOT NULL AND waiting_list_ref IS NULL
            AND session_id IS NOT NULL AND room_id IS NOT NULL AND slot IS NOT NULL)
        OR (disposition IN ('vacant', 'unavailable') AND case_id IS NULL AND booking_id IS NULL
            AND booking_observation_id IS NULL AND waiting_list_ref IS NULL
            AND session_id IS NOT NULL AND room_id IS NOT NULL AND slot IS NOT NULL)
    ),
    CHECK (no_duplicate_booking IS NULL OR disposition = 'placed')
);

CREATE FUNCTION check_booking_endpoint() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, casebaton, pg_temp AS $$
BEGIN
    IF NEW.session_id IS NOT NULL AND NOT EXISTS (
        SELECT FROM theatre_session s
        WHERE (s.facility_id, s.id, s.room_id) = (NEW.facility_id, NEW.session_id, NEW.room_id)
          AND s.slot @> NEW.slot
    ) THEN
        RAISE EXCEPTION 'endpoint is outside its staffed session' USING ERRCODE = '23514';
    END IF;
    IF NEW.booking_observation_id IS NOT NULL AND NOT EXISTS (
        SELECT FROM booking_observation b
        JOIN operative_case c ON (c.facility_id, c.id) = (b.facility_id, b.case_id)
        WHERE (b.facility_id, b.id, b.case_id, b.booking_id, b.session_id, b.room_id, b.slot)
          = (NEW.facility_id, NEW.booking_observation_id, NEW.case_id, NEW.booking_id,
             NEW.session_id, NEW.room_id, NEW.slot)
          AND (b.listed_procedure, b.listed_side) = (c.procedure_code, c.side)
          AND (
              (NEW.disposition = 'booked' AND b.disposition = 'booked')
              OR (NEW.disposition = 'released' AND b.disposition IN ('cancelled', 'deferred'))
          )
    ) THEN
        RAISE EXCEPTION 'endpoint contradicts its booking observation' USING ERRCODE = '23503';
    END IF;
    IF NEW.waiting_list_ref IS NOT NULL AND NOT EXISTS (
        SELECT FROM operative_case c
        WHERE (c.facility_id, c.id, c.waiting_list_ref) =
            (NEW.facility_id, NEW.case_id, NEW.waiting_list_ref)
    ) THEN
        RAISE EXCEPTION 'endpoint must use the verified case waiting-list entry' USING ERRCODE = '23503';
    END IF;
    SELECT native_revision INTO NEW.native_revision FROM source_observation
    WHERE (facility_id, id) = (NEW.facility_id, NEW.source_observation_id);
    RETURN NEW;
END;
$$;

CREATE TRIGGER booking_endpoint_matches_source BEFORE INSERT ON booking_endpoint
FOR EACH ROW EXECUTE FUNCTION check_booking_endpoint();

CREATE FUNCTION same_endpoint_scope(a booking_endpoint, b booking_endpoint) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, casebaton, pg_temp AS $$
    SELECT a.id IS NOT NULL AND b.id IS NOT NULL
       AND (a.session_id, a.room_id, a.slot, a.waiting_list_ref) IS NOT DISTINCT FROM
           (b.session_id, b.room_id, b.slot, b.waiting_list_ref);
$$;

CREATE FUNCTION current_booking_endpoint(e booking_endpoint) RETURNS boolean
LANGUAGE sql SET search_path = pg_catalog, casebaton, pg_temp AS $$
    SELECT e.booking_id IS NULL OR EXISTS (
        SELECT FROM booking b
        WHERE (b.facility_id, b.id, b.current_observation_id) =
            (e.facility_id, e.booking_id, e.booking_observation_id)
        FOR SHARE
    );
$$;

CREATE TABLE capacity_release (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    endpoint_id uuid NOT NULL,
    source_observation_id uuid NOT NULL,
    released_by_staff_id uuid NOT NULL,
    reason_code text NOT NULL CHECK (btrim(reason_code) <> ''),
    released_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    displaced_case_id uuid,
    displaced_endpoint_id uuid,
    follow_up_task_id uuid,
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, id, endpoint_id),
    UNIQUE (facility_id, id, displaced_case_id),
    FOREIGN KEY (facility_id, endpoint_id) REFERENCES booking_endpoint (facility_id, id),
    FOREIGN KEY (facility_id, displaced_endpoint_id) REFERENCES booking_endpoint (facility_id, id),
    FOREIGN KEY (facility_id, source_observation_id) REFERENCES source_observation (facility_id, id),
    FOREIGN KEY (facility_id, released_by_staff_id) REFERENCES staff (facility_id, id),
    FOREIGN KEY (facility_id, follow_up_task_id, displaced_case_id)
        REFERENCES work_task (facility_id, id, case_id),
    CHECK ((displaced_case_id IS NULL) = (follow_up_task_id IS NULL)),
    CHECK ((displaced_case_id IS NULL) = (displaced_endpoint_id IS NULL))
);

CREATE FUNCTION check_capacity_release() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    vacant booking_endpoint%ROWTYPE;
    displaced booking_endpoint%ROWTYPE;
BEGIN
    SELECT * INTO vacant FROM booking_endpoint
    WHERE (facility_id, id) = (NEW.facility_id, NEW.endpoint_id);
    IF vacant.disposition IS DISTINCT FROM 'vacant' THEN
        RAISE EXCEPTION 'capacity release requires a verified vacant interval' USING ERRCODE = '23514';
    END IF;
    IF NEW.displaced_case_id IS NOT NULL THEN
        SELECT * INTO displaced FROM booking_endpoint
        WHERE (facility_id, id) = (NEW.facility_id, NEW.displaced_endpoint_id);
        IF displaced.disposition IS DISTINCT FROM 'released'
           OR displaced.case_id IS DISTINCT FROM NEW.displaced_case_id
           OR NOT same_endpoint_scope(vacant, displaced)
           OR NOT current_booking_endpoint(displaced)
        THEN
            RAISE EXCEPTION 'release needs the displaced case''s published disposition for the same interval'
                USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER capacity_release_displacement BEFORE INSERT ON capacity_release
FOR EACH ROW EXECUTE FUNCTION check_capacity_release();

CREATE TABLE opening (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    release_id uuid NOT NULL,
    destination_endpoint_id uuid NOT NULL,
    approved_by_staff_id uuid NOT NULL,
    approved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    usable_until timestamptz NOT NULL CHECK (isfinite(usable_until)),
    resource_check_ref text NOT NULL CHECK (btrim(resource_check_ref) <> ''),
    state text NOT NULL DEFAULT 'staffed' CHECK (state IN ('staffed', 'withdrawn', 'filled')),
    version integer NOT NULL DEFAULT 1 CHECK (version > 0),
    withdrawn_by_staff_id uuid,
    withdrawn_at timestamptz,
    withdrawal_reason text CHECK (btrim(withdrawal_reason) <> ''),
    filled_by_move_id uuid,
    filled_at timestamptz,
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, release_id),
    UNIQUE (facility_id, id, destination_endpoint_id),
    FOREIGN KEY (facility_id, release_id, destination_endpoint_id)
        REFERENCES capacity_release (facility_id, id, endpoint_id),
    FOREIGN KEY (facility_id, approved_by_staff_id) REFERENCES staff (facility_id, id),
    FOREIGN KEY (facility_id, withdrawn_by_staff_id) REFERENCES staff (facility_id, id),
    CHECK (approved_at < usable_until),
    CHECK (
        (state <> 'withdrawn' AND withdrawn_by_staff_id IS NULL AND withdrawn_at IS NULL AND withdrawal_reason IS NULL)
        OR (state = 'withdrawn' AND withdrawn_by_staff_id IS NOT NULL
            AND withdrawn_at >= approved_at AND withdrawn_at IS NOT NULL AND withdrawal_reason IS NOT NULL)
    ),
    CHECK (
        (state <> 'filled' AND filled_at IS NULL AND filled_by_move_id IS NULL)
        OR (state = 'filled' AND filled_at IS NOT NULL AND filled_at >= approved_at AND filled_by_move_id IS NOT NULL)
    )
);

ALTER TABLE work_task ADD FOREIGN KEY (facility_id, opening_id)
    REFERENCES opening (facility_id, id);
ALTER TABLE readiness_evidence ADD FOREIGN KEY (facility_id, opening_id)
    REFERENCES opening (facility_id, id);

CREATE FUNCTION check_opening() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, casebaton, pg_temp AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.state <> 'staffed' OR NEW.version <> 1 OR NOT EXISTS (
            SELECT FROM booking_endpoint e
            WHERE (e.facility_id, e.id) = (NEW.facility_id, NEW.destination_endpoint_id)
              AND e.disposition = 'vacant' AND NEW.usable_until <= lower(e.slot)
        ) THEN
            RAISE EXCEPTION 'opening needs a vacant staffed endpoint and a usable cutoff' USING ERRCODE = '23514';
        END IF;
    ELSIF OLD.state <> 'staffed' OR NEW.state NOT IN ('withdrawn', 'filled') OR NEW.version <> OLD.version + 1
       OR (NEW.facility_id, NEW.id, NEW.release_id, NEW.destination_endpoint_id,
           NEW.approved_by_staff_id, NEW.approved_at, NEW.usable_until, NEW.resource_check_ref)
          IS DISTINCT FROM
          (OLD.facility_id, OLD.id, OLD.release_id, OLD.destination_endpoint_id,
           OLD.approved_by_staff_id, OLD.approved_at, OLD.usable_until, OLD.resource_check_ref)
    THEN
        RAISE EXCEPTION 'invalid opening transition or version' USING ERRCODE = '23514';
    END IF;
    IF NEW.state = 'filled' AND NOT EXISTS (
        SELECT FROM booking_move m
        JOIN offer o ON (o.facility_id, o.id) = (m.facility_id, m.offer_id)
        WHERE (m.facility_id, m.id, o.opening_id) = (NEW.facility_id, NEW.filled_by_move_id, NEW.id)
          AND m.state = 'confirmed'
    ) THEN
        RAISE EXCEPTION 'filled opening requires a confirmed move to that opening' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER opening_transition BEFORE INSERT OR UPDATE ON opening
FOR EACH ROW EXECUTE FUNCTION check_opening();

CREATE TABLE eligibility_decision (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    case_id uuid NOT NULL,
    opening_id uuid NOT NULL,
    policy_id uuid NOT NULL,
    permission_id uuid NOT NULL,
    gate text NOT NULL CHECK (gate IN ('offer', 'submit')),
    eligible boolean NOT NULL DEFAULT true,
    reason_code text NOT NULL CHECK (btrim(reason_code) <> ''),
    evaluated_by_staff_id uuid NOT NULL,
    evaluated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, id, case_id),
    UNIQUE (facility_id, id, case_id, opening_id),
    FOREIGN KEY (facility_id, opening_id) REFERENCES opening (facility_id, id),
    FOREIGN KEY (facility_id, policy_id) REFERENCES site_policy (facility_id, id),
    FOREIGN KEY (facility_id, permission_id, case_id)
        REFERENCES reserve_permission (facility_id, id, case_id),
    FOREIGN KEY (facility_id, evaluated_by_staff_id) REFERENCES staff (facility_id, id)
);

CREATE TABLE eligibility_evidence (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    decision_id uuid NOT NULL,
    case_id uuid NOT NULL,
    evidence_id uuid NOT NULL,
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, decision_id, evidence_id),
    FOREIGN KEY (facility_id, decision_id, case_id)
        REFERENCES eligibility_decision (facility_id, id, case_id),
    FOREIGN KEY (facility_id, evidence_id, case_id)
        REFERENCES readiness_evidence (facility_id, id, case_id)
);

CREATE TABLE offer_pause (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    case_id uuid,
    session_id uuid,
    placed_by uuid NOT NULL,
    placed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    reason nonblank NOT NULL,
    released_by uuid,
    released_at timestamptz CHECK (released_at >= placed_at),
    release_ref nonblank,
    PRIMARY KEY (facility_id,id),
    CHECK (num_nonnulls(case_id,session_id) = 1),
    CHECK (num_nonnulls(released_by,released_at,release_ref) IN (0,3)),
    FOREIGN KEY (facility_id,case_id) REFERENCES operative_case,
    FOREIGN KEY (facility_id,session_id) REFERENCES theatre_session,
    FOREIGN KEY (facility_id,placed_by) REFERENCES staff,
    FOREIGN KEY (facility_id,released_by) REFERENCES staff
);
CREATE UNIQUE INDEX paused_case ON offer_pause (facility_id,case_id) WHERE case_id IS NOT NULL AND released_at IS NULL;
CREATE UNIQUE INDEX paused_session ON offer_pause (facility_id,session_id) WHERE session_id IS NOT NULL AND released_at IS NULL;

-- New offers hold a shared lock on this site control row. An occasional scope
-- pause takes a conflicting lock so a concurrent offer cannot miss the change.
CREATE FUNCTION change_offer_pause() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, casebaton, pg_temp AS $$
BEGIN
    PERFORM FROM site_control WHERE facility_id = NEW.facility_id AND facility_id = current_facility() FOR NO KEY UPDATE;
    IF NOT FOUND OR (TG_OP = 'INSERT' AND NEW.released_at IS NOT NULL) OR
       (TG_OP = 'UPDATE' AND (OLD.released_at IS NOT NULL OR NEW.released_at IS NULL)) THEN
        RAISE EXCEPTION 'a pause starts open and can be released once' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER change_pause BEFORE INSERT OR UPDATE ON offer_pause FOR EACH ROW EXECUTE FUNCTION change_offer_pause();
REVOKE EXECUTE ON FUNCTION change_offer_pause() FROM PUBLIC;

CREATE TABLE offer (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    case_id uuid NOT NULL,
    person_id uuid NOT NULL,
    opening_id uuid NOT NULL,
    eligibility_id uuid NOT NULL,
    origin_endpoint_id uuid NOT NULL,
    destination_endpoint_id uuid NOT NULL,
    clerk_staff_id uuid NOT NULL,
    opened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL CHECK (isfinite(expires_at)),
    state text NOT NULL DEFAULT 'open'
        CHECK (state IN ('open', 'accepted', 'declined', 'expired', 'withdrawn')),
    version integer NOT NULL DEFAULT 1 CHECK (version > 0),
    response_id uuid,
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, id, case_id),
    UNIQUE (facility_id, id, person_id),
    UNIQUE (facility_id, eligibility_id),
    FOREIGN KEY (facility_id, case_id, person_id) REFERENCES operative_case (facility_id, id, person_id),
    FOREIGN KEY (facility_id, opening_id, destination_endpoint_id)
        REFERENCES opening (facility_id, id, destination_endpoint_id),
    FOREIGN KEY (facility_id, eligibility_id, case_id, opening_id)
        REFERENCES eligibility_decision (facility_id, id, case_id, opening_id),
    FOREIGN KEY (facility_id, origin_endpoint_id) REFERENCES booking_endpoint (facility_id, id),
    FOREIGN KEY (facility_id, clerk_staff_id) REFERENCES staff (facility_id, id),
    CHECK (opened_at < expires_at),
    CHECK ((state IN ('accepted', 'declined')) = (response_id IS NOT NULL))
);

CREATE TABLE offer_response (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    offer_id uuid NOT NULL,
    decision text NOT NULL CHECK (decision IN ('accepted', 'declined')),
    respondent_ref text NOT NULL CHECK (btrim(respondent_ref) <> ''),
    authority_ref text NOT NULL CHECK (btrim(authority_ref) <> ''),
    witnessed_by_staff_id uuid NOT NULL,
    responded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, id, offer_id, decision),
    FOREIGN KEY (facility_id, offer_id) REFERENCES offer (facility_id, id),
    FOREIGN KEY (facility_id, witnessed_by_staff_id) REFERENCES staff (facility_id, id)
);

ALTER TABLE offer ADD FOREIGN KEY (facility_id, response_id, id, state)
    REFERENCES offer_response (facility_id, id, offer_id, decision);

CREATE INDEX offer_due ON offer (facility_id, expires_at, id) WHERE state = 'open';
CREATE INDEX offer_case_history ON offer (facility_id, case_id, opened_at DESC);

CREATE TABLE offer_person_claim (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    offer_id uuid NOT NULL,
    person_id uuid NOT NULL,
    released_at timestamptz,
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, offer_id),
    FOREIGN KEY (facility_id, offer_id, person_id) REFERENCES offer (facility_id, id, person_id)
);

CREATE UNIQUE INDEX offer_one_enforcing_claim_per_person
    ON offer_person_claim (facility_id, person_id) WHERE released_at IS NULL;

CREATE TABLE offer_resource_claim (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    offer_id uuid NOT NULL,
    endpoint_id uuid NOT NULL,
    resource_kind text NOT NULL,
    resource_id uuid NOT NULL,
    slot tstzrange NOT NULL CHECK (finite_slot(slot)),
    released_at timestamptz,
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, offer_id, endpoint_id, resource_kind, resource_id),
    FOREIGN KEY (facility_id, offer_id) REFERENCES offer (facility_id, id),
    FOREIGN KEY (facility_id, endpoint_id) REFERENCES booking_endpoint (facility_id, id),
    FOREIGN KEY (facility_id, resource_kind, resource_id)
        REFERENCES facility_resource (facility_id, resource_kind, id),
    EXCLUDE USING gist (
        facility_id WITH =, resource_kind WITH =, resource_id WITH =, slot WITH &&
    ) WHERE (released_at IS NULL)
);

CREATE TABLE booking_move (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    offer_id uuid NOT NULL,
    case_id uuid NOT NULL,
    operation_key uuid NOT NULL DEFAULT gen_random_uuid(),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    state text NOT NULL DEFAULT 'prepared' CHECK (
        state IN ('prepared', 'submitted', 'unknown', 'conflict', 'confirmed',
            'not_applied', 'superseded', 'withdrawn')
    ),
    version integer NOT NULL DEFAULT 1 CHECK (version > 0),
    reconciliation_owner_staff_id uuid NOT NULL,
    executor_staff_id uuid,
    execution_mode text CHECK (execution_mode IN ('staff', 'adapter')),
    submitted_at timestamptz,
    submission_eligibility_id uuid,
    expected_origin_endpoint_id uuid,
    expected_destination_endpoint_id uuid,
    reconciliation_id uuid,
    follow_up_task_id uuid,
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, offer_id),
    UNIQUE (facility_id, operation_key),
    UNIQUE (facility_id, id, case_id),
    UNIQUE (facility_id, id, operation_key, executor_staff_id),
    UNIQUE (facility_id, submission_eligibility_id),
    FOREIGN KEY (facility_id, offer_id, case_id) REFERENCES offer (facility_id, id, case_id),
    FOREIGN KEY (facility_id, reconciliation_owner_staff_id) REFERENCES staff (facility_id, id),
    FOREIGN KEY (facility_id, executor_staff_id) REFERENCES staff (facility_id, id),
    FOREIGN KEY (facility_id, submission_eligibility_id, case_id)
        REFERENCES eligibility_decision (facility_id, id, case_id),
    FOREIGN KEY (facility_id, expected_origin_endpoint_id) REFERENCES booking_endpoint (facility_id, id),
    FOREIGN KEY (facility_id, expected_destination_endpoint_id) REFERENCES booking_endpoint (facility_id, id),
    FOREIGN KEY (facility_id, follow_up_task_id, case_id) REFERENCES work_task (facility_id, id, case_id),
    CHECK (
        (state IN ('prepared', 'withdrawn') AND submitted_at IS NULL AND executor_staff_id IS NULL
            AND execution_mode IS NULL AND submission_eligibility_id IS NULL
            AND expected_origin_endpoint_id IS NULL AND expected_destination_endpoint_id IS NULL)
        OR (state NOT IN ('prepared', 'withdrawn') AND submitted_at IS NOT NULL AND executor_staff_id IS NOT NULL
            AND execution_mode IS NOT NULL AND submission_eligibility_id IS NOT NULL
            AND expected_origin_endpoint_id IS NOT NULL AND expected_destination_endpoint_id IS NOT NULL)
    ),
    CHECK (state <> 'withdrawn' OR follow_up_task_id IS NOT NULL),
    CHECK (state NOT IN ('confirmed', 'not_applied', 'superseded') OR reconciliation_id IS NOT NULL)
);

ALTER TABLE opening ADD FOREIGN KEY (facility_id, filled_by_move_id)
    REFERENCES booking_move (facility_id, id);

CREATE INDEX booking_move_duty_queue
    ON booking_move (facility_id, reconciliation_owner_staff_id, submitted_at)
    WHERE state IN ('submitted', 'unknown', 'conflict');

CREATE TABLE move_attempt (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    move_id uuid NOT NULL,
    operation_key uuid NOT NULL,
    executor_staff_id uuid NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, move_id),
    UNIQUE (facility_id, operation_key),
    UNIQUE (facility_id, id, operation_key, executor_staff_id),
    FOREIGN KEY (facility_id, move_id, operation_key, executor_staff_id)
        REFERENCES booking_move (facility_id, id, operation_key, executor_staff_id)
);

-- A reference to independently committed evidence of possible issuance.
-- Restore fencing and fresh marker acquisition happen in the independent journal.
CREATE TABLE effect_marker_reference (
    facility_id uuid NOT NULL REFERENCES facility (id),
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    effect_key uuid NOT NULL,
    effect_kind text NOT NULL CHECK (effect_kind IN ('booking', 'contact')),
    recovery_generation bigint NOT NULL CHECK (recovery_generation > 0),
    executor_staff_id uuid NOT NULL,
    journal_reference text NOT NULL CHECK (btrim(journal_reference) <> ''),
    marked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, effect_key),
    UNIQUE (facility_id, journal_reference),
    UNIQUE (facility_id, effect_key, effect_kind, recovery_generation, executor_staff_id),
    FOREIGN KEY (facility_id, executor_staff_id) REFERENCES staff (facility_id, id)
);

CREATE TABLE move_handoff (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    attempt_id uuid NOT NULL,
    operation_key uuid NOT NULL,
    executor_staff_id uuid NOT NULL,
    recovery_generation bigint NOT NULL,
    effect_kind text GENERATED ALWAYS AS ('booking') STORED,
    issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    usable_until timestamptz NOT NULL CHECK (isfinite(usable_until)),
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, attempt_id),
    FOREIGN KEY (facility_id, attempt_id, operation_key, executor_staff_id)
        REFERENCES move_attempt (facility_id, id, operation_key, executor_staff_id),
    FOREIGN KEY (facility_id, operation_key, effect_kind, recovery_generation, executor_staff_id)
        REFERENCES effect_marker_reference (facility_id, effect_key, effect_kind, recovery_generation, executor_staff_id),
    CHECK (issued_at < usable_until)
);

CREATE TABLE move_reconciliation (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    move_id uuid NOT NULL,
    outcome text NOT NULL CHECK (outcome IN ('confirmed', 'not_applied', 'superseded', 'unknown', 'conflict')),
    origin_endpoint_id uuid,
    destination_endpoint_id uuid,
    verified_by_staff_id uuid NOT NULL,
    verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    finality_ref text CHECK (btrim(finality_ref) <> ''),
    final_arrangement_endpoint_id uuid,
    supervisor_staff_id uuid,
    patient_follow_up_task_id uuid,
    displacement_follow_up_task_id uuid,
    confirmation_suppressed boolean NOT NULL DEFAULT false,
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, id, move_id, outcome),
    FOREIGN KEY (facility_id, move_id) REFERENCES booking_move (facility_id, id),
    FOREIGN KEY (facility_id, origin_endpoint_id) REFERENCES booking_endpoint (facility_id, id),
    FOREIGN KEY (facility_id, destination_endpoint_id) REFERENCES booking_endpoint (facility_id, id),
    FOREIGN KEY (facility_id, final_arrangement_endpoint_id) REFERENCES booking_endpoint (facility_id, id),
    FOREIGN KEY (facility_id, verified_by_staff_id) REFERENCES staff (facility_id, id),
    FOREIGN KEY (facility_id, supervisor_staff_id) REFERENCES staff (facility_id, id),
    FOREIGN KEY (facility_id, patient_follow_up_task_id) REFERENCES work_task (facility_id, id),
    FOREIGN KEY (facility_id, displacement_follow_up_task_id) REFERENCES work_task (facility_id, id),
    CHECK (outcome IN ('unknown', 'conflict') OR
        (origin_endpoint_id IS NOT NULL AND destination_endpoint_id IS NOT NULL AND finality_ref IS NOT NULL)),
    CHECK (outcome <> 'superseded' OR
        (final_arrangement_endpoint_id IS NOT NULL AND supervisor_staff_id IS NOT NULL
            AND patient_follow_up_task_id IS NOT NULL AND confirmation_suppressed))
);

ALTER TABLE booking_move ADD FOREIGN KEY (facility_id, reconciliation_id, id, state)
    REFERENCES move_reconciliation (facility_id, id, move_id, outcome);

CREATE FUNCTION eligible_decision(facility_key uuid, decision_key uuid, decision_gate text) RETURNS boolean
LANGUAGE plpgsql SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    evaluation eligibility_decision%ROWTYPE;
BEGIN
    -- Serialize pinning with additions to the evidence manifest.
    SELECT * INTO evaluation FROM eligibility_decision d
    WHERE (d.facility_id, d.id) = (facility_key, decision_key) FOR UPDATE;
    RETURN FOUND AND evaluation.eligible AND evaluation.gate = decision_gate
        AND EXISTS (
            SELECT FROM reserve_permission p
            WHERE (p.facility_id, p.id) = (evaluation.facility_id, evaluation.permission_id)
              AND p.decision = 'opted_in'
              AND NOT EXISTS (
                  SELECT FROM reserve_permission newer
                  WHERE (newer.facility_id, newer.case_id) = (p.facility_id, p.case_id)
                    AND newer.version > p.version
              )
        ) AND EXISTS (
            SELECT FROM eligibility_evidence e
            WHERE (e.facility_id, e.decision_id) = (facility_key, decision_key)
        );
END;
$$;

CREATE FUNCTION check_eligibility_evidence() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, casebaton, pg_temp AS $$
BEGIN
    PERFORM FROM eligibility_decision d
    WHERE (d.facility_id, d.id) = (NEW.facility_id, NEW.decision_id) FOR UPDATE;
    IF EXISTS (
        SELECT FROM offer o WHERE (o.facility_id, o.eligibility_id) = (NEW.facility_id, NEW.decision_id)
    ) OR EXISTS (
        SELECT FROM booking_move m
        WHERE (m.facility_id, m.submission_eligibility_id) = (NEW.facility_id, NEW.decision_id)
    ) THEN
        RAISE EXCEPTION 'pinned eligibility evidence is immutable' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER eligibility_evidence_before_pin BEFORE INSERT ON eligibility_evidence
FOR EACH ROW EXECUTE FUNCTION check_eligibility_evidence();

CREATE FUNCTION check_offer() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    capacity opening%ROWTYPE;
    origin booking_endpoint%ROWTYPE;
    destination booking_endpoint%ROWTYPE;
    response offer_response%ROWTYPE;
BEGIN
    IF TG_OP = 'INSERT' THEN
        PERFORM require_site_action(NEW.facility_id, 'offer');
        SELECT * INTO capacity FROM opening
        WHERE (facility_id, id) = (NEW.facility_id, NEW.opening_id) FOR SHARE;
        SELECT * INTO origin FROM booking_endpoint
        WHERE (facility_id, id) = (NEW.facility_id, NEW.origin_endpoint_id);
        SELECT * INTO destination FROM booking_endpoint
        WHERE (facility_id, id) = (NEW.facility_id, NEW.destination_endpoint_id);
        IF NEW.state <> 'open' OR NEW.version <> 1 OR NEW.expires_at <= clock_timestamp()
           OR capacity.state IS DISTINCT FROM 'staffed' OR NEW.expires_at > capacity.usable_until
           OR origin.case_id IS DISTINCT FROM NEW.case_id
           OR origin.disposition NOT IN ('booked', 'waiting')
           OR origin.slot && destination.slot
           OR EXISTS (SELECT FROM offer_pause p WHERE p.facility_id = NEW.facility_id AND p.released_at IS NULL
               AND (p.case_id = NEW.case_id OR p.session_id IN (origin.session_id,destination.session_id)))
           OR NOT eligible_decision(NEW.facility_id, NEW.eligibility_id, 'offer')
        THEN
            RAISE EXCEPTION 'offer needs current capacity, permission, eligibility and a matching disjoint origin'
                USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END IF;

    IF OLD.state <> 'open' OR NEW.state = 'open' OR NEW.version <> OLD.version + 1
       OR (NEW.facility_id, NEW.id, NEW.case_id, NEW.person_id, NEW.opening_id, NEW.eligibility_id,
           NEW.origin_endpoint_id, NEW.destination_endpoint_id, NEW.clerk_staff_id, NEW.opened_at, NEW.expires_at)
          IS DISTINCT FROM
          (OLD.facility_id, OLD.id, OLD.case_id, OLD.person_id, OLD.opening_id, OLD.eligibility_id,
           OLD.origin_endpoint_id, OLD.destination_endpoint_id, OLD.clerk_staff_id, OLD.opened_at, OLD.expires_at)
    THEN
        RAISE EXCEPTION 'invalid offer transition or version' USING ERRCODE = '23514';
    END IF;
    IF NEW.state IN ('accepted', 'declined') THEN
        SELECT * INTO response FROM offer_response
        WHERE (facility_id, id, offer_id, decision) = (NEW.facility_id, NEW.response_id, NEW.id, NEW.state);
        IF NOT FOUND OR response.responded_at < OLD.opened_at
           OR response.responded_at >= OLD.expires_at OR clock_timestamp() >= OLD.expires_at
        THEN
            RAISE EXCEPTION 'offer response must be timely and match the offer' USING ERRCODE = '23514';
        END IF;
        IF NEW.state = 'accepted' THEN
            SELECT * INTO capacity FROM opening
            WHERE (facility_id, id) = (NEW.facility_id, NEW.opening_id) FOR SHARE;
            IF capacity.state <> 'staffed' OR NOT eligible_decision(NEW.facility_id, NEW.eligibility_id, 'offer') THEN
                RAISE EXCEPTION 'acceptance needs current capacity and opt-in' USING ERRCODE = '23514';
            END IF;
        END IF;
    ELSIF NEW.state = 'expired' AND clock_timestamp() < OLD.expires_at THEN
        RAISE EXCEPTION 'offer is still within its response window' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER offer_transition BEFORE INSERT OR UPDATE ON offer
FOR EACH ROW EXECUTE FUNCTION check_offer();

CREATE FUNCTION check_claim() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    parent offer%ROWTYPE;
    endpoint booking_endpoint%ROWTYPE;
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'claim history cannot be deleted' USING ERRCODE = '23514';
    END IF;
    SELECT * INTO parent FROM offer
    WHERE (facility_id, id) = (NEW.facility_id, NEW.offer_id) FOR UPDATE;
    IF TG_OP = 'INSERT' THEN
        IF parent.state IS DISTINCT FROM 'open' OR NEW.released_at IS NOT NULL THEN
            RAISE EXCEPTION 'an enforcing claim requires an open offer' USING ERRCODE = '23514';
        END IF;
        IF TG_TABLE_NAME = 'offer_resource_claim' THEN
            SELECT * INTO endpoint FROM booking_endpoint
            WHERE (facility_id, id) = (NEW.facility_id, NEW.endpoint_id);
            IF NEW.endpoint_id NOT IN (parent.origin_endpoint_id, parent.destination_endpoint_id)
               OR NEW.slot IS DISTINCT FROM endpoint.slot
               OR (NEW.resource_kind = 'room' AND NEW.resource_id IS DISTINCT FROM endpoint.room_id)
               OR (NEW.resource_kind = 'surgeon' AND NOT EXISTS (
                   SELECT FROM theatre_session s
                   WHERE (s.facility_id, s.id, s.surgeon_id) =
                       (endpoint.facility_id, endpoint.session_id, NEW.resource_id)
               ))
            THEN
                RAISE EXCEPTION 'resource claim does not match an offer endpoint' USING ERRCODE = '23514';
            END IF;
        END IF;
    ELSIF OLD.released_at IS NOT NULL OR NEW.released_at IS NULL
       OR (to_jsonb(NEW) - 'released_at') <> (to_jsonb(OLD) - 'released_at')
       OR NOT (
            parent.state IN ('withdrawn', 'declined', 'expired') OR EXISTS (
                SELECT FROM booking_move m
                WHERE (m.facility_id, m.offer_id) = (NEW.facility_id, NEW.offer_id)
                  AND m.state IN ('withdrawn', 'confirmed', 'not_applied', 'superseded')
            )
        )
    THEN
        RAISE EXCEPTION 'claims stay enforcing until the offer or move reaches an eligible terminal state'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER enforce_person_claim BEFORE INSERT OR UPDATE OR DELETE ON offer_person_claim
FOR EACH ROW EXECUTE FUNCTION check_claim();
CREATE TRIGGER enforce_resource_claim BEFORE INSERT OR UPDATE OR DELETE ON offer_resource_claim
FOR EACH ROW EXECUTE FUNCTION check_claim();

CREATE FUNCTION acquire_offer_claims() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, casebaton, pg_temp AS $$
BEGIN
    INSERT INTO offer_person_claim (facility_id, offer_id, person_id)
    VALUES (NEW.facility_id, NEW.id, NEW.person_id);
    INSERT INTO offer_resource_claim (facility_id, offer_id, endpoint_id, resource_kind, resource_id, slot)
    SELECT NEW.facility_id, NEW.id, e.id, resource.kind, resource.id, e.slot
    FROM booking_endpoint e
    JOIN theatre_session s ON (s.facility_id, s.id) = (e.facility_id, e.session_id)
    CROSS JOIN LATERAL (VALUES ('room', e.room_id), ('surgeon', s.surgeon_id)) resource(kind, id)
    WHERE e.facility_id = NEW.facility_id AND e.id IN (NEW.origin_endpoint_id, NEW.destination_endpoint_id)
      AND resource.id IS NOT NULL
    ORDER BY resource.kind, resource.id, e.slot, e.id;
    RETURN NEW;
END;
$$;

CREATE TRIGGER offer_claim_acquisition AFTER INSERT ON offer
FOR EACH ROW EXECUTE FUNCTION acquire_offer_claims();

CREATE FUNCTION release_offer_claims() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    parent_id uuid := NEW.id;
    release_time timestamptz := clock_timestamp();
BEGIN
    IF TG_TABLE_NAME = 'booking_move' THEN
        parent_id := NEW.offer_id;
        IF NEW.state = 'confirmed' THEN
            UPDATE opening n SET state = 'filled', version = n.version + 1,
                filled_by_move_id = NEW.id, filled_at = release_time
            FROM offer o
            WHERE (o.facility_id, o.id) = (NEW.facility_id, parent_id)
              AND (n.facility_id, n.id) = (o.facility_id, o.opening_id) AND n.state = 'staffed';
        ELSIF NEW.state = 'superseded' THEN
            UPDATE opening n SET state = 'withdrawn', version = n.version + 1,
                withdrawn_by_staff_id = r.supervisor_staff_id, withdrawn_at = release_time,
                withdrawal_reason = 'superseded_destination_unavailable'
            FROM offer o, move_reconciliation r, booking_endpoint e
            WHERE (o.facility_id, o.id) = (NEW.facility_id, parent_id)
              AND (r.facility_id, r.id) = (NEW.facility_id, NEW.reconciliation_id)
              AND (e.facility_id, e.id) = (r.facility_id, r.destination_endpoint_id)
              AND (n.facility_id, n.id) = (o.facility_id, o.opening_id)
              AND n.state = 'staffed' AND e.disposition <> 'vacant';
        END IF;
    END IF;
    UPDATE offer_person_claim SET released_at = release_time
    WHERE facility_id = NEW.facility_id AND offer_id = parent_id AND offer_person_claim.released_at IS NULL;
    UPDATE offer_resource_claim SET released_at = release_time
    WHERE facility_id = NEW.facility_id AND offer_id = parent_id AND offer_resource_claim.released_at IS NULL;
    RETURN NEW;
END;
$$;

CREATE TRIGGER offer_claim_release AFTER UPDATE ON offer
FOR EACH ROW WHEN (NEW.state IN ('withdrawn', 'declined', 'expired'))
EXECUTE FUNCTION release_offer_claims();
CREATE TRIGGER booking_move_claim_release AFTER UPDATE ON booking_move
FOR EACH ROW WHEN (NEW.state IN ('withdrawn', 'confirmed', 'not_applied', 'superseded'))
EXECUTE FUNCTION release_offer_claims();

CREATE FUNCTION check_offer_accepted_move() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, casebaton, pg_temp AS $$
BEGIN
    IF NOT EXISTS (
        SELECT FROM booking_move
        WHERE (facility_id, offer_id) = (NEW.facility_id, NEW.id)
    ) THEN
        RAISE EXCEPTION 'an accepted offer requires a prepared move in the same transaction'
            USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER offer_acceptance_creates_move AFTER UPDATE ON offer
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.state = 'accepted')
EXECUTE FUNCTION check_offer_accepted_move();

CREATE FUNCTION check_move_readback(m booking_move) RETURNS boolean
LANGUAGE plpgsql SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    readback move_reconciliation%ROWTYPE;
    prior_origin booking_endpoint%ROWTYPE;
    prior_destination booking_endpoint%ROWTYPE;
    read_origin booking_endpoint%ROWTYPE;
    read_destination booking_endpoint%ROWTYPE;
    final_arrangement booking_endpoint%ROWTYPE;
    displaced_case uuid;
BEGIN
    SELECT * INTO readback FROM move_reconciliation
    WHERE (facility_id, id, move_id, outcome) = (m.facility_id, m.reconciliation_id, m.id, m.state);
    IF NOT FOUND THEN
        RETURN false;
    END IF;

    SELECT * INTO prior_origin FROM booking_endpoint
    WHERE (facility_id, id) = (m.facility_id, m.expected_origin_endpoint_id);
    SELECT * INTO prior_destination FROM booking_endpoint
    WHERE (facility_id, id) = (m.facility_id, m.expected_destination_endpoint_id);
    SELECT * INTO read_origin FROM booking_endpoint
    WHERE (facility_id, id) = (m.facility_id, readback.origin_endpoint_id);
    SELECT * INTO read_destination FROM booking_endpoint
    WHERE (facility_id, id) = (m.facility_id, readback.destination_endpoint_id);

    IF NOT same_endpoint_scope(prior_origin, read_origin)
       OR NOT same_endpoint_scope(prior_destination, read_destination)
       OR read_origin.observed_at < m.submitted_at OR read_destination.observed_at < m.submitted_at
       OR readback.verified_at < greatest(read_origin.observed_at, read_destination.observed_at)
       OR NOT current_booking_endpoint(read_destination)
       OR (read_origin.booking_id IS DISTINCT FROM read_destination.booking_id
           AND NOT current_booking_endpoint(read_origin))
    THEN
        RETURN false;
    END IF;

    CASE m.state
        WHEN 'confirmed' THEN
            RETURN read_destination.disposition = 'booked' AND read_destination.case_id = m.case_id
                AND read_origin.case_id = m.case_id AND (
                    (prior_origin.disposition = 'waiting' AND read_origin.disposition = 'placed'
                        AND read_origin.no_duplicate_booking IS TRUE)
                    OR (prior_origin.disposition = 'booked' AND read_origin.disposition = 'released'
                        AND read_origin.booking_id = prior_origin.booking_id)
                );
        WHEN 'not_applied' THEN
            RETURN read_destination.disposition = prior_destination.disposition
                AND (read_origin.disposition, read_origin.case_id, read_origin.booking_id)
                    IS NOT DISTINCT FROM (prior_origin.disposition, prior_origin.case_id, prior_origin.booking_id);
        WHEN 'superseded' THEN
            SELECT * INTO final_arrangement FROM booking_endpoint
            WHERE (facility_id, id) = (m.facility_id, readback.final_arrangement_endpoint_id);
            SELECT r.displaced_case_id INTO displaced_case FROM offer o
            JOIN opening n ON (n.facility_id, n.id) = (o.facility_id, o.opening_id)
            JOIN capacity_release r ON (r.facility_id, r.id) = (n.facility_id, n.release_id)
            WHERE (o.facility_id, o.id) = (m.facility_id, m.offer_id);
            RETURN final_arrangement.case_id = m.case_id
                AND final_arrangement.disposition IN ('booked', 'waiting')
                AND current_booking_endpoint(final_arrangement)
                AND final_arrangement.observed_at BETWEEN m.submitted_at AND readback.verified_at
                AND EXISTS (
                    SELECT FROM work_task t WHERE (t.facility_id, t.id, t.case_id)
                    = (m.facility_id, readback.patient_follow_up_task_id, m.case_id)
                ) AND (displaced_case IS NULL OR EXISTS (
                    SELECT FROM work_task t WHERE (t.facility_id, t.id, t.case_id)
                    = (m.facility_id, readback.displacement_follow_up_task_id, displaced_case)
                ));
        ELSE
            RETURN false;
    END CASE;
END;
$$;

CREATE FUNCTION check_booking_move() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    parent offer%ROWTYPE;
    capacity opening%ROWTYPE;
    old_origin booking_endpoint%ROWTYPE;
    old_destination booking_endpoint%ROWTYPE;
    new_origin booking_endpoint%ROWTYPE;
    new_destination booking_endpoint%ROWTYPE;
BEGIN
    IF TG_OP = 'INSERT' THEN
        SELECT * INTO parent FROM offer WHERE (facility_id, id) = (NEW.facility_id, NEW.offer_id) FOR UPDATE;
        IF parent.state IS DISTINCT FROM 'accepted' OR NEW.state <> 'prepared' OR NEW.version <> 1 THEN
            RAISE EXCEPTION 'move must start prepared for an accepted offer' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.version <> OLD.version + 1 OR
       (NEW.facility_id, NEW.id, NEW.offer_id, NEW.case_id, NEW.operation_key, NEW.created_at)
            IS DISTINCT FROM (OLD.facility_id, OLD.id, OLD.offer_id, OLD.case_id, OLD.operation_key, OLD.created_at)
       OR NOT (CASE OLD.state
            WHEN 'prepared' THEN NEW.state IN ('prepared', 'submitted', 'withdrawn')
            WHEN 'submitted' THEN NEW.state IN ('submitted', 'unknown', 'conflict', 'confirmed', 'not_applied')
            WHEN 'unknown' THEN NEW.state IN ('unknown', 'conflict', 'confirmed', 'not_applied', 'superseded')
            WHEN 'conflict' THEN NEW.state IN ('unknown', 'conflict', 'confirmed', 'not_applied', 'superseded')
            ELSE false
       END)
    THEN
        RAISE EXCEPTION 'invalid move transition or version' USING ERRCODE = '23514';
    END IF;

    IF OLD.state = 'prepared' AND NEW.state = 'submitted' THEN
        PERFORM require_site_action(NEW.facility_id, 'booking', NEW.execution_mode);
        SELECT * INTO parent FROM offer WHERE (facility_id, id) = (NEW.facility_id, NEW.offer_id);
        SELECT * INTO capacity FROM opening WHERE (facility_id, id) = (NEW.facility_id, parent.opening_id) FOR SHARE;
        SELECT * INTO old_origin FROM booking_endpoint
        WHERE (facility_id, id) = (NEW.facility_id, parent.origin_endpoint_id);
        SELECT * INTO old_destination FROM booking_endpoint
        WHERE (facility_id, id) = (NEW.facility_id, parent.destination_endpoint_id);
        SELECT * INTO new_origin FROM booking_endpoint
        WHERE (facility_id, id) = (NEW.facility_id, NEW.expected_origin_endpoint_id);
        SELECT * INTO new_destination FROM booking_endpoint
        WHERE (facility_id, id) = (NEW.facility_id, NEW.expected_destination_endpoint_id);
        IF capacity.state <> 'staffed' OR clock_timestamp() >= capacity.usable_until
           OR NOT same_endpoint_scope(old_origin, new_origin)
           OR NOT same_endpoint_scope(old_destination, new_destination)
           OR (new_origin.disposition, new_origin.case_id, new_origin.booking_id)
              IS DISTINCT FROM (old_origin.disposition, old_origin.case_id, old_origin.booking_id)
           OR new_destination.disposition <> 'vacant'
           OR new_origin.observed_at < NEW.created_at OR new_destination.observed_at < NEW.created_at
           OR (NEW.execution_mode = 'adapter' AND
               (new_origin.native_revision IS NULL OR new_destination.native_revision IS NULL))
           OR NOT eligible_decision(NEW.facility_id, NEW.submission_eligibility_id, 'submit')
           OR NOT EXISTS (
               SELECT FROM eligibility_decision d
               WHERE (d.facility_id, d.id, d.opening_id) =
                   (NEW.facility_id, NEW.submission_eligibility_id, parent.opening_id)
                 AND d.evaluated_at >= NEW.created_at
           )
        THEN
            RAISE EXCEPTION 'submission requires fresh matching endpoints, usable capacity and re-evaluation'
                USING ERRCODE = '23514';
        END IF;
        NEW.submitted_at := clock_timestamp();
    ELSIF (NEW.submitted_at, NEW.executor_staff_id, NEW.execution_mode, NEW.submission_eligibility_id,
           NEW.expected_origin_endpoint_id, NEW.expected_destination_endpoint_id)
        IS DISTINCT FROM
          (OLD.submitted_at, OLD.executor_staff_id, OLD.execution_mode, OLD.submission_eligibility_id,
           OLD.expected_origin_endpoint_id, OLD.expected_destination_endpoint_id)
    THEN
        RAISE EXCEPTION 'submitted intent is immutable' USING ERRCODE = '23514';
    END IF;

    IF NEW.state IN ('confirmed', 'not_applied', 'superseded') AND NOT check_move_readback(NEW) THEN
        RAISE EXCEPTION 'terminal reconciliation requires current authoritative proof of both endpoints'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER booking_move_transition BEFORE INSERT OR UPDATE ON booking_move
FOR EACH ROW EXECUTE FUNCTION check_booking_move();

CREATE FUNCTION check_submitted_attempt() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, casebaton, pg_temp AS $$
BEGIN
    IF NOT EXISTS (SELECT FROM move_attempt WHERE (facility_id, move_id) = (NEW.facility_id, NEW.id)) THEN
        RAISE EXCEPTION 'submission requires an attempt recorded in the same transaction' USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER booking_move_submission_attempt AFTER UPDATE ON booking_move
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.state = 'prepared' AND NEW.state = 'submitted')
EXECUTE FUNCTION check_submitted_attempt();

CREATE TABLE contact_hold (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    case_id uuid NOT NULL,
    move_id uuid,
    hold_kind text NOT NULL CHECK (hold_kind IN ('withdrawal', 'clinical', 'identity', 'channel', 'source_change')),
    recorded_by_staff_id uuid NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    evidence_ref text NOT NULL CHECK (btrim(evidence_ref) <> ''),
    follow_up_task_id uuid NOT NULL,
    PRIMARY KEY (facility_id, id),
    FOREIGN KEY (facility_id, case_id) REFERENCES operative_case (facility_id, id),
    FOREIGN KEY (facility_id, move_id, case_id) REFERENCES booking_move (facility_id, id, case_id),
    FOREIGN KEY (facility_id, recorded_by_staff_id) REFERENCES staff (facility_id, id),
    FOREIGN KEY (facility_id, follow_up_task_id, case_id) REFERENCES work_task (facility_id, id, case_id)
);

CREATE INDEX contact_hold_by_case ON contact_hold (facility_id, case_id, recorded_at DESC);

CREATE TABLE contact_hold_release (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    hold_id uuid NOT NULL,
    authorised_by_staff_id uuid NOT NULL,
    released_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    evidence_ref text NOT NULL CHECK (btrim(evidence_ref) <> ''),
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, hold_id),
    FOREIGN KEY (facility_id, hold_id) REFERENCES contact_hold (facility_id, id),
    FOREIGN KEY (facility_id, authorised_by_staff_id) REFERENCES staff (facility_id, id)
);

-- Application commands lock the operative case before adding a hold or granting
-- an instruction, and coordinate cancellation of any external work already issued.
CREATE FUNCTION has_contact_hold(facility uuid, case_key uuid) RETURNS boolean
LANGUAGE sql SET search_path = pg_catalog, casebaton, pg_temp AS $$
    SELECT EXISTS (
        SELECT FROM contact_hold h
        WHERE (h.facility_id, h.case_id) = (facility, case_key)
          AND NOT EXISTS (
              SELECT FROM contact_hold_release r
              WHERE (r.facility_id, r.hold_id) = (h.facility_id, h.id)
          )
    );
$$;

CREATE FUNCTION check_move_handoff() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    m booking_move%ROWTYPE;
    capacity opening%ROWTYPE;
BEGIN
    SELECT b.* INTO m FROM booking_move b
    JOIN move_attempt a ON (a.facility_id, a.move_id) = (b.facility_id, b.id)
    WHERE (a.facility_id, a.id) = (NEW.facility_id, NEW.attempt_id) FOR SHARE OF b;
    PERFORM require_site_action(NEW.facility_id, 'booking', m.execution_mode);
    SELECT n.* INTO capacity FROM opening n
    JOIN offer o ON (o.facility_id, o.opening_id) = (n.facility_id, n.id)
    WHERE (o.facility_id, o.id) = (m.facility_id, m.offer_id) FOR SHARE OF n;
    IF m.state IS DISTINCT FROM 'submitted' OR capacity.state <> 'staffed'
       OR NEW.usable_until > capacity.usable_until OR clock_timestamp() >= NEW.usable_until
       OR has_contact_hold(m.facility_id, m.case_id)
       OR NOT eligible_decision(m.facility_id, m.submission_eligibility_id, 'submit')
    THEN
        RAISE EXCEPTION 'handoff requires an outstanding submission within its permitted window'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER move_handoff_authority BEFORE INSERT ON move_handoff
FOR EACH ROW EXECUTE FUNCTION check_move_handoff();

CREATE TABLE contact_attempt (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    case_id uuid NOT NULL,
    offer_id uuid,
    move_id uuid,
    booking_id uuid,
    booking_observation_id uuid,
    purpose text NOT NULL CHECK (purpose IN ('provisional_offer', 'official_confirmation', 'callback', 'correction')),
    owner_staff_id uuid NOT NULL,
    channel text NOT NULL CHECK (channel IN ('phone', 'in_person', 'approved_message')),
    verified_channel_ref text NOT NULL CHECK (btrim(verified_channel_ref) <> ''),
    recipient_authority_ref text NOT NULL CHECK (btrim(recipient_authority_ref) <> ''),
    effect_key uuid NOT NULL,
    effect_kind text GENERATED ALWAYS AS ('contact') STORED,
    recovery_generation bigint NOT NULL,
    authorised_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, effect_key),
    UNIQUE (facility_id, id, case_id),
    FOREIGN KEY (facility_id, case_id) REFERENCES operative_case (facility_id, id),
    FOREIGN KEY (facility_id, offer_id, case_id) REFERENCES offer (facility_id, id, case_id),
    FOREIGN KEY (facility_id, move_id, case_id) REFERENCES booking_move (facility_id, id, case_id),
    FOREIGN KEY (facility_id, booking_id, case_id) REFERENCES booking (facility_id, id, case_id),
    FOREIGN KEY (facility_id, booking_observation_id, booking_id)
        REFERENCES booking_observation (facility_id, id, booking_id),
    FOREIGN KEY (facility_id, owner_staff_id) REFERENCES staff (facility_id, id),
    FOREIGN KEY (facility_id, effect_key, effect_kind, recovery_generation, owner_staff_id)
        REFERENCES effect_marker_reference (facility_id, effect_key, effect_kind, recovery_generation, executor_staff_id),
    CHECK (purpose <> 'provisional_offer' OR offer_id IS NOT NULL),
    CHECK (purpose <> 'official_confirmation' OR
        (move_id IS NOT NULL AND booking_id IS NOT NULL AND booking_observation_id IS NOT NULL)),
    CHECK ((booking_id IS NULL) = (booking_observation_id IS NULL))
);

CREATE FUNCTION check_contact_attempt() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    o offer%ROWTYPE;
    m booking_move%ROWTYPE;
    capacity opening%ROWTYPE;
BEGIN
    PERFORM require_site_action(NEW.facility_id, 'contact');
    IF NEW.purpose IN ('provisional_offer', 'official_confirmation')
       AND has_contact_hold(NEW.facility_id, NEW.case_id)
    THEN
        RAISE EXCEPTION 'patient contact is held' USING ERRCODE = '23514';
    END IF;
    IF NEW.purpose = 'provisional_offer' THEN
        SELECT * INTO o FROM offer WHERE (facility_id, id) = (NEW.facility_id, NEW.offer_id) FOR SHARE;
        SELECT * INTO capacity FROM opening WHERE (facility_id, id) = (o.facility_id, o.opening_id) FOR SHARE;
        IF o.state IS DISTINCT FROM 'open' OR capacity.state IS DISTINCT FROM 'staffed'
           OR clock_timestamp() >= o.expires_at
           OR NOT eligible_decision(o.facility_id, o.eligibility_id, 'offer')
        THEN
            RAISE EXCEPTION 'provisional outreach requires an open offer and opt-in' USING ERRCODE = '23514';
        END IF;
    ELSIF NEW.purpose = 'official_confirmation' THEN
        SELECT * INTO m FROM booking_move WHERE (facility_id, id) = (NEW.facility_id, NEW.move_id) FOR SHARE;
        IF m.state IS DISTINCT FROM 'confirmed'
           OR NOT eligible_decision(m.facility_id, m.submission_eligibility_id, 'submit')
           OR NOT EXISTS (
               SELECT FROM move_reconciliation r
               JOIN booking_endpoint e ON (e.facility_id, e.id) = (r.facility_id, r.destination_endpoint_id)
               WHERE (r.facility_id, r.id, e.booking_id, e.booking_observation_id) =
                   (m.facility_id, m.reconciliation_id, NEW.booking_id, NEW.booking_observation_id)
                 AND NOT r.confirmation_suppressed AND current_booking_endpoint(e)
           )
        THEN
            RAISE EXCEPTION 'official confirmation requires a verified booking and current permissions'
                USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER contact_attempt_authority BEFORE INSERT ON contact_attempt
FOR EACH ROW EXECUTE FUNCTION check_contact_attempt();

CREATE TABLE contact_outcome (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    attempt_id uuid NOT NULL,
    case_id uuid NOT NULL,
    outcome text NOT NULL CHECK (outcome IN ('delivered', 'not_reached', 'wrong_recipient', 'ambiguous', 'cancelled')),
    recorded_by_staff_id uuid NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    result_ref text NOT NULL CHECK (btrim(result_ref) <> ''),
    next_review_at timestamptz,
    follow_up_task_id uuid,
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, attempt_id, result_ref),
    FOREIGN KEY (facility_id, attempt_id, case_id) REFERENCES contact_attempt (facility_id, id, case_id),
    FOREIGN KEY (facility_id, recorded_by_staff_id) REFERENCES staff (facility_id, id),
    FOREIGN KEY (facility_id, follow_up_task_id, case_id) REFERENCES work_task (facility_id, id, case_id),
    CHECK (outcome NOT IN ('not_reached', 'wrong_recipient', 'ambiguous') OR
        (next_review_at IS NOT NULL AND next_review_at >= recorded_at AND follow_up_task_id IS NOT NULL))
);

CREATE INDEX contact_history ON contact_attempt (facility_id, case_id, authorised_at DESC);
CREATE INDEX contact_follow_up_due ON contact_outcome (facility_id, next_review_at) WHERE next_review_at IS NOT NULL;

CREATE TABLE operative_register_entry (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    case_id uuid NOT NULL,
    epoch_id uuid NOT NULL,
    register_namespace text NOT NULL CHECK (btrim(register_namespace) <> ''),
    operation_ref text NOT NULL CHECK (btrim(operation_ref) <> ''),
    linked_by_staff_id uuid NOT NULL,
    linked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, epoch_id, register_namespace, operation_ref),
    FOREIGN KEY (facility_id, epoch_id) REFERENCES source_epoch (facility_id, id),
    FOREIGN KEY (facility_id, case_id) REFERENCES operative_case (facility_id, id),
    FOREIGN KEY (facility_id, linked_by_staff_id) REFERENCES staff (facility_id, id)
);

CREATE TABLE operative_register_revision (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    register_entry_id uuid NOT NULL,
    case_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision > 0),
    previous_id uuid,
    previous_revision integer GENERATED ALWAYS AS (revision - 1) STORED,
    source_observation_id uuid NOT NULL,
    session_id uuid NOT NULL,
    booking_id uuid,
    move_id uuid,
    procedure_code nonblank NOT NULL,
    side nonblank NOT NULL,
    case_correction_ref nonblank,
    disposition text NOT NULL CHECK (disposition IN ('completed', 'cancelled', 'deferred', 'voided')),
    happened_at timestamptz NOT NULL,
    verified_by_staff_id uuid NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, register_entry_id, revision),
    UNIQUE (facility_id, register_entry_id, source_observation_id),
    UNIQUE (facility_id, id, register_entry_id, revision),
    UNIQUE (facility_id, id, session_id),
    FOREIGN KEY (facility_id, register_entry_id) REFERENCES operative_register_entry (facility_id, id),
    FOREIGN KEY (facility_id, case_id) REFERENCES operative_case (facility_id, id),
    FOREIGN KEY (facility_id, previous_id, register_entry_id, previous_revision)
        REFERENCES operative_register_revision (facility_id, id, register_entry_id, revision),
    FOREIGN KEY (facility_id, source_observation_id) REFERENCES source_observation (facility_id, id),
    FOREIGN KEY (facility_id, session_id) REFERENCES theatre_session (facility_id, id),
    FOREIGN KEY (facility_id, booking_id, case_id) REFERENCES booking (facility_id, id, case_id),
    FOREIGN KEY (facility_id, move_id, case_id) REFERENCES booking_move (facility_id, id, case_id),
    FOREIGN KEY (facility_id, verified_by_staff_id) REFERENCES staff (facility_id, id),
    CHECK ((revision = 1) = (previous_id IS NULL))
);

-- A reviewed correction can change the case link without creating a second operation.
CREATE FUNCTION check_register_revision() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    initial_case uuid;
    prior_case uuid;
BEGIN
    SELECT e.case_id INTO initial_case FROM operative_register_entry e
    JOIN source_observation s ON (s.facility_id, s.epoch_id) = (e.facility_id, e.epoch_id)
    WHERE (e.facility_id, e.id, s.id) = (NEW.facility_id, NEW.register_entry_id, NEW.source_observation_id);
    IF NOT FOUND THEN
        RAISE EXCEPTION 'register evidence must come from the same source epoch' USING ERRCODE = '23503';
    END IF;
    IF NEW.revision = 1 THEN
        IF NEW.case_id <> initial_case OR NEW.case_correction_ref IS NOT NULL THEN
            RAISE EXCEPTION 'first register revision must match its reviewed case link' USING ERRCODE = '23514';
        END IF;
    ELSE
        SELECT case_id INTO prior_case FROM operative_register_revision
        WHERE (facility_id, register_entry_id, id, revision) =
            (NEW.facility_id, NEW.register_entry_id, NEW.previous_id, NEW.revision - 1);
        IF NOT FOUND THEN
            RAISE EXCEPTION 'previous register revision is missing' USING ERRCODE = '23503';
        END IF;
        IF (NEW.case_id <> prior_case) <> (NEW.case_correction_ref IS NOT NULL) THEN
            RAISE EXCEPTION 'changing a register case link requires a review reference' USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER register_revision_scope BEFORE INSERT ON operative_register_revision
FOR EACH ROW EXECUTE FUNCTION check_register_revision();
CREATE INDEX operative_register_by_session ON operative_register_revision (facility_id, session_id, happened_at);
CREATE INDEX operative_register_by_case ON operative_register_revision (facility_id, case_id);

CREATE TABLE case_displacement (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    release_id uuid NOT NULL,
    case_id uuid NOT NULL,
    source_observation_id uuid NOT NULL,
    disposition text NOT NULL CHECK (disposition IN ('awaiting_follow_up', 'rebooked', 'closed_by_owner')),
    replacement_booking_id uuid,
    follow_up_task_id uuid NOT NULL,
    recorded_by_staff_id uuid NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, release_id, source_observation_id),
    FOREIGN KEY (facility_id, release_id, case_id)
        REFERENCES capacity_release (facility_id, id, displaced_case_id),
    FOREIGN KEY (facility_id, source_observation_id) REFERENCES source_observation (facility_id, id),
    FOREIGN KEY (facility_id, replacement_booking_id, case_id) REFERENCES booking (facility_id, id, case_id),
    FOREIGN KEY (facility_id, follow_up_task_id, case_id) REFERENCES work_task (facility_id, id, case_id),
    FOREIGN KEY (facility_id, recorded_by_staff_id) REFERENCES staff (facility_id, id),
    CHECK ((disposition = 'rebooked') = (replacement_booking_id IS NOT NULL))
);

CREATE TABLE slot_disposition (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    move_id uuid NOT NULL,
    endpoint_kind text NOT NULL CHECK (endpoint_kind IN ('origin', 'destination')),
    endpoint_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision > 0),
    previous_id uuid,
    previous_revision integer GENERATED ALWAYS AS (revision - 1) STORED,
    source_observation_id uuid NOT NULL,
    disposition text NOT NULL CHECK (disposition IN ('unresolved', 'staffed_opening', 'completed', 'idle', 'closed', 'censored')),
    successor_opening_id uuid,
    register_revision_id uuid,
    recorded_by_staff_id uuid NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, move_id, endpoint_kind, revision),
    UNIQUE (facility_id, id, move_id, endpoint_kind, revision),
    FOREIGN KEY (facility_id, move_id) REFERENCES booking_move (facility_id, id),
    FOREIGN KEY (facility_id, endpoint_id) REFERENCES booking_endpoint (facility_id, id),
    FOREIGN KEY (facility_id, previous_id, move_id, endpoint_kind, previous_revision)
        REFERENCES slot_disposition (facility_id, id, move_id, endpoint_kind, revision),
    FOREIGN KEY (facility_id, source_observation_id) REFERENCES source_observation (facility_id, id),
    FOREIGN KEY (facility_id, successor_opening_id) REFERENCES opening (facility_id, id),
    FOREIGN KEY (facility_id, register_revision_id) REFERENCES operative_register_revision (facility_id, id),
    FOREIGN KEY (facility_id, recorded_by_staff_id) REFERENCES staff (facility_id, id),
    CHECK ((revision = 1) = (previous_id IS NULL)),
    CHECK ((disposition = 'staffed_opening') = (successor_opening_id IS NOT NULL)),
    CHECK ((disposition = 'completed') = (register_revision_id IS NOT NULL))
);

CREATE FUNCTION check_slot_disposition() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    anchored booking_endpoint%ROWTYPE;
    successor booking_endpoint%ROWTYPE;
    terminal_readback_at timestamptz;
BEGIN
    SELECT e.* INTO anchored FROM booking_endpoint e
    JOIN offer o ON o.facility_id = e.facility_id
      AND e.id = CASE NEW.endpoint_kind WHEN 'origin' THEN o.origin_endpoint_id ELSE o.destination_endpoint_id END
    JOIN booking_move m ON (m.facility_id, m.offer_id) = (o.facility_id, o.id)
    WHERE (m.facility_id, m.id, e.id) = (NEW.facility_id, NEW.move_id, NEW.endpoint_id);
    IF NOT FOUND OR anchored.slot IS NULL THEN
        RAISE EXCEPTION 'slot disposition requires a staffed endpoint of the move' USING ERRCODE = '23514';
    END IF;
    IF NEW.successor_opening_id IS NOT NULL THEN
        SELECT e.* INTO successor FROM booking_endpoint e
        JOIN opening n ON (n.facility_id, n.destination_endpoint_id) = (e.facility_id, e.id)
        WHERE (n.facility_id, n.id) = (NEW.facility_id, NEW.successor_opening_id);
        SELECT r.verified_at INTO terminal_readback_at FROM move_reconciliation r
        JOIN booking_move m ON (m.facility_id, m.reconciliation_id) = (r.facility_id, r.id)
        WHERE (m.facility_id, m.id) = (NEW.facility_id, NEW.move_id)
          AND m.state IN ('confirmed', 'not_applied', 'superseded');
        IF terminal_readback_at IS NULL OR NOT same_endpoint_scope(anchored, successor)
           OR successor.observed_at < terminal_readback_at
        THEN
            RAISE EXCEPTION 'successor slot needs a fresh capacity assessment after reconciliation'
                USING ERRCODE = '23514';
        END IF;
    END IF;
    IF NEW.register_revision_id IS NOT NULL AND NOT EXISTS (
        SELECT FROM operative_register_revision r
        WHERE (r.facility_id, r.id, r.session_id) = (NEW.facility_id, NEW.register_revision_id, anchored.session_id)
          AND r.disposition = 'completed'
          AND (
              anchored.slot @> r.happened_at
              OR EXISTS (
                  SELECT FROM booking_observation b
                  WHERE (b.facility_id, b.booking_id, b.session_id, b.slot) =
                      (r.facility_id, r.booking_id, anchored.session_id, anchored.slot)
              )
          )
    ) THEN
        RAISE EXCEPTION 'completed slot requires a completion in the same session' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER slot_disposition_scope BEFORE INSERT ON slot_disposition
FOR EACH ROW EXECUTE FUNCTION check_slot_disposition();

-- Freeze eligible sessions (including zero-completion sessions) and eligible
-- patients independently of outcomes. Report readers apply the recorded cutoff,
-- select the latest reviewed revision as of it and count distinct completed register entries.
CREATE TABLE reporting_cohort (
    facility_id uuid NOT NULL REFERENCES facility (id),
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    cohort_key text NOT NULL CHECK (btrim(cohort_key) <> ''),
    definition_ref text NOT NULL CHECK (btrim(definition_ref) <> ''),
    inclusion_window daterange NOT NULL CHECK (
        NOT isempty(inclusion_window) AND NOT lower_inf(inclusion_window) AND NOT upper_inf(inclusion_window)
    ),
    analysis_cutoff_at timestamptz NOT NULL,
    defined_by_staff_id uuid NOT NULL,
    defined_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, cohort_key),
    FOREIGN KEY (facility_id, defined_by_staff_id) REFERENCES staff (facility_id, id),
    CHECK (defined_at < analysis_cutoff_at)
);

CREATE TABLE reporting_cohort_session (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    cohort_id uuid NOT NULL,
    session_id uuid NOT NULL,
    staffed_slot tstzrange NOT NULL CHECK (finite_slot(staffed_slot)),
    eligibility text NOT NULL CHECK (eligibility IN ('included', 'excluded', 'missing_evidence')),
    reason_ref text NOT NULL CHECK (btrim(reason_ref) <> ''),
    captured_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, cohort_id, session_id),
    FOREIGN KEY (facility_id, cohort_id) REFERENCES reporting_cohort (facility_id, id),
    FOREIGN KEY (facility_id, session_id) REFERENCES theatre_session (facility_id, id)
);

CREATE TABLE reporting_cohort_case (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    cohort_id uuid NOT NULL,
    case_id uuid NOT NULL,
    entry_at timestamptz,
    eligibility text NOT NULL CHECK (eligibility IN ('included', 'excluded', 'missing_evidence')),
    reason_ref text NOT NULL CHECK (btrim(reason_ref) <> ''),
    captured_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, cohort_id, case_id),
    FOREIGN KEY (facility_id, cohort_id) REFERENCES reporting_cohort (facility_id, id),
    FOREIGN KEY (facility_id, case_id) REFERENCES operative_case (facility_id, id)
);

-- A late source correction produces a new report for the same frozen cohort.
CREATE TABLE report_run (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    cohort_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision > 0),
    previous_revision integer GENERATED ALWAYS AS (nullif(revision - 1, 0)) STORED,
    source_as_of timestamptz NOT NULL,
    method_ref nonblank NOT NULL,
    prepared_by uuid NOT NULL,
    prepared_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,cohort_id,revision),
    FOREIGN KEY (facility_id,cohort_id) REFERENCES reporting_cohort,
    FOREIGN KEY (facility_id,cohort_id,previous_revision) REFERENCES report_run (facility_id,cohort_id,revision),
    FOREIGN KEY (facility_id,prepared_by) REFERENCES staff,
    CHECK (source_as_of <= prepared_at)
);

CREATE TABLE report_measure (
    facility_id uuid NOT NULL,
    run_id uuid NOT NULL,
    metric_key nonblank NOT NULL,
    stratum_key nonblank NOT NULL DEFAULT 'all',
    unit nonblank NOT NULL,
    numerator numeric NOT NULL,
    denominator numeric NOT NULL CHECK (denominator >= 0),
    excluded_count integer NOT NULL CHECK (excluded_count >= 0),
    missing_count integer NOT NULL CHECK (missing_count >= 0),
    PRIMARY KEY (facility_id,run_id,metric_key,stratum_key),
    FOREIGN KEY (facility_id,run_id) REFERENCES report_run
);

CREATE TABLE finance_posting (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    case_id uuid NOT NULL,
    epoch_id uuid NOT NULL,
    ledger_namespace text NOT NULL CHECK (btrim(ledger_namespace) <> ''),
    posting_ref text NOT NULL CHECK (btrim(posting_ref) <> ''),
    source_observation_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN (
        'collection', 'consumables', 'lens', 'staffing', 'overtime', 'coordination', 'service', 'reversal'
    )),
    currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    amount_minor bigint NOT NULL CHECK (amount_minor <> 0),
    posted_on date NOT NULL,
    settled_on date,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    reverses_posting_id uuid,
    PRIMARY KEY (facility_id, id),
    UNIQUE (facility_id, epoch_id, ledger_namespace, posting_ref),
    UNIQUE (facility_id, id, case_id, currency, ledger_namespace),
    FOREIGN KEY (facility_id, case_id) REFERENCES operative_case (facility_id, id),
    FOREIGN KEY (facility_id, source_observation_id, epoch_id) REFERENCES source_observation (facility_id, id, epoch_id),
    FOREIGN KEY (facility_id, reverses_posting_id, case_id, currency, ledger_namespace)
        REFERENCES finance_posting (facility_id, id, case_id, currency, ledger_namespace),
    CHECK ((kind = 'reversal') = (reverses_posting_id IS NOT NULL)),
    CHECK ((kind = 'reversal') = (amount_minor < 0)),
    CHECK (settled_on IS NULL OR settled_on >= posted_on)
);

-- Independent partial refunds may arrive concurrently. Lock the balance through
-- the upsert without modifying the original posting or inventing a replacement.
CREATE TABLE finance_reversal_balance (
    facility_id uuid NOT NULL,
    posting_id uuid NOT NULL,
    remaining_minor bigint NOT NULL CHECK (remaining_minor >= 0),
    PRIMARY KEY (facility_id,posting_id),
    FOREIGN KEY (facility_id,posting_id) REFERENCES finance_posting (facility_id,id)
);
CREATE FUNCTION check_finance_reversal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    original finance_posting%ROWTYPE;
BEGIN
    SELECT * INTO original FROM finance_posting
    WHERE (facility_id, id, case_id, currency, ledger_namespace) =
        (NEW.facility_id, NEW.reverses_posting_id, NEW.case_id, NEW.currency, NEW.ledger_namespace);
    IF NOT FOUND THEN
        RAISE EXCEPTION 'reversal must reference a posting in the same episode, ledger and currency' USING ERRCODE = '23503';
    END IF;
    IF original.kind = 'reversal' OR NEW.posted_on < original.posted_on THEN
        RAISE EXCEPTION 'reversal must follow a positive original posting' USING ERRCODE = '23514';
    END IF;
    INSERT INTO finance_reversal_balance AS b (facility_id,posting_id,remaining_minor)
        VALUES (NEW.facility_id,original.id,original.amount_minor + NEW.amount_minor)
        ON CONFLICT (facility_id,posting_id) DO UPDATE SET remaining_minor = b.remaining_minor + NEW.amount_minor;
    RETURN NULL;
END;
$$;

CREATE TRIGGER finance_reversal_amount AFTER INSERT ON finance_posting
FOR EACH ROW WHEN (NEW.kind = 'reversal') EXECUTE FUNCTION check_finance_reversal();
REVOKE EXECUTE ON FUNCTION check_finance_reversal() FROM PUBLIC;

CREATE INDEX finance_posting_case ON finance_posting (facility_id, case_id, posted_on);
CREATE INDEX finance_posting_settlement ON finance_posting (facility_id, settled_on) WHERE settled_on IS NOT NULL;

CREATE TRIGGER opening_no_delete BEFORE DELETE ON opening FOR EACH ROW EXECUTE FUNCTION reject_change();
CREATE TRIGGER offer_no_delete BEFORE DELETE ON offer FOR EACH ROW EXECUTE FUNCTION reject_change();
CREATE TRIGGER booking_move_no_delete BEFORE DELETE ON booking_move FOR EACH ROW EXECUTE FUNCTION reject_change();
