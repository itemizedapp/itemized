package domain

import "testing"

func TestNormalizeLanguageCode(t *testing.T) {
	valid := []struct {
		in   string
		want string
	}{
		{"en", "en"},
		{"EN", "en"},
		{"en-US", "en"},
		{" en_GB ", "en"},
		{"de", "de"},
		{"de-DE", "de"},
		{"de_AT", "de"},
		{"fr", "fr"},
		{"fr-CA", "fr"},
		{"es", "es"},
		{"es-MX", "es"},
		{"nl", "nl"},
		{"nl-BE", "nl"},
		{"de-DE-x-custom", "de"},
	}
	for _, tc := range valid {
		got, err := NormalizeLanguageCode(tc.in)
		if err != nil {
			t.Errorf("NormalizeLanguageCode(%q) unexpected error: %v", tc.in, err)
			continue
		}
		if got != tc.want {
			t.Errorf("NormalizeLanguageCode(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}

	invalid := []string{"", "   ", "xx", "ja-JP", "klingon", "pt-BR", "-de", "_fr"}
	for _, in := range invalid {
		if got, err := NormalizeLanguageCode(in); err == nil {
			t.Errorf("NormalizeLanguageCode(%q) = %q, want error", in, got)
		}
	}
}
