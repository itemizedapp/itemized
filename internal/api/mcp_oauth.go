package api

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	oauth2 "authelia.com/provider/oauth2"
	"itemized/internal/auth"
	"itemized/internal/basepath"
	"itemized/internal/oauth"
)

func (s *Server) oauthWarning(reason string) {
	s.oauthWarningMu.Lock()
	defer s.oauthWarningMu.Unlock()
	if s.lastOAuthWarning == reason {
		return
	}
	s.lastOAuthWarning = reason
	log.Printf("mcp oauth: %s", reason)
}

func (s *Server) oauthIssuer(r *http.Request) (string, bool) {
	if s.OAuth == nil || !s.MCPOAuthEnabled || s.DemoMode || s.isHomeAssistantMode() {
		return "", false
	}
	resolution := s.resolveBaseURL(r.Context(), r)
	if resolution.Source == "request" {
		s.oauthWarning("MCP_OAUTH_ENABLED requires a configured https Base URL")
		return "", false
	}
	issuer, err := oauth.NormalizeIssuer(resolution.URL)
	if err != nil {
		s.oauthWarning("MCP_OAUTH_ENABLED requires a configured https Base URL")
		return "", false
	}
	return issuer, true
}

func (s *Server) oauthContext(r *http.Request) (context.Context, *oauth.OAuthProvider, bool) {
	issuer, ok := s.oauthIssuer(r)
	if !ok {
		return nil, nil, false
	}
	ctx := oauth.WithIssuer(r.Context(), issuer)
	provider, err := s.OAuth.Provider(ctx, issuer)
	if err != nil {
		s.oauthWarning(fmt.Sprintf("provider initialization failed: %v", err))
		return nil, nil, false
	}
	return ctx, provider, true
}

func (s *Server) handleOAuthWellKnown(w http.ResponseWriter, r *http.Request) {
	ctx, provider, ok := s.oauthContext(r)
	if !ok {
		http.NotFound(w, r)
		return
	}
	urls := oauth.MetadataURLsForIssuer(provider.Issuer)
	path := r.URL.Path
	authorizationRelative := oauth.MetadataPath(urls.AuthorizationServer)
	protectedRelative := oauth.MetadataPath(urls.ProtectedResource)
	if basepath.BasePathFromContext(r.Context()) != "/" {
		authorizationRelative = "/.well-known/oauth-authorization-server"
		protectedRelative = "/.well-known/oauth-protected-resource/mcp"
	}
	if path == authorizationRelative || path == oauth.MetadataPath(urls.AuthorizationServerRoot) || path == oauth.MetadataPath(urls.AuthorizationServer) {
		metadata, err := provider.AuthorizationServerMetadata(ctx)
		if err != nil {
			writeInternalError(w, "oauth authorization server metadata", err)
			return
		}
		writeJSON(w, http.StatusOK, metadata)
		return
	}
	if path == protectedRelative || path == oauth.MetadataPath(urls.ProtectedResourceRoot) || path == oauth.MetadataPath(urls.ProtectedResource) {
		writeJSON(w, http.StatusOK, provider.ProtectedResourceMetadata())
		return
	}
	http.NotFound(w, r)
}

func (s *Server) handleOAuthAuthorize(w http.ResponseWriter, r *http.Request) {
	ctx, provider, ok := s.oauthContext(r)
	if !ok {
		http.NotFound(w, r)
		return
	}
	request, err := provider.OAuth2.NewAuthorizeRequest(ctx, r)
	if err != nil {
		provider.OAuth2.WriteAuthorizeError(ctx, w, request, err)
		return
	}
	target := basepath.Join(basepath.BasePathFromContext(r.Context()), "/oauth/consent")
	if r.URL.RawQuery != "" {
		target += "?" + r.URL.RawQuery
	}
	http.Redirect(w, r, target, http.StatusFound)
}

func submittedOAuthClientID(r *http.Request) string {
	if id, _, ok := r.BasicAuth(); ok {
		return strings.TrimSpace(id)
	}
	if r.Body == nil {
		return ""
	}
	body, err := io.ReadAll(r.Body)
	if err != nil {
		return ""
	}
	_ = r.Body.Close()
	r.Body = io.NopCloser(bytes.NewReader(body))
	form, err := url.ParseQuery(string(body))
	if err != nil {
		return ""
	}
	return strings.TrimSpace(form.Get("client_id"))
}

func (s *Server) oauthClientRateLimitKey(r *http.Request) string {
	return "client:" + submittedOAuthClientID(r) + "|ip:" + clientIP(r, s.TrustProxy)
}

func (s *Server) oauthClientRateLimitAllowed(w http.ResponseWriter, key string) bool {
	if s.OAuthTokenLimiter != nil && !s.OAuthTokenLimiter.Acquire(key) {
		writeError(w, http.StatusTooManyRequests, "too many OAuth requests, please try again later")
		return false
	}
	return true
}

func oauthClientAuthenticationFailed(result *oauth.ClientAuthenticationResult, err error) bool {
	return (result != nil && oauth2.IsOutermostError(result.Err, oauth2.ErrInvalidClient)) || oauth2.IsOutermostError(err, oauth2.ErrInvalidClient)
}

func (s *Server) handleOAuthToken(w http.ResponseWriter, r *http.Request) {
	ctx, provider, ok := s.oauthContext(r)
	if !ok {
		http.NotFound(w, r)
		return
	}
	key := s.oauthClientRateLimitKey(r)
	if !s.oauthClientRateLimitAllowed(w, key) {
		return
	}
	authResult := &oauth.ClientAuthenticationResult{}
	ctx = oauth.WithClientAuthenticationResult(ctx, authResult)
	authenticationFailed := false
	defer func() { s.OAuthTokenLimiter.Release(key, authenticationFailed) }()
	request, err := provider.OAuth2.NewAccessRequest(ctx, r, &oauth2.DefaultSession{})
	authenticationFailed = oauthClientAuthenticationFailed(authResult, err)
	if err != nil {
		provider.OAuth2.WriteAccessError(ctx, w, request, err)
		return
	}
	response, err := provider.OAuth2.NewAccessResponse(ctx, request)
	if err != nil {
		provider.OAuth2.WriteAccessError(ctx, w, request, err)
		return
	}
	if err := s.OAuth.Store.CleanupExpired(ctx); err != nil {
		s.oauthWarning(fmt.Sprintf("oauth token cleanup failed: %v", err))
	}
	provider.OAuth2.WriteAccessResponse(ctx, w, request, response)
}

func (s *Server) handleOAuthRevoke(w http.ResponseWriter, r *http.Request) {
	ctx, provider, ok := s.oauthContext(r)
	if !ok {
		http.NotFound(w, r)
		return
	}
	key := s.oauthClientRateLimitKey(r)
	if !s.oauthClientRateLimitAllowed(w, key) {
		return
	}
	authResult := &oauth.ClientAuthenticationResult{}
	ctx = oauth.WithClientAuthenticationResult(ctx, authResult)
	authenticationFailed := false
	defer func() { s.OAuthTokenLimiter.Release(key, authenticationFailed) }()
	err := provider.OAuth2.NewRevocationRequest(ctx, r)
	authenticationFailed = oauthClientAuthenticationFailed(authResult, err)
	provider.OAuth2.WriteRevocationResponse(ctx, w, err)
}

func (s *Server) handleOAuthConsentPage(w http.ResponseWriter, r *http.Request) {
	if _, _, ok := s.oauthContext(r); !ok {
		http.NotFound(w, r)
		return
	}
	if s.StaticFS == nil {
		http.NotFound(w, r)
		return
	}
	s.spaHandler().ServeHTTP(w, r)
}

func (s *Server) oauthBrowserUser(r *http.Request) (*auth.User, *auth.Session, error) {
	if strings.TrimSpace(r.Header.Get("Authorization")) != "" || auth.IsAPITokenAuth(r.Context()) {
		return nil, nil, errors.New("oauth consent requires a browser session")
	}
	cookie, err := r.Cookie(auth.SessionCookieName)
	if err != nil || cookie.Value == "" {
		return nil, nil, errors.New("oauth consent requires a browser session")
	}
	user, session, err := s.Auth.ValidateToken(r.Context(), cookie.Value)
	if err != nil || user == nil || session == nil || session.Kind != auth.SessionKindCookie {
		return nil, nil, errors.New("oauth consent requires a browser session")
	}
	return user, session, nil
}

func (s *Server) oauthSameOrigin(r *http.Request, issuer string) bool {
	site := strings.TrimSpace(r.Header.Get("Sec-Fetch-Site"))
	origin := strings.TrimSpace(r.Header.Get("Origin"))
	if site == "" && origin == "" {
		return false
	}
	if site != "" && !strings.EqualFold(site, "same-origin") && !strings.EqualFold(site, "none") {
		return false
	}
	if origin == "" {
		return true
	}
	if strings.EqualFold(origin, "null") {
		return strings.EqualFold(site, "same-origin")
	}
	originURL, err := url.Parse(origin)
	if err != nil || originURL.Scheme == "" || originURL.Host == "" {
		return false
	}
	issuerURL, err := url.Parse(issuer)
	if err != nil {
		return false
	}
	return strings.EqualFold(originURL.Scheme, issuerURL.Scheme) &&
		strings.EqualFold(originURL.Hostname(), issuerURL.Hostname()) &&
		originPort(originURL) == originPort(issuerURL)
}

func originPort(u *url.URL) string {
	if port := u.Port(); port != "" {
		return port
	}
	switch strings.ToLower(u.Scheme) {
	case "https":
		return "443"
	case "http":
		return "80"
	default:
		return ""
	}
}

func (s *Server) oauthConsentRequest(w http.ResponseWriter, r *http.Request, requireOrigin bool) (context.Context, *oauth.OAuthProvider, oauth2.AuthorizeRequester, *auth.User, bool) {
	ctx, provider, ok := s.oauthContext(r)
	if !ok {
		http.NotFound(w, r)
		return nil, nil, nil, nil, false
	}
	if requireOrigin && !s.oauthSameOrigin(r, provider.Issuer) {
		writeError(w, http.StatusForbidden, "cross-site oauth consent rejected")
		return nil, nil, nil, nil, false
	}
	user, _, err := s.oauthBrowserUser(r)
	if err != nil {
		writeError(w, http.StatusForbidden, "oauth consent requires a browser session")
		return nil, nil, nil, nil, false
	}
	if err := r.ParseForm(); err != nil {
		writeError(w, http.StatusBadRequest, "invalid oauth consent form")
		return nil, nil, nil, nil, false
	}
	request, err := provider.OAuth2.NewAuthorizeRequest(ctx, r)
	if err != nil {
		provider.OAuth2.WriteAuthorizeError(ctx, w, request, err)
		return nil, nil, nil, nil, false
	}
	client, err := s.OAuth.Store.ClientRecord(ctx, request.GetClient().GetID())
	if err != nil {
		writeError(w, http.StatusNotFound, "oauth client not found")
		return nil, nil, nil, nil, false
	}
	if client.UserID != user.ID {
		writeError(w, http.StatusForbidden, "oauth client belongs to another user")
		return nil, nil, nil, nil, false
	}
	return ctx, provider, request, user, true
}

func (s *Server) handleOAuthConsentDetails(w http.ResponseWriter, r *http.Request) {
	_, _, request, user, ok := s.oauthConsentRequest(w, r, false)
	if !ok {
		return
	}
	redirect := request.GetRedirectURI()
	if redirect == nil {
		writeError(w, http.StatusBadRequest, "invalid redirect URI")
		return
	}
	client := request.GetClient()
	clientName := client.GetID()
	if record, ok := client.(*oauth.Client); ok {
		clientName = record.Name
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"client_name":   clientName,
		"redirect_host": redirect.Host,
		"user_email":    user.Email,
		"loopback":      oauth.IsLoopbackRedirect(redirect.String()),
	})
}

func (s *Server) handleOAuthApprove(w http.ResponseWriter, r *http.Request) {
	ctx, provider, request, user, ok := s.oauthConsentRequest(w, r, true)
	if !ok {
		return
	}
	oauth.GrantMCP(request, provider.Resource)
	response, err := provider.OAuth2.NewAuthorizeResponse(ctx, request, &oauth2.DefaultSession{Subject: strconv.FormatInt(user.ID, 10)})
	if err != nil {
		provider.OAuth2.WriteAuthorizeError(ctx, w, request, err)
		return
	}
	provider.OAuth2.WriteAuthorizeResponse(ctx, w, request, response)
}

func (s *Server) handleOAuthDeny(w http.ResponseWriter, r *http.Request) {
	ctx, provider, request, _, ok := s.oauthConsentRequest(w, r, true)
	if !ok {
		return
	}
	provider.OAuth2.WriteAuthorizeError(ctx, w, request, oauth2.ErrAccessDenied)
}

func (s *Server) handleOAuthConsentDecision(w http.ResponseWriter, r *http.Request) {
	if strings.EqualFold(strings.TrimSpace(r.FormValue("decision")), "deny") {
		s.handleOAuthDeny(w, r)
		return
	}
	s.handleOAuthApprove(w, r)
}

func (s *Server) writeMCPUnauthorized(w http.ResponseWriter, r *http.Request) {
	if issuer, ok := s.oauthIssuer(r); ok {
		metadataURL := oauth.ProtectedResourceMetadataURL(issuer)
		w.Header().Set("WWW-Authenticate", fmt.Sprintf(`Bearer resource_metadata="%s", scope="mcp"`, metadataURL))
	}
	writeError(w, http.StatusUnauthorized, "unauthorized")
}

func (s *Server) requireLocalAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw := auth.ExtractToken(r)
		if strings.HasPrefix(raw, oauth.AccessTokenPrefix) {
			if r.URL.Path != "/mcp" {
				writeError(w, http.StatusUnauthorized, "unauthorized")
				return
			}
			issuer, ok := s.oauthIssuer(r)
			if !ok {
				writeError(w, http.StatusUnauthorized, "unauthorized")
				return
			}
			info, err := s.OAuth.ValidateAccessToken(r.Context(), issuer, raw)
			if err != nil {
				s.writeMCPUnauthorized(w, r)
				return
			}
			user, err := s.Auth.GetUser(r.Context(), info.UserID)
			if err != nil {
				s.writeMCPUnauthorized(w, r)
				return
			}
			ctx := auth.WithAPITokenAuth(auth.WithAuth(r.Context(), user, nil), true)
			next.ServeHTTP(w, r.WithContext(ctx))
			return
		}
		user, session, err := s.Auth.ValidateToken(r.Context(), raw)
		if err != nil {
			if r.URL.Path == "/mcp" {
				s.writeMCPUnauthorized(w, r)
				return
			}
			writeError(w, http.StatusUnauthorized, "unauthorized")
			return
		}
		ctx := auth.WithAuth(r.Context(), user, session)
		if strings.HasPrefix(raw, auth.APITokenPrefix) {
			ctx = auth.WithAPITokenAuth(ctx, true)
		}
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}
