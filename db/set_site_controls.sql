-- Run as the schema owner with the named facility, approver and observed control revision.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = casebaton, pg_catalog;
SELECT set_config('app.facility', :'facility_id', true);

WITH changed AS (
    UPDATE site_control c SET
        imports_enabled=:'imports'::boolean, offers_enabled=:'offers'::boolean,
        booking_enabled=:'booking'::boolean, contact_enabled=:'contact'::boolean,
        export_enabled=:'exports'::boolean, changed_by=s.id, changed_at=clock_timestamp(),
        booking_mode=CASE WHEN :'booking'::boolean THEN 'staff_mediated' ELSE 'readiness_only' END
    FROM staff s,site_policy p
    WHERE c.facility_id=current_facility() AND (s.facility_id,s.id)=(c.facility_id,:'approver_id'::uuid)
      AND s.principal_kind='staff' AND s.inactive_at IS NULL
      AND (p.facility_id,p.id)=(c.facility_id,c.policy_id) AND p.revision=:'policy_revision'::bigint
      AND c.changed_at=:'expected_changed_at'::timestamptz AND c.booking_mode<>'adapter_mediated'
      AND (NOT :'exports'::boolean OR EXISTS (SELECT FROM retention_rule r
          WHERE (r.facility_id,r.policy_id)=(c.facility_id,c.policy_id) AND r.data_class='case_export'))
    RETURNING c.*
), logged AS (
    INSERT INTO audit_event(facility_id,principal_id,purpose,action,object_kind,object_ref,outcome,correlation_id)
    SELECT c.facility_id,c.changed_by,:'approval_ref','set_site_controls','site_control',c.facility_id::text,
           (to_jsonb(c)-'facility_id'-'changed_by')::text,gen_random_uuid()
    FROM changed c RETURNING id
)
-- With no changed row, psql stops at \gset and the transaction rolls back.
SELECT c.changed_at, logged.id AS audit_id FROM changed c CROSS JOIN logged
\gset
COMMIT;
\echo Recorded site controls at :changed_at with audit :audit_id
