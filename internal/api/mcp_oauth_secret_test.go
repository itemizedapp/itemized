package api

import (
	"net/http"
	"net/url"
	"strings"
	"testing"
)

func TestOAuthTokenRejectsWrongOrMissingClientSecret(t *testing.T) {
	srv, handler, cookie, _ := newOAuthAPITestServer(t, "https://itemized.example.com", "/")
	secret, client := createOAuthAPIClient(t, srv, "https://client.example.com/callback")
	verifier := "secret-verifier-secret-verifier-secret-verifier"
	query := oauthQuery(client, verifier)
	authorize := oauthFormRequest(handler, http.MethodGet, "/oauth/authorize?"+query.Encode(), nil, "", "", "")
	if authorize.Code != http.StatusFound {
		t.Fatalf("authorize status = %d, body %s", authorize.Code, authorize.Body.String())
	}
	approved := oauthFormRequest(handler, http.MethodPost, "/oauth/approve", query, cookie, "", "https://itemized.example.com")
	if approved.Code != http.StatusFound && approved.Code != http.StatusSeeOther {
		t.Fatalf("approve status = %d, body %s", approved.Code, approved.Body.String())
	}
	location, err := url.Parse(approved.Header().Get("Location"))
	if err != nil {
		t.Fatal(err)
	}
	code := location.Query().Get("code")
	if code == "" {
		t.Fatalf("approval returned no code: %s", approved.Header().Get("Location"))
	}
	for _, candidate := range []string{"wrong-secret", ""} {
		form := url.Values{
			"grant_type":    {"authorization_code"},
			"code":          {code},
			"redirect_uri":  {client.RedirectURIs[0]},
			"code_verifier": {verifier},
			"client_id":     {client.ID},
		}
		if candidate != "" {
			form.Set("client_secret", candidate)
		}
		response := oauthFormRequest(handler, http.MethodPost, "/oauth/token", form, "", "", "")
		if (response.Code != http.StatusBadRequest && response.Code != http.StatusUnauthorized) || !strings.Contains(response.Body.String(), "invalid_client") {
			t.Fatalf("secret %q status = %d, body %s", candidate, response.Code, response.Body.String())
		}
	}
	form := url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {code},
		"redirect_uri":  {client.RedirectURIs[0]},
		"code_verifier": {verifier},
		"client_id":     {client.ID},
		"client_secret": {secret},
	}
	response := oauthFormRequest(handler, http.MethodPost, "/oauth/token", form, "", "", "")
	if response.Code != http.StatusOK {
		t.Fatalf("correct secret after rejected attempts = %d, body %s", response.Code, response.Body.String())
	}
}
