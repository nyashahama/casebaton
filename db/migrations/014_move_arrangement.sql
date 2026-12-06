SET LOCAL search_path = casebaton, public;

-- Check the operative case so that two source aliases for one booking count once.
CREATE FUNCTION has_other_current_booking(facility_key uuid, case_key uuid, expected_booking uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, casebaton, pg_temp AS $$
    SELECT EXISTS (
        SELECT FROM booking b
        JOIN booking_observation o ON (o.facility_id,o.id)=(b.facility_id,b.current_observation_id)
        WHERE (b.facility_id,b.case_id)=(facility_key,case_key)
          AND b.id IS DISTINCT FROM expected_booking AND o.disposition='booked'
    );
$$;
REVOKE ALL ON FUNCTION has_other_current_booking(uuid,uuid,uuid) FROM PUBLIC;

-- Every terminal outcome must agree with the whole current case arrangement before claims clear.
CREATE FUNCTION check_move_arrangement() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, casebaton, pg_temp AS $$
DECLARE
    expected_booking uuid;
BEGIN
    SELECT e.booking_id INTO expected_booking
    FROM move_reconciliation r
    JOIN booking_endpoint e ON (e.facility_id,e.id)=(r.facility_id,CASE NEW.state
        WHEN 'confirmed' THEN r.destination_endpoint_id
        WHEN 'not_applied' THEN r.origin_endpoint_id
        WHEN 'superseded' THEN r.final_arrangement_endpoint_id
    END)
    WHERE (r.facility_id,r.id)=(NEW.facility_id,NEW.reconciliation_id);

    IF has_other_current_booking(NEW.facility_id,NEW.case_id,expected_booking) THEN
        RAISE EXCEPTION 'terminal reconciliation contradicts another current booking for this case'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER booking_move_verify_arrangement BEFORE UPDATE OF state ON booking_move
FOR EACH ROW WHEN (NEW.state IN ('confirmed','not_applied','superseded'))
EXECUTE FUNCTION check_move_arrangement();
