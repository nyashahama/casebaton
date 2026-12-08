package staff

import (
	"testing"

	"github.com/nyashahama/casebaton/internal/staff/offers"
)

func TestOpeningLapseWithdrawsOnlyAnUnusedWindow(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	seedOfferCandidate(t, admin)
	// An open offer on opening 805, an evidence request for it, and the expiry service identity.
	fundingTestExec(t, admin, `
		INSERT INTO staff (facility_id,issuer,subject,principal_kind)
		VALUES (id(1),'urn:casebaton:service','offer-expiry','service');
		INSERT INTO booking_endpoint (facility_id,id,source_observation_id,verifier_staff_id,observed_at,
		    disposition,session_id,room_id,slot,case_id,booking_id,booking_observation_id)
		SELECT b.facility_id,id(850),b.source_observation_id,id(10),s.observed_at,
		       'booked',b.session_id,b.room_id,b.slot,b.case_id,b.booking_id,b.id
		FROM booking_observation b JOIN source_observation s ON (s.facility_id,s.id)=(b.facility_id,b.source_observation_id)
		WHERE b.id=id(71);
		INSERT INTO eligibility_decision (facility_id,id,case_id,opening_id,policy_id,permission_id,gate,evaluated_by_staff_id,reason_code)
		VALUES (id(1),id(851),id(41),id(805),id(820),id(821),'offer',id(10),'current_evidence');
		INSERT INTO eligibility_evidence (facility_id,decision_id,case_id,evidence_id)
		SELECT id(1),id(851),id(41),id(proof) FROM (VALUES (823),(824),(825),(826)) p(proof);
		INSERT INTO offer (facility_id,id,case_id,person_id,opening_id,eligibility_id,origin_endpoint_id,
		    destination_endpoint_id,clerk_staff_id,expires_at)
		SELECT facility_id,id(852),id(41),id(31),id,id(851),id(850),destination_endpoint_id,id(10),
		       clock_timestamp()+interval '1 second' FROM opening WHERE id=id(805);
		INSERT INTO work_task (facility_id,case_id,requirement_kind,context_kind,opening_id,owner_staff_id,due_at,reason)
		SELECT facility_id,id(41),'anaesthesia','opening',id,id(11),usable_until,'opening evidence requested'
		FROM opening WHERE id=id(805);
	`)
	// Fixture only: move the opening's window into the past. The transition guard keeps it immutable.
	fundingTestExec(t, admin, `
		ALTER TABLE opening DISABLE TRIGGER opening_transition;
		UPDATE opening SET approved_at=clock_timestamp()-interval '2 hours',usable_until=clock_timestamp()-interval '1 hour'
		WHERE id=id(805);
		ALTER TABLE opening ENABLE TRIGGER opening_transition;
	`)
	facility := fundingTestID(1)
	sweep := func() int64 {
		t.Helper()
		count, err := offers.WithdrawLapsedOpenings(t.Context(), runtime, facility)
		if err != nil {
			t.Fatal(err)
		}
		return count
	}

	if n := sweep(); n != 0 {
		t.Fatalf("an opening with an open offer lapsed: %d", n)
	}
	fundingTestExec(t, admin, `
		SELECT pg_sleep(greatest(0,extract(epoch FROM expires_at-clock_timestamp()))) FROM offer WHERE id=id(852);
	`)
	if n, err := offers.ExpireDueOffers(t.Context(), runtime, facility); err != nil || n != 1 {
		t.Fatalf("offer expiry: %d %v", n, err)
	}
	if n := sweep(); n != 1 {
		t.Fatalf("the unused opening did not lapse: %d", n)
	}
	if n := sweep(); n != 0 {
		t.Fatalf("a lapsed opening was withdrawn twice: %d", n)
	}

	var state, reason, taskState, taskReason, actor string
	err := admin.QueryRowContext(t.Context(), `
		SELECT n.state,n.withdrawal_reason,t.state,t.reason,s.subject
		FROM casebaton.opening n
		JOIN casebaton.work_task t ON (t.facility_id,t.opening_id)=(n.facility_id,n.id)
		JOIN casebaton.audit_event a ON a.facility_id=n.facility_id AND a.object_ref=n.id::text AND a.action='withdraw_opening'
		JOIN casebaton.staff s ON (s.facility_id,s.id)=(a.facility_id,a.principal_id)
		WHERE n.id=$1
	`, fundingTestID(805)).Scan(&state, &reason, &taskState, &taskReason, &actor)
	if err != nil {
		t.Fatal(err)
	}
	if state != "withdrawn" || reason != offers.LapsedOpeningReason || taskState != "withdrawn" ||
		taskReason != "opening withdrawn" || actor != "offer-expiry" {
		t.Fatalf("lapse left %s/%s, task %s/%s, audited as %s", state, reason, taskState, taskReason, actor)
	}
}
