//go:build staffui

// Package workspace holds the built staff browser bundle served by casebaton-staff.
package workspace

import (
	"embed"
	"io/fs"
)

// make build runs Vite first so the compiled UI travels inside the Go binary.
//
//go:embed dist
var files embed.FS

func Files() fs.FS {
	assets, err := fs.Sub(files, "dist")
	if err != nil {
		panic(err)
	}
	return assets
}
