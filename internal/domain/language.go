package domain

import (
	"fmt"
	"strings"
)

// SupportedLanguages lists the canonical Tier 1 UI locale codes in display order.
var SupportedLanguages = []string{"en", "de", "fr", "es", "nl"}

var supportedLanguageSet = map[string]bool{
	"en": true,
	"de": true,
	"fr": true,
	"es": true,
	"nl": true,
}

// NormalizeLanguageCode trims whitespace, lowercases, converts underscores to
// hyphens, extracts the primary BCP-47 subtag, and validates it against the
// supported Tier 1 language set (en, de, fr, es, nl).
func NormalizeLanguageCode(raw string) (string, error) {
	cleaned := strings.ToLower(strings.TrimSpace(raw))
	if cleaned == "" {
		return "", fmt.Errorf("unsupported language %q", raw)
	}
	cleaned = strings.ReplaceAll(cleaned, "_", "-")
	primary := cleaned
	if idx := strings.IndexByte(cleaned, '-'); idx >= 0 {
		primary = cleaned[:idx]
	}
	if !supportedLanguageSet[primary] {
		return "", fmt.Errorf("unsupported language %q", raw)
	}
	return primary, nil
}
