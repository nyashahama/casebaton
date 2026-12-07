package staff

import (
	"database/sql"
	"net/http"

	"github.com/nyashahama/casebaton/internal/staff/admin"
	"github.com/nyashahama/casebaton/internal/staff/cases"
	"github.com/nyashahama/casebaton/internal/staff/core"
	"github.com/nyashahama/casebaton/internal/staff/offers"
	"github.com/nyashahama/casebaton/internal/staff/outcomes"
	"github.com/nyashahama/casebaton/internal/staff/sources"
)

// commandReceipt serves GET /command-receipt. A client that lost a command reply sends the
// original Idempotency-Key and names the command in Command-Operation. Each reader checks the
// caller's current authority again before returning the saved result.
func commandReceipt(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	switch op := r.Header.Get("Command-Operation"); op {
	case sources.RegisterIntakeSessionOperation, sources.RegisterIntakeCaseOperation, sources.RecordWaitingObservationOperation, sources.RegisterBookingIdentityOperation:
		return sources.ReadIntakeReceipt(r, tx, a, op)
	case sources.ImportOperation:
		return sources.ImportReceipt(r, tx, a)
	case cases.FundingOperation:
		return cases.FundingReceipt(r, tx, a)
	case cases.ReadinessOperation:
		return cases.ReadinessReceipt(r, tx, a)
	case cases.TaskOperation:
		return cases.TaskReceipt(r, tx, a)
	case sources.SourceIssueOperation, sources.IdentityReplacementOperation:
		return sources.SourceReviewReceipt(r, tx, a, op)
	case sources.RecordOutcomeObservationOperation:
		return sources.ReadOutcomeObservationReceipt(r, tx, a)
	case outcomes.ManageReportCohortOperation:
		return core.ReadReceipt(r, tx, a, outcomes.ManageReportCohortOperation)
	case outcomes.PrepareSessionReportOperation:
		return outcomes.ReadSessionReportReceipt(r, tx, a)
	case outcomes.RegisterOutcomeOperation, outcomes.FinancePostingOperation, outcomes.FinanceSettlementOperation:
		return outcomes.CaseOutcomeReceipt(r, tx, a, op)
	case outcomes.SlotDispositionOperation:
		return core.ReadCaseReceipt(r, tx, a, outcomes.SlotDispositionOperation)
	case cases.ReleaseFollowUpOperation:
		return core.ReadReceipt(r, tx, a, cases.ReleaseFollowUpOperation)
	case offers.ApproveOpeningOperation:
		return core.ReadReceipt(r, tx, a, offers.ApproveOpeningOperation)
	case offers.WithdrawOpeningOperation:
		return core.ReadReceipt(r, tx, a, offers.WithdrawOpeningOperation)
	case offers.ReserveOperation:
		return offers.ReserveReceipt(r, tx, a)
	case offers.RequestReadinessOperation:
		return core.ReadScopedCaseReceipt(r, tx, a, offers.RequestReadinessOperation, offers.CreateOfferOperation)
	case offers.CreateOfferOperation:
		return core.ReadCaseReceipt(r, tx, a, offers.CreateOfferOperation)
	case offers.RespondOfferOperation:
		return core.ReadCaseReceipt(r, tx, a, offers.RespondOfferOperation)
	case offers.SubmitMoveOperation:
		return core.ReadCaseReceipt(r, tx, a, offers.SubmitMoveOperation)
	case offers.IssueMoveOperation:
		return core.ReadCaseReceipt(r, tx, a, offers.IssueMoveOperation)
	case offers.ReconcileMoveOperation:
		return offers.ReadMoveReconciliationReceipt(r, tx, a)
	case offers.WithdrawPreparedMoveOperation:
		return core.ReadCaseReceipt(r, tx, a, offers.WithdrawPreparedMoveOperation)
	case offers.ScanRecoveryOperation, offers.ResolveRecoveryOperation, offers.ReleaseRecoveryOperation:
		return core.ReadReceiptWithGrant(r, tx, a, op, offers.ManageRecovery)
	case offers.ExportCaseOperation, offers.RevokeExportOperation:
		return core.ReadScopedCaseReceipt(r, tx, a, op, offers.ExportCaseOperation)
	case offers.AuthorisePatientContactOperation:
		return core.ReadCaseReceipt(r, tx, a, offers.AuthorisePatientContactOperation)
	case offers.RecordPatientContactOperation:
		return offers.ReadPatientContactOutcomeReceipt(r, tx, a)
	case admin.MemberActionOperation, admin.InviteMemberOperation, admin.WithdrawInviteOperation:
		return core.ReadReceiptWithGrant(r, tx, a, op, admin.ManageMembership)
	case admin.AssignDutyOperation, admin.SaveHandoverOperation:
		return core.ReadReceiptWithGrant(r, tx, a, op, admin.ManageDuty)
	case offers.RequestDepartureOperation:
		return core.ReadReceiptWithGrant(r, tx, a, op, offers.CreateOfferOperation)
	case offers.DecideDepartureOperation:
		return core.ReadReceiptWithGrant(r, tx, a, op, offers.ReviewPriorityDeparture)
	case outcomes.RaiseQueryOperation, outcomes.AnswerQueryOperation:
		return core.ReadReceiptWithGrant(r, tx, a, op, outcomes.ManageFinanceQuery)
	default:
		return core.Reply{}, core.Problem(400, "unknown_operation")
	}
}
