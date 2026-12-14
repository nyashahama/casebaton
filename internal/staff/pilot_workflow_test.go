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
	"github.com/nyashahama/casebaton/internal/staff/cases"
	"github.com/nyashahama/casebaton/internal/staff/offers"
	"github.com/nyashahama/casebaton/internal/staff/sources"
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
	zone, err := time.LoadLocation("Africa/Johannesburg")
	if err != nil {
		t.Fatal(err)
	}
	cohort := p.post("supervisor", "/reports/cohorts", "pilot-cohort", "", 201, pilotFields{
		"cohortKey": "pilot-two-sessions", "definitionRef": "hospital/comparable-lists",
		"windowStart": first.start.In(zone).Format(time.DateOnly), "windowEndExclusive": second.end.In(zone).AddDate(0, 0, 1).Format(time.DateOnly),
		"analysisCutoff": second.end,
		"sessions": []pilotFields{
			{"sessionId": first.id, "eligibility": "included", "reasonRef": "staffed-roster"},
			{"sessionId": second.id, "eligibility": "included", "reasonRef": "staffed-roster"},
		},
		"cases": []pilotFields{
			{"caseId": a.id, "eligibility": "included", "reasonRef": "original-list"},
			{"caseId": b.id, "eligibility": "included", "reasonRef": "original-list"},
			{"caseId": c.id, "eligibility": "included", "reasonRef": "waiting-list"},
		},
	})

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
	// C is also asked for evidence on this opening. B's move fills it, so C's requests must close.
	p.post("clerk", "/openings/"+early["openingId"].(string)+"/readiness-requests", "ask-C-early", "", 201, pilotFields{
		"caseId": c.id, "kinds": []string{"funding", "clinical"},
	})
	p.optIn(b)
	bMove := p.offerAndInstruct(b, early, bb.id, nil)
	// The hospital issues a new booking reference at the destination. Publish both source records.
	bNew := p.linkBooking(b, "PILOT-B-ADVANCED", p.caseVersion(b))
	p.publish(second, 2, bb.row("left", "cancelled"))
	p.publish(first, 4, ab.row("left", "cancelled"), bNew.row("left", "booked"))
	bMove = p.confirmMove(bMove, &bb, bNew)
	p.assertOpening(early, "filled")
	p.assertOpeningWorkClosed(early, c, "opening filled")

	t.Log("Use B's vacated slot for C, whose verified origin is the waiting list")
	late := p.releaseAndApprove(bb, second)
	choices := p.get("supervisor", "/moves/"+bMove["moveId"].(string)+"/slot-dispositions")["choices"].(map[string]any)
	if openings := choices["openings"].([]any); len(openings) != 1 || openings[0].(map[string]any)["openingId"] != late["openingId"] {
		p.t.Fatalf("the former slot does not offer its successor opening: %v", choices)
	}
	p.recordSlot(bMove, "origin", "staffed_opening", "successorOpeningId", late["openingId"])
	p.optIn(c)
	cMove := p.offerAndInstruct(c, late, nil, waiting["endpointId"])
	cNew := p.linkBooking(c, "PILOT-C-FIRST", p.caseVersion(c))
	p.publish(second, 3, bb.row("left", "cancelled"), cNew.row("left", "booked"))
	cMove = p.confirmMove(cMove, nil, cNew)
	p.assertOpening(late, "filled")

	t.Log("Report after the frozen window closes, then reconcile the late register entry for C")
	timer := time.NewTimer(time.Until(second.end.Add(20 * time.Millisecond)))
	defer timer.Stop()
	select {
	case <-timer.C:
	case <-t.Context().Done():
		t.Fatal(t.Context().Err())
	}
	bRegister := p.recordOperation(first, bNew, bMove)
	slots := "/moves/" + bMove["moveId"].(string) + "/slot-dispositions"
	origin := p.row("supervisor", slots, "items", "endpointKind", "origin")
	destination := p.row("supervisor", slots, "items", "endpointKind", "destination")
	if origin["successorOpeningId"] != late["openingId"] || destination["registerRevisionId"] != bRegister {
		t.Fatalf("move outcomes lost their source links: %v %v", origin, destination)
	}
	reportPath := "/reports/sessions?cohortId=" + cohort["cohortId"].(string)
	run := p.post("supervisor", "/reports/sessions", "report-before-C", "", 201, pilotFields{
		"cohortId": cohort["cohortId"], "sourceAsOf": p.now(),
	})
	const metric = "completed_operations_per_staffed_session"
	if row := reportMetric(t, p.get("supervisor", reportPath), metric); row["suppressed"] != true {
		t.Fatalf("the report must protect the single verified operation before C's register entry: %v", row)
	}
	p.recordOperation(second, cNew, cMove)
	p.post("supervisor", "/reports/sessions", "report-after-C", "", 201, pilotFields{
		"cohortId": cohort["cohortId"], "sourceAsOf": p.now(), "previousRunId": run["runId"],
	})
	current := reportMetric(t, p.get("supervisor", reportPath), metric)
	if current["numerator"] != "2" || current["denominator"] != "2" || current["suppressed"] != false {
		t.Fatalf("expected two register-confirmed operations in the two predeclared sessions: %v", current)
	}
	if previous := reportMetric(t, p.get("supervisor", reportPath+"&revision=1"), metric); previous["suppressed"] != true {
		t.Fatalf("late register evidence changed the original report: %v", previous)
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
			                   'record_register_outcome','record_slot_disposition','manage_report_cohort','prepare_session_report','view_session_report']
			END) capability;
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,practice_id,granted_by,valid_from)
		VALUES (id(1),id(11),'manage_task','funding_liaison','practice',id(21),id(13),now()),
		       (id(1),id(11),'verify_funding','funding_liaison','practice',id(21),id(13),now()),
		       (id(1),id(11),'view_case','funding_liaison','practice',id(21),id(13),now());
		INSERT INTO site_policy (facility_id,id,revision,effective_from,approved_by,rules)
		VALUES (id(1),id(820),2,now(),id(13),'{"offerWindowMinutes":30,"fundingFreshnessHours":24,
		    "reportingMinimumCellSize":2,"reportingSettlementLagDays":0,"reportingCurrency":"ZAR",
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
	journal, err := offers.OpenBookingJournal(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { journal.Close() })
	site := Site{FacilityID: fundingTestID(1), FacilityCode: "F1", BookingJournal: journal,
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
	side, Disposition string `json:"-"`
}

func (b pilotBooking) row(side, disposition string) pilotRosterRow {
	return pilotRosterRow{booking: b, side: side, Disposition: disposition}
}

func (p *pilotWorkflow) publish(s pilotSession, revision int, rows ...pilotRosterRow) {
	p.t.Helper()
	var csv strings.Builder
	csv.WriteString(strings.Join(sources.ImportCSVHeader, ",") + "\n")
	for _, row := range rows {
		fmt.Fprintf(&csv, "%s,%s,H1,%s,R1,DR4,%s,%s,CATARACT,%s,%s\n",
			row.booking.reference, row.booking.patient.episode, row.booking.patient.patient,
			s.start.Format(time.RFC3339Nano), s.end.Format(time.RFC3339Nano), row.side, row.Disposition)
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
	if worked, err := sources.ProcessNextImport(p.t.Context(), p.db, fundingTestID(1)); !worked || err != nil {
		p.t.Fatalf("publish %s: worked=%t err=%v", key, worked, err)
	}
	status := p.get("booker", "/imports/"+accepted["importId"].(string))
	if status["state"] != "published" || status["sessionId"] != s.reference || status["sessionUuid"] != s.id {
		p.t.Fatalf("publication %s did not identify the exact list: %v", key, status)
	}
	releases := 0
	for _, row := range rows {
		if row.Disposition == "cancelled" || row.Disposition == "deferred" {
			releases++
		}
	}
	if status["visibleRows"] != float64(len(rows)) || status["releasedRows"] != float64(releases) {
		p.t.Fatalf("the publication receipt needs visible row and release counts: %v", status)
	}
}

func (p *pilotWorkflow) releaseAndApprove(b pilotBooking, s pilotSession) pilotFields {
	p.t.Helper()
	path := "/bookings/" + b.id + "/release-follow-up"
	release := p.get("booker", path)
	confirmed := p.post("booker", path, "release-"+b.reference, "", 201,
		pilotFields{"bookingObservationId": release["bookingObservationId"]})
	queued := p.row("booker", "/released-bookings", "items", "bookingId", b.id)
	if queued["followUpTaskId"] != confirmed["taskId"] || queued["openingState"] != nil || queued["caseId"] != b.patient.id {
		p.t.Fatalf("the release queue lost the released booking or its follow-up: %v", queued)
	}
	taskPath := "/tasks/" + confirmed["taskId"].(string)
	task := p.get("booker", taskPath)
	if task["ownerName"] == "" || task["ownerName"] == nil {
		p.t.Fatalf("the follow-up task does not name its owner: %v", task)
	}
	p.post("booker", taskPath+"/actions", "follow-up-"+b.reference, pilotVersion(task["version"]), 200,
		pilotFields{"action": "resolve", "reason": "hospital follow-up recorded"})
	opening := p.post("booker", "/openings", "approve-"+b.reference, "", 201, pilotFields{
		"followUpTaskId": confirmed["taskId"], "bookingObservationId": release["bookingObservationId"],
		"resourceCheckRef": "hospital/resources/" + s.reference, "observedAt": p.now(), "usableUntil": s.start,
	})
	if queued := p.row("booker", "/released-bookings", "items", "bookingId", b.id); queued["openingState"] != "staffed" || queued["openingId"] != opening["openingId"] {
		p.t.Fatalf("the release queue does not show the approved opening: %v", queued)
	}
	row := p.row("clerk", "/openings", "items", "openingId", opening["openingId"].(string))
	endsAt, _ := row["endsAt"].(string)
	end, err := time.Parse(time.RFC3339Nano, endsAt)
	if err != nil || !end.Equal(s.end) {
		p.t.Fatalf("calendar must use the hospital slot end, got %v, want %s", row["endsAt"], s.end)
	}
	if row["sessionRef"] != s.reference || row["roomRef"] != "R1" {
		p.t.Fatalf("an opening needs its hospital session and theatre: %v", row)
	}
	return opening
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
	// The clerk asks each owner for the evidence this opening needs. Each request is an owned task.
	asked := p.post("clerk", path+"/readiness-requests", "ask-"+c.patient, "", 201, pilotFields{
		"caseId": c.id, "kinds": []string{"funding", "clinical", "anaesthesia", "resources"},
	})["requests"].([]any)
	if len(asked) != 4 {
		p.t.Fatalf("expected four evidence requests for %s: %v", c.patient, asked)
	}
	for _, raw := range asked {
		request := raw.(map[string]any)
		if request["ownerName"] == "" || request["state"] != "open" {
			p.t.Fatalf("evidence request has no owner: %v", request)
		}
	}
	queuedChecks := func() int {
		row := p.row("clerk", "/openings", "items", "openingId", openingID)
		checks, ok := row["waitingChecks"].([]any)
		if !ok {
			p.t.Fatalf("the clerk needs a scoped summary of outstanding checks: %v", row)
		}
		count := 0
		for _, raw := range checks {
			check := raw.(map[string]any)
			if check["caseId"] == c.id {
				count++
				if check["ownerName"] == "" || check["kind"] == nil || check["requestedAt"] == nil || check["dueAt"] == nil {
					p.t.Fatalf("incomplete waiting check: %v", check)
				}
			}
		}
		return count
	}
	if queuedChecks() != 4 {
		p.t.Fatal("the opening queue lost outstanding checks")
	}
	if row := p.row("liaison", "/openings", "items", "openingId", openingID); row["waitingChecks"] != nil || row["sessionRef"] != nil || row["roomRef"] != nil || row["endsAt"] != nil {
		p.t.Fatalf("a verifier must not see other teams' requests: %v", row)
	}
	if pending := p.row("clerk", path+"/candidates", "items", "caseId", c.id)["requests"].([]any); len(pending) != 4 {
		p.t.Fatalf("candidate screen does not show the open requests: %v", pending)
	}
	version := p.caseVersion(c)
	for _, kind := range []string{"funding", "clinical", "anaesthesia", "resources"} {
		issuer, status, actor, plan := "theatre", "verified", "supervisor", ""
		if kind == "funding" {
			issuer, status, actor, plan = "SCHEME", "approved", "liaison", "A"
		}
		e := p.post(actor, target+"/evidence", kind+"-"+c.patient, version, 200, cases.FundingSubmission{
			Kind: kind, OpeningID: openingID, OpeningVersion: openingVersion, Issuer: issuer, Status: status,
			SourceRef: "hospital/" + kind + "/" + c.patient, ObservedAt: p.now(),
			Scope: cases.FundingScope{FacilityID: "F1", PlanID: plan, ProviderID: "DR4", Procedure: "CATARACT", Side: "left",
				ValidFrom: serviceDate, ValidThrough: serviceDate},
		})
		version = pilotVersion(e["caseVersion"])
	}
	candidate := p.row("clerk", path+"/candidates", "items", "caseId", c.id)
	if queuedChecks() != 0 {
		p.t.Fatal("the opening queue still shows settled checks")
	}
	if requests := candidate["requests"].([]any); len(requests) != 0 {
		p.t.Fatalf("recorded evidence did not close the requests: %v", requests)
	}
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
	origin, destination := move["origin"].(map[string]any), move["destination"].(map[string]any)
	if destination["disposition"] != "vacant" || destination["sessionRef"] == nil ||
		(originBooking != nil && origin["disposition"] != "booked") || (originBooking == nil && origin["waitingListRef"] != c.waiting) {
		p.t.Fatalf("the booker cannot see both ends of the move: %v %v", origin, destination)
	}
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

// assertOpeningWorkClosed checks that a closed opening left none of the case's evidence requests open.
func (p *pilotWorkflow) assertOpeningWorkClosed(opening pilotFields, c pilotCase, reason string) {
	p.t.Helper()
	var open, withdrawn int
	if err := p.admin.QueryRow(`
		SELECT count(*) FILTER (WHERE state IN ('open','in_progress','awaiting_evidence')),
		       count(*) FILTER (WHERE state='withdrawn' AND reason=$3)
		FROM casebaton.work_task WHERE opening_id=$1 AND case_id=$2 AND context_kind='opening'
	`, opening["openingId"], c.id, reason).Scan(&open, &withdrawn); err != nil {
		p.t.Fatal(err)
	}
	if open != 0 || withdrawn != 2 {
		p.t.Fatalf("closed opening left %d evidence requests open and withdrew %d", open, withdrawn)
	}
	// Resolved evidence for the patient who took the opening must not come back as open work.
	var reopened int
	if err := p.admin.QueryRow(`
		SELECT count(*) FROM casebaton.work_task t
		WHERE t.opening_id=$1 AND casebaton.effective_task_state(t) IN ('open','in_progress','awaiting_evidence')
	`, opening["openingId"]).Scan(&reopened); err != nil {
		p.t.Fatal(err)
	}
	if reopened != 0 {
		p.t.Fatalf("closed opening shows %d evidence tasks as open work", reopened)
	}
}

func (p *pilotWorkflow) witness(kind, ref string) any {
	p.t.Helper()
	return p.post("supervisor", p.source+"/outcome-observations", "witness-"+ref, "", 201,
		pilotFields{"kind": kind, "reference": "hospital/" + ref, "observedAt": p.now()})["sourceObservationId"]
}

func (p *pilotWorkflow) recordSlot(move pilotFields, endpoint, disposition, evidenceKey string, evidence any) {
	p.t.Helper()
	moveID := move["moveId"].(string)
	key := "slot-" + moveID + "-" + endpoint
	p.post("supervisor", "/moves/"+moveID+"/slot-dispositions", key, pilotVersion(move["version"]), 201,
		pilotFields{"endpointKind": endpoint, "disposition": disposition, evidenceKey: evidence,
			"sourceObservationId": p.witness("slot", key)})
}

func (p *pilotWorkflow) recordOperation(session pilotSession, booking pilotBooking, move pilotFields) any {
	p.t.Helper()
	key := "operation-" + booking.reference
	path := "/cases/" + booking.patient.id + "/outcomes"
	current := p.get("supervisor", path)
	saved := p.post("supervisor", path, key, pilotVersion(current["caseVersion"]), 201,
		pilotFields{"kind": "register", "register": pilotFields{
			"sourceObservationId": p.witness("register", key), "operationRef": "hospital/" + key,
			"sessionId": session.id, "procedureCode": "CATARACT", "side": "left", "happenedAt": session.start.Add(500 * time.Millisecond),
			"disposition": "completed", "bookingId": booking.id, "moveId": move["moveId"],
		}})
	id := saved["registerRevisionId"]
	p.recordSlot(move, "destination", "completed", "registerRevisionId", id)
	row := p.row("supervisor", path, "register", "registerRevisionId", id)
	if row["bookingId"] != booking.id || row["moveId"] != move["moveId"] || row["disposition"] != "completed" {
		p.t.Fatalf("register readback lost the completed booking: %v", row)
	}
	return id
}
