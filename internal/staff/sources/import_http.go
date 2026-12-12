package sources

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"regexp"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

const ImportOperation = "import_list"

type ImportReply struct {
	CommandID string `json:"commandId"`
	ImportID  string `json:"importId"`
	StatusURL string `json:"statusUrl"`
}

type ImportBatch struct {
	ImportID          string         `json:"importId"`
	Session           string         `json:"sessionId"`
	SessionUUID       string         `json:"sessionUuid"`
	SourceID          string         `json:"sourceId"`
	VisibleRows       *int           `json:"visibleRows,omitempty"`
	ReleasedRows      *int           `json:"releasedRows,omitempty"`
	SubmittedRevision int64          `json:"submittedRevision"`
	State             string         `json:"state"`
	PublishedRevision *int64         `json:"publishedRevision"`
	Problem           *importProblem `json:"problem"`
}

var importUUID = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

// Store one accepted upload and its receipt before the worker reads the file.
func ImportList(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	key, err := importIdempotencyKey(r)
	if err != nil {
		return core.Reply{}, err
	}
	manifest, raw, err := readImportBody(r)
	if err != nil {
		var sizeError *http.MaxBytesError
		if errors.Is(err, errImportTooLarge) || errors.As(err, &sizeError) {
			return core.Reply{}, core.Problem(http.StatusRequestEntityTooLarge, "upload_too_large")
		}
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "invalid_manifest")
	}
	if manifest.Facility != a.FacilityCode {
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "facility_mismatch")
	}

	ctx := r.Context()
	var sourceID string
	err = tx.QueryRowContext(ctx, `
		SELECT id FROM source_system WHERE facility_id = $1 AND namespace = $2
	`, a.FacilityID, manifest.Source).Scan(&sourceID)
	if errors.Is(err, sql.ErrNoRows) {
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	}
	if err != nil {
		return core.Reply{}, err
	}
	if err := core.RequireSource(ctx, tx, a, ImportOperation, sourceID); err != nil {
		return core.Reply{}, err
	}

	// Take the command lock before looking for a receipt from a concurrent retry.
	_, err = tx.ExecContext(ctx, `
		SELECT pg_advisory_xact_lock(hashtextextended(jsonb_build_array('import_list', $1::text, $2::text, $3::text)::text, 0))
	`, a.FacilityID, a.StaffID, key)
	if err != nil {
		return core.Reply{}, err
	}
	fileDigest := sha256.Sum256(raw)
	intent := ImportRequestDigest(manifest, fileDigest)
	result, originalIntent, err := readImportReceipt(ctx, tx, a, key)
	switch {
	case err == nil:
		if !bytes.Equal(originalIntent, intent[:]) {
			return core.Reply{}, core.Problem(http.StatusConflict, "key_reused")
		}
		if err := auditImport(ctx, tx, a.FacilityID, a.StaffID, result.ImportID, "replay_receipt", "read", result.CommandID); err != nil {
			return core.Reply{}, err
		}
		return acceptedImport(result), nil
	case !errors.Is(err, sql.ErrNoRows):
		return core.Reply{}, err
	}

	var epochID, sessionID string
	err = tx.QueryRowContext(ctx, `
		SELECT e.id, s.id FROM source_epoch e JOIN theatre_session s USING (facility_id, source_id)
		WHERE e.facility_id = $1 AND e.source_id = $2 AND e.epoch_key = $3 AND s.session_ref = $4
	`, a.FacilityID, sourceID, manifest.Epoch, manifest.Session).Scan(&epochID, &sessionID)
	if errors.Is(err, sql.ErrNoRows) {
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "unknown_list_scope")
	}
	if err != nil {
		return core.Reply{}, err
	}
	if _, err := tx.ExecContext(ctx, "SELECT require_site_action($1, 'import')", a.FacilityID); err != nil {
		if core.IsSQLState(err, "23514") {
			return core.Reply{}, core.Problem(http.StatusConflict, "imports_paused")
		}
		return core.Reply{}, err
	}
	if _, err := tx.ExecContext(ctx, "SELECT lock_import_session($1, $2)", a.FacilityID, sessionID); err != nil {
		return core.Reply{}, err
	}
	importID, err := reserveImport(ctx, tx, a, manifest, raw, fileDigest, sourceID, epochID, sessionID)
	if err != nil {
		return core.Reply{}, err
	}
	var commandID string
	if err := tx.QueryRowContext(ctx, "SELECT gen_random_uuid()").Scan(&commandID); err != nil {
		return core.Reply{}, err
	}
	result = ImportReply{
		CommandID: commandID,
		ImportID:  importID,
		StatusURL: "/v1/facilities/" + url.PathEscape(a.FacilityCode) + "/imports/" + importID,
	}
	jsonResult, err := json.Marshal(result)
	if err != nil {
		return core.Reply{}, err
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO command_receipt
			(facility_id,id,principal_id,operation,idempotency_key,request_sha256,target_ref,import_id,result)
		VALUES ($1,$2,$3,'import_list',$4,$5,$6::text,$6::text::uuid,$7::jsonb)
	`, a.FacilityID, commandID, a.StaffID, key, intent[:], importID, jsonResult); err != nil {
		return core.Reply{}, err
	}
	if err := auditImport(ctx, tx, a.FacilityID, a.StaffID, importID, "submit", "accepted", commandID); err != nil {
		return core.Reply{}, err
	}
	return acceptedImport(result), nil
}

// Reserve both the file ID and revision or attach to the exact earlier import.
func reserveImport(ctx context.Context, tx *sql.Tx, a core.Actor, m ImportManifest, raw []byte,
	digest [sha256.Size]byte, sourceID, epochID, sessionID string) (string, error) {
	declared, _ := hex.DecodeString(m.SHA256) // The manifest validator checked the digest.
	var importID string
	var exact bool
	err := tx.QueryRowContext(ctx, `
		WITH candidates AS (
			SELECT id, conflicts_with_id,
				(file_key = $4 AND revision = $5 AND schema_version = $6 AND kind = $7
				 AND coverage = tstzrange($8, $9, '[)') AND extracted_at = $10 AND expected_rows = $11
				 AND declared_file_sha256 = $12 AND file_sha256 = $13) AS exact
			  FROM roster_import
			 WHERE (facility_id,epoch_id,session_id) = ($1,$2,$3) AND (file_key = $4 OR revision = $5)
		)
		SELECT id, exact FROM candidates WHERE exact OR conflicts_with_id IS NULL
		 ORDER BY exact DESC, conflicts_with_id NULLS FIRST, id LIMIT 1
	`, a.FacilityID, epochID, sessionID, m.File, m.Revision, m.SchemaVersion, m.Kind,
		m.WindowStart.Time, m.WindowEnd.Time, m.ExtractedAt.Time, m.RowCount, declared, digest[:]).Scan(&importID, &exact)
	if err == nil && exact {
		return importID, nil
	}
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}
	var conflictID *string
	if err == nil {
		conflictID = &importID
	}
	err = tx.QueryRowContext(ctx, `
		WITH chosen AS (SELECT gen_random_uuid() AS id)
		INSERT INTO roster_import
			(facility_id,id,source_id,epoch_id,session_id,file_key,revision,schema_version,kind,coverage,
			 extracted_at,submitted_by,expected_rows,declared_file_sha256,file_sha256,object_ref,
			 conflicts_with_id,state,problem_code)
		SELECT $1,chosen.id,$2,$3,$4,$5,$6,$7,$8,tstzrange($9,$10,'[)'),$11,$12,$13,$14,$15,
		       'db-roster/' || chosen.id::text,$16,
		       CASE WHEN $16::uuid IS NULL THEN 'received' ELSE 'rejected' END,
		       CASE WHEN $16::uuid IS NULL THEN NULL ELSE 'source_conflict' END
		  FROM chosen
		RETURNING id
	`, a.FacilityID, sourceID, epochID, sessionID, m.File, m.Revision, m.SchemaVersion, m.Kind,
		m.WindowStart.Time, m.WindowEnd.Time, m.ExtractedAt.Time, a.StaffID, m.RowCount, declared,
		digest[:], conflictID).Scan(&importID)
	if err != nil {
		return "", err
	}
	_, err = tx.ExecContext(ctx, `
		INSERT INTO roster_upload (facility_id,import_id,csv_bytes) VALUES ($1,$2,$3)
	`, a.FacilityID, importID, raw)
	return importID, err
}

func ImportStatus(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	importID := r.PathValue("import")
	if !importUUID.MatchString(importID) {
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	}
	ctx := r.Context()
	var sourceID string
	err := tx.QueryRowContext(ctx, "SELECT source_id FROM roster_import WHERE (facility_id,id) = ($1,$2)",
		a.FacilityID, importID).Scan(&sourceID)
	if errors.Is(err, sql.ErrNoRows) {
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	}
	if err != nil {
		return core.Reply{}, err
	}
	if err := requireImportRead(ctx, tx, a, sourceID); err != nil {
		return core.Reply{}, err
	}
	var result ImportBatch
	var code, field sql.NullString
	var record sql.NullInt32
	err = tx.QueryRowContext(ctx, `
		SELECT i.id,s.session_ref,s.id,i.source_id,i.revision,i.state,p.revision,i.problem_code,i.problem_record,i.problem_field,
		       summary.visible,summary.released
		FROM roster_import i
		JOIN theatre_session s ON (s.facility_id,s.id) = (i.facility_id,i.session_id)
		LEFT JOIN roster_import p ON (p.facility_id,p.id) = (s.facility_id,s.published_import_id)
		LEFT JOIN LATERAL (
			SELECT count(*) AS visible,count(*) FILTER (WHERE o.disposition IN ('cancelled','deferred')) AS released
			FROM booking_observation o JOIN booking b ON (b.facility_id,b.id)=(o.facility_id,o.booking_id)
			WHERE (o.facility_id,o.import_id)=(i.facility_id,i.id)
			  AND staff_allowed($3,'view_case','case',b.case_id)
		) summary ON i.state='published'
		WHERE (i.facility_id,i.id) = ($1,$2)
	`, a.FacilityID, importID, a.StaffID).Scan(&result.ImportID, &result.Session, &result.SessionUUID, &result.SourceID,
		&result.SubmittedRevision, &result.State, &result.PublishedRevision, &code, &record, &field,
		&result.VisibleRows, &result.ReleasedRows)
	if err != nil {
		return core.Reply{}, err
	}
	if code.Valid {
		result.Problem = &importProblem{Code: code.String, Record: int(record.Int32), Field: field.String}
	}
	if err := auditImport(ctx, tx, a.FacilityID, a.StaffID, importID, "read_status", "read", ""); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Status: http.StatusOK, Body: result}, nil
}

func ImportReceipt(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	if r.Header.Get("Command-Operation") != ImportOperation {
		return core.Reply{}, core.Problem(http.StatusBadRequest, "invalid_operation")
	}
	key, err := importIdempotencyKey(r)
	if err != nil {
		return core.Reply{}, err
	}
	result, _, err := readImportReceipt(r.Context(), tx, a, key)
	if errors.Is(err, sql.ErrNoRows) {
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	}
	if err != nil {
		return core.Reply{}, err
	}
	if err := auditImport(r.Context(), tx, a.FacilityID, a.StaffID, result.ImportID, "read_receipt", "read", result.CommandID); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Status: http.StatusOK, Body: result}, nil
}

// The receipt can only be read by the same caller with current source access.
func readImportReceipt(ctx context.Context, tx *sql.Tx, a core.Actor, key string) (ImportReply, []byte, error) {
	var result ImportReply
	var sourceID, receiptID string
	err := tx.QueryRowContext(ctx, `
		SELECT i.source_id,r.id FROM command_receipt r
		JOIN roster_import i ON (i.facility_id,i.id) = (r.facility_id,r.import_id)
		WHERE (r.facility_id,r.principal_id,r.operation,r.idempotency_key) = ($1,$2,'import_list',$3)
	`, a.FacilityID, a.StaffID, key).Scan(&sourceID, &receiptID)
	if err != nil {
		return result, nil, err
	}
	if err := requireImportRead(ctx, tx, a, sourceID); err != nil {
		return result, nil, err
	}
	var raw, digest []byte
	err = tx.QueryRowContext(ctx, `
		SELECT result, request_sha256 FROM command_receipt WHERE (facility_id,id) = ($1,$2)
	`, a.FacilityID, receiptID).Scan(&raw, &digest)
	if err == nil {
		err = json.Unmarshal(raw, &result)
	}
	return result, digest, err
}

func requireImportRead(ctx context.Context, tx *sql.Tx, a core.Actor, sourceID string) error {
	err := core.RequireSource(ctx, tx, a, ImportOperation, sourceID)
	var denied core.RequestError
	if errors.As(err, &denied) && denied.Status == http.StatusForbidden {
		return core.Problem(http.StatusNotFound, "not_found")
	}
	return err
}

func acceptedImport(result ImportReply) core.Reply {
	return core.Reply{
		Status: http.StatusAccepted, Body: result,
		Header: http.Header{"Location": []string{result.StatusURL}},
	}
}

func importIdempotencyKey(r *http.Request) (string, error) {
	keys := r.Header.Values("Idempotency-Key")
	if len(keys) != 1 || !core.ValidKey(keys[0]) {
		return "", core.Problem(http.StatusBadRequest, "invalid_idempotency_key")
	}
	return keys[0], nil
}

func auditImport(ctx context.Context, tx *sql.Tx, facilityID, actorID, importID, action, outcome, commandID string) error {
	_, err := tx.ExecContext(ctx, `
		INSERT INTO audit_event (facility_id,principal_id,purpose,action,object_kind,object_ref,outcome,command_id,correlation_id)
		VALUES ($1,$2,'operating list',$3,'roster_import',$4::text,$5,NULLIF($6,'')::uuid,coalesce(NULLIF($6,'')::uuid,$4::text::uuid))
	`, facilityID, actorID, action, importID, outcome, commandID)
	return err
}
