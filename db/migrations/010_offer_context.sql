SET LOCAL search_path = casebaton, public;

-- Do not let publication replace either observed slot while an offer is being formed.
CREATE FUNCTION lock_offer_context(opening_key uuid, case_key uuid, origin_key uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    site uuid := current_facility();
    destination_session uuid;
    destination_source uuid;
    origin_source uuid;
BEGIN
    SELECT e.session_id,e.source_observation_id INTO destination_session,destination_source
    FROM opening n
    JOIN booking_endpoint e ON (e.facility_id,e.id)=(n.facility_id,n.destination_endpoint_id)
    WHERE (n.facility_id,n.id)=(site,opening_key) FOR UPDATE OF n;
    IF NOT FOUND THEN RETURN false; END IF;

    PERFORM FROM theatre_session s WHERE s.facility_id=site AND
        (s.id=destination_session OR s.id=(
            SELECT b.session_id FROM booking_observation b WHERE (b.facility_id,b.id,b.case_id)=(site,origin_key,case_key)
        )) ORDER BY s.id FOR SHARE;
    PERFORM FROM site_control WHERE facility_id=site FOR SHARE;

    SELECT coalesce(
        (SELECT b.source_observation_id FROM booking_observation b WHERE (b.facility_id,b.id,b.case_id)=(site,origin_key,case_key)),
        (SELECT b.source_observation_id FROM booking_endpoint b WHERE (b.facility_id,b.id,b.case_id)=(site,origin_key,case_key))
    ) INTO origin_source;

    -- A policy change or source shutdown must wait for this decision or take effect first.
    PERFORM FROM source_epoch ep JOIN source_system src ON (src.facility_id,src.id)=(ep.facility_id,ep.source_id)
    WHERE ep.facility_id=site AND ep.id IN (
        SELECT o.epoch_id FROM source_observation o WHERE o.facility_id=site AND (
            o.id IN (destination_source,origin_source) OR EXISTS (
                SELECT FROM readiness_evidence r WHERE (r.facility_id,r.case_id,r.opening_id,r.source_observation_id)=
                      (site,case_key,opening_key,o.id)
            )
        )
    ) ORDER BY ep.id FOR SHARE OF ep,src;
    RETURN true;
END
$$;
REVOKE ALL ON FUNCTION lock_offer_context(uuid,uuid,uuid) FROM PUBLIC;
