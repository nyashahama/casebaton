// Package db holds the SQL shipped in the CaseBaton migration binary.
package db

import (
	"embed"
	"io/fs"
)

// Embed these SQL files at build time so the binary carries its own schema.
//
//go:embed migrations/*.sql
var migrations embed.FS

// ProvisionSite initializes one explicitly approved facility.
//
//go:embed provision_site.sql
var ProvisionSite string

// Migrations returns the release's embedded SQL files.
func Migrations() (fs.FS, error) {
	// Make migrations the root so the runner can match files by name.
	return fs.Sub(migrations, "migrations")
}
