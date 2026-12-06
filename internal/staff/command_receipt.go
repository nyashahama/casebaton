package staff

import (
	"database/sql"
	"net/http"
)

// commandReceipt serves GET /command-receipt. A client that lost a command reply sends the
// original Idempotency-Key and names the command in Command-Operation. Each reader checks the
// caller's current authority again before returning the saved result.
func commandReceipt(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	switch op := r.Header.Get("Command-Operation"); op {
	case registerIntakeSessionOperation, registerIntakeCaseOperation, recordWaitingObservationOperation, registerBookingIdentityOperation:
		return readIntakeReceipt(r, tx, a, op)
	case importOperation:
		return importReceipt(r, tx, a)
	case fundingOperation:
		return fundingReceipt(r, tx, a)
	case readinessOperation:
		return readinessReceipt(r, tx, a)
	case taskOperation:
		return taskReceipt(r, tx, a)
	case sourceIssueOperation, identityReplacementOperation:
		return sourceReviewReceipt(r, tx, a, op)
	case recordOutcomeObservationOperation:
		return readOutcomeObservationReceipt(r, tx, a)
	case manageReportCohortOperation:
		return readSiteCommandReceipt(r, tx, a, manageReportCohortOperation)
	case prepareSessionReportOperation:
		return readSessionReportReceipt(r, tx, a)
	case registerOutcomeOperation, financePostingOperation, financeSettlementOperation:
		return caseOutcomeReceipt(r, tx, a, op)
	case slotDispositionOperation:
		return readCaseReceipt(r, tx, a, slotDispositionOperation)
	case releaseFollowUpOperation:
		return readSiteCommandReceipt(r, tx, a, releaseFollowUpOperation)
	case approveOpeningOperation:
		return readSiteCommandReceipt(r, tx, a, approveOpeningOperation)
	case withdrawOpeningOperation:
		return readSiteCommandReceipt(r, tx, a, withdrawOpeningOperation)
	case reserveOperation:
		return reserveReceipt(r, tx, a)
	case createOfferOperation:
		return readCaseReceipt(r, tx, a, createOfferOperation)
	case respondOfferOperation:
		return readCaseReceipt(r, tx, a, respondOfferOperation)
	case submitMoveOperation:
		return readCaseReceipt(r, tx, a, submitMoveOperation)
	case issueMoveOperation:
		return readCaseReceipt(r, tx, a, issueMoveOperation)
	case reconcileMoveOperation:
		return readMoveReconciliationReceipt(r, tx, a)
	case withdrawPreparedMoveOperation:
		return readCaseReceipt(r, tx, a, withdrawPreparedMoveOperation)
	case scanRecoveryOperation, resolveRecoveryOperation, releaseRecoveryOperation:
		return readSiteCommandReceiptWithGrant(r, tx, a, op, manageRecovery)
	case exportCaseOperation, revokeExportOperation:
		return readScopedCaseReceipt(r, tx, a, op, exportCaseOperation)
	case authorisePatientContactOperation:
		return readCaseReceipt(r, tx, a, authorisePatientContactOperation)
	case recordPatientContactOperation:
		return readPatientContactOutcomeReceipt(r, tx, a)
	case memberActionOperation, inviteMemberOperation, withdrawInviteOperation:
		return readSiteCommandReceiptWithGrant(r, tx, a, op, manageMembership)
	case assignDutyOperation, saveHandoverOperation:
		return readSiteCommandReceiptWithGrant(r, tx, a, op, manageDuty)
	case requestDepartureOperation:
		return readSiteCommandReceiptWithGrant(r, tx, a, op, createOfferOperation)
	case decideDepartureOperation:
		return readSiteCommandReceiptWithGrant(r, tx, a, op, reviewPriorityDeparture)
	case raiseQueryOperation, answerQueryOperation:
		return readSiteCommandReceiptWithGrant(r, tx, a, op, manageFinanceQuery)
	default:
		return Reply{}, problem(400, "unknown_operation")
	}
}
