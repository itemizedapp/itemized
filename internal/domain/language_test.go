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
		{"it", "it"},
		{"it-CH", "it"},
		{"pt", "pt-BR"},
		{"pt-BR", "pt-BR"},
		{"pt_PT", "pt-BR"},
		{"pl", "pl"},
		{"pl-PL", "pl"},
		{"sv", "sv"},
		{"sv-SE", "sv"},
		{"nb", "nb"},
		{"nb-NO", "nb"},
		{"no", "nb"},
		{"no-NO", "nb"},
		{"nn-NO", "nb"},
		{"da", "da"},
		{"da-DK", "da"},
		{"fi", "fi"},
		{"fi-FI", "fi"},
		{"cs", "cs"},
		{"cs-CZ", "cs"},
		{"ja", "ja"},
		{"ja-JP", "ja"},
		{"zh", "zh-CN"},
		{"zh-CN", "zh-CN"},
		{"zh-SG", "zh-CN"},
		{"zh-Hans", "zh-CN"},
		{"zh-Hans-CN", "zh-CN"},
		{"zh-TW", "zh-TW"},
		{"zh-HK", "zh-TW"},
		{"zh-MO", "zh-TW"},
		{"zh-Hant", "zh-TW"},
		{"zh-Hant-HK", "zh-TW"},
		{"zh_hant_tw", "zh-TW"},
		{"ko", "ko"},
		{"ko-KR", "ko"},
		{"tr", "tr"},
		{"tr-TR", "tr"},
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

	invalid := []string{"", "   ", "xx", "vi-VN", "ar-SA", "he-IL", "klingon", "-de", "_fr"}
	for _, in := range invalid {
		if got, err := NormalizeLanguageCode(in); err == nil {
			t.Errorf("NormalizeLanguageCode(%q) = %q, want error", in, got)
		}
	}
}

func TestPrimaryLanguageSubtag(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{"pt-BR", "pt"},
		{"zh-CN", "zh"},
		{"zh-TW", "zh"},
		{"ZH_Hant_HK", "zh"},
		{"nb", "nb"},
		{"de", "de"},
		{"", ""},
	}
	for _, tc := range cases {
		if got := PrimaryLanguageSubtag(tc.in); got != tc.want {
			t.Errorf("PrimaryLanguageSubtag(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}
