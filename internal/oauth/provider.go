package oauth

import (
	"context"
	"database/sql"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	oauth2 "authelia.com/provider/oauth2"
	"authelia.com/provider/oauth2/compose"
	hoauth2 "authelia.com/provider/oauth2/handler/oauth2"
)

const refreshTokenLifespan = 30 * 24 * time.Hour

type OAuthProvider struct {
	Issuer   string
	Resource string
	Config   *oauth2.Config
	OAuth2   oauth2.Provider
	Strategy *hoauth2.HMACCoreStrategy
}

type Service struct {
	db        *sql.DB
	Store     *Store
	mu        sync.Mutex
	providers map[string]*OAuthProvider
}

func NewService(conn *sql.DB) *Service {
	return &Service{db: conn, Store: NewStore(conn), providers: make(map[string]*OAuthProvider)}
}

func (s *Service) Provider(ctx context.Context, issuer string) (*OAuthProvider, error) {
	normalized, err := NormalizeIssuer(issuer)
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if provider, ok := s.providers[normalized]; ok {
		return provider, nil
	}
	secret, err := s.Store.GlobalSecret(ctx)
	if err != nil {
		return nil, err
	}
	resource := ResourceForIssuer(normalized)
	config := &oauth2.Config{
		Issuer:                       normalized,
		GlobalSecret:                 secret,
		EndpointURLs:                 oauth2.EndpointURLs{Authorization: normalized + "/oauth/authorize", Token: normalized + "/oauth/token", Revocation: normalized + "/oauth/revoke"},
		ScopeStrategy:                oauth2.ExactScopeStrategy,
		TokenEntropy:                 32,
		RefreshTokenScopes:           []string{},
		AccessTokenLifespan:          time.Hour,
		RefreshTokenLifespan:         refreshTokenLifespan,
		RefreshTokenGracePeriod:      30 * time.Second,
		AuthorizeCodeLifespan:        2 * time.Minute,
		TokenEndpointAuthMethods:     []string{"client_secret_basic", "client_secret_post"},
		ProtectedResources:           []string{resource},
		ProtectedResourceMetadataURL: func(context.Context, *http.Request) string { return ProtectedResourceMetadataURL(normalized) },
	}
	config.ClientAuthenticationStrategy = newClientAuthenticationStrategy(s.Store, config)
	compose.ApplyOAuth21Profile(config)
	strategy := hoauth2.NewHMACCoreStrategy(config, TokenPrefixFormat)
	provider := compose.Compose(
		config,
		s.Store,
		strategy,
		compose.OAuth2AuthorizeExplicitFactory,
		compose.OAuth2RefreshTokenGrantFactory,
		compose.OAuth2PKCEFactory,
		compose.OAuth2TokenRevocationFactory,
		compose.OAuth2TokenIntrospectionFactory,
	)
	if err := compose.ValidateOAuth21Profile(ctx, config); err != nil {
		return nil, err
	}
	result := &OAuthProvider{Issuer: normalized, Resource: resource, Config: config, OAuth2: provider, Strategy: strategy}
	s.providers[normalized] = result
	return result, nil
}

func (s *Service) ValidateAccessToken(ctx context.Context, issuer, raw string) (*TokenInfo, error) {
	if !strings.HasPrefix(raw, AccessTokenPrefix) {
		return nil, ErrInvalidToken
	}
	provider, err := s.Provider(ctx, issuer)
	if err != nil {
		return nil, err
	}
	ctx = WithIssuer(ctx, provider.Issuer)
	tokenUse, request, err := provider.OAuth2.IntrospectToken(ctx, raw, oauth2.AccessToken, &oauth2.DefaultSession{}, Scope)
	if err != nil || request == nil || tokenUse != oauth2.AccessToken {
		return nil, ErrInvalidToken
	}
	if !request.GetGrantedScopes().Has(Scope) {
		return nil, ErrInvalidToken
	}
	if !request.GetGrantedResource().Has(provider.Resource) && !request.GetGrantedAudience().Has(provider.Resource) {
		return nil, ErrInvalidToken
	}
	userID, err := subjectUserID(request.GetSession())
	if err != nil {
		return nil, ErrInvalidToken
	}
	expiresAt := request.GetSession().GetExpiresAt(oauth2.AccessToken)
	if !expiresAt.IsZero() && !expiresAt.After(time.Now().UTC()) {
		return nil, ErrInvalidToken
	}
	return &TokenInfo{
		UserID:    userID,
		ClientID:  request.GetClient().GetID(),
		RequestID: request.GetID(),
		Issuer:    provider.Issuer,
		Scopes:    append([]string(nil), request.GetGrantedScopes()...),
		Resources: append(append([]string(nil), request.GetGrantedAudience()...), request.GetGrantedResource()...),
		ExpiresAt: expiresAt,
	}, nil
}

func GrantMCP(request oauth2.AuthorizeRequester, resource string) {
	request.GrantScope(Scope)
	if len(request.GetRequestedResource()) == 0 {
		request.GrantResource(resource)
		return
	}
	for _, requested := range request.GetRequestedResource() {
		request.GrantResource(requested)
	}
}

func (p *OAuthProvider) AuthorizationServerMetadata(ctx context.Context) (any, error) {
	return p.OAuth2.NewOAuth2AuthorizationServerMetadata(WithIssuer(ctx, p.Issuer))
}

func (p *OAuthProvider) ProtectedResourceMetadata() map[string]any {
	return map[string]any{
		"resource":                 p.Resource,
		"authorization_servers":    []string{p.Issuer},
		"scopes_supported":         []string{Scope},
		"bearer_methods_supported": []string{"header"},
	}
}

type MetadataURLs struct {
	AuthorizationServer     string
	AuthorizationServerRoot string
	ProtectedResource       string
	ProtectedResourceRoot   string
}

func MetadataURLsForIssuer(issuer string) MetadataURLs {
	issuer = strings.TrimRight(strings.TrimSpace(issuer), "/")
	u, _ := url.Parse(issuer)
	root := ""
	path := ""
	if u != nil {
		root = u.Scheme + "://" + u.Host
		path = strings.TrimRight(u.EscapedPath(), "/")
	}
	return MetadataURLs{
		AuthorizationServer:     issuer + "/.well-known/oauth-authorization-server",
		AuthorizationServerRoot: root + "/.well-known/oauth-authorization-server" + path,
		ProtectedResource:       issuer + "/.well-known/oauth-protected-resource/mcp",
		ProtectedResourceRoot:   root + "/.well-known/oauth-protected-resource" + path + "/mcp",
	}
}

func ProtectedResourceMetadataURL(issuer string) string {
	return MetadataURLsForIssuer(issuer).ProtectedResourceRoot
}

func MetadataPath(rawURL string) string {
	u, err := url.Parse(rawURL)
	if err != nil {
		return ""
	}
	return u.Path
}
