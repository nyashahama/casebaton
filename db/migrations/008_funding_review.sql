SET LOCAL search_path = casebaton, public;

-- A new import can put the list on hold without changing the case version.
CREATE FUNCTION lock_funding_list(case_key uuid, booking_key uuid, proof_issuer text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    site uuid := current_facility();
    session_key uuid;
    list_epoch uuid;
    policy_key uuid;
BEGIN
    -- Publication takes the session lock before it changes any booking.
    SELECT s.id,o.epoch_id INTO session_key,list_epoch
    FROM booking b
    JOIN booking_observation ob ON (ob.facility_id,ob.id) = (b.facility_id,b.current_observation_id)
    JOIN source_observation o ON (o.facility_id,o.id) = (ob.facility_id,ob.source_observation_id)
    JOIN theatre_session s ON (s.facility_id,s.id) = (ob.facility_id,ob.session_id)
    WHERE (b.facility_id,b.id,b.case_id) = (site,booking_key,case_key)
    FOR SHARE OF s;
    IF NOT FOUND THEN RETURN NULL; END IF;

    -- Pin the policy and the current source settings until the save finishes.
    SELECT policy_id INTO policy_key FROM site_control WHERE facility_id = site FOR SHARE;
    IF NOT FOUND THEN RETURN NULL; END IF;
    PERFORM FROM source_epoch ep
    JOIN source_system src ON (src.facility_id,src.id) = (ep.facility_id,ep.source_id)
    WHERE ep.facility_id = site AND (ep.id = list_epoch OR EXISTS (
        SELECT FROM funding_authority authority
        WHERE (authority.facility_id,authority.policy_id,authority.source_id,authority.issuer) =
              (site,policy_key,ep.source_id,proof_issuer)
    ))
    ORDER BY ep.id FOR SHARE OF ep,src;
    -- A manual correction also takes the booking lock before updating the case.
    PERFORM FROM booking b
    JOIN booking_observation ob ON (ob.facility_id,ob.id) = (b.facility_id,b.current_observation_id)
    JOIN source_observation o ON (o.facility_id,o.id) = (ob.facility_id,ob.source_observation_id)
    WHERE (b.facility_id,b.id,b.case_id,ob.session_id,o.epoch_id) =
          (site,booking_key,case_key,session_key,list_epoch)
    FOR SHARE OF b;
    IF NOT FOUND THEN RETURN NULL; END IF;
    RETURN session_key;
END
$$;

REVOKE ALL ON FUNCTION lock_funding_list(uuid,uuid,text) FROM PUBLIC;
