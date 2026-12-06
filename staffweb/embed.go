//go:build staffui

// Package staffweb holds the staff browser build served by the Go process.
package staffweb

import (
	"embed"
	"io/fs"
)

// make build runs Vite first. Its output travels in the same binary as the API.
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
