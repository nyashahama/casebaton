package staff

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"fmt"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
)

// This exercises the staff handoff across intake, importer, clinical review, operations and outcomes.
// A synthetic hospital supplies roster exports and witnessed references after each manual decision.
func TestOpeningPilotFromIntakeToRegister(t *testing.T) {
	p := newPilotWorkflow(t)
	a, b, c := p.intakeCase("A"), p.intakeCase("B"), p.intakeCase("C")
	ab := p.linkBooking(a, "PILOT-A-ORIGINAL", a.version)
	bb := p.linkBooking(b, "PILOT-B-ORIGINAL", b.version)
	waiting := p.post("clerk", p.source+"/cases/"+c.id+"/waiting-observations", "verify-waiting-C", c.version, 201, pilotFields{
		"epochId": p.epoch, "caseRef": c.episode, "waitingListRef": c.waiting,
		"reference": "hospital/waiting/C", "observedAt": p.now(),
	})
	first := p.session("PILOT-EARLY", p.now().Add(15*time.Second).Truncate(time.Microsecond))
	second := p.session("PILOT-LATE", first.end.Add(2*time.Second))

	t.Log("Publish the original lists, then correct and clinically confirm A's side")
	p.publish(first, 1, ab.row("right", "booked"))
	p.publish(second, 1, bb.row("left", "booked"))
	p.publish(first, 2, ab.row("left", "booked"))
	issue := p.row("booker", p.source+"/issues", "items", "bookingId", ab.id)
	p.post("booker", p.source+"/issues/"+issue["issueId"].(string)+"/actions", "reconcile-A",
		pilotVersion(issue["version"]), 200, pilotFields{"action": "reconcile", "sourceRef": "hospital/A-correction"})
	task := p.row("supervisor", "/tasks", "items", "kind", "clinical_list_review")
	if task["caseId"] != a.id || task["bookingId"] != ab.id {
		t.Fatalf("mismatch did not reach A's clinician: %v", task)
	}
	review := p.get("supervisor", "/tasks/"+task["taskId"].(string))["clinicalReview"].(map[string]any)
	saved := p.post("supervisor", "/tasks/"+task["taskId"].(string)+"/actions", "confirm-A",
		pilotVersion(task["version"]), 200, pilotFields{"action": "resolve", "reason": "side verified against source",
			"bookingObservationId": review["bookingObservationId"]})
	if saved["state"] != "resolved" || saved["evidenceId"] == nil {
		t.Fatalf("corrected publication did not close clinical review: %v", saved)
	}

	t.Log("A releases capacity. Booked B accepts an earlier offer and the booker reads the hospital result")
	p.publish(first, 3, ab.row("left", "cancelled"))
	early := p.releaseAndApprove(ab, first)
	p.optIn(b)
	bMove := p.offerAndInstruct(b, early, bb.id, nil)
	// The hospital issues a new booking reference at the destination. Publish both source records.
	bNew := p.linkBooking(b, "PILOT-B-ADVANCED", p.caseVersion(b))
	p.publish(second, 2, bb.row("left", "cancelled"))
	p.publish(first, 4, ab.row("left", "cancelled"), bNew.row("left", "booked"))
	bMove = p.confirmMove(bMove, &bb, bNew)
	p.assertOpening(early, "filled")

	t.Log("Use B's vacated slot for C, whose verified origin is the waiting list")
	late := p.releaseAndApprove(bb, second)
	p.recordSlot(bMove, "origin", "staffed_opening", "successorOpeningId", late["openingId"])
	p.optIn(c)
	cMove := p.offerAndInstruct(c, late, nil, waiting["endpointId"])
	cNew := p.linkBooking(c, "PILOT-C-FIRST", p.caseVersion(c))
	p.publish(second, 3, bb.row("left", "cancelled"), cNew.row("left", "booked"))
	p.confirmMove(cMove, nil, cNew)
	p.assertOpening(late, "filled")

	t.Log("Read the operation back from the register and close the destination outcome")
	completedAt := first.start.Add(500 * time.Millisecond)
	timer := time.NewTimer(time.Until(completedAt.Add(20 * time.Millisecond)))
	defer timer.Stop()
	select {
	case <-timer.C:
	case <-t.Context().Done():
		t.Fatal(t.Context().Err())
	}
	path := "/cases/" + b.id + "/outcomes"
	current := p.get("supervisor", path)
	register := p.post("supervisor", path, "register-B", pilotVersion(current["caseVersion"]), 201,
		pilotFields{"kind": "register", "register": pilotFields{
			"sourceObservationId": p.witness("register", "operation-B"), "operationRef": "hospital/operation-B",
			"sessionId": first.id, "procedureCode": "CATARACT", "side": "left", "happenedAt": completedAt,
			"disposition": "completed", "bookingId": bNew.id, "moveId": bMove["moveId"],
		}})
	p.recordSlot(bMove, "destination", "completed", "registerRevisionId", register["registerRevisionId"])
	row := p.row("supervisor", path, "register", "registerRevisionId", register["registerRevisionId"])
	if row["bookingId"] != bNew.id || row["moveId"] != bMove["moveId"] || row["disposition"] != "completed" {
		t.Fatalf("register readback lost the advanced booking: %v", row)
	}
	slots := "/moves/" + bMove["moveId"].(string) + "/slot-dispositions"
	origin := p.row("supervisor", slots, "items", "endpointKind", "origin")
	destination := p.row("supervisor", slots, "items", "endpointKind", "destination")
	if origin["successorOpeningId"] != late["openingId"] || destination["registerRevisionId"] != register["registerRevisionId"] {
		t.Fatalf("move outcomes lost their source links: %v %v", origin, destination)
	}
}

type pilotFields = map[string]any

type pilotWorkflow struct {
	t             *testing.T
	admin, db     *sql.DB
	send          func(*http.Request) *httptest.ResponseRecorder
	cookies       map[string]*http.Cookie
	source, epoch string
}

type pilotCase struct {
	id, patient, episode, waiting, version string
}

type pilotBooking struct {
	id, reference string
	patient       pilotCase
}

type pilotSession struct {
	id, reference string
	start, end    time.Time
}

func newPilotWorkflow(t *testing.T) *pilotWorkflow {
	t.Helper()
	if os.Getenv("CASEBATON_FUNDING_TEST") != "1" {
		t.Skip("run against the disposable PostgreSQL staff fixture")
	}
	config, err := pgx.ParseConfig("")
	if err != nil {
		t.Fatal(err)
	}
	admin := stdlib.OpenDB(*config)
	config.User = "casebaton_test_runtime"
	runtime := stdlib.OpenDB(*config)
	t.Cleanup(func() { runtime.Close(); admin.Close() })
	// The template supplies site identities and resources. The scenario adds only site policy
	// and scoped grants. The test leaves the template's existing patients and bookings alone.
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,source_id,granted_by,valid_from)
		SELECT id(1),id(actor),capability,role,'source',id(22),id(13),now()
		FROM (VALUES (10,'register_intake_session','intake'),(10,'register_intake_case','intake'),
		             (10,'register_booking_identity','intake'),(10,'record_waiting_observation','intake'),
		             (12,'import_list','booker'),(12,'review_source_identity','source_reviewer'),
		             (13,'record_outcome_observation','register_reviewer')) g(actor,capability,role);
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		SELECT id(1),id(actor),capability,role,'facility',id(13),now()
		FROM (VALUES (10,'clerk'),(12,'booker'),(13,'supervisor')) g(actor,role)
		CROSS JOIN LATERAL unnest(CASE actor
			WHEN 10 THEN ARRAY['view_case','record_reserve_permission','review_opening_candidates','create_offer','record_offer_response']
			WHEN 12 THEN ARRAY['view_case','manage_task','record_release_follow_up','approve_opening',
			                   'submit_booking_move','issue_booking_instruction','reconcile_booking_move']
			WHEN 13 THEN ARRAY['view_case','manage_task','verify_clinical','verify_anaesthesia','verify_resources',
			                   'record_register_outcome','record_slot_disposition']
			END) capability;
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,practice_id,granted_by,valid_from)
		VALUES (id(1),id(11),'manage_task','funding_liaison','practice',id(21),id(13),now()),
		       (id(1),id(11),'verify_funding','funding_liaison','practice',id(21),id(13),now()),
		       (id(1),id(11),'view_case','funding_liaison','practice',id(21),id(13),now());
		INSERT INTO site_policy (facility_id,id,revision,effective_from,approved_by,rules)
		VALUES (id(1),id(820),2,now(),id(13),'{"offerWindowMinutes":30,"fundingFreshnessHours":24,
		    "readinessIssuers":{"clinical":["theatre"],"anaesthesia":["theatre"],"resources":["theatre"]},
		    "candidateReview":{"priorityOrder":["routine"],"requirements":[
		        {"kind":"clinical","maxAgeHours":24},{"kind":"anaesthesia","maxAgeHours":24},{"kind":"resources","maxAgeHours":24}]}}');
		INSERT INTO funding_authority (facility_id,policy_id,source_id,issuer,max_age)
		SELECT facility_id,id(820),source_id,issuer,max_age FROM funding_authority WHERE policy_id=id(20);
		UPDATE site_control SET policy_id=id(820),offers_enabled=true,booking_enabled=true,booking_mode='staff_mediated'
		WHERE facility_id=id(1);
	`)
	dir := testBookingJournalDir(t)
	if err := os.WriteFile(filepath.Join(dir, "generation"), []byte("1\n"), 0600); err != nil {
		t.Fatal(err)
	}
	journal, err := OpenBookingJournal(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { journal.Close() })
	site := LocalSite{FacilityID: fundingTestID(1), FacilityCode: "F1", BookingJournal: journal,
		Accounts: testStaffAccounts("clerk", "booker", "liaison", "supervisor")}
	p := &pilotWorkflow{t: t, admin: admin, db: runtime,
		source: "/sources/" + fundingTestID(22), epoch: fundingTestID(23),
		send: staffHTTPTestClient(t, Handler(runtime, site, fstest.MapFS{})), cookies: map[string]*http.Cookie{}}
	for actor, password := range site.Accounts {
		p.cookies[actor] = signInTestStaff(t, p.send, actor, password)
	}
	return p
}

func (p *pilotWorkflow) now() time.Time {
	p.t.Helper()
	var utc time.Time
	if err := p.admin.QueryRowContext(p.t.Context(), "SELECT clock_timestamp()").Scan(&utc); err != nil {
		p.t.Fatal(err)
	}
	return utc.UTC()
}

func (p *pilotWorkflow) get(actor, path string) pilotFields {
	p.t.Helper()
	return p.request(actor, "GET", path, "", "", "", nil, 200)
}

func (p *pilotWorkflow) post(actor, path, key, version string, status int, body any) pilotFields {
	p.t.Helper()
	payload, err := json.Marshal(body)
	if err != nil {
		p.t.Fatal(err)
	}
	return p.request(actor, "POST", path, key, version, "application/json", payload, status)
}

func (p *pilotWorkflow) request(actor, method, path, key, version, contentType string, body []byte, status int) pilotFields {
	p.t.Helper()
	r := httptest.NewRequest(method, "http://localhost/v1/facilities/F1"+path, bytes.NewReader(body))
	r.Header.Set("Content-Type", contentType)
	r.Header.Set("Idempotency-Key", key)
	r.Header.Set("If-Match", version)
	cookie := p.cookies[actor]
	r.Header.Set("X-CSRF-Token", csrfToken(cookie.Value))
	r.AddCookie(cookie)
	reply := p.send(r)
	if reply.Code != status {
		p.t.Fatalf("%s %s %s (%s): got %d, want %d: %s", actor, method, path, key, reply.Code, status, reply.Body)
	}
	var result pilotFields
	if err := json.Unmarshal(reply.Body.Bytes(), &result); err != nil {
		p.t.Fatal(err)
	}
	return result
}

func pilotVersion(raw any) string { return fmt.Sprintf(`"%.0f"`, raw) }

func (p *pilotWorkflow) row(actor, path, collection, key string, value any) pilotFields {
	p.t.Helper()
	result := p.get(actor, path)
	rows, ok := result[collection].([]any)
	if !ok {
		p.t.Fatalf("%s did not return the %s collection: %v", path, collection, result)
	}
	for _, raw := range rows {
		item := raw.(map[string]any)
		if item[key] == value {
			return item
		}
	}
	p.t.Fatalf("%s does not contain %s %v: %v", path, key, value, result)
	return nil
}

func (p *pilotWorkflow) intakeCase(label string) pilotCase {
	p.t.Helper()
	c := pilotCase{patient: "PILOT-PATIENT-" + label, episode: "PILOT-CASE-" + label, waiting: "PILOT-WAIT-" + label}
	observed := p.now()
	result := p.post("clerk", p.source+"/cases", "intake-"+label, "", 201, pilotFields{
		"epochId": p.epoch, "patientIssuer": "H1", "patientId": c.patient, "caseRef": c.episode, "practiceId": fundingTestID(21),
		"clinicalOwnerId": fundingTestID(13), "fundingLiaisonId": fundingTestID(11),
		"procedureCode": "CATARACT", "side": "left", "planRef": "A", "priority": "routine",
		"waitingSince": observed.AddDate(0, 0, -7), "waitingListRef": c.waiting,
		"reference": "hospital/intake/" + c.episode, "observedAt": observed,
	})
	c.id, c.version = result["caseId"].(string), pilotVersion(result["caseVersion"])
	return c
}

func (p *pilotWorkflow) linkBooking(c pilotCase, reference, version string) pilotBooking {
	p.t.Helper()
	result := p.post("clerk", p.source+"/cases/"+c.id+"/booking-identities", "link-"+reference, version, 201, pilotFields{
		"epochId": p.epoch, "caseRef": c.episode, "bookingRef": reference,
		"reference": "hospital/booking/" + reference, "observedAt": p.now(),
	})
	return pilotBooking{id: result["bookingId"].(string), reference: reference, patient: c}
}

func (p *pilotWorkflow) session(reference string, start time.Time) pilotSession {
	p.t.Helper()
	// Short synthetic slots allow a real-clock register readback. The same surgeon is required
	// on both lists, so place the sessions consecutively.
	s := pilotSession{reference: reference, start: start, end: start.Add(8 * time.Second)}
	result := p.post("clerk", p.source+"/sessions", "session-"+reference, "", 201, pilotFields{
		"epochId": p.epoch, "sessionRef": reference, "roomRef": "R1", "surgeonRef": "DR4", "startsAt": s.start,
		"endsAt": s.end, "reference": "hospital/session/" + reference, "observedAt": p.now(),
	})
	s.id = result["sessionId"].(string)
	return s
}

type pilotRosterRow struct {
	booking           pilotBooking
	side, disposition string
}

func (b pilotBooking) row(side, disposition string) pilotRosterRow {
	return pilotRosterRow{booking: b, side: side, disposition: disposition}
}

func (p *pilotWorkflow) publish(s pilotSession, revision int, rows ...pilotRosterRow) {
	p.t.Helper()
	var csv strings.Builder
	csv.WriteString(strings.Join(importCSVHeader, ",") + "\n")
	for _, row := range rows {
		fmt.Fprintf(&csv, "%s,%s,H1,%s,R1,DR4,%s,%s,CATARACT,%s,%s\n",
			row.booking.reference, row.booking.patient.episode, row.booking.patient.patient,
			s.start.Format(time.RFC3339Nano), s.end.Format(time.RFC3339Nano), row.side, row.disposition)
	}
	key := s.reference + "-" + strconv.Itoa(revision)
	manifest, err := json.Marshal(pilotFields{
		"schemaVersion": 1, "kind": "full", "facilityId": "F1", "source": "theatre", "epoch": "E1", "sessionId": s.reference,
		"fileId": key, "revision": revision, "windowStart": s.start, "windowEnd": s.end, "extractedAt": p.now(),
		"rowCount": len(rows), "sha256": fmt.Sprintf("%x", sha256.Sum256([]byte(csv.String()))),
	})
	if err != nil {
		p.t.Fatal(err)
	}
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	if err := writer.WriteField("manifest", string(manifest)); err != nil {
		p.t.Fatal(err)
	}
	if err := writer.WriteField("roster", csv.String()); err != nil {
		p.t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		p.t.Fatal(err)
	}
	accepted := p.request("booker", "POST", "/imports", key, "", writer.FormDataContentType(), body.Bytes(), 202)
	if worked, err := ProcessNextImport(p.t.Context(), p.db, fundingTestID(1)); !worked || err != nil {
		p.t.Fatalf("publish %s: worked=%t err=%v", key, worked, err)
	}
	status := p.get("booker", "/imports/"+accepted["importId"].(string))
	if status["state"] != "published" {
		p.t.Fatalf("publication %s: %v", key, status)
	}
}

func (p *pilotWorkflow) releaseAndApprove(b pilotBooking, s pilotSession) pilotFields {
	p.t.Helper()
	path := "/bookings/" + b.id + "/release-follow-up"
	release := p.get("booker", path)
	confirmed := p.post("booker", path, "release-"+b.reference, "", 201,
		pilotFields{"bookingObservationId": release["bookingObservationId"]})
	taskPath := "/tasks/" + confirmed["taskId"].(string)
	task := p.get("booker", taskPath)
	p.post("booker", taskPath+"/actions", "follow-up-"+b.reference, pilotVersion(task["version"]), 200,
		pilotFields{"action": "resolve", "reason": "hospital follow-up recorded"})
	return p.post("booker", "/openings", "approve-"+b.reference, "", 201, pilotFields{
		"followUpTaskId": confirmed["taskId"], "bookingObservationId": release["bookingObservationId"],
		"resourceCheckRef": "hospital/resources/" + s.reference, "observedAt": p.now(), "usableUntil": s.start,
	})
}

func (p *pilotWorkflow) caseVersion(c pilotCase) string {
	p.t.Helper()
	return pilotVersion(p.get("clerk", "/cases/"+c.id+"/reserve-permissions")["caseVersion"])
}

func (p *pilotWorkflow) optIn(c pilotCase) {
	p.t.Helper()
	p.post("clerk", "/cases/"+c.id+"/reserve-permissions", "opt-in-"+c.patient, p.caseVersion(c), 201,
		pilotFields{"decision": "opted_in", "respondentRef": "patient/verified", "authorityRef": "hospital/identity-checked",
			"channel": "phone", "verifiedChannelRef": "hospital/verified-phone"})
}

func (p *pilotWorkflow) offerAndInstruct(c pilotCase, opening pilotFields, originBooking, waitingEndpoint any) pilotFields {
	p.t.Helper()
	openingID := opening["openingId"].(string)
	path := "/openings/" + openingID
	target := "/cases/" + c.id
	candidateView := p.get("clerk", path+"/candidates")
	serviceDate := candidateView["serviceDate"].(string)
	openingVersion := int64(candidateView["openingVersion"].(float64))
	version := p.caseVersion(c)
	for _, kind := range []string{"funding", "clinical", "anaesthesia", "resources"} {
		issuer, status, actor, plan := "theatre", "verified", "supervisor", ""
		if kind == "funding" {
			issuer, status, actor, plan = "SCHEME", "approved", "liaison", "A"
		}
		e := p.post(actor, target+"/evidence", kind+"-"+c.patient, version, 200, fundingSubmission{
			Kind: kind, OpeningID: openingID, OpeningVersion: openingVersion, Issuer: issuer, Status: status,
			SourceRef: "hospital/" + kind + "/" + c.patient, ObservedAt: p.now(),
			Scope: fundingScope{FacilityID: "F1", PlanID: plan, ProviderID: "DR4", Procedure: "CATARACT", Side: "left",
				ValidFrom: serviceDate, ValidThrough: serviceDate},
		})
		version = pilotVersion(e["caseVersion"])
	}
	candidate := p.row("clerk", path+"/candidates", "items", "caseId", c.id)
	if candidate["eligible"] != true || candidate["bookingId"] != originBooking ||
		(waitingEndpoint != nil && candidate["originObservationId"] != waitingEndpoint) {
		p.t.Fatalf("wrong origin or eligibility for %s: %v", c.patient, candidate)
	}

	offer := p.post("clerk", path+"/offers", "offer-"+c.patient, pilotVersion(candidateView["openingVersion"]), 201, pilotFields{
		"caseId": c.id, "caseVersion": candidate["caseVersion"], "permissionVersion": candidate["permissionVersion"],
		"policyId": candidateView["policyId"], "originObservationId": candidate["originObservationId"],
		"destinationObservationId": candidateView["destinationObservationId"],
	})
	accepted := p.post("clerk", "/offers/"+offer["offerId"].(string)+"/responses", "accept-"+c.patient,
		pilotVersion(offer["version"]), 201, pilotFields{"decision": "accepted", "respondentRef": "patient/verified", "authorityRef": "hospital/identity-checked"})
	movePath := "/moves/" + accepted["moveId"].(string)
	move := p.get("booker", movePath)
	submitted := p.post("booker", movePath+"/submit", "submit-"+c.patient, pilotVersion(move["version"]), 201, pilotFields{
		"origin":      pilotFields{"reference": "hospital/preflight/origin", "observedAt": p.now()},
		"destination": pilotFields{"reference": "hospital/preflight/vacancy", "observedAt": p.now()},
	})
	issue := func() pilotFields {
		return p.post("booker", movePath+"/execution-instructions", "handoff-"+c.patient,
			pilotVersion(submitted["version"]), 201, pilotFields{})
	}
	first, retry := issue(), issue()
	if first["instructionStatus"] != "issued" || first["instruction"] == nil ||
		retry["instructionStatus"] != "verify_hospital_record" || retry["instruction"] != nil {
		p.t.Fatalf("booker must have exactly one actionable handoff: %v %v", first, retry)
	}
	// An instruction did not change the hospital list. Review the original arrangement before
	// the synthetic hospital publishes the externally performed move.
	observations := p.get("booker", movePath)["bookingObservations"].([]any)
	if originBooking == nil {
		if len(observations) != 0 {
			p.t.Fatalf("instruction unexpectedly booked a waiting patient: %v", observations)
		}
	} else {
		if len(observations) != 1 {
			p.t.Fatalf("instruction unexpectedly changed the original booking: %v", observations)
		}
		row := observations[0].(map[string]any)
		if row["bookingId"] != originBooking || row["disposition"] != "booked" {
			p.t.Fatalf("instruction displaced the original booking: %v", row)
		}
	}
	return submitted
}

func (p *pilotWorkflow) confirmMove(move pilotFields, prior *pilotBooking, destination pilotBooking) pilotFields {
	p.t.Helper()
	path := "/moves/" + move["moveId"].(string)
	booked := p.row("booker", path, "bookingObservations", "bookingId", destination.id)
	origin := pilotFields{"disposition": "placed", "noDuplicateBooking": true,
		"reference": "hospital/readback/waiting-origin", "observedAt": p.now()}
	if prior != nil {
		released := p.row("booker", path, "bookingObservations", "bookingId", prior.id)
		origin = pilotFields{"disposition": "released", "bookingObservationId": released["bookingObservationId"],
			"reference": "hospital/readback/released-origin", "observedAt": p.now()}
	}
	reconciled := p.post("booker", path+"/reconciliations", "readback-"+destination.reference,
		pilotVersion(move["version"]), 201, pilotFields{
			"outcome": "confirmed", "finalityRef": "hospital/final/" + destination.reference, "origin": origin,
			"destination": pilotFields{"disposition": "booked", "bookingObservationId": booked["bookingObservationId"],
				"reference": "hospital/readback/destination", "observedAt": p.now()},
		})
	if reconciled["state"] != "confirmed" || p.get("booker", path)["state"] != "confirmed" {
		p.t.Fatalf("published arrangement did not reconcile: %v", reconciled)
	}
	return reconciled
}

func (p *pilotWorkflow) assertOpening(opening pilotFields, state string) {
	p.t.Helper()
	row := p.get("booker", "/openings/"+opening["openingId"].(string))
	if row["state"] != state {
		p.t.Fatalf("opening not %s: %v", state, row)
	}
}

func (p *pilotWorkflow) witness(kind, ref string) any {
	p.t.Helper()
	return p.post("supervisor", p.source+"/outcome-observations", "witness-"+ref, "", 201,
		pilotFields{"kind": kind, "reference": "hospital/" + ref, "observedAt": p.now()})["sourceObservationId"]
}

func (p *pilotWorkflow) recordSlot(move pilotFields, endpoint, disposition, evidenceKey string, evidence any) {
	p.t.Helper()
	p.post("supervisor", "/moves/"+move["moveId"].(string)+"/slot-dispositions", "slot-"+endpoint, pilotVersion(move["version"]), 201,
		pilotFields{"endpointKind": endpoint, "disposition": disposition, evidenceKey: evidence,
			"sourceObservationId": p.witness("slot", "slot-"+endpoint)})
}
