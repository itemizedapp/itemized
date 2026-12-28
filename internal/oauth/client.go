package oauth

import (
	"context"
	"strings"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"
)

func (s *Store) CreateClientRecord(ctx context.Context, userID int64, name string, redirectURIs []string) (string, *Client, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "", nil, ErrInvalidClientName
	}
	if utf8.RuneCountInString(name) > 100 {
		return "", nil, ErrClientNameTooLong
	}
	normalizedRedirectURIs := make([]string, len(redirectURIs))
	for i, value := range redirectURIs {
		normalizedRedirectURIs[i] = strings.TrimSpace(value)
	}
	applicationType, err := ValidateRedirectURIs(normalizedRedirectURIs)
	if err != nil {
		return "", nil, err
	}
	id, err := randomToken("ito_client_", 18)
	if err != nil {
		return "", nil, err
	}
	secret, err := randomToken("ito_secret_", 32)
	if err != nil {
		return "", nil, err
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(secret), 10)
	if err != nil {
		return "", nil, err
	}
	client := &Client{
		ID:              id,
		UserID:          userID,
		Name:            name,
		SecretHash:      string(hash),
		RedirectURIs:    normalizedRedirectURIs,
		ApplicationType: applicationType,
		CreatedAt:       formatTime(s.nowUTC()),
	}
	if err := s.CreateClient(ctx, client); err != nil {
		return "", nil, err
	}
	return secret, client, nil
}

func (s *Store) ClientRecord(ctx context.Context, id string) (*Client, error) {
	return s.getClient(ctx, id)
}
