package staff

import (
	"database/sql"
	"io/fs"
	"net/http"
)

// Handler serves staff pages and the API on the same origin.
func Handler(db *sql.DB, site Site, assets fs.FS) http.Handler {
	s := newServer(db, site, assets)
	const prefix = "/v1/facilities/{facility}"
	s.mux.HandleFunc("POST "+prefix+"/sources/{source}/sessions", s.withStaff("theatre_session", registerIntakeSession))
	s.mux.HandleFunc("POST "+prefix+"/sources/{source}/cases", s.withStaff("case", registerIntakeCase))
	s.mux.HandleFunc("POST "+prefix+"/sources/{source}/cases/{case}/waiting-observations", s.withStaff("case", recordWaitingObservation))
	s.mux.HandleFunc("POST "+prefix+"/sources/{source}/cases/{case}/booking-identities", s.withStaff("booking", registerBookingIdentity))
	s.mux.HandleFunc("POST "+prefix+"/sources/{source}/outcome-observations", s.withStaff("source_observation", recordOutcomeObservation))
	s.mux.HandleFunc("POST "+prefix+"/imports", s.withStaff("roster_import", importList))
	s.mux.HandleFunc("GET "+prefix+"/imports/{import}", s.withStaff("roster_import", importStatus))
	s.mux.HandleFunc("GET "+prefix+"/workspace", s.withStaff("workspace_directory", workspaceDirectory))
	s.mux.HandleFunc("GET "+prefix+"/tasks", s.withStaff("work_task", listAssignedTasks))
	s.mux.HandleFunc("GET "+prefix+"/tasks/{task}", s.withStaff("work_task", taskDetail))
	s.mux.HandleFunc("POST "+prefix+"/tasks/{task}/actions", s.withStaff("work_task", recordTaskAction))
	s.mux.HandleFunc("GET "+prefix+"/sources", s.withStaff("source_directory", sourceDirectory))
	s.mux.HandleFunc("GET "+prefix+"/sources/{source}/intake-options", s.withStaff("intake_options", intakeOptions))
	s.mux.HandleFunc("GET "+prefix+"/sources/{source}/issues", s.withStaff("source_issue", listSourceIssues))
	s.mux.HandleFunc("POST "+prefix+"/sources/{source}/issues/{issue}/actions", s.withStaff("source_issue", recordSourceIssueAction))
	s.mux.HandleFunc("POST "+prefix+"/sources/{source}/identity-links/lookup", s.withStaff("identity_link_revision", sourceIdentityLink))
	s.mux.HandleFunc("POST "+prefix+"/sources/{source}/identity-links/{entity}/replacements", s.withStaff("identity_link_revision", replaceSourceIdentity))
	s.mux.HandleFunc("GET "+prefix+"/reports/cohorts", s.withStaff("reporting_cohort", listReportCohorts))
	s.mux.HandleFunc("POST "+prefix+"/reports/cohorts", s.withStaff("reporting_cohort", defineReportCohort))
	s.mux.HandleFunc("POST "+prefix+"/reports/sessions", s.withStaff("session_report", prepareSessionReport))
	s.mux.HandleFunc("GET "+prefix+"/reports/sessions", s.withStaff("session_report", getSessionReport))
	s.mux.HandleFunc("GET "+prefix+"/worklist", s.withStaff("worklist", worklist))
	s.mux.HandleFunc("GET "+prefix+"/cases/{case}", s.withStaff("case", caseDetail))
	s.mux.HandleFunc("POST "+prefix+"/cases/{case}/evidence", s.withStaff("case", recordCaseEvidence))
	s.mux.HandleFunc("POST "+prefix+"/cases/{case}/outcomes", s.withStaff("case", postCaseOutcome))
	s.mux.HandleFunc("GET "+prefix+"/cases/{case}/outcomes", s.withStaff("case", getCaseOutcomes))
	s.mux.HandleFunc("POST "+prefix+"/bookings/{booking}/release-follow-up", s.withStaff("work_task", recordReleaseFollowUp))
	s.mux.HandleFunc("GET "+prefix+"/bookings/{booking}/release-follow-up", s.withStaff("booking", releaseFollowUpDetail))
	s.mux.HandleFunc("POST "+prefix+"/openings", s.withStaff("opening", approveOpening))
	s.mux.HandleFunc("GET "+prefix+"/openings", s.withStaff("opening", listOperationalOpenings))
	s.mux.HandleFunc("GET "+prefix+"/openings/{opening}", s.withStaff("opening", openingDetail))
	s.mux.HandleFunc("GET "+prefix+"/openings/{opening}/candidates", s.withStaff("opening", listOpeningCandidates))
	s.mux.HandleFunc("POST "+prefix+"/openings/{opening}/offers", s.withStaff("opening", createOffer))
	s.mux.HandleFunc("POST "+prefix+"/openings/{opening}/withdrawals", s.withStaff("opening", withdrawOpening))
	s.mux.HandleFunc("GET "+prefix+"/offers", s.withStaff("offer", listOperationalOffers))
	s.mux.HandleFunc("GET "+prefix+"/offers/{offer}", s.withStaff("offer", offerDetail))
	s.mux.HandleFunc("POST "+prefix+"/offers/{offer}/responses", s.withStaff("offer", respondOffer))
	s.mux.HandleFunc("GET "+prefix+"/moves", s.withStaff("booking_move", listOperationalMoves))
	s.mux.HandleFunc("GET "+prefix+"/moves/{move}", s.withStaff("booking_move", moveDetail))
	s.mux.HandleFunc("POST "+prefix+"/moves/{move}/submit", s.withStaff("booking_move", submitMove))
	s.mux.HandleFunc("POST "+prefix+"/moves/{move}/execution-instructions", s.withStaff("booking_move", s.issueMoveInstruction))
	s.mux.HandleFunc("POST "+prefix+"/moves/{move}/reconciliations", s.withStaff("booking_move", reconcileMove))
	s.mux.HandleFunc("POST "+prefix+"/moves/{move}/slot-dispositions", s.withStaff("booking_move", recordSlotDisposition))
	s.mux.HandleFunc("GET "+prefix+"/moves/{move}/slot-dispositions", s.withStaff("booking_move", getSlotDispositions))
	s.mux.HandleFunc("POST "+prefix+"/moves/{move}/withdrawals", s.withStaff("booking_move", withdrawPreparedMove))
	s.mux.HandleFunc("GET "+prefix+"/recovery", s.withStaff("recovery", recoveryDetail))
	s.mux.HandleFunc("POST "+prefix+"/recovery/reviews", s.withStaff("recovery", s.scanRecovery))
	s.mux.HandleFunc("POST "+prefix+"/recovery/reviews/{review}/resolutions", s.withStaff("recovery", resolveRecovery))
	s.mux.HandleFunc("POST "+prefix+"/recovery/releases", s.withStaff("recovery", s.releaseRecovery))
	s.mux.HandleFunc("POST "+prefix+"/cases/{case}/exports", s.withStaff("case", prepareCaseExport))
	s.mux.HandleFunc("GET "+prefix+"/exports/{export}", s.withStaff("case_export", caseExportDetail))
	s.mux.HandleFunc("POST "+prefix+"/exports/{export}/revocations", s.withStaff("case_export", revokeCaseExport))
	s.mux.HandleFunc("GET "+prefix+"/moves/{move}/patient-contact", s.withStaff("contact_attempt", patientContactDetail))
	s.mux.HandleFunc("POST "+prefix+"/moves/{move}/patient-contact", s.withStaff("contact_attempt", s.authorisePatientContact))
	s.mux.HandleFunc("POST "+prefix+"/moves/{move}/patient-contact/{attempt}/outcomes", s.withStaff("contact_outcome", recordPatientContact))
	s.mux.HandleFunc("GET "+prefix+"/cases/{case}/reserve-permissions", s.withStaff("case", reservePermissionDetail))
	s.mux.HandleFunc("POST "+prefix+"/cases/{case}/reserve-permissions", s.withStaff("case", recordReservePermission))
	// Site administration, duty, priority departures and the finance queue.
	s.mux.HandleFunc("GET "+prefix+"/members", s.withStaff("staff_membership", listMembers))
	s.mux.HandleFunc("POST "+prefix+"/members/{staff}/actions", s.withStaff("staff_membership", recordMemberAction))
	s.mux.HandleFunc("POST "+prefix+"/invitations", s.withStaff("staff_invitation", s.inviteMember))
	s.mux.HandleFunc("POST "+prefix+"/invitations/{invitation}/withdrawals", s.withStaff("staff_invitation", withdrawInvitation))
	s.mux.HandleFunc("GET "+prefix+"/audit", s.withStaff("audit_event", readAuditLog))
	s.mux.HandleFunc("GET "+prefix+"/duty", s.withStaff("duty_assignment", dutyRoster))
	s.mux.HandleFunc("POST "+prefix+"/duty", s.withStaff("duty_assignment", assignDuty))
	s.mux.HandleFunc("POST "+prefix+"/handover", s.withStaff("handover_note", saveHandover))
	s.mux.HandleFunc("GET "+prefix+"/priority-departures", s.withStaff("priority_departure", listPriorityDepartures))
	s.mux.HandleFunc("POST "+prefix+"/openings/{opening}/priority-departures", s.withStaff("priority_departure", requestPriorityDeparture))
	s.mux.HandleFunc("POST "+prefix+"/priority-departures/{departure}/decisions", s.withStaff("priority_departure", decidePriorityDeparture))
	s.mux.HandleFunc("GET "+prefix+"/finance/queue", s.withStaff("finance_queue", financeQueue))
	s.mux.HandleFunc("POST "+prefix+"/finance/queries", s.withStaff("finance_query", raiseFinanceQuery))
	s.mux.HandleFunc("POST "+prefix+"/finance/queries/{query}/answers", s.withStaff("finance_query", answerFinanceQuery))
	s.mux.HandleFunc("GET "+prefix+"/command-receipt", s.withStaff("command_receipt", func(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
		switch r.Header.Get("Command-Operation") {
		case registerIntakeSessionOperation, registerIntakeCaseOperation, recordWaitingObservationOperation, registerBookingIdentityOperation:
			return readIntakeReceipt(r, tx, a, r.Header.Get("Command-Operation"))
		case importOperation:
			return importReceipt(r, tx, a)
		case fundingOperation:
			return fundingReceipt(r, tx, a)
		case readinessOperation:
			return readinessReceipt(r, tx, a)
		case taskOperation:
			return taskReceipt(r, tx, a)
		case sourceIssueOperation, identityReplacementOperation:
			return sourceReviewReceipt(r, tx, a, r.Header.Get("Command-Operation"))
		case recordOutcomeObservationOperation:
			return readOutcomeObservationReceipt(r, tx, a)
		case manageReportCohortOperation:
			return readSiteCommandReceipt(r, tx, a, manageReportCohortOperation)
		case prepareSessionReportOperation:
			return readSessionReportReceipt(r, tx, a)
		case registerOutcomeOperation, financePostingOperation, financeSettlementOperation:
			return caseOutcomeReceipt(r, tx, a, r.Header.Get("Command-Operation"))
		case slotDispositionOperation:
			return readOfferReceipt(r, tx, a, slotDispositionOperation)
		case releaseFollowUpOperation:
			return readSiteCommandReceipt(r, tx, a, releaseFollowUpOperation)
		case approveOpeningOperation:
			return readSiteCommandReceipt(r, tx, a, approveOpeningOperation)
		case withdrawOpeningOperation:
			return readSiteCommandReceipt(r, tx, a, withdrawOpeningOperation)
		case reserveOperation:
			return reserveReceipt(r, tx, a)
		case createOfferOperation:
			return readOfferReceipt(r, tx, a, createOfferOperation)
		case respondOfferOperation:
			return readOfferReceipt(r, tx, a, respondOfferOperation)
		case submitMoveOperation:
			return readOfferReceipt(r, tx, a, submitMoveOperation)
		case issueMoveOperation:
			return readOfferReceipt(r, tx, a, issueMoveOperation)
		case reconcileMoveOperation:
			return readMoveReconciliationReceipt(r, tx, a)
		case withdrawPreparedMoveOperation:
			return readOfferReceipt(r, tx, a, withdrawPreparedMoveOperation)
		case scanRecoveryOperation, resolveRecoveryOperation, releaseRecoveryOperation:
			return readSiteCommandReceiptWithGrant(r, tx, a, r.Header.Get("Command-Operation"), manageRecovery)
		case exportCaseOperation, revokeExportOperation:
			return readScopedCaseReceipt(r, tx, a, r.Header.Get("Command-Operation"), exportCaseOperation)
		case authorisePatientContactOperation:
			return readOfferReceipt(r, tx, a, authorisePatientContactOperation)
		case recordPatientContactOperation:
			return readPatientContactOutcomeReceipt(r, tx, a)
		case memberActionOperation, inviteMemberOperation, withdrawInviteOperation:
			return readSiteCommandReceiptWithGrant(r, tx, a, r.Header.Get("Command-Operation"), manageMembership)
		case assignDutyOperation, saveHandoverOperation:
			return readSiteCommandReceiptWithGrant(r, tx, a, r.Header.Get("Command-Operation"), manageDuty)
		case requestDepartureOperation:
			return readSiteCommandReceiptWithGrant(r, tx, a, requestDepartureOperation, createOfferOperation)
		case decideDepartureOperation:
			return readSiteCommandReceiptWithGrant(r, tx, a, decideDepartureOperation, reviewPriorityDeparture)
		case raiseQueryOperation, answerQueryOperation:
			return readSiteCommandReceiptWithGrant(r, tx, a, r.Header.Get("Command-Operation"), manageFinanceQuery)
		default:
			return Reply{}, problem(400, "unknown_operation")
		}
	}))
	return s
}
