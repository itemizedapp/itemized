package api

import (
	"net"
	"net/http"
	"net/netip"
	"strings"
	"sync"
	"time"
)

const (
	defaultLoginRateLimit  = 10
	defaultLoginRateWindow = time.Minute
)

// loginRateLimiter is a lightweight in-memory sliding-window rate limiter keyed
// by client IP and normalized email address.
type loginRateLimiter struct {
	mu          sync.Mutex
	limit       int
	window      time.Duration
	entries     map[string][]time.Time
	lastCleanup time.Time
	nowFunc     func() time.Time
}

func newLoginRateLimiter(limit int, window time.Duration) *loginRateLimiter {
	if limit <= 0 {
		limit = defaultLoginRateLimit
	}
	if window <= 0 {
		window = defaultLoginRateWindow
	}
	return &loginRateLimiter{
		limit:       limit,
		window:      window,
		entries:     make(map[string][]time.Time),
		lastCleanup: time.Now(),
		nowFunc:     time.Now,
	}
}

func (l *loginRateLimiter) Allow(key string) bool {
	if l == nil || key == "" {
		return true
	}
	now := l.nowFunc()
	cutoff := now.Add(-l.window)

	l.mu.Lock()
	defer l.mu.Unlock()

	if now.Sub(l.lastCleanup) >= l.window {
		for k, times := range l.entries {
			kept := pruneTimes(times, cutoff)
			if len(kept) == 0 {
				delete(l.entries, k)
			} else {
				l.entries[k] = kept
			}
		}
		l.lastCleanup = now
	}

	kept := pruneTimes(l.entries[key], cutoff)
	if len(kept) >= l.limit {
		l.entries[key] = kept
		return false
	}
	l.entries[key] = append(kept, now)
	return true
}

// AllowN charges n tokens against the same window in one atomic check. It is
// used when a single HTTP request fans out into multiple upstream calls so the
// limit applies to the work performed rather than the number of requests.
func (l *loginRateLimiter) AllowN(key string, n int) bool {
	if l == nil || key == "" || n <= 0 {
		return true
	}
	now := l.nowFunc()
	cutoff := now.Add(-l.window)

	l.mu.Lock()
	defer l.mu.Unlock()

	if now.Sub(l.lastCleanup) >= l.window {
		for k, times := range l.entries {
			kept := pruneTimes(times, cutoff)
			if len(kept) == 0 {
				delete(l.entries, k)
			} else {
				l.entries[k] = kept
			}
		}
		l.lastCleanup = now
	}

	kept := pruneTimes(l.entries[key], cutoff)
	if len(kept)+n > l.limit {
		l.entries[key] = kept
		return false
	}
	for i := 0; i < n; i++ {
		kept = append(kept, now)
	}
	l.entries[key] = kept
	return true
}

func pruneTimes(times []time.Time, cutoff time.Time) []time.Time {
	idx := 0
	for idx < len(times) && !times[idx].After(cutoff) {
		idx++
	}
	if idx == 0 {
		return times
	}
	if idx >= len(times) {
		return nil
	}
	return append([]time.Time(nil), times[idx:]...)
}

// clientIP extracts the client IP for rate limiting.
//   - When trustedProxies is non-empty, forwarding headers are honored only if
//     r.RemoteAddr matches one of those prefixes; X-Forwarded-For is peeled
//     right-to-left skipping only trusted proxy hops, falling back to X-Real-IP
//     and then r.RemoteAddr.
//   - When trustProxy is true without trustedProxies, forwarding headers are
//     honored only if r.RemoteAddr is private or loopback, and the rightmost
//     valid X-Forwarded-For entry is returned (single-hop proxy default, with
//     no private-IP skipping so LAN clients cannot spoof public IPs behind an
//     appending proxy), falling back to X-Real-IP and then r.RemoteAddr.
//   - Otherwise, r.RemoteAddr is returned directly.
func clientIP(r *http.Request, trustProxy bool, trustedProxies []netip.Prefix) string {
	remote := stripPort(r.RemoteAddr)
	remoteAddr, remoteErr := netip.ParseAddr(remote)
	remoteOK := remoteErr == nil
	if remoteOK {
		remoteAddr = remoteAddr.Unmap()
	}

	if len(trustedProxies) > 0 {
		if !remoteOK || !addrInPrefixes(remoteAddr, trustedProxies) {
			return remote
		}
		if xff := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); xff != "" {
			parts := strings.Split(xff, ",")
			for i := len(parts) - 1; i >= 0; i-- {
				cand := stripPort(strings.TrimSpace(parts[i]))
				addr, err := netip.ParseAddr(cand)
				if err != nil {
					continue
				}
				addr = addr.Unmap()
				if !addrInPrefixes(addr, trustedProxies) {
					return addr.String()
				}
			}
		}
		if xri := stripPort(strings.TrimSpace(r.Header.Get("X-Real-IP"))); xri != "" {
			if addr, err := netip.ParseAddr(xri); err == nil {
				return addr.Unmap().String()
			}
		}
		return remote
	}

	if !trustProxy || !remoteOK || !isPrivateOrLocal(remoteAddr) {
		return remote
	}

	if xff := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); xff != "" {
		parts := strings.Split(xff, ",")
		for i := len(parts) - 1; i >= 0; i-- {
			cand := stripPort(strings.TrimSpace(parts[i]))
			addr, err := netip.ParseAddr(cand)
			if err != nil {
				continue
			}
			return addr.Unmap().String()
		}
	}

	if xri := stripPort(strings.TrimSpace(r.Header.Get("X-Real-IP"))); xri != "" {
		if addr, err := netip.ParseAddr(xri); err == nil {
			return addr.Unmap().String()
		}
	}

	return remote
}

func (s *Server) clientIP(r *http.Request) string {
	return clientIP(r, s.TrustProxy, s.TrustedProxies)
}

func addrInPrefixes(addr netip.Addr, prefixes []netip.Prefix) bool {
	for _, prefix := range prefixes {
		if prefix.Contains(addr) {
			return true
		}
	}
	return false
}

func stripPort(addr string) string {
	addr = strings.TrimSpace(addr)
	if addr == "" {
		return ""
	}
	if host, _, err := net.SplitHostPort(addr); err == nil {
		return host
	}
	return strings.Trim(addr, "[]")
}

func isPrivateOrLocal(addr netip.Addr) bool {
	return addr.IsLoopback() ||
		addr.IsPrivate() ||
		addr.IsLinkLocalUnicast() ||
		addr.IsLinkLocalMulticast() ||
		addr.IsUnspecified()
}
