SET LOCAL search_path = casebaton, public;

-- The stored result is historical. Authorize the original principal again before returning a receipt.
CREATE TABLE command_receipt (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    principal_id uuid NOT NULL,
    operation nonblank NOT NULL,
    idempotency_key nonblank NOT NULL,
    request_sha256 bytea NOT NULL CHECK (octet_length(request_sha256) = 32),
    target_ref nonblank NOT NULL,
    expected_version bigint CHECK (expected_version > 0),
    case_id uuid,
    import_id uuid,
    result jsonb NOT NULL CHECK (jsonb_typeof(result) = 'object'),
    recorded_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,principal_id,operation,idempotency_key),
    FOREIGN KEY (facility_id,principal_id) REFERENCES staff,
    FOREIGN KEY (facility_id,case_id) REFERENCES operative_case,
    FOREIGN KEY (facility_id,import_id) REFERENCES roster_import
);

CREATE TABLE audit_event (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    principal_id uuid NOT NULL,
    purpose nonblank NOT NULL,
    action nonblank NOT NULL,
    object_kind nonblank NOT NULL,
    object_ref nonblank NOT NULL,
    outcome nonblank NOT NULL,
    command_id uuid,
    correlation_id uuid NOT NULL,
    occurred_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (facility_id,id),
    FOREIGN KEY (facility_id,principal_id) REFERENCES staff,
    FOREIGN KEY (facility_id,command_id) REFERENCES command_receipt
);
CREATE INDEX audit_by_object ON audit_event (facility_id,object_kind,object_ref,occurred_at);

CREATE TABLE inbox_event (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    source_id uuid NOT NULL,
    consumer nonblank NOT NULL,
    event_key nonblank NOT NULL,
    event_version integer NOT NULL CHECK (event_version > 0),
    payload_sha256 bytea NOT NULL CHECK (octet_length(payload_sha256) = 32),
    processed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,source_id,consumer,event_key),
    FOREIGN KEY (facility_id,source_id) REFERENCES source_system
);

CREATE TABLE outbox_event (
    facility_id uuid NOT NULL REFERENCES facility,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    event_type nonblank NOT NULL,
    envelope_version integer NOT NULL CHECK (envelope_version > 0),
    aggregate_kind nonblank NOT NULL,
    aggregate_id uuid NOT NULL,
    aggregate_version bigint NOT NULL CHECK (aggregate_version > 0),
    correlation_id uuid NOT NULL,
    causation_id uuid,
    command_id uuid,
    payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
    created_at timestamptz NOT NULL DEFAULT now(),
    available_at timestamptz NOT NULL DEFAULT now(),
    lease_owner uuid,
    lease_until timestamptz,
    state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','leased','done','quarantined')),
    PRIMARY KEY (facility_id,id),
    CHECK ((state = 'leased') = (lease_owner IS NOT NULL) AND (lease_owner IS NULL) = (lease_until IS NULL)),
    FOREIGN KEY (facility_id,command_id) REFERENCES command_receipt,
    FOREIGN KEY (facility_id,lease_owner) REFERENCES staff
);
CREATE INDEX pending_outbox ON outbox_event (facility_id,available_at,id) WHERE state = 'pending';
CREATE INDEX expired_outbox_leases ON outbox_event (facility_id,lease_until) WHERE state = 'leased';

CREATE TABLE delivery_attempt (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    event_id uuid NOT NULL,
    attempt_number integer NOT NULL CHECK (attempt_number > 0),
    started_at timestamptz NOT NULL DEFAULT now(),
    ended_at timestamptz CHECK (ended_at >= started_at),
    outcome text NOT NULL CHECK (outcome IN ('started','delivered','failed','ambiguous','suppressed')),
    result_ref nonblank,
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,event_id,attempt_number),
    CHECK ((outcome = 'started') = (ended_at IS NULL)),
    FOREIGN KEY (facility_id,event_id) REFERENCES outbox_event
);
CREATE TRIGGER keep_delivery_outcome BEFORE UPDATE ON delivery_attempt FOR EACH ROW
    WHEN (OLD.ended_at IS NOT NULL) EXECUTE FUNCTION reject_change();
CREATE TRIGGER keep_delivery_attempt BEFORE DELETE ON delivery_attempt FOR EACH ROW EXECUTE FUNCTION reject_change();

-- Preserve the incoming reference while finance or the register owner looks for a verified episode.
CREATE TABLE outcome_discrepancy (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    source_observation_id uuid NOT NULL,
    record_kind text NOT NULL CHECK (record_kind IN ('register','finance')),
    source_ref nonblank NOT NULL,
    reason nonblank NOT NULL,
    owner_id uuid NOT NULL,
    opened_at timestamptz NOT NULL DEFAULT now(),
    disposition text CHECK (disposition IN ('linked','excluded')),
    register_revision_id uuid,
    posting_id uuid,
    exclusion_ref nonblank,
    resolved_by uuid,
    resolved_at timestamptz CHECK (resolved_at >= opened_at),
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,source_observation_id,record_kind,source_ref),
    CHECK ((disposition IS NULL AND num_nonnulls(register_revision_id,posting_id,exclusion_ref,resolved_by,resolved_at)=0)
       OR (disposition IS NOT NULL AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL
           AND num_nonnulls(register_revision_id,posting_id,exclusion_ref)=1
           AND ((disposition='excluded' AND exclusion_ref IS NOT NULL)
                OR (disposition='linked' AND ((record_kind='register' AND register_revision_id IS NOT NULL)
                                           OR (record_kind='finance' AND posting_id IS NOT NULL)))))),
    FOREIGN KEY (facility_id,source_observation_id) REFERENCES source_observation,
    FOREIGN KEY (facility_id,owner_id) REFERENCES staff,
    FOREIGN KEY (facility_id,resolved_by) REFERENCES staff,
    FOREIGN KEY (facility_id,register_revision_id) REFERENCES operative_register_revision,
    FOREIGN KEY (facility_id,posting_id) REFERENCES finance_posting
);
CREATE INDEX unresolved_outcomes ON outcome_discrepancy (facility_id,owner_id,opened_at) WHERE resolved_at IS NULL;

CREATE TABLE restricted_export (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    requested_by uuid NOT NULL,
    purpose nonblank NOT NULL,
    scope_ref nonblank NOT NULL,
    policy_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
    object_ref nonblank,
    revoked_at timestamptz CHECK (revoked_at >= created_at),
    PRIMARY KEY (facility_id,id),
    FOREIGN KEY (facility_id,requested_by) REFERENCES staff,
    FOREIGN KEY (facility_id,policy_id) REFERENCES site_policy
);

CREATE FUNCTION check_export_enabled() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, casebaton, pg_temp AS $$
BEGIN
    PERFORM require_site_action(NEW.facility_id,'export');
    RETURN NEW;
END
$$;
CREATE TRIGGER enable_export BEFORE INSERT ON restricted_export FOR EACH ROW EXECUTE FUNCTION check_export_enabled();
CREATE TRIGGER enable_export_object BEFORE UPDATE OF object_ref ON restricted_export FOR EACH ROW
    WHEN (NEW.object_ref IS NOT NULL AND NEW.object_ref IS DISTINCT FROM OLD.object_ref) EXECUTE FUNCTION check_export_enabled();

CREATE TABLE retention_rule (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    policy_id uuid NOT NULL,
    data_class nonblank NOT NULL,
    start_event nonblank NOT NULL,
    retain_for interval NOT NULL CHECK (retain_for > interval '0'),
    disposal_method nonblank NOT NULL,
    accountable_staff_id uuid NOT NULL,
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,policy_id,data_class),
    FOREIGN KEY (facility_id,policy_id) REFERENCES site_policy,
    FOREIGN KEY (facility_id,accountable_staff_id) REFERENCES staff
);

CREATE TABLE rights_request (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    person_id uuid,
    request_kind text NOT NULL CHECK (request_kind IN ('access','correction','erasure','disclosure')),
    verification_ref nonblank NOT NULL,
    owner_id uuid NOT NULL,
    requested_at timestamptz NOT NULL DEFAULT now(),
    due_at timestamptz NOT NULL,
    closed_at timestamptz CHECK (closed_at >= requested_at),
    disposition_ref nonblank,
    PRIMARY KEY (facility_id,id),
    CHECK ((closed_at IS NULL) = (disposition_ref IS NULL)),
    FOREIGN KEY (facility_id,person_id) REFERENCES person,
    FOREIGN KEY (facility_id,owner_id) REFERENCES staff
);

CREATE TABLE legal_hold (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    data_class nonblank NOT NULL,
    subject_ref nonblank NOT NULL,
    authority_ref nonblank NOT NULL,
    placed_by uuid NOT NULL,
    placed_at timestamptz NOT NULL DEFAULT now(),
    released_by uuid,
    released_at timestamptz CHECK (released_at >= placed_at),
    release_ref nonblank,
    PRIMARY KEY (facility_id,id),
    CHECK (num_nonnulls(released_by,released_at,release_ref) IN (0,3)),
    FOREIGN KEY (facility_id,placed_by) REFERENCES staff,
    FOREIGN KEY (facility_id,released_by) REFERENCES staff
);

-- Restore reconciliation needs the separately protected copy of this suppression key.
CREATE TABLE erasure_suppression (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    request_id uuid NOT NULL,
    rule_id uuid NOT NULL,
    data_class nonblank NOT NULL,
    subject_digest bytea NOT NULL CHECK (octet_length(subject_digest) = 32),
    confirmed_by uuid NOT NULL,
    executed_at timestamptz NOT NULL DEFAULT now(),
    external_register_ref nonblank NOT NULL,
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,data_class,subject_digest),
    FOREIGN KEY (facility_id,request_id) REFERENCES rights_request,
    FOREIGN KEY (facility_id,rule_id) REFERENCES retention_rule,
    FOREIGN KEY (facility_id,confirmed_by) REFERENCES staff
);

CREATE TABLE release_record (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    application_revision nonblank NOT NULL,
    schema_version integer NOT NULL CHECK (schema_version > 0),
    policy_id uuid NOT NULL,
    connector_versions jsonb NOT NULL CHECK (jsonb_typeof(connector_versions) = 'object'),
    deployed_at timestamptz NOT NULL DEFAULT now(),
    deployed_by uuid NOT NULL,
    PRIMARY KEY (facility_id,id),
    FOREIGN KEY (facility_id,policy_id) REFERENCES site_policy,
    FOREIGN KEY (facility_id,deployed_by) REFERENCES staff
);

-- A local investigation record. The independent journal remains the authority on the recovery generation.
CREATE TABLE recovery_review (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    generation bigint NOT NULL CHECK (generation > 0),
    common_point timestamptz NOT NULL,
    possible_effect_key nonblank NOT NULL,
    effect_kind text NOT NULL CHECK (effect_kind IN ('booking','contact')),
    owner_id uuid NOT NULL,
    external_marker_ref nonblank NOT NULL,
    disposition_ref nonblank,
    reconciled_at timestamptz,
    PRIMARY KEY (facility_id,id),
    UNIQUE (facility_id,generation,effect_kind,possible_effect_key),
    CHECK ((reconciled_at IS NULL) = (disposition_ref IS NULL)),
    FOREIGN KEY (facility_id,owner_id) REFERENCES staff
);
