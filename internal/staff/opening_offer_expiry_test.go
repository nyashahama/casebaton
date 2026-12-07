package staff

import (
	"testing"

	"github.com/nyashahama/casebaton/internal/staff/offers"
)

func TestOpeningOfferExpiryRejectsLateResponseAndReleasesOnce(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	seedOfferCandidate(t, admin)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(1),id(10),'record_offer_response','theatre_clerk','facility',id(13),now());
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
	`)
	// Wait against the database clock for this one short, synthetic offer.
	fundingTestExec(t, admin, `
		SELECT pg_sleep(greatest(0,extract(epoch FROM expires_at-clock_timestamp()))) FROM offer WHERE id=id(852);
	`)
	id, facility := fundingTestID(852), fundingTestID(1)
	if _, err := offers.ExpireDueOffers(t.Context(), runtime, facility); err == nil {
		t.Fatal("a worker without an audit identity expired an offer")
	}
	assertOfferOutcome(t, admin, id, "open", 4, 1, 0, 0)
	fundingTestExec(t, admin, `
		INSERT INTO staff (facility_id,issuer,subject,principal_kind)
		VALUES (id(1),'urn:casebaton:service','offer-expiry','service');
	`)

	clerk := staffTestRequest(t, runtime, "clerk")
	type sweep struct {
		count int64
		err   error
	}
	sweeps := make(chan sweep, 2)
	start := make(chan struct{})
	for range 2 {
		go func() {
			<-start
			count, err := offers.ExpireDueOffers(t.Context(), runtime, facility)
			sweeps <- sweep{count, err}
		}()
	}
	close(start)
	late := clerk("POST", "/offers/"+id+"/responses", syntheticAcceptance, `"1"`, "too-late", "")
	first, second := <-sweeps, <-sweeps
	if late.Code != 409 || late.Body.String() != "{\"code\":\"offer_expired\"}\n" ||
		first.err != nil || second.err != nil || first.count+second.count != 1 {
		t.Fatalf("expiry race: late response %d %s, sweeps %+v and %+v", late.Code, late.Body, first, second)
	}
	assertOfferOutcome(t, admin, id, "expired", 0, 0, 0, 0)
	var count int
	err := admin.QueryRowContext(t.Context(), `
		SELECT count(*) FROM casebaton.audit_event a
		JOIN casebaton.staff s ON (s.facility_id,s.id)=(a.facility_id,a.principal_id)
		WHERE a.action='expire_offer' AND a.object_ref=$1 AND s.principal_kind='service'
	`, id).Scan(&count)
	if err != nil || count != 1 {
		t.Fatalf("expiry should leave one service audit event: %d %v", count, err)
	}
}
