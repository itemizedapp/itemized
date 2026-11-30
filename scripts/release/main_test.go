package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const sampleChangelog = `# Changelog

All notable changes to itemized are documented here.

## [Unreleased]

Unreleased changes live as fragments in [` + "`changelog.d/`" + `](changelog.d/). Do not add entries here by hand; ` + "`make release-prepare`" + ` assembles this section on release.

## [1.2.4](https://github.com/itemizedapp/itemized/compare/v1.2.3...v1.2.4) (2026-11-29)

### Code Refactoring

- clean up settings panels

[Unreleased]: https://github.com/itemizedapp/itemized/compare/v1.2.4...HEAD
`

const samplePackageJSON = `{
  "name": "itemized-web",
  "private": true,
  "version": "1.2.4",
  "dependencies": {
    "same-ver-dep": "1.2.4"
  }
}
`

const sampleLockfileJSON = `{
  "name": "itemized-web",
  "version": "1.2.4",
  "lockfileVersion": 3,
  "packages": {
    "": {
      "name": "itemized-web",
      "version": "1.2.4",
      "dependencies": {
        "same-ver-dep": "1.2.4"
      }
    },
    "node_modules/same-ver-dep": {
      "version": "1.2.4"
    }
  }
}
`

func setupRepo(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()

	for _, sec := range sectionOrder {
		if err := os.MkdirAll(filepath.Join(dir, "changelog.d", sec), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.MkdirAll(filepath.Join(dir, "web"), 0o755); err != nil {
		t.Fatal(err)
	}

	mustWrite(t, filepath.Join(dir, "CHANGELOG.md"), sampleChangelog)
	mustWrite(t, filepath.Join(dir, "web", "package.json"), samplePackageJSON)
	mustWrite(t, filepath.Join(dir, "web", "package-lock.json"), sampleLockfileJSON)
	return dir
}

func mustWrite(t *testing.T, path, content string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func mustRead(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestPrepareFinalReleaseAndLockfileSafety(t *testing.T) {
	dir := setupRepo(t)

	mustWrite(t, filepath.Join(dir, "changelog.d", "Added", "oidc-groups.md"),
		"- **OIDC group mapping.** Map OIDC claims to household roles.\n  Upgrade note: Adds optional `OIDC_ADMIN_GROUP` environment variable.\n")
	mustWrite(t, filepath.Join(dir, "changelog.d", "Fixed", "scanner-focus.md"),
		"- **Barcode focus.** Restore input focus after closing the scan drawer.\n")

	err := runPrepare(options{root: dir, version: "1.2.5", date: "2026-12-01"})
	if err != nil {
		t.Fatalf("runPrepare failed: %v", err)
	}

	cl := mustRead(t, filepath.Join(dir, "CHANGELOG.md"))
	for _, want := range []string{
		"## [1.2.5] - 2026-12-01",
		"### Upgrade notes\n\n- Adds optional `OIDC_ADMIN_GROUP` environment variable.",
		"### Added\n\n- **OIDC group mapping.**",
		"### Fixed\n\n- **Barcode focus.**",
		"[Unreleased]: https://github.com/itemizedapp/itemized/compare/v1.2.5...HEAD",
		"[1.2.5]: https://github.com/itemizedapp/itemized/compare/v1.2.4...v1.2.5",
	} {
		if !strings.Contains(cl, want) {
			t.Errorf("CHANGELOG.md missing %q\ngot:\n%s", want, cl)
		}
	}
	if strings.Contains(cl, "Upgrade note:") {
		t.Errorf("Upgrade note prefix was not stripped from bullet:\n%s", cl)
	}

	// Consumed fragments must be deleted.
	if _, err := os.Stat(filepath.Join(dir, "changelog.d", "Added", "oidc-groups.md")); !os.IsNotExist(err) {
		t.Error("expected consumed fragment to be deleted")
	}

	// Lockfile root and packages[""] bumped; dependency version "1.2.4" untouched.
	lock := mustRead(t, filepath.Join(dir, "web", "package-lock.json"))
	if strings.Count(lock, `"version": "1.2.5"`) != 2 {
		t.Errorf("expected exactly 2 root version bumps in lockfile, got:\n%s", lock)
	}
	if !strings.Contains(lock, "\"node_modules/same-ver-dep\": {\n      \"version\": \"1.2.4\"") {
		t.Errorf("dependency version was unexpectedly modified:\n%s", lock)
	}

	// --check must fail while TODO placeholder remains, then pass once replaced.
	if err := runCheck(dir); err == nil {
		t.Error("expected runCheck to fail while TODO placeholder exists")
	}
	mustWrite(t, filepath.Join(dir, "CHANGELOG.md"), strings.Replace(cl, todoPlaceholder, "Summary text.", 1))
	if err := runCheck(dir); err != nil {
		t.Fatalf("expected runCheck to pass after replacing TODO, got: %v", err)
	}
}

func TestReleaseCandidateLifecycle(t *testing.T) {
	dir := setupRepo(t)
	fragPath := filepath.Join(dir, "changelog.d", "Added", "bulk-edit.md")
	mustWrite(t, fragPath, "- **Bulk expiration updates.** Edit multiple items at once.\n")

	// 1. Cut 1.3.0-rc.1
	if err := runPrepare(options{root: dir, version: "1.3.0-rc.1", date: "2026-12-01"}); err != nil {
		t.Fatalf("rc.1 failed: %v", err)
	}
	// Fragment must remain; web/package.json must stay at 1.2.4.
	if _, err := os.Stat(fragPath); err != nil {
		t.Fatalf("expected fragment to stay on RC: %v", err)
	}
	if v, _ := readJSONVersion(filepath.Join(dir, "web", "package.json"), []string{"version"}); v != "1.2.4" {
		t.Fatalf("RC should not bump package.json, got %s", v)
	}

	// 2. Preparing unrelated 1.2.5 while 1.3.0-rc.1 is open must fail.
	if err := runPrepare(options{root: dir, version: "1.2.5", date: "2026-12-01"}); err == nil {
		t.Fatal("expected preparing 1.2.5 while 1.3.0-rc.1 is open to fail")
	}

	// 3. Final 1.3.0 replaces 1.3.0-rc.1 and deletes fragments.
	if err := runPrepare(options{root: dir, version: "1.3.0", date: "2026-12-03"}); err != nil {
		t.Fatalf("final 1.3.0 failed: %v", err)
	}
	cl := mustRead(t, filepath.Join(dir, "CHANGELOG.md"))
	if strings.Contains(cl, "1.3.0-rc.1") {
		t.Errorf("final release should strip rc.1 section and link:\n%s", cl)
	}
	if !strings.Contains(cl, "[1.3.0]: https://github.com/itemizedapp/itemized/compare/v1.2.4...v1.3.0") {
		t.Errorf("missing 1.3.0 compare link:\n%s", cl)
	}
}

func TestRejectsHandEditedUnreleased(t *testing.T) {
	dir := setupRepo(t)
	bad := strings.Replace(sampleChangelog, "## [Unreleased]\n", "## [Unreleased]\n\n- Sneaky manual bullet\n", 1)
	mustWrite(t, filepath.Join(dir, "CHANGELOG.md"), bad)

	if err := runCheck(dir); err == nil {
		t.Fatal("expected runCheck to reject manual bullet under ## [Unreleased]")
	}
}
