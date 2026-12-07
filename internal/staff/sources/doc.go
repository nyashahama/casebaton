// Package sources is the hospital observations boundary. It admits published theatre lists
// and verified intake from the hospital, keeps source identities linked and records what the
// hospital record says happened.
//
// The hospital stays the booking authority. Other packages read the last comparable
// observation and ask for reconciliation; they never edit a source projection.
//
// Files: import_* receive and publish list uploads (the worker in import_worker.go),
// intake_* register sessions, cases and booking identities, source_review.go handles source
// issues and identity replacements, and outcome_source.go records outcome observations.
package sources
