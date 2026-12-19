package media

import (
	"fmt"
	"math"
	"strconv"
	"strings"
)

// DefaultMaxFileSize is the default custom field image upload limit (5 MB
// decimal).
const DefaultMaxFileSize int64 = 5_000_000

// ParseByteSize parses a human-readable byte size such as "5MB", "10MiB",
// "500KB", or a bare integer number of bytes. Units are case-insensitive.
func ParseByteSize(raw string) (int64, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return 0, fmt.Errorf("invalid byte size: empty value")
	}
	if strings.HasPrefix(s, "-") || strings.HasPrefix(s, "+") {
		return 0, fmt.Errorf("invalid byte size %q: sign not allowed", raw)
	}

	// Split numeric prefix from unit suffix.
	i := 0
	dotSeen := false
	for i < len(s) {
		c := s[i]
		if c >= '0' && c <= '9' {
			i++
			continue
		}
		if c == '.' && !dotSeen {
			dotSeen = true
			i++
			continue
		}
		break
	}
	numStr := s[:i]
	unit := strings.ToUpper(strings.TrimSpace(s[i:]))
	if numStr == "" {
		return 0, fmt.Errorf("invalid byte size %q: missing number", raw)
	}
	if strings.HasSuffix(numStr, ".") || strings.HasPrefix(numStr, ".") {
		return 0, fmt.Errorf("invalid byte size %q: invalid number", raw)
	}
	if dotSeen {
		return 0, fmt.Errorf("invalid byte size %q: fractional values are not supported", raw)
	}

	var mult int64
	switch unit {
	case "", "B":
		mult = 1
	case "K", "KB":
		mult = 1_000
	case "KIB":
		mult = 1 << 10
	case "M", "MB":
		mult = 1_000_000
	case "MIB":
		mult = 1 << 20
	case "G", "GB":
		mult = 1_000_000_000
	case "GIB":
		mult = 1 << 30
	default:
		return 0, fmt.Errorf("invalid byte size %q: unknown unit %q", raw, s[i:])
	}

	val, err := strconv.ParseInt(numStr, 10, 64)
	if err != nil {
		return 0, fmt.Errorf("invalid byte size %q: %w", raw, err)
	}
	if val <= 0 {
		return 0, fmt.Errorf("invalid byte size %q: must be positive", raw)
	}
	if val > math.MaxInt64/mult {
		return 0, fmt.Errorf("invalid byte size %q: overflow", raw)
	}
	return val * mult, nil
}
