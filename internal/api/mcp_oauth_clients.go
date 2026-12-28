package api

import (
	"errors"
	"net/http"
	"strings"

	"itemized/internal/auth"
	"itemized/internal/oauth"
)

func (s *Server) oauthEnabledStatus(r *http.Request) bool {
	_, ok := s.oauthIssuer(r)
	return ok
}

func (s *Server) oauthClientManager(r *http.Request) (*auth.User, bool) {
	if _, enabled := s.oauthIssuer(r); !enabled {
		return nil, false
	}
	user := auth.UserFromContext(r.Context())
	session := auth.SessionFromContext(r.Context())
	if user == nil || session == nil || session.Kind != auth.SessionKindCookie || auth.IsAPITokenAuth(r.Context()) {
		return nil, false
	}
	return user, true
}

func (s *Server) handleListOAuthClients(w http.ResponseWriter, r *http.Request) {
	user, ok := s.oauthClientManager(r)
	if !ok {
		writeError(w, http.StatusForbidden, "oauth client management requires a browser session")
		return
	}
	clients, err := s.OAuth.Store.ListClients(r.Context(), &user.ID)
	if err != nil {
		writeInternalError(w, "list oauth clients", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"clients": clients})
}

func (s *Server) handleCreateOAuthClient(w http.ResponseWriter, r *http.Request) {
	user, ok := s.oauthClientManager(r)
	if !ok {
		writeError(w, http.StatusForbidden, "oauth client management requires a browser session")
		return
	}
	var request struct {
		Name         string   `json:"name"`
		RedirectURIs []string `json:"redirect_uris"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	secret, client, err := s.OAuth.Store.CreateClientRecord(r.Context(), user.ID, request.Name, request.RedirectURIs)
	if errors.Is(err, oauth.ErrInvalidClientName) || errors.Is(err, oauth.ErrClientNameTooLong) || errors.Is(err, oauth.ErrInvalidRedirectURI) {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	if err != nil {
		writeInternalError(w, "create oauth client", err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"client": client, "secret": secret})
}

func (s *Server) handleDeleteOAuthClient(w http.ResponseWriter, r *http.Request) {
	user, ok := s.oauthClientManager(r)
	if !ok {
		writeError(w, http.StatusForbidden, "oauth client management requires a browser session")
		return
	}
	id := strings.TrimSpace(r.PathValue("id"))
	if id == "" {
		writeError(w, http.StatusBadRequest, "invalid oauth client id")
		return
	}
	if err := s.OAuth.Store.DeleteClientForUser(r.Context(), id, user.ID); errors.Is(err, oauth.ErrClientNotFound) {
		writeError(w, http.StatusNotFound, "oauth client not found")
		return
	} else if err != nil {
		writeInternalError(w, "delete oauth client", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (s *Server) handleAdminListOAuthClients(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.oauthClientManager(r); !ok {
		writeError(w, http.StatusForbidden, "oauth client management requires a browser session")
		return
	}
	clients, err := s.OAuth.Store.ListClients(r.Context(), nil)
	if err != nil {
		writeInternalError(w, "admin list oauth clients", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"clients": clients})
}

func (s *Server) handleAdminDeleteOAuthClient(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.oauthClientManager(r); !ok {
		writeError(w, http.StatusForbidden, "oauth client management requires a browser session")
		return
	}
	id := strings.TrimSpace(r.PathValue("id"))
	if id == "" {
		writeError(w, http.StatusBadRequest, "invalid oauth client id")
		return
	}
	if err := s.OAuth.Store.DeleteClient(r.Context(), id); errors.Is(err, oauth.ErrClientNotFound) {
		writeError(w, http.StatusNotFound, "oauth client not found")
		return
	} else if err != nil {
		writeInternalError(w, "admin delete oauth client", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}
