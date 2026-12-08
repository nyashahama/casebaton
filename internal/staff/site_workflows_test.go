package staff

import (
	"context"
	"fmt"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/outbox"
)

// These tests cover the site workflows that sit beside the case journey: membership,
// duty and handover, departures from priority order, finance queries and staff email.

type capturedMail struct {
	sync.Mutex
	sent []outbox.Email
}

func (m *capturedMail) Send(_ context.Context, message outbox.Email) error {
	m.Lock()
	defer m.Unlock()
	m.sent = append(m.sent, message)
	return nil
}

func TestSiteAdministration(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		SELECT id(1),id(13),cap,'site_administrator','facility',id(13),now()
		FROM unnest(ARRAY['manage_membership','view_audit']) cap;
		INSERT INTO staff_profile (facility_id,staff_id,display_name,email,updated_by)
		VALUES (id(1),id(13),'Lerato N.','supervisor@hospital.example',id(13));
	`)
	supervisor := openingTestCall(t, runtime, "supervisor")
	clerk := openingTestCall(t, runtime, "clerk")
	clerk("GET", "/members", "", "", "", 403)
	clerk("GET", "/audit", "", "", "", 403)

	list := supervisor("GET", "/members", "", "", "", 200)
	if list["selfId"] != fundingTestID(13) || len(list["members"].([]any)) < 4 {
		t.Fatalf("member list: %v", list)
	}
	member := "/members/" + fundingTestID(10) + "/actions"
	supervisor("POST", member, `{"action":"assign_role","role":"surgeon"}`, "", "assign", 201)
	supervisor("POST", member, `{"action":"assign_role","role":"wizard"}`, "", "bad-role", 422)
	supervisor("POST", member, `{"action":"save_profile","name":"Thandi M.","email":"clerk@hospital.example"}`, "", "profile", 201)
	supervisor("POST", "/members/"+fundingTestID(13)+"/actions", `{"action":"suspend"}`, "", "self", 403)
	supervisor("POST", member, `{"action":"suspend"}`, "", "suspend", 201)
	supervisor("POST", member, `{"action":"restore"}`, "", "restore", 201)
	supervisor("POST", member, `{"action":"remove_role","role":"surgeon"}`, "", "remove", 201)

	invite := supervisor("POST", "/invitations", `{"email":"new@hospital.example","name":"Ama O.","role":"theatre_clerk"}`, "", "invite", 201)
	supervisor("POST", "/invitations", `{"email":"clerk@hospital.example","name":"Twice","role":"theatre_clerk"}`, "", "member-invite", 409)
	mailbox := &capturedMail{}
	if sent, err := outbox.DeliverNextEmail(t.Context(), runtime, fundingTestID(1), "https://staff.example", mailbox); err != nil || !sent {
		t.Fatalf("deliver invitation: %v %v", sent, err)
	}
	if len(mailbox.sent) != 1 || mailbox.sent[0].To != "new@hospital.example" || !strings.Contains(mailbox.sent[0].Text, "Lerato N.") {
		t.Fatalf("invitation email: %+v", mailbox.sent)
	}
	if sent, err := outbox.DeliverNextEmail(t.Context(), runtime, fundingTestID(1), "https://staff.example", mailbox); err != nil || sent {
		t.Fatalf("a delivered message must not be sent again: %v %v", sent, err)
	}
	supervisor("POST", "/invitations/"+invite["invitationId"].(string)+"/withdrawals", `{}`, "", "withdraw", 201)
	if len(supervisor("GET", "/members", "", "", "", 200)["invitations"].([]any)) != 0 {
		t.Fatal("a withdrawn invitation is still listed")
	}

	page := supervisor("GET", "/audit?limit=3", "", "", "", 200)
	firstItems := page["items"].([]any)
	if len(firstItems) != 3 || page["nextCursor"] == nil {
		t.Fatalf("audit first page: %v", page)
	}
	next := supervisor("GET", "/audit?limit=3&cursor="+url.QueryEscape(page["nextCursor"].(string)), "", "", "", 200)
	nextItems := next["items"].([]any)
	if len(nextItems) == 0 {
		t.Fatalf("audit cursor returned empty second page: %v", next)
	}
	seen := map[any]bool{}
	for _, row := range firstItems {
		seen[row.(map[string]any)["id"]] = true
	}
	for _, row := range nextItems {
		if seen[row.(map[string]any)["id"]] {
			t.Fatalf("audit cursor repeated an earlier row: page1=%v page2=%v", page, next)
		}
	}
}

func TestSiteDutyAndHandover(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(1),id(13),'manage_duty','theatre_lead','facility',id(13),now());
	`)
	supervisor := openingTestCall(t, runtime, "supervisor")
	clerk := openingTestCall(t, runtime, "clerk")
	until := time.Now().Add(8 * time.Hour).UTC().Format(time.RFC3339)
	duty := fmt.Sprintf(`{"dutyCode":"duty_coordinator","staffId":%q,"until":%q}`, fundingTestID(10), until)
	clerk("POST", "/duty", duty, "", "clerk-duty", 403)
	supervisor("POST", "/duty", duty, "", "duty", 201)
	far := time.Now().Add(30 * 24 * time.Hour).UTC().Format(time.RFC3339)
	supervisor("POST", "/duty", fmt.Sprintf(`{"dutyCode":"duty_coordinator","staffId":%q,"until":%q}`, fundingTestID(10), far), "", "far", 422)

	supervisor("POST", "/handover", `{"body":"Theatre 2 starts late.","baseRevision":0}`, "", "note-1", 201)
	supervisor("POST", "/handover", `{"body":"Overwrites the first note.","baseRevision":0}`, "", "note-stale", 412)
	roster := clerk("GET", "/duty", "", "", "", 200)
	if roster["canManage"] != false || len(roster["roster"].([]any)) != 1 ||
		roster["handover"].(map[string]any)["body"] != "Theatre 2 starts late." {
		t.Fatalf("duty roster: %v", roster)
	}
}

func TestSitePriorityDepartureNeedsSecondPerson(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	seedCandidateOpening(t, admin)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(1),id(10),'create_offer','clerk','facility',id(13),now()),
		       (id(1),id(10),'review_priority_departure','clerk','facility',id(13),now()),
		       (id(1),id(13),'review_priority_departure','theatre_lead','facility',id(13),now()),
		       (id(1),id(13),'view_case','theatre_lead','facility',id(13),now());
	`)
	clerk := openingTestCall(t, runtime, "clerk")
	supervisor := openingTestCall(t, runtime, "supervisor")
	path := "/openings/" + fundingTestID(805) + "/priority-departures"
	body := fmt.Sprintf(`{"caseId":%q,"reason":"Patient can attend at short notice."}`, fundingTestID(41))
	clerk("POST", path, fmt.Sprintf(`{"caseId":%q,"reason":"short"}`, fundingTestID(41)), `"1"`, "too-short", 422)
	clerk("POST", path, body, `"9"`, "stale", 412)
	request := clerk("POST", path, body, `"1"`, "ask", 201)
	clerk("POST", path, body, `"1"`, "ask-again", 409)

	decide := "/priority-departures/" + request["departureId"].(string) + "/decisions"
	clerk("POST", decide, `{"decision":"approved"}`, `"1"`, "own", 403)
	supervisor("POST", decide, `{"decision":"declined"}`, `"1"`, "no-note", 422)
	supervisor("POST", decide, `{"decision":"approved","note":"Agreed with the surgeon."}`, `"1"`, "approve", 201)
	supervisor("POST", decide, `{"decision":"declined","note":"Too late."}`, `"1"`, "late", 412)
	open := supervisor("GET", "/priority-departures?state=open", "", "", "", 200)
	all := clerk("GET", "/priority-departures?state=all", "", "", "", 200)
	if len(open["items"].([]any)) != 0 || len(all["items"].([]any)) != 1 || all["items"].([]any)[0].(map[string]any)["decision"] != "approved" {
		t.Fatalf("departure lists: open %v all %v", open, all)
	}
}

func TestSiteFinanceQueries(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(1),id(13),'manage_finance_query','finance_reviewer','facility',id(13),now());
	`)
	finance := openingTestCall(t, runtime, "supervisor")
	clerk := openingTestCall(t, runtime, "clerk")
	clerk("GET", "/finance/queue", "", "", "", 403)
	body := fmt.Sprintf(`{"caseId":%q,"question":"Which scheme paid the co-payment?"}`, fundingTestID(40))
	query := finance("POST", "/finance/queries", body, "", "raise", 201)
	finance("POST", "/finance/queries", fmt.Sprintf(`{"caseId":%q,"question":""}`, fundingTestID(40)), "", "empty", 422)
	answer := "/finance/queries/" + query["queryId"].(string) + "/answers"
	finance("POST", answer, `{"answer":"Scheme B, reference on file."}`, "", "answer", 201)
	finance("POST", answer, `{"answer":"Again."}`, "", "answer-again", 409)
	queue := finance("GET", "/finance/queue", "", "", "", 200)
	queries := queue["queries"].([]any)
	if queue["canQuery"] != true || len(queries) != 1 || queries[0].(map[string]any)["answer"] != "Scheme B, reference on file." ||
		queries[0].(map[string]any)["caseRef"] != "W1" {
		t.Fatalf("finance queue: %v", queue)
	}
}
