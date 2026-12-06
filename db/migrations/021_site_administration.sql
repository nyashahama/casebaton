SET LOCAL search_path = casebaton, pg_catalog;

-- Site administration, duty, priority departures, finance queries and staff email.
-- The runtime role reads these records. Membership changes go through the checked
-- functions below, so the application cannot grant itself more than an administrator could.

-- Each workspace role is a fixed bundle of the capabilities the API already checks.
-- Assigning a role writes ordinary staff_grant rows, so every existing check still applies.
CREATE FUNCTION role_capabilities(role text)
RETURNS TABLE (capability text, scope_kind text) LANGUAGE sql IMMUTABLE AS $$
    SELECT c, CASE WHEN role = 'funding_liaison' THEN 'practice' ELSE 'facility' END
    FROM unnest(CASE role
        WHEN 'theatre_clerk' THEN ARRAY['view_worklist','view_case','import_list','record_reserve_permission',
            'review_opening_candidates','create_offer','record_offer_response','authorise_patient_contact',
            'record_patient_contact','register_intake_session','register_intake_case','register_booking_identity',
            'record_waiting_observation']
        WHEN 'theatre_lead' THEN ARRAY['view_worklist','view_case','manage_task','record_release_follow_up',
            'approve_opening','withdraw_opening','manage_duty','review_priority_departure']
        WHEN 'hospital_booker' THEN ARRAY['view_case','submit_booking_move','issue_booking_instruction',
            'reconcile_booking_move','withdraw_prepared_move','register_intake_case','register_booking_identity',
            'link_existing_intake_identity']
        WHEN 'funding_liaison' THEN ARRAY['view_worklist','view_case','verify_funding','manage_task']
        WHEN 'surgeon' THEN ARRAY['view_case','manage_task','verify_clinical']
        WHEN 'anaesthetist' THEN ARRAY['view_case','manage_task','verify_anaesthesia']
        WHEN 'pharmacy' THEN ARRAY['manage_task','verify_resources']
        WHEN 'finance_reviewer' THEN ARRAY['record_finance_posting','record_slot_disposition','manage_finance_query']
        WHEN 'report_reviewer' THEN ARRAY['manage_report_cohort','prepare_session_report','view_session_report']
        WHEN 'site_administrator' THEN ARRAY['manage_membership','view_audit']
    END) c
$$;

-- Names and work email for the member list and staff notices. Sign-in still matches issuer and subject.
CREATE TABLE staff_profile (
    facility_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    display_name nonblank NOT NULL CHECK (length(display_name) <= 120),
    email text CHECK (length(email) <= 254 AND email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
    -- Work assigned after this time has not yet been mentioned in a notice.
    work_noticed_until timestamptz NOT NULL DEFAULT clock_timestamp(),
    updated_by uuid NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (facility_id,staff_id),
    FOREIGN KEY (facility_id,staff_id) REFERENCES staff,
    FOREIGN KEY (facility_id,updated_by) REFERENCES staff
);
CREATE UNIQUE INDEX one_profile_per_email ON staff_profile (facility_id,lower(email)) WHERE email IS NOT NULL;

-- An invitation names the person and the role they start with. The identity provider
-- proves the email address at first sign-in; no secret is stored or sent.
CREATE TABLE staff_invitation (
    facility_id uuid NOT NULL REFERENCES facility,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    email text NOT NULL CHECK (length(email) <= 254 AND email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
    display_name nonblank NOT NULL CHECK (length(display_name) <= 120),
    role_code nonblank NOT NULL,
    practice_id uuid,
    invited_by uuid NOT NULL,
    invited_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL DEFAULT clock_timestamp() + interval '14 days',
    accepted_staff_id uuid,
    accepted_at timestamptz,
    withdrawn_by uuid,
    withdrawn_at timestamptz,
    PRIMARY KEY (facility_id,id),
    CHECK (expires_at > invited_at),
    CHECK (num_nonnulls(accepted_staff_id,accepted_at) IN (0,2)),
    CHECK (num_nonnulls(withdrawn_by,withdrawn_at) IN (0,2)),
    CHECK (accepted_at IS NULL OR withdrawn_at IS NULL),
    FOREIGN KEY (facility_id,practice_id) REFERENCES practice,
    FOREIGN KEY (facility_id,invited_by) REFERENCES staff,
    FOREIGN KEY (facility_id,accepted_staff_id) REFERENCES staff,
    FOREIGN KEY (facility_id,withdrawn_by) REFERENCES staff
);
CREATE UNIQUE INDEX one_open_invitation ON staff_invitation (facility_id,lower(email))
    WHERE accepted_at IS NULL AND withdrawn_at IS NULL;

-- The latest assignment for a duty names who holds it until the stated time.
CREATE TABLE duty_assignment (
    facility_id uuid NOT NULL REFERENCES facility,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    duty_code text NOT NULL CHECK (duty_code IN ('duty_coordinator','clinical_lead','theatre_lead','booker_on_call')),
    staff_id uuid NOT NULL,
    until timestamptz NOT NULL,
    assigned_by uuid NOT NULL,
    assigned_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (facility_id,id),
    CHECK (until > assigned_at),
    FOREIGN KEY (facility_id,staff_id) REFERENCES staff,
    FOREIGN KEY (facility_id,assigned_by) REFERENCES staff
);
CREATE INDEX current_duty ON duty_assignment (facility_id,duty_code,assigned_at DESC);

-- Each save adds a revision. The newest one is the handover the next shift reads.
CREATE TABLE handover_note (
    facility_id uuid NOT NULL REFERENCES facility,
    revision bigint NOT NULL CHECK (revision > 0),
    body text NOT NULL CHECK (length(body) <= 4000),
    written_by uuid NOT NULL,
    written_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (facility_id,revision),
    FOREIGN KEY (facility_id,written_by) REFERENCES staff
);

-- A clerk asks to offer an opening out of priority order. A different person with
-- review authority decides. An approval covers one offer at that opening version.
CREATE TABLE priority_departure (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    opening_id uuid NOT NULL,
    opening_version bigint NOT NULL CHECK (opening_version > 0),
    case_id uuid NOT NULL,
    reason nonblank NOT NULL CHECK (length(reason) <= 500),
    requested_by uuid NOT NULL,
    requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    version integer NOT NULL DEFAULT 1 CHECK (version IN (1,2)),
    decision text CHECK (decision IN ('approved','declined')),
    decision_note text CHECK (length(decision_note) <= 500),
    decided_by uuid,
    decided_at timestamptz,
    offer_id uuid,
    PRIMARY KEY (facility_id,id),
    CHECK (num_nonnulls(decision,decided_by,decided_at) IN (0,3)),
    CHECK ((version = 2) = (decision IS NOT NULL)),
    CHECK (decided_by <> requested_by),
    CHECK (offer_id IS NULL OR decision = 'approved'),
    FOREIGN KEY (facility_id,opening_id) REFERENCES opening,
    FOREIGN KEY (facility_id,case_id) REFERENCES operative_case,
    FOREIGN KEY (facility_id,requested_by) REFERENCES staff,
    FOREIGN KEY (facility_id,decided_by) REFERENCES staff,
    FOREIGN KEY (facility_id,offer_id) REFERENCES offer
);
CREATE UNIQUE INDEX one_live_departure ON priority_departure (facility_id,opening_id,case_id)
    WHERE decision IS NULL OR (decision = 'approved' AND offer_id IS NULL);

-- Finance tracks its own open questions about a case's register and ledger records.
CREATE TABLE finance_query (
    facility_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    case_id uuid NOT NULL,
    question nonblank NOT NULL CHECK (length(question) <= 1000),
    raised_by uuid NOT NULL,
    raised_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    answer text CHECK (length(answer) <= 1000 AND btrim(answer) <> ''),
    answered_by uuid,
    answered_at timestamptz,
    PRIMARY KEY (facility_id,id),
    CHECK (num_nonnulls(answer,answered_by,answered_at) IN (0,3)),
    FOREIGN KEY (facility_id,case_id) REFERENCES operative_case,
    FOREIGN KEY (facility_id,raised_by) REFERENCES staff,
    FOREIGN KEY (facility_id,answered_by) REFERENCES staff
);
CREATE INDEX open_finance_queries ON finance_query (facility_id,raised_at) WHERE answered_at IS NULL;

DO $scope$
DECLARE
    tbl text;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['staff_profile','staff_invitation','duty_assignment','handover_note',
                               'priority_departure','finance_query'] LOOP
        EXECUTE format('ALTER TABLE casebaton.%I ENABLE ROW LEVEL SECURITY',tbl);
        EXECUTE format('ALTER TABLE casebaton.%I FORCE ROW LEVEL SECURITY',tbl);
        EXECUTE format('CREATE POLICY facility_scope ON casebaton.%I USING (facility_id = (SELECT casebaton.current_facility())) WITH CHECK (facility_id = (SELECT casebaton.current_facility()))',tbl);
    END LOOP;
END
$scope$;

-- Each installed facility gets the service identity that leases email jobs.
DO $notifier$
DECLARE
    site uuid;
BEGIN
    FOR site IN SELECT id FROM facility LOOP
        PERFORM set_config('app.facility', site::text, true);
        INSERT INTO staff (facility_id,issuer,subject,principal_kind)
        VALUES (site,'urn:casebaton:service','notifier','service') ON CONFLICT DO NOTHING;
    END LOOP;
    PERFORM set_config('app.facility', '', true);
END
$notifier$;

-- Raise 42501 unless the caller is an active site administrator who is not acting on themselves.
CREATE FUNCTION require_member_admin(actor uuid, member uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, casebaton, pg_temp AS $$
BEGIN
    IF NOT staff_allowed(actor,'manage_membership','facility',current_facility()) THEN
        RAISE EXCEPTION 'membership administration is not permitted' USING ERRCODE = '42501';
    END IF;
    IF member IS NOT NULL AND member = actor THEN
        RAISE EXCEPTION 'administrators cannot change their own membership' USING ERRCODE = '42501';
    END IF;
    IF member IS NOT NULL AND NOT EXISTS (
        SELECT FROM staff WHERE facility_id = current_facility() AND id = member AND principal_kind = 'staff'
    ) THEN
        RAISE EXCEPTION 'member not found' USING ERRCODE = 'P0002';
    END IF;
END
$$;

-- Add the role's missing grants. A practice role needs the practice it covers.
CREATE FUNCTION assign_member_role(actor uuid, member uuid, role text, practice uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    site uuid := current_facility();
    added integer;
BEGIN
    PERFORM require_member_admin(actor, member);
    IF NOT EXISTS (SELECT FROM role_capabilities(role)) THEN
        RAISE EXCEPTION 'unknown role' USING ERRCODE = '22023';
    END IF;
    IF (role = 'funding_liaison') <> (practice IS NOT NULL) THEN
        RAISE EXCEPTION 'practice roles need a practice' USING ERRCODE = '22023';
    END IF;
    INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,practice_id,granted_by,valid_from)
    SELECT site, member, r.capability, role, r.scope_kind, practice, actor, clock_timestamp()
    FROM role_capabilities(role) r
    WHERE NOT EXISTS (
        SELECT FROM staff_grant g
        WHERE (g.facility_id,g.staff_id,g.capability,g.role_code) = (site,member,r.capability,role)
          AND g.revoked_at IS NULL AND g.practice_id IS NOT DISTINCT FROM practice
          AND (g.valid_until IS NULL OR g.valid_until > clock_timestamp())
    );
    GET DIAGNOSTICS added = ROW_COUNT;
    RETURN added;
END
$$;

-- Revoke every live grant the member holds under this role, whatever created it.
CREATE FUNCTION remove_member_role(actor uuid, member uuid, role text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    removed integer;
BEGIN
    PERFORM require_member_admin(actor, member);
    UPDATE staff_grant SET revoked_at = clock_timestamp(), revoked_by = actor
    WHERE facility_id = current_facility() AND staff_id = member AND role_code = role AND revoked_at IS NULL;
    GET DIAGNOSTICS removed = ROW_COUNT;
    RETURN removed;
END
$$;

-- Suspension ends the member's sessions at once. Restoring them keeps their grants.
CREATE FUNCTION set_member_active(actor uuid, member uuid, active boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, casebaton, pg_temp AS $$
BEGIN
    PERFORM require_member_admin(actor, member);
    UPDATE staff SET inactive_at = CASE WHEN active THEN NULL ELSE coalesce(inactive_at, clock_timestamp()) END
    WHERE facility_id = current_facility() AND id = member;
    IF NOT active THEN
        UPDATE staff_session SET revoked_at = clock_timestamp()
        WHERE facility_id = current_facility() AND staff_id = member AND revoked_at IS NULL;
    END IF;
END
$$;

CREATE FUNCTION save_member_profile(actor uuid, member uuid, name text, address text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, casebaton, pg_temp AS $$
BEGIN
    -- An administrator may correct their own name and email. Grants and status still exclude them.
    PERFORM require_member_admin(actor, NULL);
    IF NOT EXISTS (SELECT FROM staff WHERE facility_id = current_facility() AND id = member AND principal_kind = 'staff') THEN
        RAISE EXCEPTION 'member not found' USING ERRCODE = 'P0002';
    END IF;
    INSERT INTO staff_profile (facility_id,staff_id,display_name,email,updated_by)
    VALUES (current_facility(), member, name, nullif(lower(btrim(address)),''), actor)
    ON CONFLICT (facility_id,staff_id) DO UPDATE
        SET display_name = EXCLUDED.display_name, email = EXCLUDED.email,
            updated_by = EXCLUDED.updated_by, updated_at = clock_timestamp();
END
$$;

CREATE FUNCTION invite_member(actor uuid, address text, name text, role text, practice uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    invitation uuid;
BEGIN
    PERFORM require_member_admin(actor, NULL);
    IF NOT EXISTS (SELECT FROM role_capabilities(role)) OR (role = 'funding_liaison') <> (practice IS NOT NULL) THEN
        RAISE EXCEPTION 'choose a role, and a practice for practice roles' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT FROM staff_profile WHERE facility_id = current_facility() AND lower(email) = lower(btrim(address))) THEN
        RAISE EXCEPTION 'this email already belongs to a member' USING ERRCODE = '23505';
    END IF;
    INSERT INTO staff_invitation (facility_id,email,display_name,role_code,practice_id,invited_by)
    VALUES (current_facility(), lower(btrim(address)), btrim(name), role, practice, actor)
    RETURNING id INTO invitation;
    RETURN invitation;
END
$$;

CREATE FUNCTION withdraw_invitation(actor uuid, invitation uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, casebaton, pg_temp AS $$
BEGIN
    PERFORM require_member_admin(actor, NULL);
    UPDATE staff_invitation SET withdrawn_by = actor, withdrawn_at = clock_timestamp()
    WHERE facility_id = current_facility() AND id = invitation AND accepted_at IS NULL AND withdrawn_at IS NULL;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'invitation is not open' USING ERRCODE = 'P0002';
    END IF;
END
$$;

-- Called at sign-in after the identity provider has verified this email address.
-- The inviter must still be an administrator when the invitation is accepted.
CREATE FUNCTION accept_invitation(idp text, sub text, address text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    site uuid := current_facility();
    inv staff_invitation;
    member uuid;
BEGIN
    IF EXISTS (SELECT FROM staff WHERE facility_id = site AND issuer = idp AND subject = sub) THEN
        RETURN NULL;
    END IF;
    SELECT * INTO inv FROM staff_invitation
    WHERE facility_id = site AND lower(email) = lower(btrim(address))
      AND accepted_at IS NULL AND withdrawn_at IS NULL AND expires_at > clock_timestamp()
    FOR UPDATE;
    IF NOT FOUND OR NOT staff_allowed(inv.invited_by,'manage_membership','facility',site) THEN
        RETURN NULL;
    END IF;
    INSERT INTO staff (facility_id,issuer,subject) VALUES (site, idp, sub) RETURNING id INTO member;
    INSERT INTO staff_profile (facility_id,staff_id,display_name,email,updated_by)
    VALUES (site, member, inv.display_name, inv.email, inv.invited_by);
    INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,practice_id,granted_by,valid_from)
    SELECT site, member, r.capability, inv.role_code, r.scope_kind, inv.practice_id, inv.invited_by, clock_timestamp()
    FROM role_capabilities(inv.role_code) r;
    UPDATE staff_invitation SET accepted_staff_id = member, accepted_at = clock_timestamp()
    WHERE (facility_id,id) = (site, inv.id);
    INSERT INTO audit_event (facility_id,principal_id,purpose,action,object_kind,object_ref,outcome,correlation_id)
    VALUES (site, member, 'site administration', 'accept_invitation', 'staff_invitation', inv.id::text, 'recorded', gen_random_uuid());
    RETURN member;
END
$$;

-- Newest first. The caller pages with the last row's time and ID.
CREATE FUNCTION read_audit(actor uuid, before_at timestamptz, before_id uuid, max_rows integer)
RETURNS TABLE (id uuid, occurred_at timestamptz, principal_id uuid, subject text, display_name text,
               purpose text, action text, object_kind text, object_ref text, outcome text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, casebaton, pg_temp AS $$
BEGIN
    IF NOT staff_allowed(actor,'view_audit','facility',current_facility()) THEN
        RAISE EXCEPTION 'audit reading is not permitted' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
    SELECT e.id, e.occurred_at, e.principal_id, s.subject::text, p.display_name::text,
           e.purpose::text, e.action::text, e.object_kind::text, e.object_ref::text, e.outcome::text
    FROM audit_event e
    JOIN staff s ON (s.facility_id,s.id) = (e.facility_id,e.principal_id)
    LEFT JOIN staff_profile p ON (p.facility_id,p.staff_id) = (e.facility_id,e.principal_id)
    WHERE e.facility_id = current_facility()
      AND (before_at IS NULL OR (e.occurred_at,e.id) < (before_at,before_id))
    ORDER BY e.occurred_at DESC, e.id DESC
    LIMIT least(greatest(max_rows,1),200);
END
$$;

REVOKE EXECUTE ON FUNCTION require_member_admin(uuid,uuid), assign_member_role(uuid,uuid,text,uuid),
    remove_member_role(uuid,uuid,text), set_member_active(uuid,uuid,boolean),
    save_member_profile(uuid,uuid,text,text), invite_member(uuid,text,text,text,uuid),
    withdraw_invitation(uuid,uuid), accept_invitation(text,text,text),
    read_audit(uuid,timestamptz,uuid,integer) FROM PUBLIC;
CREATE INDEX audit_newest ON audit_event (facility_id,occurred_at DESC,id DESC);
