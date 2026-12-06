SET LOCAL search_path = casebaton, pg_catalog;

-- Hold the records that gave this person access until their request commits.
-- The app can ask this question without gaining permission to edit a grant.
CREATE FUNCTION staff_allowed(actor uuid, action text, scope text, target uuid)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    site uuid := current_facility();
    case_practice uuid;
    grant_scope text;
BEGIN
    IF scope = 'case' THEN
        SELECT practice_id INTO case_practice FROM operative_case WHERE facility_id=site AND id=target;
        IF NOT FOUND THEN RETURN false; END IF;
    END IF;
    -- Prefer a whole-facility grant when more than one grant covers the case.
    SELECT g.scope_kind INTO grant_scope FROM staff_grant g
    JOIN staff s ON (s.facility_id,s.id)=(g.facility_id,g.staff_id)
    WHERE g.facility_id=site AND g.staff_id=actor AND g.capability=action
      AND s.inactive_at IS NULL AND g.revoked_at IS NULL AND g.valid_from<=clock_timestamp()
      AND (g.valid_until IS NULL OR g.valid_until>clock_timestamp())
      AND CASE scope
          WHEN 'any' THEN true
          WHEN 'facility' THEN g.scope_kind='facility' AND target=site
          WHEN 'source' THEN g.scope_kind='facility' OR (g.scope_kind='source' AND g.source_id=target)
          WHEN 'case' THEN g.scope_kind='facility' OR g.case_id=target OR g.practice_id=case_practice
          ELSE false END
    ORDER BY (g.scope_kind='facility') DESC, g.id LIMIT 1 FOR SHARE OF g,s;
    IF NOT FOUND THEN RETURN false; END IF;
    IF scope='case' AND (grant_scope<>'facility' OR action='verify_funding') THEN
        -- A practice grant needs a current assignment. Funding needs the funding duty.
        PERFORM id FROM case_assignment WHERE facility_id=site AND staff_id=actor AND case_id=target
            AND assigned_at<=clock_timestamp() AND ended_at IS NULL AND (action<>'verify_funding' OR duty='funding')
            ORDER BY id LIMIT 1 FOR SHARE;
        RETURN FOUND;
    END IF;
    RETURN true;
END
$$;
REVOKE ALL ON FUNCTION staff_allowed(uuid,text,text,uuid) FROM PUBLIC;
