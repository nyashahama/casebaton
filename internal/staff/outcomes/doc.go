// Package outcomes is the outcomes boundary: the register of operations that actually
// happened, what became of each released slot, the finance ledger and queue, and the session
// reports and reporting cohorts computed from them.
//
// Each register entry, slot disposition and ledger fact cites a hospital observation recorded
// by package sources. Site-level measures are computed from those versioned observations.
package outcomes
