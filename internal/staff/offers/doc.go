// Package offers is the offers and moves boundary. It turns a released, staffed theatre slot
// into one expiring offer to an eligible patient and carries an accepted offer through to a
// booking move that staff read back from the hospital record.
//
// The workflow runs in this order, and the files follow it:
//
//	opening*.go          approve a staffed opening and rank eligible candidates
//	reserve_permission   record a patient's consent to be offered an earlier date
//	offer_*.go           create one offer, record the response, expire it on time
//	move_*.go            submit, hand off, read back and reconcile the booking move
//	patient_contact*.go  authorise and record contact with the patient about the move
//	recovery*.go         review possible effects after a database restore
//
// Anything that can set a hospital change in motion first marks the independent effect journal
// (booking_journal.go), so a restored database cannot repeat it. [Effects] passes that journal
// to the endpoints that need it.
package offers
