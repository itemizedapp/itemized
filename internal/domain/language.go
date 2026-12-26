package domain

import (
	"fmt"
	"strings"
)

// SupportedLanguages lists the canonical UI and household locale codes in display order.
var SupportedLanguages = []string{
	"en",
	"de",
	"fr",
	"es",
	"nl",
	"it",
	"pt-BR",
	"pl",
	"sv",
	"nb",
	"da",
	"fi",
	"cs",
	"ja",
	"zh-CN",
	"zh-TW",
	"ko",
	"tr",
}

var standardLanguageSet = map[string]bool{
	"en": true,
	"de": true,
	"fr": true,
	"es": true,
	"nl": true,
	"it": true,
	"pl": true,
	"sv": true,
	"da": true,
	"fi": true,
	"cs": true,
	"ja": true,
	"ko": true,
	"tr": true,
}

// NormalizeLanguageCode trims whitespace, lowercases, converts underscores to
// hyphens, matches canonical regional/script aliases (zh-TW, zh-CN, pt-BR, nb),
// and validates against SupportedLanguages.
func NormalizeLanguageCode(raw string) (string, error) {
	cleaned := strings.ToLower(strings.TrimSpace(raw))
	if cleaned == "" {
		return "", fmt.Errorf("unsupported language %q", raw)
	}
	cleaned = strings.ReplaceAll(cleaned, "_", "-")
	parts := strings.Split(cleaned, "-")
	primary := parts[0]
	if primary == "" {
		return "", fmt.Errorf("unsupported language %q", raw)
	}

	switch primary {
	case "zh":
		for _, sub := range parts[1:] {
			switch sub {
			case "tw", "hk", "mo", "hant":
				return "zh-TW", nil
			}
		}
		return "zh-CN", nil
	case "pt":
		return "pt-BR", nil
	case "nb", "no", "nn":
		return "nb", nil
	}

	if !standardLanguageSet[primary] {
		return "", fmt.Errorf("unsupported language %q", raw)
	}
	return primary, nil
}

// PrimaryLanguageSubtag returns the lowercased primary ISO 639-1 subtag for a
// BCP-47 language tag (e.g., "pt-BR" -> "pt", "zh-TW" -> "zh", "nb" -> "nb").
func PrimaryLanguageSubtag(code string) string {
	cleaned := strings.ToLower(strings.TrimSpace(code))
	cleaned = strings.ReplaceAll(cleaned, "_", "-")
	if idx := strings.IndexByte(cleaned, '-'); idx >= 0 {
		return cleaned[:idx]
	}
	return cleaned
}
