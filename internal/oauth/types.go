package oauth

import (
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"net"
	"net/url"
	"strconv"
	"strings"
	"time"

	oauth2 "authelia.com/provider/oauth2"
)

const (
	Scope               = "mcp"
	AccessTokenPrefix   = "ito_at_"
	RefreshTokenPrefix  = "ito_rt_"
	AuthorizeCodePrefix = "ito_ac_"
	TokenPrefixFormat   = "ito_%s_"
)

var (
	ErrClientNotFound     = oauth2.ErrNotFound
	ErrInvalidClientName  = errors.New("oauth client name is required")
	ErrClientNameTooLong  = errors.New("oauth client name must be at most 100 characters")
	ErrInvalidRedirectURI = errors.New("invalid oauth redirect URI")
	ErrInvalidIssuer      = errors.New("oauth issuer must be a configured https Base URL")
	ErrInvalidToken       = errors.New("invalid oauth access token")
)

type Client struct {
	ID              string   `json:"id"`
	UserID          int64    `json:"user_id"`
	Name            string   `json:"name"`
	SecretHash      string   `json:"-"`
	RedirectURIs    []string `json:"redirect_uris"`
	ApplicationType string   `json:"-"`
	CreatedAt       string   `json:"created_at"`
	Resource        []string `json:"-"`
	UserEmail       string   `json:"user_email,omitempty"`
}

func (c *Client) GetID() string { return c.ID }

func (c *Client) GetClientSecret() oauth2.ClientSecret {
	if c.SecretHash == "" {
		return nil
	}
	return oauth2.NewBCryptClientSecret(c.SecretHash)
}

func (c *Client) GetClientSecretPlainText() ([]byte, bool, error) {
	if c.SecretHash == "" {
		return nil, false, nil
	}
	return nil, true, nil
}

func (c *Client) GetRedirectURIs() []string { return c.RedirectURIs }

func (c *Client) GetGrantTypes() oauth2.Arguments {
	return oauth2.Arguments{"authorization_code", "refresh_token"}
}

func (c *Client) GetResponseTypes() oauth2.Arguments { return oauth2.Arguments{"code"} }

func (c *Client) GetScopes() oauth2.Arguments { return oauth2.Arguments{Scope} }

func (c *Client) IsPublic() bool { return false }

func (c *Client) GetAudience() oauth2.Arguments { return nil }

func (c *Client) GetResource() oauth2.Arguments { return c.Resource }

func (c *Client) GetApplicationType() string {
	if c.ApplicationType == "" {
		return "web"
	}
	return c.ApplicationType
}

func (c *Client) GetEnforcePKCE() bool { return true }

func (c *Client) GetEnforcePKCEChallengeMethod() bool { return true }

func (c *Client) GetPKCEChallengeMethod() string { return "S256" }

func (c *Client) GetRefreshTokenMaximumLifespan() time.Duration { return -1 }

type TokenInfo struct {
	UserID    int64
	ClientID  string
	RequestID string
	Issuer    string
	Scopes    []string
	Resources []string
	ExpiresAt time.Time
}

func NormalizeIssuer(raw string) (string, error) {
	issuer := strings.TrimRight(strings.TrimSpace(raw), "/")
	u, err := url.Parse(issuer)
	if err != nil || u.Scheme != "https" || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.Opaque != "" {
		return "", ErrInvalidIssuer
	}
	return issuer, nil
}

func ResourceForIssuer(issuer string) string {
	return strings.TrimRight(issuer, "/") + "/mcp"
}

func ValidateRedirectURIs(raw []string) (string, error) {
	if len(raw) == 0 {
		return "", ErrInvalidRedirectURI
	}
	applicationType := "web"
	seen := make(map[string]struct{}, len(raw))
	for _, value := range raw {
		trimmed := strings.TrimSpace(value)
		if trimmed == "" {
			return "", ErrInvalidRedirectURI
		}
		if _, ok := seen[trimmed]; ok {
			return "", ErrInvalidRedirectURI
		}
		seen[trimmed] = struct{}{}
		u, err := url.Parse(trimmed)
		if err != nil || u.Host == "" || u.User != nil || u.Fragment != "" || u.Opaque != "" {
			return "", ErrInvalidRedirectURI
		}
		switch u.Scheme {
		case "https":
		case "http":
			if !isLoopbackHost(u.Hostname()) {
				return "", ErrInvalidRedirectURI
			}
			applicationType = "native"
		default:
			return "", ErrInvalidRedirectURI
		}
	}
	return applicationType, nil
}

func IsLoopbackRedirect(raw string) bool {
	u, err := url.Parse(strings.TrimSpace(raw))
	return err == nil && u.Scheme == "http" && isLoopbackHost(u.Hostname())
}

func isLoopbackHost(host string) bool {
	if strings.EqualFold(strings.TrimSpace(host), "localhost") {
		return true
	}
	ip := net.ParseIP(strings.TrimSpace(host))
	return ip != nil && ip.IsLoopback()
}

func randomToken(prefix string, n int) (string, error) {
	buf := make([]byte, n)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return prefix + base64.RawURLEncoding.EncodeToString(buf), nil
}

func subjectUserID(session oauth2.Session) (int64, error) {
	if session == nil {
		return 0, errors.New("oauth session subject is required")
	}
	id, err := strconv.ParseInt(strings.TrimSpace(session.GetSubject()), 10, 64)
	if err != nil || id <= 0 {
		return 0, fmt.Errorf("invalid oauth session subject %q", session.GetSubject())
	}
	return id, nil
}
