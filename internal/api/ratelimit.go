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
	pending     map[string]int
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
		pending:     make(map[string]int),
		lastCleanup: time.Now(),
		nowFunc:     time.Now,
	}
}

func (l *loginRateLimiter) pruneLocked(key string, now time.Time) []time.Time {
	cutoff := now.Add(-l.window)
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
	return pruneTimes(l.entries[key], cutoff)
}

func (l *loginRateLimiter) Acquire(key string) bool {
	if l == nil || key == "" {
		return true
	}
	now := l.nowFunc()
	l.mu.Lock()
	defer l.mu.Unlock()
	kept := l.pruneLocked(key, now)
	if _, ok := l.entries[key]; ok {
		l.entries[key] = kept
	}
	if len(kept)+l.pending[key] >= l.limit {
		return false
	}
	l.pending[key]++
	return true
}

func (l *loginRateLimiter) Release(key string, charge bool) {
	if l == nil || key == "" {
		return
	}
	now := l.nowFunc()
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.pending[key] <= 1 {
		delete(l.pending, key)
	} else {
		l.pending[key]--
	}
	kept := l.pruneLocked(key, now)
	if _, ok := l.entries[key]; ok {
		l.entries[key] = kept
	}
	if charge {
		l.entries[key] = append(kept, now)
	}
}

func (l *loginRateLimiter) Allow(key string) bool {
	if l == nil || key == "" {
		return true
	}
	now := l.nowFunc()
	l.mu.Lock()
	defer l.mu.Unlock()
	kept := l.pruneLocked(key, now)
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
	l.mu.Lock()
	defer l.mu.Unlock()
	kept := l.pruneLocked(key, now)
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
// When trustProxy is false, only r.RemoteAddr is used so spoofed forwarding headers
// cannot bypass rate limiting. When trustProxy is true, X-Forwarded-For is scanned
// right-to-left for the rightmost non-private IP (falling back to the leftmost valid IP,
// then X-Real-IP, then r.RemoteAddr).
func clientIP(r *http.Request, trustProxy bool) string {
	remote := stripPort(r.RemoteAddr)
	if !trustProxy {
		return remote
	}

	if xff := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); xff != "" {
		parts := strings.Split(xff, ",")
		var leftmostValid string
		for i := len(parts) - 1; i >= 0; i-- {
			cand := stripPort(strings.TrimSpace(parts[i]))
			addr, err := netip.ParseAddr(cand)
			if err != nil {
				continue
			}
			addr = addr.Unmap()
			leftmostValid = addr.String()
			if !isPrivateOrLocal(addr) {
				return addr.String()
			}
		}
		if leftmostValid != "" {
			return leftmostValid
		}
	}

	if xri := stripPort(strings.TrimSpace(r.Header.Get("X-Real-IP"))); xri != "" {
		if addr, err := netip.ParseAddr(xri); err == nil {
			return addr.Unmap().String()
		}
	}

	return remote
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
