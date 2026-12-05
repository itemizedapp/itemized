package api

import (
	"fmt"
	"net/http"
	"net/netip"
	"regexp"
	"strings"
)

const (
	AuthModeLocal         = "local"
	AuthModeHomeAssistant = "home_assistant"

	DefaultHATrustedProxies = "172.30.32.2/32"
)

var haAppSlugPattern = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)

// HAConfig is the validated Home Assistant mode configuration.
type HAConfig struct {
	AuthMode       string
	TrustedProxies []netip.Prefix
	AppSlug        string
}

// ParseHAConfig validates AUTH_MODE, HA_TRUSTED_PROXIES, and HA_APP_SLUG.
// Empty values select the local-authentication defaults.
func ParseHAConfig(authMode, trustedProxies, appSlug string) (HAConfig, error) {
	mode, err := ParseAuthMode(authMode)
	if err != nil {
		return HAConfig{}, err
	}
	proxies, err := ParseTrustedProxies(trustedProxies)
	if err != nil {
		return HAConfig{}, err
	}
	slug, err := ParseHAAppSlug(appSlug)
	if err != nil {
		return HAConfig{}, err
	}
	return HAConfig{AuthMode: mode, TrustedProxies: proxies, AppSlug: slug}, nil
}

func ParseAuthMode(raw string) (string, error) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "", AuthModeLocal:
		return AuthModeLocal, nil
	case AuthModeHomeAssistant:
		return AuthModeHomeAssistant, nil
	default:
		return "", fmt.Errorf("invalid AUTH_MODE %q: must be %q or %q", raw, AuthModeLocal, AuthModeHomeAssistant)
	}
}

func ParseHAAppSlug(raw string) (string, error) {
	slug := strings.TrimSpace(raw)
	if slug == "" {
		return "", nil
	}
	if !haAppSlugPattern.MatchString(slug) {
		return "", fmt.Errorf("invalid HA_APP_SLUG %q: must match ^[A-Za-z0-9_-]+$", raw)
	}
	return slug, nil
}

// ParseTrustedProxies parses a comma-separated list of CIDR prefixes or bare
// IP addresses. A bare IPv4 address becomes a /32 and a bare IPv6 address a
// /128.
func ParseTrustedProxies(raw string) ([]netip.Prefix, error) {
	value := strings.TrimSpace(raw)
	if value == "" {
		value = DefaultHATrustedProxies
	}
	var prefixes []netip.Prefix
	for _, part := range strings.Split(value, ",") {
		entry := strings.TrimSpace(part)
		if entry == "" {
			continue
		}
		if prefix, err := netip.ParsePrefix(entry); err == nil {
			prefixes = append(prefixes, prefix.Masked())
			continue
		}
		addr, err := netip.ParseAddr(entry)
		if err != nil {
			return nil, fmt.Errorf("invalid HA_TRUSTED_PROXIES entry %q: %v", entry, err)
		}
		addr = addr.Unmap()
		prefixes = append(prefixes, netip.PrefixFrom(addr, addr.BitLen()))
	}
	if len(prefixes) == 0 {
		return nil, fmt.Errorf("invalid HA_TRUSTED_PROXIES %q: no entries", raw)
	}
	return prefixes, nil
}

func (s *Server) isHomeAssistantMode() bool {
	return s.AuthMode == AuthModeHomeAssistant
}

// peerTrustedByHA reports whether the direct TCP peer address matches the
// configured HA trusted proxy prefixes. X-Forwarded-For is intentionally
// ignored: trust is bound to the network peer only.
func (s *Server) peerTrustedByHA(r *http.Request) bool {
	addr, err := netip.ParseAddr(stripPort(r.RemoteAddr))
	if err != nil {
		return false
	}
	addr = addr.Unmap()
	for _, prefix := range s.HATrustedProxies {
		if prefix.Contains(addr) {
			return true
		}
	}
	return false
}
