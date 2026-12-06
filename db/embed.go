// Package db holds the SQL shipped in the CaseBaton migration binary.
package db

import (
	"embed"
	"io/fs"
)

//go:embed migrations/*.sql
var migrations embed.FS

// Migrations returns the release's embedded SQL files.
func Migrations() (fs.FS, error) {
	return fs.Sub(migrations, "migrations")
}
