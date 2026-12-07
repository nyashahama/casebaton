// Package outbox queues staff email in the same transaction as the change that causes it and
// delivers it after commit. [Queue] writes an outbox row; [DeliverNextEmail] sends one through
// a [Mailer]: SMTP at a facility, or .eml files in a directory for a rehearsal.
//
// Messages carry no patient data. A work notice says how many tasks are waiting, not which.
package outbox
