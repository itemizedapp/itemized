// Package basepath parses, validates, and applies the external deployment
// base path used when itemized runs beneath a static reverse-proxy subpath or
// Home Assistant Ingress.
package basepath

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
)

// ErrInvalid is returned when a base path is not a plain absolute path.
var ErrInvalid = errors.New("invalid base path")

type ctxKey struct{}

// Normalize validates a deployment base path and returns it without a trailing
// slash (except for the root "/"). An empty value normalizes to "/".
func Normalize(raw string) (string, error) {
	if raw == "" {
		return "/", nil
	}
	if raw[0] != '/' || (len(raw) > 1 && (raw[1] == '/' || raw[1] == '\\')) {
		return "", fmt.Errorf("%w: must start with a single slash", ErrInvalid)
	}
	if strings.Contains(raw, "//") {
		return "", fmt.Errorf("%w: must not contain //", ErrInvalid)
	}
	if strings.Contains(raw, "\\") {
		return "", fmt.Errorf("%w: must not contain backslashes", ErrInvalid)
	}
	if strings.ContainsAny(raw, "?#") {
		return "", fmt.Errorf("%w: must not contain a query or fragment", ErrInvalid)
	}
	for _, r := range raw {
		if r < 0x20 || r == 0x7f {
			return "", fmt.Errorf("%w: must not contain control characters", ErrInvalid)
		}
	}
	lower := strings.ToLower(raw)
	for _, encoded := range []string{"%2e", "%2f", "%5c"} {
		if strings.Contains(lower, encoded) {
			return "", fmt.Errorf("%w: must not contain encoded traversal or separators", ErrInvalid)
		}
	}
	for _, segment := range strings.Split(raw, "/") {
		if segment == "." || segment == ".." {
			return "", fmt.Errorf("%w: must not contain dot segments", ErrInvalid)
		}
	}
	if len(raw) > 1 && strings.HasSuffix(raw, "/") {
		raw = strings.TrimSuffix(raw, "/")
	}
	if raw == "" {
		return "/", nil
	}
	return raw, nil
}

// WithBasePath stores the resolved deployment base path in the request context.
func WithBasePath(ctx context.Context, base string) context.Context {
	if base == "" {
		base = "/"
	}
	return context.WithValue(ctx, ctxKey{}, base)
}

// BasePathFromContext returns the resolved deployment base path, defaulting to
// "/" when it was not set. It is safe to call repeatedly.
func BasePathFromContext(ctx context.Context) string {
	if base, ok := ctx.Value(ctxKey{}).(string); ok && base != "" {
		return base
	}
	return "/"
}

// CookiePath returns the cookie path for the resolved deployment base.
func CookiePath(ctx context.Context) string {
	base := BasePathFromContext(ctx)
	if base == "" {
		return "/"
	}
	return base
}

// Join resolves a logical app path against an external base path. It preserves
// query and fragment components and never introduces duplicate slashes.
func Join(base, path string) string {
	if base == "" || base == "/" {
		if path == "" {
			return "/"
		}
		return safeAppPath(path)
	}
	if path == "" {
		return base + "/"
	}
	if path == "/" {
		return base + "/"
	}
	return base + safeAppPath(path)
}

// safeAppPath ensures a logical app path has exactly one leading slash so
// protocol-relative values such as //example.com or /\example.com cannot escape
// the current host when used in links or redirects.
func safeAppPath(path string) string {
	if len(path) == 0 || path[0] != '/' ||
		(len(path) > 1 && (path[1] == '/' || path[1] == '\\')) {
		return "/" + strings.TrimLeft(path, `/\`)
	}
	return path
}

// Middleware resolves the external base path for each request, stores it in the
// request context, and strips a preserved base path before calling next.
//
// Precedence: a valid trusted X-Ingress-Path header, then staticBase, then "/".
// When trustIngressHeader is false the header is ignored entirely.
func Middleware(next http.Handler, staticBase string, trustIngressHeader bool) http.Handler {
	return MiddlewareWithTrust(next, staticBase, trustIngressHeader, nil)
}

// MiddlewareWithTrust is Middleware with an optional peer predicate. The
// X-Ingress-Path header is honored only when trustIngressHeader is true and
// allowPeer is either nil or returns true for the request, enabling
// network-boundary checks such as Home Assistant's trusted proxy list.
func MiddlewareWithTrust(next http.Handler, staticBase string, trustIngressHeader bool, allowPeer func(*http.Request) bool) http.Handler {
	base := staticBase
	if base == "" {
		base = "/"
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		resolved := base
		if trustIngressHeader && (allowPeer == nil || allowPeer(r)) {
			if raw := r.Header.Get("X-Ingress-Path"); raw != "" {
				normalized, err := Normalize(raw)
				if err != nil {
					http.Error(w, `{"error":"invalid X-Ingress-Path"}`, http.StatusBadRequest)
					return
				}
				resolved = normalized
			}
		}

		if resolved != "/" {
			if r.URL.Path == resolved {
				target := resolved + "/"
				if r.URL.RawQuery != "" {
					target += "?" + r.URL.RawQuery
				}
				http.Redirect(w, r, target, http.StatusFound)
				return
			}
			if strings.HasPrefix(r.URL.Path, resolved+"/") {
				r = stripBase(r, resolved)
			} else {
				r = reconcileRawPath(r)
			}
		} else {
			r = reconcileRawPath(r)
		}

		r = r.WithContext(WithBasePath(r.Context(), resolved))
		next.ServeHTTP(w, r)
	})
}

// stripBase clones the request and removes a preserved base prefix from both
// the decoded path and, when consistent, the escaped path.
func stripBase(r *http.Request, base string) *http.Request {
	r2 := r.Clone(r.Context())
	u := *r.URL
	path := u.Path
	if path == base {
		path = "/"
	} else {
		path = path[len(base):]
	}
	if path == "" {
		path = "/"
	}
	u.Path = path

	if u.RawPath != "" {
		raw := u.RawPath
		switch {
		case raw == base:
			raw = "/"
		case strings.HasPrefix(raw, base+"/"):
			raw = raw[len(base):]
		default:
			raw = ""
		}
		u.RawPath = consistentRawPath(raw, path)
	}
	r2.URL = &u
	return r2
}

// reconcileRawPath clears a RawPath that is not a consistent escape of Path so
// the standard library cannot route on the unstripped value.
func reconcileRawPath(r *http.Request) *http.Request {
	if r.URL.RawPath == "" {
		return r
	}
	if unescaped, err := url.PathUnescape(r.URL.RawPath); err == nil && unescaped == r.URL.Path {
		return r
	}
	r2 := r.Clone(r.Context())
	u := *r.URL
	u.RawPath = ""
	r2.URL = &u
	return r2
}

func consistentRawPath(raw, path string) string {
	if raw == "" {
		return ""
	}
	if unescaped, err := url.PathUnescape(raw); err == nil && unescaped == path {
		return raw
	}
	return ""
}
