package web

import (
	"embed"
	"encoding/json"
	"io/fs"
)

//go:embed all:dist
//go:embed package.json
var distFS embed.FS

// DistFS returns the embedded static frontend assets rooted at dist/.
func DistFS() (fs.FS, error) {
	return fs.Sub(distFS, "dist")
}

// AppVersion returns the release-managed version from web/package.json
// verbatim (without a v prefix), or an empty string when it is unavailable.
func AppVersion() string {
	raw, err := distFS.ReadFile("package.json")
	if err != nil {
		return ""
	}
	var pkg struct {
		Version string `json:"version"`
	}
	if err := json.Unmarshal(raw, &pkg); err != nil {
		return ""
	}
	return pkg.Version
}
