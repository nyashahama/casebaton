CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;
CREATE SCHEMA casebaton;
SET LOCAL search_path = casebaton, public;

CREATE DOMAIN nonblank AS text CHECK (btrim(VALUE) <> '');

CREATE FUNCTION current_facility() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT nullif(current_setting('app.facility',true),'')::uuid
$$;

CREATE FUNCTION finite_slot(value tstzrange) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
    SELECT NOT isempty(value) AND NOT lower_inf(value) AND NOT upper_inf(value)
       AND isfinite(lower(value)) AND isfinite(upper(value))
       AND lower_inc(value) AND NOT upper_inc(value)
$$;

CREATE FUNCTION reject_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '55000';
END
$$;

CREATE FUNCTION advance_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.version := OLD.version + 1;
    RETURN NEW;
END
$$;

CREATE TABLE facility (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code nonblank NOT NULL UNIQUE,
    timezone nonblank NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE staff (
    facility_id uuid NOT NULL REFERENCES facility,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    issuer nonblank NOT NULL,
    subject nonblank NOT NULL,
    principal_kind text NOT NULL DEFAULT 'staff' CHECK (principal_kind IN ('staff','connector','service')),
    inactive_at timestamptz,
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,issuer,subject)
);

-- Bind the opaque browser session to the selected site. The identity provider owns credentials.
CREATE TABLE staff_session (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    staff_id uuid NOT NULL,
    token_digest bytea NOT NULL CHECK (octet_length(token_digest) = 32),
    csrf_digest bytea NOT NULL CHECK (octet_length(csrf_digest) = 32),
    recovery_generation bigint NOT NULL CHECK (recovery_generation > 0),
    issued_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL CHECK (expires_at > issued_at),
    revoked_at timestamptz CHECK (revoked_at >= issued_at),
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,token_digest),
    FOREIGN KEY (facility_id,staff_id) REFERENCES staff
);
CREATE INDEX live_staff_sessions ON staff_session (facility_id,staff_id,expires_at) WHERE revoked_at IS NULL;

CREATE TABLE site_policy (
    facility_id uuid NOT NULL REFERENCES facility,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    revision bigint NOT NULL CHECK (revision > 0),
    effective_from timestamptz NOT NULL,
    approved_by uuid NOT NULL,
    rules jsonb NOT NULL CHECK (jsonb_typeof(rules) = 'object'),
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,revision),
    FOREIGN KEY (facility_id,approved_by) REFERENCES staff
);

-- Operational switches can stop actions immediately without rewriting a past decision's policy.
CREATE TABLE site_control (
    facility_id uuid PRIMARY KEY REFERENCES facility,
    policy_id uuid NOT NULL,
    imports_enabled boolean NOT NULL DEFAULT false,
    offers_enabled boolean NOT NULL DEFAULT false,
    booking_mode text NOT NULL DEFAULT 'readiness_only' CHECK (booking_mode IN ('readiness_only','staff_mediated','adapter_mediated')),
    booking_enabled boolean NOT NULL DEFAULT false,
    contact_enabled boolean NOT NULL DEFAULT false,
    export_enabled boolean NOT NULL DEFAULT false,
    changed_by uuid NOT NULL,
    changed_at timestamptz NOT NULL DEFAULT now(),
    CHECK (NOT booking_enabled OR booking_mode <> 'readiness_only'),
    FOREIGN KEY (facility_id,policy_id) REFERENCES site_policy,
    FOREIGN KEY (facility_id,changed_by) REFERENCES staff
);

-- Hold the switch through the command's commit. A simultaneous pause either takes
-- effect first or sees the action already recorded for follow-up.
CREATE FUNCTION require_site_action(f uuid, action text, execution text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    controls site_control;
    allowed boolean;
BEGIN
    SELECT * INTO controls FROM site_control WHERE facility_id = f AND f = current_facility() FOR SHARE;
    allowed := CASE action
        WHEN 'import' THEN controls.imports_enabled
        WHEN 'offer' THEN controls.offers_enabled
        WHEN 'contact' THEN controls.contact_enabled
        WHEN 'export' THEN controls.export_enabled
        WHEN 'booking' THEN controls.booking_enabled AND (
            (execution = 'staff' AND controls.booking_mode IN ('staff_mediated','adapter_mediated'))
            OR (execution = 'adapter' AND controls.booking_mode = 'adapter_mediated'))
        ELSE false END;
    IF allowed IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'site has not enabled this action' USING ERRCODE = '23514';
    END IF;
END
$$;
REVOKE EXECUTE ON FUNCTION require_site_action(uuid,text,text) FROM PUBLIC;

CREATE TABLE practice (
    facility_id uuid NOT NULL REFERENCES facility,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    reference nonblank NOT NULL,
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,reference)
);

CREATE TABLE person (
    facility_id uuid NOT NULL REFERENCES facility,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (facility_id,id)
);

CREATE TABLE operative_case (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    person_id uuid NOT NULL,
    practice_id uuid NOT NULL,
    clinical_owner_id uuid NOT NULL,
    procedure_code nonblank NOT NULL,
    side nonblank NOT NULL,
    plan_ref nonblank,
    priority nonblank NOT NULL,
    priority_assigned_at timestamptz NOT NULL DEFAULT now(),
    waiting_since timestamptz NOT NULL,
    waiting_list_ref nonblank NOT NULL,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,id,person_id),
    FOREIGN KEY (facility_id,person_id) REFERENCES person,
    FOREIGN KEY (facility_id,practice_id) REFERENCES practice,
    FOREIGN KEY (facility_id,clinical_owner_id) REFERENCES staff
);
CREATE TRIGGER version_case BEFORE UPDATE ON operative_case FOR EACH ROW EXECUTE FUNCTION advance_version();
CREATE INDEX case_waiting_order ON operative_case (facility_id, priority, waiting_since, id);

CREATE TABLE case_assignment (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    case_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    duty nonblank NOT NULL,
    assigned_by uuid NOT NULL,
    assigned_at timestamptz NOT NULL DEFAULT now(),
    ended_at timestamptz CHECK (ended_at >= assigned_at),
    PRIMARY KEY (facility_id,id),
    FOREIGN KEY (facility_id,case_id) REFERENCES operative_case,
    FOREIGN KEY (facility_id,staff_id) REFERENCES staff,
    FOREIGN KEY (facility_id,assigned_by) REFERENCES staff
);
CREATE UNIQUE INDEX active_assignment ON case_assignment (facility_id,case_id,staff_id,duty) WHERE ended_at IS NULL;

CREATE TABLE source_system (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    namespace nonblank NOT NULL,
    owner_id uuid NOT NULL,
    deputy_id uuid NOT NULL CHECK (deputy_id <> owner_id),
    list_max_age interval CHECK (list_max_age > interval '0'),
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,namespace),
    FOREIGN KEY (facility_id,owner_id) REFERENCES staff,
    FOREIGN KEY (facility_id,deputy_id) REFERENCES staff
);

CREATE TABLE staff_grant (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    staff_id uuid NOT NULL,
    capability nonblank NOT NULL,
    role_code nonblank NOT NULL,
    scope_kind text NOT NULL CHECK (scope_kind IN ('facility','practice','case','source')),
    practice_id uuid,
    case_id uuid,
    source_id uuid,
    granted_by uuid NOT NULL,
    valid_from timestamptz NOT NULL,
    valid_until timestamptz CHECK (valid_until > valid_from),
    revoked_at timestamptz,
    revoked_by uuid,
    PRIMARY KEY (facility_id,id),
    CHECK ((revoked_at IS NULL) = (revoked_by IS NULL)),
    CHECK ((scope_kind = 'practice') = (practice_id IS NOT NULL)
       AND (scope_kind = 'case') = (case_id IS NOT NULL)
       AND (scope_kind = 'source') = (source_id IS NOT NULL)),
    FOREIGN KEY (facility_id,staff_id) REFERENCES staff,
    FOREIGN KEY (facility_id,granted_by) REFERENCES staff,
    FOREIGN KEY (facility_id,revoked_by) REFERENCES staff,
    FOREIGN KEY (facility_id,practice_id) REFERENCES practice,
    FOREIGN KEY (facility_id,case_id) REFERENCES operative_case,
    FOREIGN KEY (facility_id,source_id) REFERENCES source_system
);
CREATE INDEX live_grants ON staff_grant (facility_id,staff_id,capability) WHERE revoked_at IS NULL;

CREATE TABLE source_epoch (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    source_id uuid NOT NULL,
    epoch_key nonblank NOT NULL,
    active boolean NOT NULL DEFAULT false,
    approved_by uuid,
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,source_id,epoch_key),
    UNIQUE (facility_id,id,source_id),
    FOREIGN KEY (facility_id,source_id) REFERENCES source_system,
    FOREIGN KEY (facility_id,approved_by) REFERENCES staff,
    CHECK (NOT active OR approved_by IS NOT NULL)
);
CREATE UNIQUE INDEX one_active_epoch ON source_epoch (facility_id,source_id) WHERE active;

CREATE TABLE facility_resource (
    facility_id uuid NOT NULL REFERENCES facility,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    resource_kind nonblank NOT NULL,
    source_ref nonblank NOT NULL,
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,resource_kind,id),
    UNIQUE (facility_id,resource_kind,source_ref)
);

CREATE TABLE theatre_session (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    source_id uuid NOT NULL,
    session_ref nonblank NOT NULL,
    room_id uuid NOT NULL,
    surgeon_id uuid,
    room_kind text GENERATED ALWAYS AS ('room'::text) STORED,
    surgeon_kind text GENERATED ALWAYS AS ('surgeon'::text) STORED,
    slot tstzrange NOT NULL CHECK (finite_slot(slot)),
    published_import_id uuid,
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,source_id,session_ref),
    UNIQUE (facility_id,id,source_id),
    FOREIGN KEY (facility_id,source_id) REFERENCES source_system,
    FOREIGN KEY (facility_id,room_kind,room_id) REFERENCES facility_resource (facility_id,resource_kind,id),
    FOREIGN KEY (facility_id,surgeon_kind,surgeon_id) REFERENCES facility_resource (facility_id,resource_kind,id)
);

CREATE TABLE booking (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    case_id uuid NOT NULL,
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,id,case_id),
    FOREIGN KEY (facility_id,case_id) REFERENCES operative_case
);

CREATE TABLE source_observation (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    epoch_id uuid NOT NULL,
    observation_kind nonblank NOT NULL,
    source_locator nonblank NOT NULL,
    event_key nonblank,
    native_revision nonblank,
    digest bytea CHECK (octet_length(digest) = 32),
    observed_at timestamptz NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT now(),
    observed_by uuid NOT NULL,
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,id,epoch_id),
    UNIQUE (facility_id,epoch_id,event_key),
    FOREIGN KEY (facility_id,epoch_id) REFERENCES source_epoch,
    FOREIGN KEY (facility_id,observed_by) REFERENCES staff
);

-- Reserve an external key once in its issuer/epoch. A new link revision can retract or replace a verified match.
CREATE TABLE source_entity (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    epoch_id uuid NOT NULL,
    entity_kind text NOT NULL CHECK (entity_kind IN ('patient','case','booking')),
    issuer nonblank NOT NULL,
    external_key nonblank NOT NULL,
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,id,entity_kind),
    UNIQUE (facility_id,epoch_id,entity_kind,issuer,external_key),
    FOREIGN KEY (facility_id,epoch_id) REFERENCES source_epoch
);

CREATE TABLE identity_link_revision (
    facility_id uuid NOT NULL,
    entity_id uuid NOT NULL,
    entity_kind text NOT NULL,
    revision bigint NOT NULL CHECK (revision > 0),
    previous_revision bigint GENERATED ALWAYS AS (nullif(revision - 1, 0)) STORED,
    state text NOT NULL CHECK (state IN ('verified','disputed','retracted')),
    person_id uuid,
    case_id uuid,
    booking_id uuid,
    source_observation_id uuid NOT NULL,
    verified_by uuid NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (facility_id,entity_id,revision),
    CHECK ((state <> 'verified' AND num_nonnulls(person_id,case_id,booking_id) = 0)
       OR (state = 'verified' AND num_nonnulls(person_id,case_id,booking_id) = 1 AND
           ((entity_kind = 'patient' AND person_id IS NOT NULL) OR (entity_kind = 'case' AND case_id IS NOT NULL)
             OR (entity_kind = 'booking' AND booking_id IS NOT NULL)))),
    FOREIGN KEY (facility_id,entity_id,entity_kind) REFERENCES source_entity (facility_id,id,entity_kind),
    FOREIGN KEY (facility_id,entity_id,previous_revision) REFERENCES identity_link_revision,
    FOREIGN KEY (facility_id,person_id) REFERENCES person,
    FOREIGN KEY (facility_id,case_id) REFERENCES operative_case,
    FOREIGN KEY (facility_id,booking_id) REFERENCES booking,
    FOREIGN KEY (facility_id,source_observation_id) REFERENCES source_observation,
    FOREIGN KEY (facility_id,verified_by) REFERENCES staff
);

CREATE TABLE roster_import (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    source_id uuid NOT NULL,
    epoch_id uuid NOT NULL,
    session_id uuid NOT NULL,
    file_key nonblank NOT NULL,
    revision bigint NOT NULL CHECK (revision > 0),
    schema_version integer NOT NULL CHECK (schema_version > 0),
    kind text NOT NULL CHECK (kind IN ('full','delta')),
    predecessor bigint,
    coverage tstzrange NOT NULL CHECK (finite_slot(coverage)),
    extracted_at timestamptz NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now(),
    submitted_by uuid NOT NULL,
    expected_rows integer NOT NULL CHECK (expected_rows >= 0),
    declared_file_sha256 bytea NOT NULL CHECK (octet_length(declared_file_sha256) = 32),
    file_sha256 bytea NOT NULL CHECK (octet_length(file_sha256) = 32),
    object_ref nonblank NOT NULL,
    conflicts_with_id uuid,
    state text NOT NULL DEFAULT 'received' CHECK (state IN ('received','published','rejected')),
    problem_code nonblank,
    problem_record integer CHECK (problem_record > 0),
    problem_field nonblank,
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,session_id,id),
    UNIQUE (facility_id,epoch_id,session_id,id),
    FOREIGN KEY (facility_id,session_id,source_id) REFERENCES theatre_session (facility_id,id,source_id),
    FOREIGN KEY (facility_id,epoch_id,source_id) REFERENCES source_epoch (facility_id,id,source_id),
    FOREIGN KEY (facility_id,submitted_by) REFERENCES staff,
    FOREIGN KEY (facility_id,epoch_id,session_id,conflicts_with_id) REFERENCES roster_import (facility_id,epoch_id,session_id,id),
    CHECK (conflicts_with_id IS NULL OR (conflicts_with_id <> id AND state = 'rejected' AND problem_code = 'source_conflict')),
    CHECK ((state = 'rejected') = (problem_code IS NOT NULL)),
    CHECK (state = 'rejected' OR (problem_record IS NULL AND problem_field IS NULL)),
    CHECK ((kind = 'full' AND predecessor IS NULL) OR (kind = 'delta' AND predecessor IS NOT NULL AND predecessor < revision))
);
CREATE UNIQUE INDEX import_file_identity ON roster_import (facility_id,epoch_id,session_id,file_key) WHERE conflicts_with_id IS NULL;
CREATE UNIQUE INDEX import_revision_identity ON roster_import (facility_id,epoch_id,session_id,revision) WHERE conflicts_with_id IS NULL;
ALTER TABLE theatre_session ADD FOREIGN KEY (facility_id,id,published_import_id)
    REFERENCES roster_import (facility_id,session_id,id);

CREATE TABLE booking_observation (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    booking_id uuid NOT NULL,
    case_id uuid NOT NULL,
    session_id uuid NOT NULL,
    source_observation_id uuid NOT NULL,
    import_id uuid,
    record_number integer CHECK (record_number >= 2),
    room_id uuid NOT NULL,
    surgeon_id uuid NOT NULL,
    room_kind text GENERATED ALWAYS AS ('room'::text) STORED,
    surgeon_kind text GENERATED ALWAYS AS ('surgeon'::text) STORED,
    slot tstzrange NOT NULL CHECK (finite_slot(slot)),
    listed_procedure nonblank NOT NULL,
    listed_side nonblank NOT NULL,
    disposition text NOT NULL CHECK (disposition IN ('booked','cancelled','deferred','completed')),
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,id,case_id),
    UNIQUE (facility_id,id,booking_id),
    UNIQUE (facility_id,import_id,record_number),
    UNIQUE (facility_id,import_id,booking_id),
    CHECK ((import_id IS NULL) = (record_number IS NULL)),
    FOREIGN KEY (facility_id,booking_id,case_id) REFERENCES booking (facility_id,id,case_id),
    FOREIGN KEY (facility_id,session_id) REFERENCES theatre_session,
    FOREIGN KEY (facility_id,session_id,import_id) REFERENCES roster_import (facility_id,session_id,id),
    FOREIGN KEY (facility_id,room_kind,room_id) REFERENCES facility_resource (facility_id,resource_kind,id),
    FOREIGN KEY (facility_id,surgeon_kind,surgeon_id) REFERENCES facility_resource (facility_id,resource_kind,id),
    FOREIGN KEY (facility_id,source_observation_id) REFERENCES source_observation
);
CREATE INDEX booking_history ON booking_observation (facility_id,booking_id,source_observation_id);

ALTER TABLE booking ADD COLUMN current_observation_id uuid,
    ADD FOREIGN KEY (facility_id,current_observation_id,id)
        REFERENCES booking_observation (facility_id,id,booking_id);

CREATE TABLE source_issue (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL,
    import_id uuid,
    booking_id uuid,
    entity_id uuid,
    reason nonblank NOT NULL,
    owner_id uuid NOT NULL,
    opened_at timestamptz NOT NULL DEFAULT now(),
    resolved_at timestamptz CHECK (resolved_at >= opened_at),
    resolved_by uuid,
    resolution_ref nonblank,
    PRIMARY KEY (facility_id,id),
    CHECK (num_nonnulls(resolved_at,resolved_by,resolution_ref) IN (0,3)),
    FOREIGN KEY (facility_id,session_id) REFERENCES theatre_session,
    FOREIGN KEY (facility_id,session_id,import_id) REFERENCES roster_import (facility_id,session_id,id),
    FOREIGN KEY (facility_id,booking_id) REFERENCES booking,
    FOREIGN KEY (facility_id,entity_id) REFERENCES source_entity,
    FOREIGN KEY (facility_id,owner_id) REFERENCES staff,
    FOREIGN KEY (facility_id,resolved_by) REFERENCES staff
);
CREATE UNIQUE INDEX one_missing_booking ON source_issue (facility_id,session_id,booking_id)
    WHERE resolved_at IS NULL AND reason = 'missing_booking';
CREATE INDEX source_issues_due ON source_issue (facility_id,owner_id,opened_at) WHERE resolved_at IS NULL;

CREATE FUNCTION check_booking_observation() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    batch roster_import;
BEGIN
    IF NEW.import_id IS NOT NULL THEN
        SELECT * INTO STRICT batch FROM roster_import
            WHERE (facility_id,id) = (NEW.facility_id,NEW.import_id) FOR SHARE;
        IF batch.state <> 'received' OR NOT (batch.coverage @> NEW.slot)
           OR NEW.record_number > batch.expected_rows + 1
           OR NOT EXISTS (SELECT FROM source_observation WHERE (facility_id,id,epoch_id) =
                                (NEW.facility_id,NEW.source_observation_id,batch.epoch_id)) THEN
            RAISE EXCEPTION 'Booking row is outside its open import' USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER check_observation BEFORE INSERT ON booking_observation
    FOR EACH ROW EXECUTE FUNCTION check_booking_observation();

CREATE FUNCTION check_import_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.state = 'published' THEN RAISE EXCEPTION 'Stage the import before publication' USING ERRCODE = '23514'; END IF;
    ELSIF OLD.state <> 'received' OR
          (to_jsonb(NEW) - ARRAY['state','problem_code','problem_record','problem_field']) IS DISTINCT FROM
          (to_jsonb(OLD) - ARRAY['state','problem_code','problem_record','problem_field']) THEN
        RAISE EXCEPTION 'Import identity, bytes and terminal outcome are immutable' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER guard_import BEFORE INSERT OR UPDATE ON roster_import FOR EACH ROW EXECUTE FUNCTION check_import_change();

-- The session row exists before its first import. Publications competing for an empty session
-- take the same lock as later revisions. Staging rows never become the current booking on their own.
CREATE FUNCTION finish_import() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    session_row theatre_session;
    previous roster_import;
    list_owner uuid;
    affected_booking uuid;
BEGIN
    SELECT * INTO STRICT session_row FROM theatre_session
        WHERE (facility_id,id) = (NEW.facility_id,NEW.session_id) FOR NO KEY UPDATE;
    SELECT * INTO previous FROM roster_import WHERE (facility_id,id) = (NEW.facility_id,session_row.published_import_id);
    SELECT owner_id INTO STRICT list_owner FROM source_system WHERE (facility_id,id) = (NEW.facility_id,NEW.source_id);
    IF NEW.state = 'rejected' THEN
        IF NOT EXISTS (SELECT FROM source_epoch WHERE (facility_id,id) = (NEW.facility_id,NEW.epoch_id) AND active FOR SHARE)
           OR NEW.problem_code = 'older_revision' OR
           (previous.epoch_id = NEW.epoch_id AND previous.revision > NEW.revision) THEN RETURN NULL; END IF;
        SELECT booking_id INTO affected_booking FROM booking_observation
            WHERE (facility_id,import_id,record_number) = (NEW.facility_id,NEW.id,NEW.problem_record);
        INSERT INTO source_issue (facility_id,session_id,import_id,booking_id,reason,owner_id)
            VALUES (NEW.facility_id,NEW.session_id,NEW.id,affected_booking,NEW.problem_code,list_owner);
        RETURN NULL;
    END IF;
    PERFORM require_site_action(NEW.facility_id,'import');
    PERFORM FROM source_epoch WHERE (facility_id,id) = (NEW.facility_id,NEW.epoch_id) AND active FOR SHARE;
    IF NOT FOUND OR NEW.coverage <> session_row.slot OR NEW.declared_file_sha256 <> NEW.file_sha256
       OR (SELECT count(*) FROM booking_observation WHERE (facility_id,import_id) = (NEW.facility_id,NEW.id)) <> NEW.expected_rows
       OR (previous.epoch_id = NEW.epoch_id AND previous.revision >= NEW.revision)
       OR (NEW.kind = 'delta' AND (previous.epoch_id IS DISTINCT FROM NEW.epoch_id OR previous.revision IS DISTINCT FROM NEW.predecessor)) THEN
        RAISE EXCEPTION 'Cannot publish this revision, scope or incomplete file' USING ERRCODE = '23514';
    END IF;
    IF NEW.kind = 'full' THEN
        INSERT INTO source_issue (facility_id,session_id,import_id,booking_id,reason,owner_id)
            SELECT NEW.facility_id,NEW.session_id,NEW.id,b.id,'missing_booking',list_owner
            FROM booking b JOIN booking_observation prior ON (prior.facility_id,prior.id) = (b.facility_id,b.current_observation_id)
            WHERE (prior.facility_id,prior.session_id) = (NEW.facility_id,NEW.session_id) AND prior.disposition = 'booked'
              AND NOT EXISTS (SELECT FROM booking_observation fresh WHERE (fresh.facility_id,fresh.import_id,fresh.booking_id)
                                  = (NEW.facility_id,NEW.id,b.id))
            ON CONFLICT DO NOTHING;
        -- A complete validated replacement fixes the earlier malformed interval. Identity disputes
        -- and missing bookings still need an attributable resolution from their owner.
        UPDATE source_issue i SET resolved_at = clock_timestamp(), resolved_by = NEW.submitted_by,
            resolution_ref = 'full-import/' || NEW.id::text
        FROM roster_import prior
        WHERE (i.facility_id,i.session_id,i.reason) = (NEW.facility_id,NEW.session_id,'invalid_interval')
          AND i.resolved_at IS NULL AND (prior.facility_id,prior.id) = (i.facility_id,i.import_id)
          AND prior.epoch_id = NEW.epoch_id AND prior.revision < NEW.revision;
    END IF;
    UPDATE theatre_session SET published_import_id = NEW.id WHERE (facility_id,id) = (NEW.facility_id,NEW.session_id);
    UPDATE booking b SET current_observation_id = o.id FROM booking_observation o
        WHERE (o.facility_id,o.import_id) = (NEW.facility_id,NEW.id)
          AND (b.facility_id,b.id) = (o.facility_id,o.booking_id);
    RETURN NULL;
END
$$;
CREATE TRIGGER complete_import AFTER INSERT OR UPDATE OF state ON roster_import
    FOR EACH ROW WHEN (NEW.state <> 'received') EXECUTE FUNCTION finish_import();
