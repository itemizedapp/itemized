package oauth

import (
	"context"
	"net/http"
	"net/url"

	oauth2 "authelia.com/provider/oauth2"
)

type ClientAuthenticationResult struct {
	Err error
}

type clientAuthenticationResultKey struct{}

func WithClientAuthenticationResult(ctx context.Context, result *ClientAuthenticationResult) context.Context {
	return context.WithValue(ctx, clientAuthenticationResultKey{}, result)
}

type clientAuthenticationStrategy struct {
	delegate oauth2.ClientAuthenticationStrategy
}

func newClientAuthenticationStrategy(store *Store, config *oauth2.Config) *clientAuthenticationStrategy {
	return &clientAuthenticationStrategy{delegate: &oauth2.DefaultClientAuthenticationStrategy{Store: store, Config: config}}
}

func (s *clientAuthenticationStrategy) AuthenticateClient(ctx context.Context, r *http.Request, form url.Values, strategy oauth2.EndpointClientAuthStrategy) (oauth2.Client, string, error) {
	client, method, err := s.delegate.AuthenticateClient(ctx, r, form, strategy)
	if result, _ := ctx.Value(clientAuthenticationResultKey{}).(*ClientAuthenticationResult); result != nil {
		result.Err = err
	}
	return client, method, err
}

func (s *clientAuthenticationStrategy) AuthMethodsSupported(ctx context.Context) []string {
	return s.delegate.AuthMethodsSupported(ctx)
}
