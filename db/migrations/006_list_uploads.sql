SET LOCAL search_path = casebaton, public;

-- The worker resumes from the exact bytes accepted with the command receipt.
CREATE TABLE roster_upload (
    facility_id uuid NOT NULL,
    import_id uuid NOT NULL,
    csv_bytes bytea NOT NULL CHECK (octet_length(csv_bytes) <= 2097152),
    PRIMARY KEY (facility_id, import_id),
    FOREIGN KEY (facility_id, import_id) REFERENCES roster_import (facility_id, id)
);
ALTER TABLE roster_upload ENABLE ROW LEVEL SECURITY;
ALTER TABLE roster_upload FORCE ROW LEVEL SECURITY;
CREATE POLICY facility_scope ON roster_upload
    USING (facility_id = (SELECT current_facility()))
    WITH CHECK (facility_id = (SELECT current_facility()));
CREATE TRIGGER keep_history BEFORE UPDATE OR DELETE ON roster_upload
FOR EACH ROW EXECUTE FUNCTION reject_change();

CREATE INDEX roster_import_pending ON roster_import (facility_id, received_at, id)
    WHERE state = 'received';

-- Use the publication lock without granting writes to the session pointer.
CREATE FUNCTION lock_import_session(f uuid, s uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, casebaton, pg_temp AS $$
BEGIN
    PERFORM FROM theatre_session
        WHERE (facility_id, id) = (f, s) AND f = current_facility()
        FOR NO KEY UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'list session not found' USING ERRCODE = 'P0002';
    END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION lock_import_session(uuid, uuid) FROM PUBLIC;

-- A new identity review needs a foreign-key lock on its source entity.
-- Hold the existing keys until the worker has checked and published the file.
CREATE FUNCTION lock_import_links(f uuid, epoch uuid, namespace text, rows jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, casebaton, pg_temp AS $$
BEGIN
    PERFORM FROM jsonb_to_recordset(rows) AS i("Booking" text,"Case" text,"Issuer" text,"Person" text)
        CROSS JOIN LATERAL (VALUES ('booking',namespace,i."Booking"),('case',namespace,i."Case"),
                                   ('patient',i."Issuer",i."Person")) k(kind,issuer,key)
        JOIN source_entity e ON (e.facility_id,e.epoch_id,e.entity_kind,e.issuer,e.external_key) =
            (f,epoch,k.kind,k.issuer,k.key)
        WHERE f = current_facility()
        ORDER BY e.id FOR UPDATE OF e;
END;
$$;
REVOKE EXECUTE ON FUNCTION lock_import_links(uuid,uuid,text,jsonb) FROM PUBLIC;
