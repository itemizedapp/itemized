package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

const (
	defaultRepoURL  = "https://github.com/itemizedapp/itemized"
	todoPlaceholder = "<!-- TODO: Replace with a 2-4 sentence release summary before committing. -->"
)

var (
	sectionOrder  = []string{"Security", "Added", "Changed", "Removed", "Fixed"}
	semverRe      = regexp.MustCompile(`^(\d+)\.(\d+)\.(\d+)(?:-rc\.([1-9]\d*))?$`)
	headingVerRe  = regexp.MustCompile(`^###?\s+\[?v?(\d+\.\d+\.\d+(?:-rc\.[1-9]\d*)?)\]?(?:\([^)]*\))?(?:\s|$)`)
	compareLinkRe = regexp.MustCompile(`^\[Unreleased\]:\s+(\S+)/compare/v([^\s.]+(?:\.[^\s.]+)*)\.\.\.HEAD\s*$`)
	rcLinkRe      = regexp.MustCompile(`^\[(\d+\.\d+\.\d+-rc\.[1-9]\d*)\]:\s+`)
	upgradeNoteRe = regexp.MustCompile(`(?i)^\s*upgrade note:\s*(.+?)\s*$`)
	issueVerRe    = regexp.MustCompile(`(placeholder:\s*v)(\d+\.\d+\.\d+)`)
)

type semver struct {
	Major int
	Minor int
	Patch int
	RC    int // 0 means final release
}

func parseSemver(raw string) (semver, error) {
	s := strings.TrimPrefix(strings.TrimSpace(raw), "v")
	m := semverRe.FindStringSubmatch(s)
	if m == nil {
		return semver{}, fmt.Errorf("invalid version %q: expected X.Y.Z or X.Y.Z-rc.N", raw)
	}
	maj, _ := strconv.Atoi(m[1])
	min, _ := strconv.Atoi(m[2])
	pat, _ := strconv.Atoi(m[3])
	rc := 0
	if m[4] != "" {
		rc, _ = strconv.Atoi(m[4])
	}
	return semver{Major: maj, Minor: min, Patch: pat, RC: rc}, nil
}

func (v semver) String() string {
	base := fmt.Sprintf("%d.%d.%d", v.Major, v.Minor, v.Patch)
	if v.RC > 0 {
		return fmt.Sprintf("%s-rc.%d", base, v.RC)
	}
	return base
}

func (v semver) Base() semver {
	return semver{Major: v.Major, Minor: v.Minor, Patch: v.Patch}
}

func (v semver) IsRC() bool {
	return v.RC > 0
}

func (v semver) Compare(o semver) int {
	if v.Major != o.Major {
		return cmpInt(v.Major, o.Major)
	}
	if v.Minor != o.Minor {
		return cmpInt(v.Minor, o.Minor)
	}
	if v.Patch != o.Patch {
		return cmpInt(v.Patch, o.Patch)
	}
	switch {
	case v.RC == o.RC:
		return 0
	case v.RC == 0:
		return 1 // final > rc
	case o.RC == 0:
		return -1
	default:
		return cmpInt(v.RC, o.RC)
	}
}

func cmpInt(a, b int) int {
	if a < b {
		return -1
	}
	if a > b {
		return 1
	}
	return 0
}

type options struct {
	root    string
	version string
	date    string
	check   bool
}

func main() {
	var opts options
	flag.StringVar(&opts.root, "root", ".", "repository root directory")
	flag.StringVar(&opts.version, "version", "", "target version (X.Y.Z or X.Y.Z-rc.N)")
	flag.StringVar(&opts.date, "date", time.Now().Format("2006-01-02"), "release date (YYYY-MM-DD)")
	flag.BoolVar(&opts.check, "check", false, "validate CHANGELOG.md, changelog.d/, and package versions without modifying files")
	flag.Parse()

	if opts.version == "" && flag.NArg() > 0 {
		opts.version = flag.Arg(0)
	}

	var err error
	if opts.check {
		err = runCheck(opts.root)
	} else {
		err = runPrepare(opts)
	}
	if err != nil {
		fmt.Fprintf(os.Stderr, "release: %v\n", err)
		os.Exit(1)
	}
}

type changelogInfo struct {
	content       string
	repoURL       string
	unreleasedIdx int
	latestFinal   *semver
	openRCs       []semver
}

func parseChangelog(content string) (*changelogInfo, error) {
	lines := strings.Split(content, "\n")
	info := &changelogInfo{
		content:       content,
		repoURL:       defaultRepoURL,
		unreleasedIdx: -1,
	}

	for i, line := range lines {
		if strings.TrimSpace(line) == "## [Unreleased]" {
			if info.unreleasedIdx != -1 {
				return nil, errors.New("CHANGELOG.md contains multiple ## [Unreleased] headings")
			}
			info.unreleasedIdx = i
			continue
		}
		if m := headingVerRe.FindStringSubmatch(line); m != nil {
			v, err := parseSemver(m[1])
			if err != nil {
				continue
			}
			if v.IsRC() {
				info.openRCs = append(info.openRCs, v)
			} else if info.latestFinal == nil {
				vCopy := v
				info.latestFinal = &vCopy
			}
		}
		if m := compareLinkRe.FindStringSubmatch(line); m != nil {
			info.repoURL = m[1]
		}
	}

	if info.unreleasedIdx == -1 {
		return nil, errors.New("CHANGELOG.md is missing a ## [Unreleased] heading")
	}
	if info.latestFinal == nil {
		return nil, errors.New("CHANGELOG.md has no prior release heading to compare against")
	}

	// Ensure nothing was hand-added under ## [Unreleased].
	for i := info.unreleasedIdx + 1; i < len(lines); i++ {
		trimmed := strings.TrimSpace(lines[i])
		if strings.HasPrefix(trimmed, "## ") || strings.HasPrefix(trimmed, "[") && strings.Contains(trimmed, "]: ") {
			break
		}
		if strings.HasPrefix(trimmed, "### ") || strings.HasPrefix(trimmed, "- ") || strings.HasPrefix(trimmed, "* ") {
			return nil, fmt.Errorf("CHANGELOG.md line %d: hand-written entry found under ## [Unreleased]; move it to changelog.d/", i+1)
		}
	}

	return info, nil
}

type fragmentSet struct {
	sections     map[string][]string
	upgradeNotes []string
	files        []string
}

func loadFragments(root string) (*fragmentSet, error) {
	dir := filepath.Join(root, "changelog.d")
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, fmt.Errorf("reading changelog.d: %w", err)
	}

	allowed := make(map[string]bool, len(sectionOrder))
	for _, s := range sectionOrder {
		allowed[s] = true
	}

	fs := &fragmentSet{sections: make(map[string][]string)}

	for _, e := range entries {
		name := e.Name()
		if !e.IsDir() {
			if name == "README.md" || name == ".gitkeep" {
				continue
			}
			return nil, fmt.Errorf("unexpected file changelog.d/%s (place fragments inside Security, Added, Changed, Removed, or Fixed)", name)
		}
		if !allowed[name] {
			return nil, fmt.Errorf("unknown changelog.d section directory %q", name)
		}

		secDir := filepath.Join(dir, name)
		subEntries, err := os.ReadDir(secDir)
		if err != nil {
			return nil, err
		}

		var mdFiles []string
		for _, se := range subEntries {
			if se.IsDir() {
				return nil, fmt.Errorf("unexpected nested directory changelog.d/%s/%s", name, se.Name())
			}
			if se.Name() == ".gitkeep" || se.Name() == "README.md" {
				continue
			}
			if !strings.HasSuffix(se.Name(), ".md") {
				return nil, fmt.Errorf("non-markdown file in changelog.d/%s/%s", name, se.Name())
			}
			mdFiles = append(mdFiles, se.Name())
		}
		sort.Strings(mdFiles)

		for _, fname := range mdFiles {
			fullPath := filepath.Join(secDir, fname)
			raw, err := os.ReadFile(fullPath)
			if err != nil {
				return nil, err
			}
			body, notes, err := parseFragment(fullPath, string(raw))
			if err != nil {
				return nil, err
			}
			fs.sections[name] = append(fs.sections[name], body)
			fs.upgradeNotes = append(fs.upgradeNotes, notes...)
			fs.files = append(fs.files, fullPath)
		}
	}

	return fs, nil
}

func parseFragment(path, raw string) (string, []string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", nil, fmt.Errorf("empty changelog fragment: %s", path)
	}

	var kept []string
	var notes []string
	for _, line := range strings.Split(trimmed, "\n") {
		if m := upgradeNoteRe.FindStringSubmatch(line); m != nil {
			notes = append(notes, m[1])
			continue
		}
		kept = append(kept, strings.TrimRight(line, " \t"))
	}

	body := strings.TrimSpace(strings.Join(kept, "\n"))
	if body == "" {
		return "", nil, fmt.Errorf("fragment has no entry text outside Upgrade note: %s", path)
	}
	if !strings.HasPrefix(body, "- ") {
		return "", nil, fmt.Errorf("fragment %s must start with '- '", path)
	}
	return body, notes, nil
}

func runCheck(root string) error {
	changelogPath := filepath.Join(root, "CHANGELOG.md")
	raw, err := os.ReadFile(changelogPath)
	if err != nil {
		return err
	}
	content := string(raw)

	if strings.Contains(content, "<!-- TODO:") {
		return errors.New("CHANGELOG.md still contains an unfinished <!-- TODO: ... --> placeholder")
	}

	info, err := parseChangelog(content)
	if err != nil {
		return err
	}

	// Verify [Unreleased] link matches latest final release.
	expectedLink := fmt.Sprintf("[Unreleased]: %s/compare/v%s...HEAD", info.repoURL, info.latestFinal.String())
	if !strings.Contains(content, expectedLink) {
		return fmt.Errorf("CHANGELOG.md is missing expected compare link: %s", expectedLink)
	}

	if _, err := loadFragments(root); err != nil {
		return err
	}

	// Verify web/package.json and web/package-lock.json agree with each other.
	pkgVer, err := readJSONVersion(filepath.Join(root, "web", "package.json"), []string{"version"})
	if err != nil {
		return err
	}
	lockRootVer, err := readJSONVersion(filepath.Join(root, "web", "package-lock.json"), []string{"version"})
	if err != nil {
		return err
	}
	lockPkgVer, err := readJSONVersion(filepath.Join(root, "web", "package-lock.json"), []string{"packages", "", "version"})
	if err != nil {
		return err
	}
	if pkgVer != lockRootVer || pkgVer != lockPkgVer {
		return fmt.Errorf("version mismatch: web/package.json=%s, lockfile root=%s, lockfile packages[\"\"]=%s", pkgVer, lockRootVer, lockPkgVer)
	}

	fmt.Printf("release-check: OK (latest final v%s, web=%s)\n", info.latestFinal.String(), pkgVer)
	return nil
}

func runPrepare(opts options) error {
	if opts.version == "" {
		return errors.New("VERSION is required (e.g. make release-prepare VERSION=1.2.5)")
	}
	if _, err := time.Parse("2006-01-02", opts.date); err != nil {
		return fmt.Errorf("invalid --date %q: expected YYYY-MM-DD", opts.date)
	}

	target, err := parseSemver(opts.version)
	if err != nil {
		return err
	}

	changelogPath := filepath.Join(opts.root, "CHANGELOG.md")
	rawChangelog, err := os.ReadFile(changelogPath)
	if err != nil {
		return err
	}
	info, err := parseChangelog(string(rawChangelog))
	if err != nil {
		return err
	}

	if target.Compare(*info.latestFinal) <= 0 {
		return fmt.Errorf("target %s must be greater than latest release %s", target, info.latestFinal)
	}

	// Enforce one open RC train at a time (OpenTodo rule).
	if len(info.openRCs) > 0 {
		openBase := info.openRCs[0].Base()
		if target.Base() != openBase {
			return fmt.Errorf("CHANGELOG.md has open release candidate(s) for %s; finish %s or remove those sections before preparing %s", openBase, openBase, target)
		}
		for _, rc := range info.openRCs {
			if target.Compare(rc) <= 0 {
				return fmt.Errorf("target %s must be greater than existing candidate %s", target, rc)
			}
		}
	}

	frags, err := loadFragments(opts.root)
	if err != nil {
		return err
	}
	if len(frags.files) == 0 {
		return errors.New("no changelog fragments found under changelog.d/; add at least one fragment before preparing a release")
	}

	newSection := renderReleaseSection(target, opts.date, frags)
	updatedChangelog, err := updateChangelog(info, target, newSection)
	if err != nil {
		return err
	}
	if err := os.WriteFile(changelogPath, []byte(updatedChangelog), 0o644); err != nil {
		return err
	}

	if target.IsRC() {
		fmt.Printf("Prepared release candidate %s (CHANGELOG.md only; changelog.d/ fragments preserved).\n", target)
		return nil
	}

	// Final release: remove consumed fragments.
	for _, f := range frags.files {
		if err := os.Remove(f); err != nil {
			return fmt.Errorf("removing consumed fragment %s: %w", f, err)
		}
	}

	// Bump web/package.json and web/package-lock.json surgically.
	if err := bumpJSONFile(filepath.Join(opts.root, "web", "package.json"), target.String(), [][]string{
		{"version"},
	}); err != nil {
		return err
	}
	if err := bumpJSONFile(filepath.Join(opts.root, "web", "package-lock.json"), target.String(), [][]string{
		{"version"},
		{"packages", "", "version"},
	}); err != nil {
		return err
	}

	// Optional: bump bug report placeholder if the template exists.
	bugTpl := filepath.Join(opts.root, ".github", "ISSUE_TEMPLATE", "bug_report.yml")
	if err := bumpOptionalRegexFile(bugTpl, issueVerRe, "${1}"+target.String()); err != nil {
		return err
	}

	fmt.Printf("Prepared release %s (%d fragments assembled and removed).\n", target, len(frags.files))
	fmt.Println("Next steps:")
	fmt.Println("  1. Replace the <!-- TODO: ... --> line in CHANGELOG.md with your release summary.")
	fmt.Println("  2. Run: make docs-build && make check")
	return nil
}

func renderReleaseSection(target semver, date string, frags *fragmentSet) string {
	var b strings.Builder
	fmt.Fprintf(&b, "## [%s] - %s\n\n", target.String(), date)
	b.WriteString(todoPlaceholder + "\n\n")

	if !target.IsRC() || len(frags.upgradeNotes) > 0 {
		b.WriteString("### Upgrade notes\n\n")
		if len(frags.upgradeNotes) == 0 {
			b.WriteString("- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.\n\n")
		} else {
			for _, note := range frags.upgradeNotes {
				fmt.Fprintf(&b, "- %s\n", note)
			}
			b.WriteString("\n")
		}
	}

	for _, sec := range sectionOrder {
		items := frags.sections[sec]
		if len(items) == 0 {
			continue
		}
		fmt.Fprintf(&b, "### %s\n\n", sec)
		for _, item := range items {
			b.WriteString(item)
			b.WriteString("\n")
		}
		b.WriteString("\n")
	}

	return strings.TrimRight(b.String(), "\n") + "\n"
}

func updateChangelog(info *changelogInfo, target semver, newSection string) (string, error) {
	lines := strings.Split(info.content, "\n")

	// If cutting a final release, strip any open RC sections and their compare links.
	if !target.IsRC() && len(info.openRCs) > 0 {
		lines = stripRCSections(lines, target.Base())
	}

	// Locate insertion point: immediately before the first release heading or compare link after ## [Unreleased].
	unreleasedIdx := -1
	for i, line := range lines {
		if strings.TrimSpace(line) == "## [Unreleased]" {
			unreleasedIdx = i
			break
		}
	}
	if unreleasedIdx == -1 {
		return "", errors.New("lost ## [Unreleased] heading while updating CHANGELOG.md")
	}

	insertIdx := len(lines)
	for i := unreleasedIdx + 1; i < len(lines); i++ {
		trimmed := strings.TrimSpace(lines[i])
		if strings.HasPrefix(trimmed, "## ") || (strings.HasPrefix(trimmed, "[") && strings.Contains(trimmed, "]: ")) {
			insertIdx = i
			break
		}
	}

	// Trim trailing blank lines right before insertion point, keep exactly one blank line separator.
	before := append([]string(nil), lines[:insertIdx]...)
	for len(before) > unreleasedIdx+1 && strings.TrimSpace(before[len(before)-1]) == "" {
		before = before[:len(before)-1]
	}
	after := lines[insertIdx:]

	sectionLines := strings.Split(strings.TrimRight(newSection, "\n"), "\n")

	merged := make([]string, 0, len(lines)+len(sectionLines)+4)
	merged = append(merged, before...)
	merged = append(merged, "")
	merged = append(merged, sectionLines...)
	merged = append(merged, "")
	merged = append(merged, after...)

	// Update compare links at bottom.
	prevFinal := info.latestFinal.String()
	unreleasedFound := false
	for i, line := range merged {
		if !compareLinkRe.MatchString(line) {
			continue
		}
		unreleasedFound = true
		newCompare := fmt.Sprintf("[%s]: %s/compare/v%s...v%s", target.String(), info.repoURL, prevFinal, target.String())
		if target.IsRC() {
			// Keep [Unreleased] pointing at last final; insert RC compare link below it.
			merged = insertAt(merged, i+1, newCompare)
		} else {
			merged[i] = fmt.Sprintf("[Unreleased]: %s/compare/v%s...HEAD", info.repoURL, target.String())
			merged = insertAt(merged, i+1, newCompare)
		}
		break
	}

	if !unreleasedFound {
		// Append compare links if the file did not have them yet.
		for len(merged) > 0 && strings.TrimSpace(merged[len(merged)-1]) == "" {
			merged = merged[:len(merged)-1]
		}
		merged = append(merged, "")
		if target.IsRC() {
			merged = append(merged, fmt.Sprintf("[Unreleased]: %s/compare/v%s...HEAD", info.repoURL, prevFinal))
		} else {
			merged = append(merged, fmt.Sprintf("[Unreleased]: %s/compare/v%s...HEAD", info.repoURL, target.String()))
		}
		merged = append(merged, fmt.Sprintf("[%s]: %s/compare/v%s...v%s", target.String(), info.repoURL, prevFinal, target.String()))
		merged = append(merged, "")
	}

	out := strings.Join(merged, "\n")
	if !strings.HasSuffix(out, "\n") {
		out += "\n"
	}
	return out, nil
}

func stripRCSections(lines []string, base semver) []string {
	out := make([]string, 0, len(lines))
	skipping := false
	for _, line := range lines {
		if m := headingVerRe.FindStringSubmatch(line); m != nil {
			if v, err := parseSemver(m[1]); err == nil && v.IsRC() && v.Base() == base {
				skipping = true
				continue
			}
			skipping = false
		} else if skipping && (strings.HasPrefix(strings.TrimSpace(line), "## ") || (strings.HasPrefix(line, "[") && strings.Contains(line, "]: "))) {
			skipping = false
		}
		if skipping {
			continue
		}
		if m := rcLinkRe.FindStringSubmatch(line); m != nil {
			if v, err := parseSemver(m[1]); err == nil && v.Base() == base {
				continue
			}
		}
		out = append(out, line)
	}
	return out
}

func insertAt(s []string, idx int, val string) []string {
	s = append(s, "")
	copy(s[idx+1:], s[idx:])
	s[idx] = val
	return s
}

func bumpOptionalRegexFile(path string, re *regexp.Regexp, repl string) error {
	raw, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	updated := re.ReplaceAll(raw, []byte(repl))
	if bytes.Equal(raw, updated) {
		return nil
	}
	return os.WriteFile(path, updated, 0o644)
}

// --- Format-preserving JSON string value scanner ---

type jsonFrame struct {
	isObj      bool
	expectKey  bool
	currentKey string
}

type jsonSpan struct {
	start int // index of opening quote
	end   int // index after closing quote
	value string
}

func findJSONStringSpans(data []byte, targets [][]string) (map[int]jsonSpan, error) {
	found := make(map[int]jsonSpan)
	var stack []jsonFrame

	for i := 0; i < len(data); i++ {
		switch data[i] {
		case ' ', '\t', '\r', '\n':
			continue
		case '{':
			stack = append(stack, jsonFrame{isObj: true, expectKey: true})
		case '[':
			stack = append(stack, jsonFrame{isObj: false})
		case '}', ']':
			if len(stack) == 0 {
				return nil, errors.New("unexpected closing delimiter in JSON")
			}
			stack = stack[:len(stack)-1]
		case ':':
			if len(stack) > 0 && stack[len(stack)-1].isObj {
				stack[len(stack)-1].expectKey = false
			}
		case ',':
			if len(stack) > 0 && stack[len(stack)-1].isObj {
				stack[len(stack)-1].expectKey = true
				stack[len(stack)-1].currentKey = ""
			}
		case '"':
			start := i
			i++
			for i < len(data) {
				if data[i] == '\\' {
					i += 2
					continue
				}
				if data[i] == '"' {
					break
				}
				i++
			}
			if i >= len(data) {
				return nil, errors.New("unterminated JSON string")
			}
			end := i + 1
			var decoded string
			if err := json.Unmarshal(data[start:end], &decoded); err != nil {
				return nil, fmt.Errorf("invalid JSON string: %w", err)
			}

			if len(stack) > 0 && stack[len(stack)-1].isObj && stack[len(stack)-1].expectKey {
				stack[len(stack)-1].currentKey = decoded
			} else if path, ok := objectPath(stack); ok {
				for ti, target := range targets {
					if equalPath(path, target) {
						found[ti] = jsonSpan{start: start, end: end, value: decoded}
					}
				}
			}
		}
	}
	return found, nil
}

func objectPath(stack []jsonFrame) ([]string, bool) {
	if len(stack) == 0 {
		return nil, false
	}
	path := make([]string, len(stack))
	for i, f := range stack {
		if !f.isObj {
			return nil, false
		}
		path[i] = f.currentKey
	}
	return path, true
}

func equalPath(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func readJSONVersion(path string, target []string) (string, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	spans, err := findJSONStringSpans(data, [][]string{target})
	if err != nil {
		return "", fmt.Errorf("%s: %w", path, err)
	}
	span, ok := spans[0]
	if !ok {
		return "", fmt.Errorf("%s: JSON path %v not found", path, target)
	}
	return span.value, nil
}

func bumpJSONFile(path, newVersion string, targets [][]string) error {
	data, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	spans, err := findJSONStringSpans(data, targets)
	if err != nil {
		return fmt.Errorf("%s: %w", path, err)
	}
	if len(spans) != len(targets) {
		return fmt.Errorf("%s: expected %d version field(s), found %d", path, len(targets), len(spans))
	}

	ordered := make([]jsonSpan, 0, len(spans))
	for _, sp := range spans {
		ordered = append(ordered, sp)
	}
	sort.Slice(ordered, func(i, j int) bool {
		return ordered[i].start > ordered[j].start // apply right-to-left
	})

	quoted, err := json.Marshal(newVersion)
	if err != nil {
		return err
	}

	out := append([]byte(nil), data...)
	for _, sp := range ordered {
		if sp.start < 0 || sp.end < sp.start || sp.end > len(out) {
			return fmt.Errorf("%s: invalid JSON span [%d:%d]", path, sp.start, sp.end)
		}
		removed := sp.end - sp.start
		baseLen := len(out) - removed
		if len(quoted) > math.MaxInt-baseLen {
			return fmt.Errorf("%s: updated JSON content too large", path)
		}
		newCap := baseLen + len(quoted)

		next := make([]byte, 0, newCap)
		next = append(next, out[:sp.start]...)
		next = append(next, quoted...)
		next = append(next, out[sp.end:]...)
		out = next
	}

	return os.WriteFile(path, out, 0o644)
}
