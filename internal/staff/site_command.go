package staff

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
)

// These commands use a facility-wide grant. Check it again before returning a saved receipt.
func requireFacilityCommand(r *http.Request, tx *sql.Tx, a Actor, operation string) error {
	ok, err := hasFacility(r.Context(), tx, a, operation)
	if err == nil && !ok {
		return problem(http.StatusForbidden, "not_permitted")
	}
	return err
}

func readCommandBody(r *http.Request, into any) error {
	kind, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || kind != "application/json" {
		return problem(http.StatusUnsupportedMediaType, "json_required")
	}
	const limit = 16 << 10
	data, err := io.ReadAll(io.LimitReader(r.Body, limit+1))
	if err != nil || len(data) > limit {
		return problem(http.StatusBadRequest, "invalid_body")
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if decoder.Decode(into) != nil || decoder.Decode(new(any)) != io.EOF {
		return problem(http.StatusBadRequest, "invalid_body")
	}
	return nil
}

type siteCommandResult struct {
	target   string
	auditRef string
	body     map[string]any
}

// The write, receipt and audit must all commit before the client gets a result.
func runSiteCommand(r *http.Request, tx *sql.Tx, a Actor, operation, objectKind string, intent any,
	write func() (siteCommandResult, error)) (Reply, error) {
	return runSiteCommandWithGrant(r, tx, a, operation, operation, objectKind, intent, write)
}

func runSiteCommandWithGrant(r *http.Request, tx *sql.Tx, a Actor, operation, grant, objectKind string, intent any,
	write func() (siteCommandResult, error)) (Reply, error) {
	if err := requireFacilityCommand(r, tx, a, grant); err != nil {
		return Reply{}, err
	}
	return runAuthorizedCommand(r, tx, a, operation, objectKind, intent, http.StatusCreated, nil, write)
}

// A scoped caller checks the target grant before using this write and replay path.
func runAuthorizedCommand(r *http.Request, tx *sql.Tx, a Actor, operation, objectKind string, intent any,
	status int, authorizeReplay func() error, write func() (siteCommandResult, error)) (Reply, error) {
	key, err := staffIdempotencyKey(r)
	if err != nil {
		return Reply{}, err
	}
	ctx := r.Context()
	data, err := json.Marshal(intent)
	if err != nil {
		return Reply{}, err
	}
	requestDigest := digest(string(data))
	// Two requests with the same caller, action and key share one command.
	_, err = tx.ExecContext(ctx, `
		SELECT pg_advisory_xact_lock(hashtextextended(jsonb_build_array($1::text,$2::text,$3::text,$4::text)::text, 89))
	`, a.FacilityID, a.StaffID, operation, key)
	if err != nil {
		return Reply{}, err
	}
	var priorDigest []byte
	var prior json.RawMessage
	err = tx.QueryRowContext(ctx, `
		SELECT request_sha256,result FROM command_receipt
		WHERE (facility_id,principal_id,operation,idempotency_key)=($1,$2,$3,$4)
	`, a.FacilityID, a.StaffID, operation, key).Scan(&priorDigest, &prior)
	switch {
	case err == nil:
		if authorizeReplay != nil {
			if err := authorizeReplay(); err != nil {
				return Reply{}, err
			}
		}
		if !bytes.Equal(priorDigest, requestDigest) {
			return Reply{}, problem(http.StatusConflict, "key_reused")
		}
		if err := auditAccess(r, tx, a, "command_receipt", "allowed"); err != nil {
			return Reply{}, err
		}
		return Reply{Status: status, Body: prior}, nil
	case !errors.Is(err, sql.ErrNoRows):
		return Reply{}, err
	}

	result, err := write()
	if err != nil {
		return Reply{}, err
	}
	var commandID string
	if err := tx.QueryRowContext(ctx, "SELECT gen_random_uuid()").Scan(&commandID); err != nil {
		return Reply{}, err
	}
	result.body["commandId"] = commandID
	body, err := json.Marshal(result.body)
	if err != nil {
		return Reply{}, err
	}
	_, err = tx.ExecContext(ctx, `
		INSERT INTO command_receipt (facility_id,id,principal_id,operation,idempotency_key,request_sha256,target_ref,result)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)
	`, a.FacilityID, commandID, a.StaffID, operation, key, requestDigest, result.target, body)
	if err != nil {
		return Reply{}, err
	}
	auditRef := result.auditRef
	if auditRef == "" {
		auditRef = result.target
	}
	_, err = tx.ExecContext(ctx, `
		INSERT INTO audit_event (facility_id,principal_id,purpose,action,object_kind,object_ref,outcome,command_id,correlation_id)
		VALUES ($1,$2,'theatre coordination',$3,$4,$5,'recorded',$6,$6)
	`, a.FacilityID, a.StaffID, operation, objectKind, auditRef, commandID)
	return Reply{Status: status, Body: json.RawMessage(body)}, err
}

func readSiteCommandReceipt(r *http.Request, tx *sql.Tx, a Actor, operation string) (Reply, error) {
	return readSiteCommandReceiptWithGrant(r, tx, a, operation, operation)
}

func readSiteCommandReceiptWithGrant(r *http.Request, tx *sql.Tx, a Actor, operation, grant string) (Reply, error) {
	key, err := staffIdempotencyKey(r)
	if err != nil {
		return Reply{}, err
	}
	if err := requireFacilityCommand(r, tx, a, grant); err != nil {
		return Reply{}, err
	}
	var body json.RawMessage
	err = tx.QueryRowContext(r.Context(), `
		SELECT result FROM command_receipt WHERE (facility_id,principal_id,operation,idempotency_key)=($1,$2,$3,$4)
	`, a.FacilityID, a.StaffID, operation, key).Scan(&body)
	if errors.Is(err, sql.ErrNoRows) {
		return Reply{}, problem(http.StatusNotFound, "not_found")
	}
	if err != nil {
		return Reply{}, err
	}
	if err := auditAccess(r, tx, a, "command_receipt", "allowed"); err != nil {
		return Reply{}, err
	}
	return Reply{Body: body}, nil
}

// A receipt retains its authorization target even if the happy path assigned the work to someone else.
func readAuthorizedReceipt(r *http.Request, tx *sql.Tx, a Actor, operation string, authorize func(string) error) (Reply, error) {
	key, err := staffIdempotencyKey(r)
	if err != nil {
		return Reply{}, err
	}
	var target string
	var body json.RawMessage
	err = tx.QueryRowContext(r.Context(), `
		SELECT target_ref,result FROM command_receipt WHERE (facility_id,principal_id,operation,idempotency_key)=($1,$2,$3,$4)
	`, a.FacilityID, a.StaffID, operation, key).Scan(&target, &body)
	if errors.Is(err, sql.ErrNoRows) {
		return Reply{}, problem(http.StatusNotFound, "not_found")
	}
	if err != nil {
		return Reply{}, err
	}
	if authorize != nil {
		if err := authorize(target); err != nil {
			return Reply{}, err
		}
	}
	if err := auditAccess(r, tx, a, "command_receipt", "allowed"); err != nil {
		return Reply{}, err
	}
	return Reply{Body: body}, nil
}
