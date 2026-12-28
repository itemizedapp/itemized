package api

import (
	"context"
	"errors"
	"net/http"
	"strconv"

	"itemized/internal/auth"
	"itemized/internal/notify"
)

func (s *Server) resolvedTimezone(ctx context.Context) string {
	if s.NotifyStore == nil {
		return notify.LocalTimezoneName()
	}
	_, name := s.NotifyStore.ResolveLocation(ctx)
	return name
}

func (s *Server) handleGetNotificationConfig(w http.ResponseWriter, r *http.Request) {
	if s.DemoMode {
		writeJSON(w, http.StatusOK, map[string]any{
			"enabled":          false,
			"vapid_public_key": "",
			"timezone":         s.resolvedTimezone(r.Context()),
		})
		return
	}

	keys, err := s.NotifyStore.EnsureVAPIDKeys(r.Context())
	if err != nil {
		writeInternalError(w, "ensure VAPID keys", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"enabled":          true,
		"vapid_public_key": keys.PublicKey,
		"timezone":         s.resolvedTimezone(r.Context()),
	})
}

func (s *Server) handleGetNotificationPreferences(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	prefs, err := s.NotifyStore.GetPreferences(r.Context(), user.ID)
	if err != nil {
		writeInternalError(w, "get notification preferences", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"expiration_enabled":        prefs.ExpirationEnabled,
		"expiration_digest_time":    prefs.ExpirationDigestTime,
		"expiration_days":           prefs.ExpirationDays,
		"shopping_list_enabled":     prefs.ShoppingListEnabled,
		"shopping_list_digest_time": prefs.ShoppingListDigestTime,
		"shopping_list_days":        prefs.ShoppingListDays,
		"timezone":                  s.resolvedTimezone(r.Context()),
	})
}

func (s *Server) handleUpdateNotificationPreferences(w http.ResponseWriter, r *http.Request) {
	if s.DemoMode {
		writeError(w, http.StatusForbidden, "push notifications are disabled in demo mode")
		return
	}
	user := auth.UserFromContext(r.Context())
	var req struct {
		ExpirationEnabled      *bool   `json:"expiration_enabled"`
		ExpirationDigestTime   *string `json:"expiration_digest_time"`
		ExpirationDays         *[]int  `json:"expiration_days"`
		ShoppingListEnabled    *bool   `json:"shopping_list_enabled"`
		ShoppingListDigestTime *string `json:"shopping_list_digest_time"`
		ShoppingListDays       *[]int  `json:"shopping_list_days"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}

	updated, err := s.NotifyStore.UpdatePreferences(r.Context(), user.ID, notify.PreferencesUpdate{
		ExpirationEnabled:      req.ExpirationEnabled,
		ExpirationDigestTime:   req.ExpirationDigestTime,
		ExpirationDays:         req.ExpirationDays,
		ShoppingListEnabled:    req.ShoppingListEnabled,
		ShoppingListDigestTime: req.ShoppingListDigestTime,
		ShoppingListDays:       req.ShoppingListDays,
	})
	if errors.Is(err, notify.ErrInvalidDigestTime) || errors.Is(err, notify.ErrInvalidDigestDays) {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	if err != nil {
		writeInternalError(w, "update notification preferences", err)
		return
	}
	s.notifyPrefsChanged(r.Context())
	writeJSON(w, http.StatusOK, map[string]any{
		"expiration_enabled":        updated.ExpirationEnabled,
		"expiration_digest_time":    updated.ExpirationDigestTime,
		"expiration_days":           updated.ExpirationDays,
		"shopping_list_enabled":     updated.ShoppingListEnabled,
		"shopping_list_digest_time": updated.ShoppingListDigestTime,
		"shopping_list_days":        updated.ShoppingListDays,
		"timezone":                  s.resolvedTimezone(r.Context()),
	})
}

func (s *Server) handleListNotificationTargets(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	targets, err := s.NotifyStore.ListTargetSummaries(r.Context(), user.ID)
	if err != nil {
		writeInternalError(w, "list notification targets", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"targets": targets})
}

func (s *Server) handleCreateNotificationTarget(w http.ResponseWriter, r *http.Request) {
	if s.DemoMode {
		writeError(w, http.StatusForbidden, "push notifications are disabled in demo mode")
		return
	}
	user := auth.UserFromContext(r.Context())
	var req struct {
		Channel  string `json:"channel"`
		Label    string `json:"label"`
		Endpoint string `json:"endpoint"`
		P256DH   string `json:"p256dh"`
		Auth     string `json:"auth"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.Channel == "" {
		req.Channel = notify.ChannelWebPush
	}
	if req.Channel != notify.ChannelWebPush {
		writeError(w, http.StatusUnprocessableEntity, "unsupported notification channel")
		return
	}

	target, err := s.NotifyStore.UpsertWebPushTarget(r.Context(), user.ID, req.Label, notify.WebPushConfig{
		Endpoint: req.Endpoint,
		P256DH:   req.P256DH,
		Auth:     req.Auth,
	})
	if errors.Is(err, notify.ErrInvalidTarget) {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	if err != nil {
		writeInternalError(w, "create notification target", err)
		return
	}
	writeJSON(w, http.StatusCreated, target)
}

func (s *Server) handleDeleteNotificationTarget(w http.ResponseWriter, r *http.Request) {
	if s.DemoMode {
		writeError(w, http.StatusForbidden, "push notifications are disabled in demo mode")
		return
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		writeError(w, http.StatusBadRequest, "invalid target id")
		return
	}
	user := auth.UserFromContext(r.Context())
	if err := s.NotifyStore.DeleteTarget(r.Context(), user.ID, id); errors.Is(err, notify.ErrTargetNotFound) {
		writeError(w, http.StatusNotFound, "notification target not found")
		return
	} else if err != nil {
		writeInternalError(w, "delete notification target", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleTestNotification(w http.ResponseWriter, r *http.Request) {
	if s.DemoMode {
		writeError(w, http.StatusForbidden, "push notifications are disabled in demo mode")
		return
	}
	user := auth.UserFromContext(r.Context())
	targets, err := s.NotifyStore.ListTargets(r.Context(), user.ID)
	if err != nil {
		writeInternalError(w, "list notification targets", err)
		return
	}
	if len(targets) == 0 {
		writeError(w, http.StatusUnprocessableEntity, "no devices are enrolled for push notifications")
		return
	}

	res, err := s.NotifyDispatcher.SendToUser(r.Context(), user.ID, notify.Message{
		Topic: notify.TopicTest,
		Title: "Itemized: Test Notification",
		Body:  "Push notifications are working on this device.",
		URL:   "/settings",
		Tag:   "itemized-test",
	})
	if err != nil {
		writeInternalError(w, "send test notification", err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}
