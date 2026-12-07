// Package staff serves one facility's staff API, its sign-in and the staff browser app on
// one origin. It owns the HTTP side: routing, sessions, security headers and error replies.
// The workflows themselves live in the packages below it.
//
// # Packages
//
// Each workflow package owns the writes of one boundary in docs/design/05-architecture.md:
//
//	core      what every endpoint is built on: actors, replies, grants, audit, commands
//	admin     access and site policy: members, invitations, duty, the audit log
//	outbox    staff email, queued in the command's transaction and sent after commit
//	sources   hospital observations: list imports, verified intake, source review
//	cases     cases and readiness: work tasks, funding and readiness evidence
//	offers    offers and moves: openings, offers, booking moves, patient contact, recovery
//	outcomes  the register, slot outcomes, finance and reports
//
// Imports run one way. Every package may use core; admin may use outbox; offers may use
// cases; outcomes may use offers and sources. No workflow package imports this one.
// TestPackageBoundaries enforces the order, so a change that needs another direction has to
// change the design first.
//
// # Request lifecycle
//
// Every API route is registered in routes.go as
//
//	s.mux.HandleFunc("POST "+prefix+"/offers/{offer}/responses", s.withStaff("offer", offers.RespondOffer))
//
// withStaff (server.go) reads the session cookie, opens one PostgreSQL transaction bound to
// the facility, resolves the signed-in [core.Actor] and calls the endpoint:
//
//	func RespondOffer(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error)
//
// The endpoint checks the actor's current grants, reads and writes inside tx and returns a
// [core.Reply]. withStaff commits before writing the reply, so a client never sees success for
// a rolled-back write. A returned error rolls the transaction back. Errors made with
// [core.Problem] become a JSON {"code": ...} with their status. Any other error becomes a 500
// and is logged without patient data. The first argument to withStaff names the record kind
// written to the audit trail when access is denied.
//
// # Commands
//
// A command is a POST that changes state. It runs through core.RunCommand or one of its
// variants, which take the Idempotency-Key, replay a saved result for a repeated key and save
// the result, receipt and audit event in the same transaction as the write. Commands on a
// versioned record read the expected version from If-Match with core.ExpectedVersion. A client
// that loses a reply reads the saved result again through GET /command-receipt, which
// command_receipt.go sends to the reader for each operation.
//
// # Tests
//
// The tests in this package drive the whole handler over HTTP against a disposable
// PostgreSQL cluster, because most workflows depend on the ones before them: an offer needs an
// opening, which needs a published list. Unit tests for a single package sit beside its code.
// TestQueriesMatchSchema prepares every SQL statement in these packages against the migrated
// schema. See DEVELOPMENT.md for the make targets that set up the databases.
package staff
