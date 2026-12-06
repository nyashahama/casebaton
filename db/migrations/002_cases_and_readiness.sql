SET LOCAL search_path = casebaton, public;

CREATE TABLE funding_authority (
    facility_id uuid NOT NULL,
    policy_id uuid NOT NULL,
    source_id uuid NOT NULL,
    issuer nonblank NOT NULL,
    max_age interval NOT NULL CHECK (max_age > interval '0'),
    PRIMARY KEY (facility_id,policy_id,source_id,issuer),
    FOREIGN KEY (facility_id,policy_id) REFERENCES site_policy,
    FOREIGN KEY (facility_id,source_id) REFERENCES source_system
);

CREATE TABLE case_revision (
    facility_id uuid NOT NULL,
    case_id uuid NOT NULL,
    version bigint NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT now(),
    facts jsonb NOT NULL CHECK (jsonb_typeof(facts) = 'object'),
    PRIMARY KEY (facility_id,case_id,version),
    FOREIGN KEY (facility_id,case_id) REFERENCES operative_case
);
CREATE FUNCTION record_case_revision() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, casebaton, pg_temp AS $$
BEGIN
    INSERT INTO case_revision(facility_id,case_id,version,facts)
        VALUES (NEW.facility_id,NEW.id,NEW.version,to_jsonb(NEW) - ARRAY['facility_id','id','version']);
    RETURN NULL;
END
$$;
CREATE TRIGGER record_case AFTER INSERT OR UPDATE ON operative_case FOR EACH ROW EXECUTE FUNCTION record_case_revision();

CREATE TABLE readiness_evidence (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    case_id uuid NOT NULL,
    kind nonblank NOT NULL,
    booking_id uuid,
    opening_id uuid,
    status text NOT NULL CHECK (status IN ('approved','verified','unavailable','denied','withdrawn','needs_review')),
    issuer nonblank NOT NULL,
    verified_by uuid NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT now(),
    source_observation_id uuid NOT NULL,
    policy_id uuid NOT NULL,
    procedure_code nonblank NOT NULL,
    side nonblank NOT NULL,
    plan_ref nonblank,
    provider_id uuid,
    provider_kind text GENERATED ALWAYS AS ('surgeon'::text) STORED,
    valid_dates daterange CHECK (NOT isempty(valid_dates)),
    item_ref nonblank,
    supersedes_id uuid CHECK (supersedes_id <> id),
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,id,case_id),
    UNIQUE (facility_id,id,case_id,kind),
    UNIQUE (facility_id,supersedes_id),
    CHECK (num_nonnulls(booking_id,opening_id) <= 1),
    CHECK (kind <> 'funding' OR status NOT IN ('approved','verified')
           OR (plan_ref IS NOT NULL AND provider_id IS NOT NULL AND valid_dates IS NOT NULL)),
    FOREIGN KEY (facility_id,case_id) REFERENCES operative_case,
    FOREIGN KEY (facility_id,booking_id,case_id) REFERENCES booking (facility_id,id,case_id),
    FOREIGN KEY (facility_id,verified_by) REFERENCES staff,
    FOREIGN KEY (facility_id,provider_kind,provider_id) REFERENCES facility_resource (facility_id,resource_kind,id),
    FOREIGN KEY (facility_id,source_observation_id) REFERENCES source_observation,
    FOREIGN KEY (facility_id,policy_id) REFERENCES site_policy,
    FOREIGN KEY (facility_id,supersedes_id,case_id,kind) REFERENCES readiness_evidence (facility_id,id,case_id,kind)
);
CREATE INDEX evidence_for_case ON readiness_evidence (facility_id,case_id,kind,recorded_at DESC);

-- A task identifies the requirement for a stable case, booking or proposed opening. Its key survives closure.
CREATE TABLE work_task (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    case_id uuid NOT NULL,
    requirement_kind nonblank NOT NULL,
    context_kind text NOT NULL CHECK (context_kind IN ('case','booking','opening')),
    booking_id uuid,
    opening_id uuid,
    context_id uuid GENERATED ALWAYS AS (coalesce(booking_id,opening_id,case_id)) STORED NOT NULL,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    state text NOT NULL DEFAULT 'open' CHECK (state IN ('open','in_progress','awaiting_evidence','resolved','withdrawn')),
    owner_staff_id uuid,
    owner_role nonblank,
    due_at timestamptz NOT NULL,
    escalation_owner_id uuid,
    evidence_id uuid,
    changed_by uuid,
    reason nonblank,
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,id,case_id),
    UNIQUE (facility_id,case_id,requirement_kind,context_kind,context_id),
    CHECK ((context_kind = 'booking') = (booking_id IS NOT NULL) AND (context_kind = 'opening') = (opening_id IS NOT NULL)),
    CHECK (requirement_kind <> 'funding' OR context_kind IN ('booking','opening')),
    CHECK (num_nonnulls(owner_staff_id,owner_role) = 1),
    CHECK (state <> 'withdrawn' OR reason IS NOT NULL),
    CHECK (state <> 'resolved' OR evidence_id IS NOT NULL OR (requirement_kind <> 'funding' AND reason IS NOT NULL)),
    FOREIGN KEY (facility_id,case_id) REFERENCES operative_case,
    FOREIGN KEY (facility_id,booking_id,case_id) REFERENCES booking (facility_id,id,case_id),
    FOREIGN KEY (facility_id,owner_staff_id) REFERENCES staff,
    FOREIGN KEY (facility_id,escalation_owner_id) REFERENCES staff,
    FOREIGN KEY (facility_id,changed_by) REFERENCES staff,
    FOREIGN KEY (facility_id,evidence_id,case_id,requirement_kind) REFERENCES readiness_evidence (facility_id,id,case_id,kind)
);
CREATE INDEX outstanding_tasks ON work_task (facility_id,due_at,case_id) WHERE state IN ('open','in_progress','awaiting_evidence');
CREATE INDEX staff_tasks ON work_task (facility_id,owner_staff_id,due_at) WHERE state IN ('open','in_progress','awaiting_evidence');

CREATE TABLE task_revision (
    facility_id uuid NOT NULL,
    task_id uuid NOT NULL,
    version bigint NOT NULL,
    state nonblank NOT NULL,
    owner_staff_id uuid,
    owner_role nonblank,
    due_at timestamptz NOT NULL,
    evidence_id uuid,
    changed_by uuid,
    reason nonblank,
    recorded_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (facility_id,task_id,version),
    FOREIGN KEY (facility_id,task_id) REFERENCES work_task,
    FOREIGN KEY (facility_id,owner_staff_id) REFERENCES staff,
    FOREIGN KEY (facility_id,evidence_id) REFERENCES readiness_evidence,
    FOREIGN KEY (facility_id,changed_by) REFERENCES staff
);

CREATE FUNCTION prepare_task_change() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, casebaton, pg_temp AS $$
BEGIN
    IF (NEW.facility_id,NEW.id,NEW.case_id,NEW.requirement_kind,NEW.context_kind,NEW.booking_id,NEW.opening_id)
       IS DISTINCT FROM (OLD.facility_id,OLD.id,OLD.case_id,OLD.requirement_kind,OLD.context_kind,OLD.booking_id,OLD.opening_id) THEN
        RAISE EXCEPTION 'Task identity is immutable' USING ERRCODE = '23514';
    END IF;
    IF (NEW.owner_staff_id,NEW.owner_role) IS DISTINCT FROM (OLD.owner_staff_id,OLD.owner_role) THEN
        UPDATE operative_case SET version = version + 1 WHERE (facility_id,id) = (NEW.facility_id,NEW.case_id);
    END IF;
    NEW.version := OLD.version + 1;
    RETURN NEW;
END
$$;
CREATE TRIGGER version_task BEFORE UPDATE ON work_task FOR EACH ROW EXECUTE FUNCTION prepare_task_change();

CREATE FUNCTION record_task_revision() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, casebaton, pg_temp AS $$
BEGIN
    INSERT INTO task_revision(facility_id,task_id,version,state,owner_staff_id,owner_role,due_at,evidence_id,changed_by,reason)
        VALUES (NEW.facility_id,NEW.id,NEW.version,NEW.state,NEW.owner_staff_id,NEW.owner_role,NEW.due_at,NEW.evidence_id,NEW.changed_by,NEW.reason);
    RETURN NULL;
END
$$;
CREATE TRIGGER record_task AFTER INSERT OR UPDATE ON work_task FOR EACH ROW EXECUTE FUNCTION record_task_revision();

CREATE FUNCTION apply_booking_change() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    before_row booking_observation;
    after_row booking_observation;
BEGIN
    IF NEW.current_observation_id IS NULL THEN
        RAISE EXCEPTION 'Record a new booking disposition to change the projection' USING ERRCODE = '23514';
    END IF;
    SELECT * INTO STRICT after_row FROM booking_observation
        WHERE (facility_id,booking_id,id) = (NEW.facility_id,NEW.id,NEW.current_observation_id);
    IF after_row.import_id IS NOT NULL AND NOT EXISTS
        (SELECT FROM theatre_session WHERE (facility_id,id,published_import_id) =
            (after_row.facility_id,after_row.session_id,after_row.import_id)) THEN
        RAISE EXCEPTION 'Booking observation is outside the published list' USING ERRCODE = '23514';
    END IF;
    SELECT * INTO before_row FROM booking_observation WHERE (facility_id,id) = (OLD.facility_id,OLD.current_observation_id);
    IF (after_row.session_id,after_row.slot,after_row.room_id,after_row.surgeon_id,after_row.listed_procedure,after_row.listed_side,after_row.disposition)
       IS DISTINCT FROM (before_row.session_id,before_row.slot,before_row.room_id,before_row.surgeon_id,before_row.listed_procedure,before_row.listed_side,before_row.disposition) THEN
        UPDATE operative_case SET version = version + 1 WHERE (facility_id,id) = (NEW.facility_id,NEW.case_id);
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER update_booking_projection BEFORE UPDATE OF current_observation_id ON booking
    FOR EACH ROW WHEN (OLD.current_observation_id IS DISTINCT FROM NEW.current_observation_id) EXECUTE FUNCTION apply_booking_change();
