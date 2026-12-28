package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"itemized/internal/auth"
	"itemized/internal/oauth"
)

func oauthJSONRequest(t *testing.T, handler http.Handler, method, path string, body any, cookie, bearer string) *httptest.ResponseRecorder {
	t.Helper()
	var requestBody *strings.Reader
	if body == nil {
		requestBody = strings.NewReader("")
	} else {
		encoded, err := json.Marshal(body)
		if err != nil {
			t.Fatalf("marshal request: %v", err)
		}
		requestBody = strings.NewReader(string(encoded))
	}
	req := httptest.NewRequest(method, path, requestBody)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if cookie != "" {
		req.AddCookie(&http.Cookie{Name: auth.SessionCookieName, Value: cookie})
	}
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, req)
	return recorder
}

func TestOAuthClientManagement(t *testing.T) {
	srv, handler, cookie, bearer := newOAuthAPITestServer(t, "https://itemized.example.com", "/")
	status := oauthJSONRequest(t, handler, http.MethodGet, "/api/auth/status", nil, "", "")
	if status.Code != http.StatusOK || !strings.Contains(status.Body.String(), `"mcp_oauth_enabled":true`) {
		t.Fatalf("auth status = %d %s", status.Code, status.Body.String())
	}

	invalid := oauthJSONRequest(t, handler, http.MethodPost, "/api/oauth/clients", map[string]any{
		"name": "Invalid client", "redirect_uris": []string{"http://client.example.com/callback"},
	}, cookie, "")
	if invalid.Code != http.StatusUnprocessableEntity {
		t.Fatalf("invalid redirect status = %d, body %s", invalid.Code, invalid.Body.String())
	}

	createdResponse := oauthJSONRequest(t, handler, http.MethodPost, "/api/oauth/clients", map[string]any{
		"name": "Claude", "redirect_uris": []string{"https://claude.ai/api/mcp/auth_callback"},
	}, cookie, "")
	if createdResponse.Code != http.StatusCreated {
		t.Fatalf("create status = %d, body %s", createdResponse.Code, createdResponse.Body.String())
	}
	var created struct {
		Client oauth.Client `json:"client"`
		Secret string       `json:"secret"`
	}
	if err := json.Unmarshal(createdResponse.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	if created.Secret == "" || created.Client.ID == "" || created.Client.SecretHash != "" {
		t.Fatalf("unexpected create response: %s", createdResponse.Body.String())
	}

	list := oauthJSONRequest(t, handler, http.MethodGet, "/api/oauth/clients", nil, cookie, "")
	if list.Code != http.StatusOK || !strings.Contains(list.Body.String(), created.Client.ID) {
		t.Fatalf("list status = %d, body %s", list.Code, list.Body.String())
	}
	if strings.Contains(list.Body.String(), created.Secret) || strings.Contains(list.Body.String(), "secret") || strings.Contains(list.Body.String(), "hash") {
		t.Fatalf("list exposed credential material: %s", list.Body.String())
	}

	for _, request := range []struct {
		method string
		path   string
		body   any
	}{
		{http.MethodGet, "/api/oauth/clients", nil},
		{http.MethodPost, "/api/oauth/clients", map[string]any{"name": "Token", "redirect_uris": []string{"https://client.example.com/callback"}}},
		{http.MethodDelete, "/api/oauth/clients/" + created.Client.ID, nil},
	} {
		response := oauthJSONRequest(t, handler, request.method, request.path, request.body, "", bearer)
		if response.Code != http.StatusForbidden {
			t.Fatalf("bearer %s %s status = %d, body %s", request.method, request.path, response.Code, response.Body.String())
		}
	}

	access, _, _ := approveOAuthAPI(t, handler, "https://itemized.example.com", &created.Client, created.Secret, cookie, "client-management-verifier-client-management")
	oauthToken := oauthJSONRequest(t, handler, http.MethodGet, "/api/oauth/clients", nil, "", access)
	if oauthToken.Code != http.StatusUnauthorized {
		t.Fatalf("OAuth token client list status = %d, body %s", oauthToken.Code, oauthToken.Body.String())
	}

	if _, err := srv.Auth.CreateUser(context.Background(), "member@example.com", "password123", auth.RoleMember); err != nil {
		t.Fatal(err)
	}
	memberCookie, _, err := srv.Auth.CreateSession(context.Background(), 2, auth.SessionKindCookie, "test", "127.0.0.1", time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	otherList := oauthJSONRequest(t, handler, http.MethodGet, "/api/oauth/clients", nil, memberCookie, "")
	if otherList.Code != http.StatusOK || strings.Contains(otherList.Body.String(), created.Client.ID) {
		t.Fatalf("other user list = %d %s", otherList.Code, otherList.Body.String())
	}
	otherDelete := oauthJSONRequest(t, handler, http.MethodDelete, "/api/oauth/clients/"+created.Client.ID, nil, memberCookie, "")
	if otherDelete.Code != http.StatusNotFound {
		t.Fatalf("other user delete status = %d, body %s", otherDelete.Code, otherDelete.Body.String())
	}
	memberAdminList := oauthJSONRequest(t, handler, http.MethodGet, "/api/admin/oauth/clients", nil, memberCookie, "")
	if memberAdminList.Code != http.StatusForbidden {
		t.Fatalf("member admin list status = %d", memberAdminList.Code)
	}
	memberAdminDelete := oauthJSONRequest(t, handler, http.MethodDelete, "/api/admin/oauth/clients/"+created.Client.ID, nil, memberCookie, "")
	if memberAdminDelete.Code != http.StatusForbidden {
		t.Fatalf("member admin delete status = %d", memberAdminDelete.Code)
	}

	adminList := oauthJSONRequest(t, handler, http.MethodGet, "/api/admin/oauth/clients", nil, cookie, "")
	if adminList.Code != http.StatusOK || !strings.Contains(adminList.Body.String(), created.Client.ID) || !strings.Contains(adminList.Body.String(), "admin@example.com") {
		t.Fatalf("admin list = %d %s", adminList.Code, adminList.Body.String())
	}
	adminDelete := oauthJSONRequest(t, handler, http.MethodDelete, "/api/admin/oauth/clients/"+created.Client.ID, nil, cookie, "")
	if adminDelete.Code != http.StatusOK {
		t.Fatalf("admin delete = %d %s", adminDelete.Code, adminDelete.Body.String())
	}
	var users int
	if err := srv.DB.QueryRow(`SELECT COUNT(1) FROM users WHERE id = 1`).Scan(&users); err != nil || users != 1 {
		t.Fatalf("admin delete removed user: count %d, err %v", users, err)
	}
}

func TestOAuthClientRedirectURIsNormalized(t *testing.T) {
	_, handler, cookie, _ := newOAuthAPITestServer(t, "https://itemized.example.com", "/")
	const callback = "https://client.example.com/callback"
	response := oauthJSONRequest(t, handler, http.MethodPost, "/api/oauth/clients", map[string]any{
		"name": "Padded redirect", "redirect_uris": []string{"  " + callback + "\t"},
	}, cookie, "")
	if response.Code != http.StatusCreated {
		t.Fatalf("create status = %d, body %s", response.Code, response.Body.String())
	}
	var created struct {
		Client oauth.Client `json:"client"`
		Secret string       `json:"secret"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	if len(created.Client.RedirectURIs) != 1 || created.Client.RedirectURIs[0] != callback {
		t.Fatalf("stored redirect URIs = %q, want %q", created.Client.RedirectURIs, callback)
	}
	access, _, _ := approveOAuthAPI(t, handler, "https://itemized.example.com", &created.Client, created.Secret, cookie, "redirect-normalization-verifier-1234567890")
	if access == "" {
		t.Fatal("normalized redirect did not complete authorization")
	}
}

func TestOAuthClientNameValidation(t *testing.T) {
	_, handler, cookie, _ := newOAuthAPITestServer(t, "https://itemized.example.com", "/")
	response := oauthJSONRequest(t, handler, http.MethodPost, "/api/oauth/clients", map[string]any{
		"name": strings.Repeat("é", 51), "redirect_uris": []string{"https://client.example.com/callback"},
	}, cookie, "")
	if response.Code != http.StatusCreated {
		t.Fatalf("multibyte name status = %d, body %s", response.Code, response.Body.String())
	}
	response = oauthJSONRequest(t, handler, http.MethodPost, "/api/oauth/clients", map[string]any{
		"name": strings.Repeat("é", 101), "redirect_uris": []string{"https://client.example.com/callback"},
	}, cookie, "")
	if response.Code != http.StatusUnprocessableEntity || !strings.Contains(response.Body.String(), "100") {
		t.Fatalf("overlong name response = %d %s", response.Code, response.Body.String())
	}
}

func TestOAuthClientManagementDisabled(t *testing.T) {
	srv, handler, cookie, _ := newOAuthAPITestServer(t, "https://itemized.example.com", "/")
	srv.MCPOAuthEnabled = false
	response := oauthJSONRequest(t, handler, http.MethodGet, "/api/oauth/clients", nil, cookie, "")
	if response.Code != http.StatusForbidden {
		t.Fatalf("disabled client list status = %d, body %s", response.Code, response.Body.String())
	}
}
