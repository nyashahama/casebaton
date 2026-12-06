SET LOCAL search_path = casebaton, public;

-- A capacity check can become stale while the opening's version stays the same.
CREATE VIEW opening_review WITH (security_invoker=true) AS
SELECT n.facility_id,n.id,n.version,n.state,n.usable_until,e.session_id,e.room_id,e.slot,s.surgeon_id,
       provider.source_ref AS provider_ref,cap.id AS observation_id,cap.observed_at,src.owner_id,
       (lower(e.slot) AT TIME ZONE f.timezone)::date AS service_date,
       r.displaced_case_id,
       CASE
           WHEN n.state <> 'staffed' OR n.usable_until <= statement_timestamp() THEN 'opening_unavailable'
           WHEN NOT ep.active OR ep.source_id <> s.source_id OR src.list_max_age IS NULL
                OR cap.observed_at > statement_timestamp()
                OR cap.observed_at + src.list_max_age <= statement_timestamp() THEN 'source_stale'
           WHEN s.surgeon_id IS NULL OR e.room_id <> s.room_id OR NOT s.slot @> e.slot THEN 'capacity_needs_review'
           WHEN EXISTS (SELECT FROM source_issue i
                WHERE (i.facility_id,i.session_id)=(s.facility_id,s.id) AND i.resolved_at IS NULL
                  AND (i.booking_id IS NULL OR i.booking_id=displaced.booking_id)) THEN 'source_issue'
           WHEN EXISTS (
               SELECT FROM booking b
               JOIN booking_observation current ON (current.facility_id,current.id)=(b.facility_id,b.current_observation_id)
               WHERE b.facility_id=n.facility_id AND current.disposition='booked' AND current.slot && e.slot
                 AND (current.room_id=e.room_id OR current.surgeon_id=s.surgeon_id)
           ) THEN 'capacity_occupied'
       END AS hold_reason
FROM opening n
JOIN capacity_release r ON (r.facility_id,r.id)=(n.facility_id,n.release_id)
JOIN booking_endpoint e ON (e.facility_id,e.id)=(n.facility_id,n.destination_endpoint_id)
LEFT JOIN booking_endpoint displaced ON (displaced.facility_id,displaced.id)=(r.facility_id,r.displaced_endpoint_id)
JOIN theatre_session s ON (s.facility_id,s.id)=(e.facility_id,e.session_id)
JOIN facility f ON f.id=n.facility_id
JOIN source_observation cap ON (cap.facility_id,cap.id)=(e.facility_id,e.source_observation_id)
JOIN source_epoch ep ON (ep.facility_id,ep.id)=(cap.facility_id,cap.epoch_id)
JOIN source_system src ON (src.facility_id,src.id)=(s.facility_id,s.source_id)
LEFT JOIN facility_resource provider ON (provider.facility_id,provider.id)=(s.facility_id,s.surgeon_id);

-- Hold the version, source and policy through the evidence write without granting writes to site settings.
CREATE FUNCTION lock_opening_funding(opening_key uuid, proof_issuer text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    site uuid := current_facility();
    list_epoch uuid;
    policy_key uuid;
BEGIN
    SELECT obs.epoch_id INTO list_epoch
    FROM opening n
    JOIN booking_endpoint e ON (e.facility_id,e.id)=(n.facility_id,n.destination_endpoint_id)
    JOIN theatre_session s ON (s.facility_id,s.id)=(e.facility_id,e.session_id)
    JOIN source_observation obs ON (obs.facility_id,obs.id)=(e.facility_id,e.source_observation_id)
    WHERE (n.facility_id,n.id)=(site,opening_key)
    FOR SHARE OF n,s;
    IF NOT FOUND THEN RETURN false; END IF;

    SELECT policy_id INTO policy_key FROM site_control WHERE facility_id=site FOR SHARE;
    PERFORM FROM source_epoch ep
    JOIN source_system src ON (src.facility_id,src.id)=(ep.facility_id,ep.source_id)
    WHERE ep.facility_id=site AND (ep.id=list_epoch OR EXISTS (
        SELECT FROM funding_authority authority
        WHERE (authority.facility_id,authority.policy_id,authority.source_id,authority.issuer)=
              (site,policy_key,ep.source_id,proof_issuer)
    ))
    ORDER BY ep.id FOR SHARE OF ep,src;
    RETURN true;
END
$$;

REVOKE ALL ON FUNCTION lock_opening_funding(uuid,text) FROM PUBLIC;
