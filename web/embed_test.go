package web

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

func TestAppVersionMatchesPackageJSON(t *testing.T) {
	raw, err := os.ReadFile("package.json")
	if err != nil {
		t.Fatalf("read package.json: %v", err)
	}
	var pkg struct {
		Version string `json:"version"`
	}
	if err := json.Unmarshal(raw, &pkg); err != nil {
		t.Fatalf("decode package.json: %v", err)
	}
	if pkg.Version == "" {
		t.Fatalf("package.json version is empty")
	}
	got := AppVersion()
	if got != pkg.Version {
		t.Fatalf("AppVersion() = %q, want %q", got, pkg.Version)
	}
	if strings.HasPrefix(got, "v") {
		t.Fatalf("AppVersion() must not include a v prefix, got %q", got)
	}
}
