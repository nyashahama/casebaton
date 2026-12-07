package staff

import (
	"database/sql"
	"io/fs"
	"net/http"

	"github.com/nyashahama/casebaton/internal/staff/admin"
	"github.com/nyashahama/casebaton/internal/staff/cases"
	"github.com/nyashahama/casebaton/internal/staff/offers"
	"github.com/nyashahama/casebaton/internal/staff/outcomes"
	"github.com/nyashahama/casebaton/internal/staff/sources"
)

// Handler serves staff pages and the API on the same origin.
func Handler(db *sql.DB, site Site, assets fs.FS) http.Handler {
	s := newServer(db, site, assets)
	fx := offers.Effects{Journal: site.BookingJournal}
	const prefix = "/v1/facilities/{facility}"
	// Hospital lists, sources and verified intake
	s.mux.HandleFunc("POST "+prefix+"/sources/{source}/sessions", s.withStaff("theatre_session", sources.RegisterIntakeSession))
	s.mux.HandleFunc("POST "+prefix+"/sources/{source}/cases", s.withStaff("case", sources.RegisterIntakeCase))
	s.mux.HandleFunc("POST "+prefix+"/sources/{source}/cases/{case}/waiting-observations", s.withStaff("case", sources.RecordWaitingObservation))
	s.mux.HandleFunc("POST "+prefix+"/sources/{source}/cases/{case}/booking-identities", s.withStaff("booking", sources.RegisterBookingIdentity))
	s.mux.HandleFunc("POST "+prefix+"/sources/{source}/outcome-observations", s.withStaff("source_observation", sources.RecordOutcomeObservation))
	s.mux.HandleFunc("POST "+prefix+"/imports", s.withStaff("roster_import", sources.ImportList))
	s.mux.HandleFunc("GET "+prefix+"/imports/{import}", s.withStaff("roster_import", sources.ImportStatus))
	s.mux.HandleFunc("GET "+prefix+"/sources", s.withStaff("source_directory", sources.SourceDirectory))
	s.mux.HandleFunc("GET "+prefix+"/sources/{source}/intake-options", s.withStaff("intake_options", sources.IntakeOptions))
	s.mux.HandleFunc("GET "+prefix+"/sources/{source}/issues", s.withStaff("source_issue", sources.ListSourceIssues))
	s.mux.HandleFunc("POST "+prefix+"/sources/{source}/issues/{issue}/actions", s.withStaff("source_issue", sources.RecordSourceIssueAction))
	s.mux.HandleFunc("POST "+prefix+"/sources/{source}/identity-links/lookup", s.withStaff("identity_link_revision", sources.SourceIdentityLink))
	s.mux.HandleFunc("POST "+prefix+"/sources/{source}/identity-links/{entity}/replacements", s.withStaff("identity_link_revision", sources.ReplaceSourceIdentity))

	// Assigned work, case evidence and the funding worklist
	s.mux.HandleFunc("GET "+prefix+"/workspace", s.withStaff("workspace_directory", admin.WorkspaceDirectory))
	s.mux.HandleFunc("GET "+prefix+"/tasks", s.withStaff("work_task", cases.ListAssignedTasks))
	s.mux.HandleFunc("GET "+prefix+"/tasks/{task}", s.withStaff("work_task", cases.TaskDetail))
	s.mux.HandleFunc("POST "+prefix+"/tasks/{task}/actions", s.withStaff("work_task", cases.RecordTaskAction))
	s.mux.HandleFunc("GET "+prefix+"/worklist", s.withStaff("worklist", cases.Worklist))
	s.mux.HandleFunc("GET "+prefix+"/cases/{case}", s.withStaff("case", cases.CaseDetail))
	s.mux.HandleFunc("POST "+prefix+"/cases/{case}/evidence", s.withStaff("case", cases.RecordCaseEvidence))

	// Released bookings, staffed openings and reserve permission
	s.mux.HandleFunc("POST "+prefix+"/bookings/{booking}/release-follow-up", s.withStaff("work_task", cases.RecordReleaseFollowUp))
	s.mux.HandleFunc("GET "+prefix+"/bookings/{booking}/release-follow-up", s.withStaff("booking", cases.ReleaseFollowUpDetail))
	s.mux.HandleFunc("GET "+prefix+"/released-bookings", s.withStaff("booking", cases.ListReleasedBookings))
	s.mux.HandleFunc("POST "+prefix+"/openings", s.withStaff("opening", offers.ApproveOpening))
	s.mux.HandleFunc("GET "+prefix+"/openings", s.withStaff("opening", offers.ListOperationalOpenings))
	s.mux.HandleFunc("GET "+prefix+"/openings/{opening}", s.withStaff("opening", offers.OpeningDetail))
	s.mux.HandleFunc("GET "+prefix+"/openings/{opening}/candidates", s.withStaff("opening", offers.ListOpeningCandidates))
	s.mux.HandleFunc("POST "+prefix+"/openings/{opening}/withdrawals", s.withStaff("opening", offers.WithdrawOpening))
	s.mux.HandleFunc("POST "+prefix+"/openings/{opening}/readiness-requests", s.withStaff("work_task", offers.RequestOpeningReadiness))
	s.mux.HandleFunc("GET "+prefix+"/cases/{case}/reserve-permissions", s.withStaff("case", offers.ReservePermissionDetail))
	s.mux.HandleFunc("POST "+prefix+"/cases/{case}/reserve-permissions", s.withStaff("case", offers.RecordReservePermission))

	// Offers
	s.mux.HandleFunc("POST "+prefix+"/openings/{opening}/offers", s.withStaff("opening", offers.CreateOffer))
	s.mux.HandleFunc("GET "+prefix+"/offers", s.withStaff("offer", offers.ListOperationalOffers))
	s.mux.HandleFunc("GET "+prefix+"/offers/{offer}", s.withStaff("offer", offers.OfferDetail))
	s.mux.HandleFunc("POST "+prefix+"/offers/{offer}/responses", s.withStaff("offer", offers.RespondOffer))

	// Booking moves and patient contact
	s.mux.HandleFunc("GET "+prefix+"/moves", s.withStaff("booking_move", offers.ListOperationalMoves))
	s.mux.HandleFunc("GET "+prefix+"/moves/{move}", s.withStaff("booking_move", offers.MoveDetail))
	s.mux.HandleFunc("POST "+prefix+"/moves/{move}/submit", s.withStaff("booking_move", offers.SubmitMove))
	s.mux.HandleFunc("POST "+prefix+"/moves/{move}/execution-instructions", s.withStaff("booking_move", fx.IssueMoveInstruction))
	s.mux.HandleFunc("POST "+prefix+"/moves/{move}/reconciliations", s.withStaff("booking_move", offers.ReconcileMove))
	s.mux.HandleFunc("POST "+prefix+"/moves/{move}/slot-dispositions", s.withStaff("booking_move", outcomes.RecordSlotDisposition))
	s.mux.HandleFunc("GET "+prefix+"/moves/{move}/slot-dispositions", s.withStaff("booking_move", outcomes.GetSlotDispositions))
	s.mux.HandleFunc("POST "+prefix+"/moves/{move}/withdrawals", s.withStaff("booking_move", offers.WithdrawPreparedMove))
	s.mux.HandleFunc("GET "+prefix+"/moves/{move}/patient-contact", s.withStaff("contact_attempt", offers.PatientContactDetail))
	s.mux.HandleFunc("POST "+prefix+"/moves/{move}/patient-contact", s.withStaff("contact_attempt", fx.AuthorisePatientContact))
	s.mux.HandleFunc("POST "+prefix+"/moves/{move}/patient-contact/{attempt}/outcomes", s.withStaff("contact_outcome", offers.RecordPatientContact))

	// Register, finance and reports
	s.mux.HandleFunc("GET "+prefix+"/reports/cohorts", s.withStaff("reporting_cohort", outcomes.ListReportCohorts))
	s.mux.HandleFunc("POST "+prefix+"/reports/cohorts", s.withStaff("reporting_cohort", outcomes.DefineReportCohort))
	s.mux.HandleFunc("POST "+prefix+"/reports/sessions", s.withStaff("session_report", outcomes.PrepareSessionReport))
	s.mux.HandleFunc("GET "+prefix+"/reports/sessions", s.withStaff("session_report", outcomes.GetSessionReport))
	s.mux.HandleFunc("POST "+prefix+"/cases/{case}/outcomes", s.withStaff("case", outcomes.PostCaseOutcome))
	s.mux.HandleFunc("GET "+prefix+"/cases/{case}/outcomes", s.withStaff("case", outcomes.GetCaseOutcomes))

	// Recovery and restricted export
	s.mux.HandleFunc("GET "+prefix+"/recovery", s.withStaff("recovery", offers.RecoveryDetail))
	s.mux.HandleFunc("POST "+prefix+"/recovery/reviews", s.withStaff("recovery", fx.ScanRecovery))
	s.mux.HandleFunc("POST "+prefix+"/recovery/reviews/{review}/resolutions", s.withStaff("recovery", offers.ResolveRecovery))
	s.mux.HandleFunc("POST "+prefix+"/recovery/releases", s.withStaff("recovery", fx.ReleaseRecovery))
	s.mux.HandleFunc("POST "+prefix+"/cases/{case}/exports", s.withStaff("case", offers.PrepareCaseExport))
	s.mux.HandleFunc("GET "+prefix+"/exports/{export}", s.withStaff("case_export", offers.CaseExportDetail))
	s.mux.HandleFunc("POST "+prefix+"/exports/{export}/revocations", s.withStaff("case_export", offers.RevokeCaseExport))

	// Site membership, duty and handover, departures from priority order and the finance queue
	s.mux.HandleFunc("GET "+prefix+"/members", s.withStaff("staff_membership", admin.ListMembers))
	s.mux.HandleFunc("POST "+prefix+"/members/{staff}/actions", s.withStaff("staff_membership", admin.RecordMemberAction))
	s.mux.HandleFunc("POST "+prefix+"/invitations", s.withStaff("staff_invitation", admin.InviteMember))
	s.mux.HandleFunc("POST "+prefix+"/invitations/{invitation}/withdrawals", s.withStaff("staff_invitation", admin.WithdrawInvitation))
	s.mux.HandleFunc("GET "+prefix+"/audit", s.withStaff("audit_event", admin.ReadAuditLog))
	s.mux.HandleFunc("GET "+prefix+"/duty", s.withStaff("duty_assignment", admin.DutyRoster))
	s.mux.HandleFunc("POST "+prefix+"/duty", s.withStaff("duty_assignment", admin.AssignDuty))
	s.mux.HandleFunc("POST "+prefix+"/handover", s.withStaff("handover_note", admin.SaveHandover))
	s.mux.HandleFunc("GET "+prefix+"/priority-departures", s.withStaff("priority_departure", offers.ListPriorityDepartures))
	s.mux.HandleFunc("POST "+prefix+"/openings/{opening}/priority-departures", s.withStaff("priority_departure", offers.RequestPriorityDeparture))
	s.mux.HandleFunc("POST "+prefix+"/priority-departures/{departure}/decisions", s.withStaff("priority_departure", offers.DecidePriorityDeparture))
	s.mux.HandleFunc("GET "+prefix+"/finance/queue", s.withStaff("finance_queue", outcomes.FinanceQueue))
	s.mux.HandleFunc("POST "+prefix+"/finance/queries", s.withStaff("finance_query", outcomes.RaiseFinanceQuery))
	s.mux.HandleFunc("POST "+prefix+"/finance/queries/{query}/answers", s.withStaff("finance_query", outcomes.AnswerFinanceQuery))

	// Lost replies
	s.mux.HandleFunc("GET "+prefix+"/command-receipt", s.withStaff("command_receipt", commandReceipt))
	return s
}
