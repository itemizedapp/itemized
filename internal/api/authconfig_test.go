package api

import "testing"

func TestParseHAConfig(t *testing.T) {
	cfg, err := ParseHAConfig("", "", "")
	if err != nil {
		t.Fatalf("defaults: %v", err)
	}
	if cfg.AuthMode != AuthModeLocal || cfg.AppSlug != "" {
		t.Fatalf("unexpected defaults: %+v", cfg)
	}
	if len(cfg.TrustedProxies) != 1 || cfg.TrustedProxies[0].String() != DefaultHATrustedProxies {
		t.Fatalf("unexpected default proxies: %+v", cfg.TrustedProxies)
	}

	cfg, err = ParseHAConfig("HOME_ASSISTANT", "172.30.32.2/32, 10.0.0.5", "727c692a_itemized")
	if err != nil {
		t.Fatalf("valid HA config: %v", err)
	}
	if cfg.AuthMode != AuthModeHomeAssistant || cfg.AppSlug != "727c692a_itemized" || len(cfg.TrustedProxies) != 2 {
		t.Fatalf("unexpected HA config: %+v", cfg)
	}
	if cfg.TrustedProxies[1].String() != "10.0.0.5/32" {
		t.Fatalf("bare IPv4 proxy = %q, want /32", cfg.TrustedProxies[1].String())
	}

	for _, tc := range []struct {
		name          string
		mode, proxies string
		slug          string
	}{
		{"bad mode", "oidc", "", ""},
		{"bad proxy", "", "not-a-cidr", ""},
		{"bad slug", "", "", "../evil"},
		{"space in slug", "", "", "a b"},
	} {
		if _, err := ParseHAConfig(tc.mode, tc.proxies, tc.slug); err == nil {
			t.Errorf("%s: expected error", tc.name)
		}
	}
}
