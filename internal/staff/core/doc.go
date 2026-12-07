// Package core is what every staff endpoint is built on: the signed-in [Actor], the [Reply]
// an endpoint returns, [Problem] errors, grant checks, access audit, request parsing and
// commands with idempotency keys and receipts.
//
// An endpoint is an [Endpoint]: it receives the request, a transaction already bound to the
// facility and the actor, and returns a reply that the server sends only after commit.
//
//	func RespondOffer(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error)
//
// A command checks its grant with [RequireFacilityCommand] or [RequireCase], then writes
// through [RunCommand], which replays a repeated Idempotency-Key and saves the result, receipt
// and audit event in the same transaction as the write. Read the expected record version with
// [ExpectedVersion].
//
// core imports no workflow package. Every workflow package imports core.
package core
