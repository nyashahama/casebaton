package staff

import (
	"context"
	"fmt"
	"net/http"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
	"github.com/nyashahama/casebaton/internal/staff/offers"
)

const probeTimeout = 2 * time.Second

func (s *server) ready(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), probeTimeout)
	defer cancel()
	if _, err := offers.StaffGeneration(ctx, s.site.BookingJournal); err != nil {
		sendError(w, err)
		return
	}
	tx, err := core.BeginFacility(ctx, s.db, s.site.FacilityID)
	if err == nil {
		defer tx.Rollback()
		var facility string
		err = tx.QueryRowContext(ctx, "SELECT id FROM facility WHERE id=$1", s.site.FacilityID).Scan(&facility)
	}
	if err != nil {
		recordFailure(w, err)
		sendError(w, core.Problem(503, "database_unavailable"))
		return
	}
	writeReply(w, core.Reply{Body: map[string]string{"status": "ready"}})
}

func (s *server) metrics(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), probeTimeout)
	defer cancel()
	tx, err := core.BeginFacility(ctx, s.db, s.site.FacilityID)
	var waiting, quarantined int64
	var oldest float64
	if err == nil {
		defer tx.Rollback()
		// Match the mail worker's due jobs, including those it can reclaim after a crash.
		err = tx.QueryRowContext(ctx, `
			WITH jobs AS (
				SELECT state,created_at FROM outbox_event
				WHERE facility_id=$1 AND event_type LIKE 'email.%'
				AND ((state='pending' AND available_at<=statement_timestamp())
				  OR (state='leased' AND lease_until<statement_timestamp()) OR state='quarantined')
			)
			SELECT count(*) FILTER (WHERE state<>'quarantined'),
			       greatest(0,extract(epoch FROM statement_timestamp() - min(created_at)
			       FILTER (WHERE state<>'quarantined')))::float8,
			       count(*) FILTER (WHERE state='quarantined') FROM jobs
		`, s.site.FacilityID).Scan(&waiting, &oldest, &quarantined)
	}
	if err != nil {
		recordFailure(w, err)
		sendError(w, core.Problem(503, "metrics_unavailable"))
		return
	}
	w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
	fmt.Fprintf(w, "# TYPE casebaton_outbox_waiting gauge\ncasebaton_outbox_waiting %d\n"+
		"# TYPE casebaton_outbox_oldest_waiting_seconds gauge\ncasebaton_outbox_oldest_waiting_seconds %.3f\n"+
		"# TYPE casebaton_outbox_quarantined gauge\ncasebaton_outbox_quarantined %d\n", waiting, oldest, quarantined)
}
