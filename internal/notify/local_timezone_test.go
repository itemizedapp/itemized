package notify

import (
	"os"
	"path/filepath"
	"testing"
)

func TestLocalTimezoneNameFromSymlink(t *testing.T) {
	dir := t.TempDir()
	zonePath := filepath.Join(dir, "zoneinfo", "America", "New_York")
	if err := os.MkdirAll(filepath.Dir(zonePath), 0o755); err != nil {
		t.Fatalf("mkdir zoneinfo: %v", err)
	}
	if err := os.WriteFile(zonePath, []byte{}, 0o644); err != nil {
		t.Fatalf("write zoneinfo file: %v", err)
	}
	link := filepath.Join(dir, "localtime")
	if err := os.Symlink(zonePath, link); err != nil {
		t.Fatalf("symlink: %v", err)
	}

	if got := localTimezoneNameFrom(link); got != "America/New_York" {
		t.Fatalf("localTimezoneNameFrom = %q, want America/New_York", got)
	}
}

func TestLocalTimezoneNameFromRelativeSymlink(t *testing.T) {
	dir := t.TempDir()
	zonePath := filepath.Join(dir, "zoneinfo", "UTC")
	if err := os.MkdirAll(filepath.Dir(zonePath), 0o755); err != nil {
		t.Fatalf("mkdir zoneinfo: %v", err)
	}
	if err := os.WriteFile(zonePath, []byte{}, 0o644); err != nil {
		t.Fatalf("write zoneinfo file: %v", err)
	}
	link := filepath.Join(dir, "localtime")
	if err := os.Symlink(filepath.Join("zoneinfo", "UTC"), link); err != nil {
		t.Fatalf("symlink: %v", err)
	}

	if got := localTimezoneNameFrom(link); got != "UTC" {
		t.Fatalf("localTimezoneNameFrom = %q, want UTC", got)
	}
}

func TestLocalTimezoneNameFromMissingOrInvalid(t *testing.T) {
	dir := t.TempDir()
	regular := filepath.Join(dir, "localtime")
	if err := os.WriteFile(regular, []byte{}, 0o644); err != nil {
		t.Fatalf("write regular file: %v", err)
	}
	if got := localTimezoneNameFrom(regular); got != "" {
		t.Fatalf("regular file resolved to %q, want empty", got)
	}
	if got := localTimezoneNameFrom(filepath.Join(dir, "missing")); got != "" {
		t.Fatalf("missing path resolved to %q, want empty", got)
	}

	badTarget := filepath.Join(dir, "zoneinfo", "Mars", "Olympus")
	if err := os.MkdirAll(filepath.Dir(badTarget), 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if err := os.WriteFile(badTarget, []byte{}, 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	badLink := filepath.Join(dir, "bad-localtime")
	if err := os.Symlink(badTarget, badLink); err != nil {
		t.Fatalf("symlink: %v", err)
	}
	if got := localTimezoneNameFrom(badLink); got != "" {
		t.Fatalf("invalid zone resolved to %q, want empty", got)
	}
}
