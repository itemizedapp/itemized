package api

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestLoginRateLimiterAllowNChargesTokensAtomically(t *testing.T) {
	now := time.Now()
	l := newLoginRateLimiter(5, time.Minute)
	l.nowFunc = func() time.Time { return now }

	if !l.AllowN("ip:1.2.3.4", 2) {
		t.Fatalf("expected first 2-token charge to pass")
	}
	if l.AllowN("ip:1.2.3.4", 4) {
		t.Fatalf("expected 4-token charge to exceed remaining 3 tokens")
	}
	// The rejected charge must not consume the remaining allowance.
	if !l.AllowN("ip:1.2.3.4", 3) {
		t.Fatalf("expected remaining 3 tokens to still be available")
	}
	if l.AllowN("ip:1.2.3.4", 1) {
		t.Fatalf("expected budget to be exhausted")
	}

	// A different key has its own budget.
	if !l.AllowN("ip:5.6.7.8", 5) {
		t.Fatalf("expected independent key to have a full budget")
	}

	// Allowance refreshes after the window elapses.
	now = now.Add(time.Minute + time.Second)
	if !l.AllowN("ip:1.2.3.4", 5) {
		t.Fatalf("expected allowance to reset after the window")
	}
}

func TestClientIPProxyTrustModes(t *testing.T) {
	makeReq := func(remoteAddr, xff, xri string) *http.Request {
		r := httptest.NewRequest(http.MethodPost, "/api/auth/login", nil)
		r.RemoteAddr = remoteAddr
		if xff != "" {
			r.Header.Set("X-Forwarded-For", xff)
		}
		if xri != "" {
			r.Header.Set("X-Real-IP", xri)
		}
		return r
	}

	trusted, err := ParseOptionalTrustedProxies("172.18.0.2/32, 198.41.128.0/17")
	if err != nil {
		t.Fatalf("parse trusted proxies: %v", err)
	}

	tests := []struct {
		name           string
		remoteAddr     string
		xff            string
		xri            string
		trustProxy     bool
		trustedProxies string
		want           string
	}{
		{
			name:       "untrusted default ignores XFF and XRI",
			remoteAddr: "192.168.1.50:1234",
			xff:        "198.51.100.9",
			xri:        "198.51.100.8",
			want:       "192.168.1.50",
		},
		{
			name:       "TRUST_PROXY single-hop honors rightmost XFF from private proxy",
			remoteAddr: "10.0.0.2:443",
			xff:        "198.51.100.1, 192.168.1.50",
			trustProxy: true,
			want:       "192.168.1.50",
		},
		{
			name:       "TRUST_PROXY ignores XFF from direct public peer",
			remoteAddr: "203.0.113.5:5555",
			xff:        "198.51.100.9",
			trustProxy: true,
			want:       "203.0.113.5",
		},
		{
			name:           "TRUSTED_PROXIES ignores XFF from untrusted LAN peer",
			remoteAddr:     "192.168.1.50:5555",
			xff:            "198.51.100.9",
			trustedProxies: "yes",
			want:           "192.168.1.50",
		},
		{
			name:           "TRUSTED_PROXIES peels multi-hop trusted chain",
			remoteAddr:     "172.18.0.2:443",
			xff:            "1.2.3.4, 203.0.113.77, 198.41.128.5",
			trustedProxies: "yes",
			want:           "203.0.113.77",
		},
		{
			name:           "TRUSTED_PROXIES falls back to X-Real-IP when all XFF hops trusted",
			remoteAddr:     "172.18.0.2:443",
			xff:            "198.41.128.5",
			xri:            "203.0.113.88",
			trustedProxies: "yes",
			want:           "203.0.113.88",
		},
		{
			name:           "TRUSTED_PROXIES falls back to RemoteAddr when no untrusted header",
			remoteAddr:     "172.18.0.2:443",
			trustedProxies: "yes",
			want:           "172.18.0.2",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			var list = trusted
			if tc.trustedProxies == "" {
				list = nil
			}
			got := clientIP(makeReq(tc.remoteAddr, tc.xff, tc.xri), tc.trustProxy, list)
			if got != tc.want {
				t.Fatalf("clientIP = %q, want %q", got, tc.want)
			}
		})
	}
}
