package updates

import (
	"strconv"
	"strings"
)

// SemVer represents a parsed major.minor.patch version with an optional prerelease suffix.
type SemVer struct {
	Major      int
	Minor      int
	Patch      int
	Prerelease string
}

// ParseSemVer parses a version string with an optional leading "v".
// The core version must be strictly three non-negative dot-separated integers.
func ParseSemVer(raw string) (SemVer, bool) {
	s := strings.TrimSpace(raw)
	s = strings.TrimPrefix(s, "v")
	s = strings.TrimPrefix(s, "V")
	if s == "" || strings.EqualFold(s, "dev") {
		return SemVer{}, false
	}
	// Strip build metadata if present? Reject whitespace or unexpected characters.
	if strings.ContainsAny(s, " \t\r\n+") {
		return SemVer{}, false
	}

	core := s
	prerelease := ""
	if idx := strings.IndexByte(s, '-'); idx >= 0 {
		core = s[:idx]
		prerelease = s[idx+1:]
		if prerelease == "" {
			return SemVer{}, false
		}
	}

	parts := strings.Split(core, ".")
	if len(parts) != 3 {
		return SemVer{}, false
	}
	var nums [3]int
	for i, part := range parts {
		if part == "" {
			return SemVer{}, false
		}
		for j := 0; j < len(part); j++ {
			if part[j] < '0' || part[j] > '9' {
				return SemVer{}, false
			}
		}
		n, err := strconv.Atoi(part)
		if err != nil || n < 0 {
			return SemVer{}, false
		}
		nums[i] = n
	}

	return SemVer{
		Major:      nums[0],
		Minor:      nums[1],
		Patch:      nums[2],
		Prerelease: prerelease,
	}, true
}

// IsStableVersion reports whether raw parses as a strict stable major.minor.patch SemVer.
func IsStableVersion(raw string) bool {
	v, ok := ParseSemVer(raw)
	return ok && v.Prerelease == ""
}

// IsNewerStable reports whether latest is a valid stable release strictly newer
// than current. Prerelease values for latest are always rejected, while a
// prerelease current version (e.g. 1.18.0-rc.1) is treated as older than its
// corresponding stable release (1.18.0).
func IsNewerStable(current, latest string) bool {
	cur, ok := ParseSemVer(current)
	if !ok {
		return false
	}
	lat, ok := ParseSemVer(latest)
	if !ok || lat.Prerelease != "" {
		return false
	}

	if lat.Major != cur.Major {
		return lat.Major > cur.Major
	}
	if lat.Minor != cur.Minor {
		return lat.Minor > cur.Minor
	}
	if lat.Patch != cur.Patch {
		return lat.Patch > cur.Patch
	}
	return cur.Prerelease != ""
}
