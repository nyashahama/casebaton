-- The schema owner applies a hospital-approved profile in a single transaction.
-- All references below resolve within the configured facility. A missing owner,
-- practice or source raises a constraint error and rolls back the entire setup.
DO $provision$
DECLARE
    p jsonb := current_setting('casebaton.site_profile')::jsonb;
    site uuid := current_facility();
    approver uuid;
    policy uuid;
    fingerprint text := encode(sha256(convert_to(p::text,'UTF8')),'hex');
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(site::text, 0));
    IF EXISTS (SELECT FROM facility WHERE id=site) THEN
        IF EXISTS (SELECT FROM audit_event WHERE facility_id=site AND action='provision_facility'
                   AND object_kind='site_profile' AND object_ref=fingerprint) THEN
            RETURN;
        END IF;
        RAISE EXCEPTION 'Facility already exists with a different initial profile';
    END IF;
    IF NOT EXISTS (SELECT FROM pg_timezone_names WHERE name=p->>'timezone') THEN
        RAISE EXCEPTION 'Unknown facility timezone';
    END IF;
    INSERT INTO facility(id,code,timezone) VALUES (site,p->>'code',p->>'timezone');
    INSERT INTO staff(facility_id,issuer,subject)
        SELECT site,p->>'issuer',subject FROM jsonb_array_elements_text(p->'staff') subject;
    SELECT id INTO STRICT approver FROM staff WHERE facility_id=site AND issuer=p->>'issuer' AND subject=p->>'approvedBy';
    INSERT INTO staff(facility_id,issuer,subject,principal_kind)
        VALUES(site,'urn:casebaton:service','offer-expiry','service'),
              (site,'urn:casebaton:service','notifier','service');
    INSERT INTO site_policy(facility_id,revision,effective_from,approved_by,rules)
        VALUES(site,1,now(),approver,p->'rules') RETURNING id INTO policy;
    INSERT INTO site_control(facility_id,policy_id,imports_enabled,changed_by) VALUES(site,policy,true,approver);
    INSERT INTO practice(facility_id,reference)
        SELECT site,ref FROM jsonb_array_elements_text(p->'practices') ref;
    INSERT INTO facility_resource(facility_id,resource_kind,source_ref)
        SELECT site,r.kind,r.ref FROM jsonb_to_recordset(p->'resources') r(kind text,ref text);
    INSERT INTO source_system(facility_id,namespace,owner_id,deputy_id,list_max_age)
        SELECT site,r.namespace,
            (SELECT id FROM staff WHERE facility_id=site AND issuer=p->>'issuer' AND subject=r.owner),
            (SELECT id FROM staff WHERE facility_id=site AND issuer=p->>'issuer' AND subject=r.deputy),
            make_interval(mins=>r."maxAgeMinutes")
        FROM jsonb_to_recordset(p->'sources') r(namespace text,owner text,deputy text,"maxAgeMinutes" int);
    INSERT INTO source_epoch(facility_id,source_id,epoch_key,active,approved_by)
        SELECT site,s.id,r.epoch,true,approver
        FROM jsonb_to_recordset(p->'sources') r(namespace text,epoch text)
        JOIN source_system s ON s.facility_id=site AND s.namespace=r.namespace;
    INSERT INTO funding_authority(facility_id,policy_id,source_id,issuer,max_age)
        SELECT site,policy,(SELECT id FROM source_system WHERE facility_id=site AND namespace=r.source),r.issuer,
            make_interval(mins=>r."maxAgeMinutes")
        FROM jsonb_to_recordset(p->'fundingAuthorities') r(source text,issuer text,"maxAgeMinutes" int);
    INSERT INTO staff_grant(facility_id,staff_id,role_code,capability,scope_kind,practice_id,source_id,granted_by,valid_from)
        SELECT site,(SELECT id FROM staff WHERE facility_id=site AND issuer=p->>'issuer' AND subject=r.subject),
            r.role,cap,r.scope,
            CASE WHEN r.scope='practice' THEN (SELECT id FROM practice WHERE facility_id=site AND reference=r.target) END,
            CASE WHEN r.scope='source' THEN (SELECT id FROM source_system WHERE facility_id=site AND namespace=r.target) END,
            approver,now()
        FROM jsonb_to_recordset(p->'grants') r(subject text,role text,scope text,target text,capabilities jsonb)
        CROSS JOIN LATERAL jsonb_array_elements_text(r.capabilities) cap;
    INSERT INTO staff_profile(facility_id,staff_id,display_name,email,updated_by)
        SELECT site,(SELECT id FROM staff WHERE facility_id=site AND issuer=p->>'issuer' AND subject=r.subject),
            r.name,nullif(lower(btrim(r.email)),''),approver
        FROM jsonb_to_recordset(coalesce(p->'profiles','[]')) r(subject text,name text,email text);
    INSERT INTO audit_event(facility_id,principal_id,purpose,action,object_kind,object_ref,outcome,correlation_id)
        VALUES(site,approver,p->>'approvalRef','provision_facility','site_profile',fingerprint,'recorded',gen_random_uuid());
END
$provision$;
