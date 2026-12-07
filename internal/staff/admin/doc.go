// Package admin is the access and site policy boundary: site membership, invitations, roles,
// duty and handover, the access audit log and the directory each workspace opens with.
//
// It owns writes to staff identities, grants, invitations and duty assignments. Other
// packages check grants through core and never write them.
package admin
