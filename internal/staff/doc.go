// Package staff is the facility's staff API, its background workers and the server for the
// staff browser app. One process serves one facility.
//
// # Request lifecycle
//
// Every API route is registered in routes.go as
//
//	s.mux.HandleFunc("POST "+prefix+"/offers/{offer}/responses", s.withStaff("offer", respondOffer))
//
// withStaff (server.go) reads the session cookie, opens one PostgreSQL transaction bound to
// the facility, resolves the signed-in [Actor] and calls the endpoint:
//
//	func respondOffer(r *http.Request, tx *sql.Tx, a Actor) (Reply, error)
//
// The endpoint checks the actor's current grants, reads and writes inside tx and returns a
// [Reply]. withStaff commits before writing the reply, so a client never sees success for a
// rolled-back write. A returned error rolls the transaction back. Errors made with problem()
// become a JSON {"code": ...} with their status. Any other error becomes a 500 and is logged
// without patient data. The first argument to withStaff names the record kind written to the
// audit trail when access is denied.
//
// # Commands
//
// A command is a POST that changes state. It runs through runSiteCommand or
// runAuthorizedCommand (site_command.go), which take the Idempotency-Key, replay a saved
// result for a repeated key and save the result, receipt and audit event in the same
// transaction as the write. Commands on a versioned record read the expected version from
// If-Match with expectedVersion. A client that loses a reply reads the saved result again
// through GET /command-receipt (command_receipt.go).
//
// # Files
//
// Files are named for the workflow they serve, such as intake_*, opening_*, offer_*, move_*,
// patient_contact_* and session_reporting_*. Shared plumbing lives in server.go (routing,
// sessions, errors), access.go (actors and grants), request.go (request parsing),
// site_command.go (commands and receipts), and session.go and facility_login.go (sign-in). Tests sit beside the code
// they cover and run against a disposable PostgreSQL cluster; see DEVELOPMENT.md.
package staff
