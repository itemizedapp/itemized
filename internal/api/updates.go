package api

import (
	"context"
	"errors"
	"net/http"
	"os"
	"strings"

	"itemized/internal/updates"
)

type updateCheckResolution struct {
	AppVersion    string
	Enabled       bool
	Source        string // "managed", "env", "db", or "default"
	LatestVersion string
	ReleaseURL    string
	CheckedAt     string
}

func (s *Server) updateCheckAppVersion() string {
	v := strings.TrimSpace(s.AppVersion)
	if v == "" {
		return "dev"
	}
	return v
}

func (s *Server) resolveUpdateCheck(ctx context.Context) updateCheckResolution {
	res := updateCheckResolution{
		AppVersion: s.updateCheckAppVersion(),
	}
	if s.DemoMode || s.UpdateChecker == nil {
		res.Enabled = false
		res.Source = "managed"
		return res
	}
	if !s.DisableEnvFallback && strings.EqualFold(strings.TrimSpace(os.Getenv("DISABLE_UPDATE_CHECK")), "true") {
		res.Enabled = false
		res.Source = "env"
	} else {
		res.Enabled, res.Source = s.UpdateChecker.Resolution(ctx)
	}
	cached := s.UpdateChecker.CachedStatus(ctx)
	res.LatestVersion = cached.LatestVersion
	res.ReleaseURL = cached.ReleaseURL
	res.CheckedAt = cached.CheckedAt
	return res
}

func (s *Server) availableUpdateForAdmin(ctx context.Context) *updates.UpdateAvailable {
	if s.DemoMode || s.UpdateChecker == nil {
		return nil
	}
	if !s.DisableEnvFallback && strings.EqualFold(strings.TrimSpace(os.Getenv("DISABLE_UPDATE_CHECK")), "true") {
		return nil
	}
	return s.UpdateChecker.AvailableUpdate(ctx)
}

func (s *Server) handleCheckUpdates(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	if s.DemoMode || s.UpdateChecker == nil {
		writeError(w, http.StatusConflict, "update checks are managed by the operator")
		return
	}
	res := s.resolveUpdateCheck(ctx)
	if res.Source == "env" {
		writeError(w, http.StatusConflict, "update checks are disabled by the DISABLE_UPDATE_CHECK environment variable")
		return
	}
	if !res.Enabled {
		writeError(w, http.StatusConflict, "update checks are disabled")
		return
	}
	if _, err := s.UpdateChecker.CheckNow(ctx); err != nil {
		if errors.Is(err, updates.ErrDisabled) {
			writeError(w, http.StatusConflict, "update checks are disabled")
			return
		}
		if errors.Is(err, updates.ErrDevVersion) {
			writeError(w, http.StatusConflict, "update checks are skipped for development builds")
			return
		}
		writeError(w, http.StatusBadGateway, "update check failed")
		return
	}
	s.handleGetSettings(w, r)
}
