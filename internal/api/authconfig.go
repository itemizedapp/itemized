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

func parseCIDRList(envName, raw string) ([]netip.Prefix, error) {
	var prefixes []netip.Prefix
	for _, part := range strings.Split(raw, ",") {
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
			return nil, fmt.Errorf("invalid %s entry %q: %v", envName, entry, err)
		}
		addr = addr.Unmap()
		prefixes = append(prefixes, netip.PrefixFrom(addr, addr.BitLen()))
	}
	if len(prefixes) == 0 {
		return nil, fmt.Errorf("invalid %s %q: no entries", envName, raw)
	}
	return prefixes, nil
}

// ParseTrustedProxies parses a comma-separated list of CIDR prefixes or bare
// IP addresses for HA_TRUSTED_PROXIES, defaulting empty input to
// DefaultHATrustedProxies. A bare IPv4 address becomes a /32 and a bare IPv6
// address a /128.
func ParseTrustedProxies(raw string) ([]netip.Prefix, error) {
	value := strings.TrimSpace(raw)
	if value == "" {
		value = DefaultHATrustedProxies
	}
	return parseCIDRList("HA_TRUSTED_PROXIES", value)
}

// ParseOptionalTrustedProxies parses an optional comma-separated list of CIDR
// prefixes or bare IP addresses for TRUSTED_PROXIES. Empty input returns
// (nil, nil).
func ParseOptionalTrustedProxies(raw string) ([]netip.Prefix, error) {
	if strings.TrimSpace(raw) == "" {
		return nil, nil
	}
	return parseCIDRList("TRUSTED_PROXIES", raw)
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
