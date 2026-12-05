package api

import (
	"context"
	"net/http"
	"strings"

	"itemized/internal/auth"
)

const (
	haHeaderUserID      = "X-Remote-User-Id"
	haHeaderUsername    = "X-Remote-User-Name"
	haHeaderDisplayName = "X-Remote-User-Display-Name"
	haHeaderGroups      = "X-Remote-User-Groups"
)

func bearerToken(r *http.Request) string {
	authz := strings.TrimSpace(r.Header.Get("Authorization"))
	if len(authz) > 7 && strings.EqualFold(authz[:7], "Bearer ") {
		return strings.TrimSpace(authz[7:])
	}
	return ""
}

func isMutatingMethod(method string) bool {
	switch method {
	case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
		return true
	default:
		return false
	}
}

// trustedHAUser authenticates a request from Home Assistant Supervisor headers
// when the direct peer is trusted. It returns nil when the request is not a
// trusted, fully identified HA request.
func (s *Server) trustedHAUser(ctx context.Context, r *http.Request) *auth.User {
	if !s.isHomeAssistantMode() || !s.peerTrustedByHA(r) {
		return nil
	}
	subject := strings.TrimSpace(r.Header.Get(haHeaderUserID))
	if subject == "" {
		return nil
	}
	u, err := s.Auth.UpsertHomeAssistantUser(
		ctx,
		subject,
		strings.TrimSpace(r.Header.Get(haHeaderUsername)),
		strings.TrimSpace(r.Header.Get(haHeaderDisplayName)),
		strings.TrimSpace(r.Header.Get(haHeaderGroups)),
	)
	if err != nil {
		return nil
	}
	return u
}

// bearerOrHAUser resolves a Bearer token first (valid from any peer), then
// falls back to trusted Home Assistant headers. The bool reports whether the
// result came from HA headers.
func (s *Server) bearerOrHAUser(ctx context.Context, r *http.Request) (*auth.User, bool) {
	if tok := bearerToken(r); tok != "" {
		if u, _, err := s.Auth.ValidateToken(ctx, tok); err == nil {
			return u, false
		}
		return nil, false
	}
	return s.trustedHAUser(ctx, r), true
}
