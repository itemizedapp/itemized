package api

import (
	"context"
	"log"
	"os"
	"strings"

	"itemized/internal/domain"
)

type defaultLanguageResolution struct {
	Language   string // effective normalized code ("en"|"de"|"fr"|"es"|"nl") or "" for auto/browser
	Source     string // "env", "demo", "db", or "auto"
	Configured string // persisted SQLite value ("" when unset, invalid, or in demo mode)
}

func (s *Server) resolveDefaultLanguage(ctx context.Context) defaultLanguageResolution {
	configured := ""
	if !s.DemoMode {
		rawDB := strings.TrimSpace(s.getSetting(ctx, "default_language", "", ""))
		if rawDB != "" {
			if norm, err := domain.NormalizeLanguageCode(rawDB); err == nil {
				configured = norm
			}
		}
	}

	if !s.DisableEnvFallback {
		if rawEnv := strings.TrimSpace(os.Getenv("DEFAULT_LANGUAGE")); rawEnv != "" {
			if strings.EqualFold(rawEnv, "auto") {
				return defaultLanguageResolution{
					Language:   "",
					Source:     "env",
					Configured: configured,
				}
			}
			normEnv, err := domain.NormalizeLanguageCode(rawEnv)
			if err == nil {
				return defaultLanguageResolution{
					Language:   normEnv,
					Source:     "env",
					Configured: configured,
				}
			}
			s.warnInvalidDefaultLanguage(rawEnv)
		}
	}

	if s.DemoMode {
		return defaultLanguageResolution{
			Language:   "",
			Source:     "demo",
			Configured: "",
		}
	}

	if configured != "" {
		return defaultLanguageResolution{
			Language:   configured,
			Source:     "db",
			Configured: configured,
		}
	}

	return defaultLanguageResolution{
		Language:   "",
		Source:     "auto",
		Configured: "",
	}
}

func (s *Server) warnInvalidDefaultLanguage(raw string) {
	s.langWarnMu.Lock()
	defer s.langWarnMu.Unlock()
	if s.lastInvalidDefaultLang == raw {
		return
	}
	s.lastInvalidDefaultLang = raw
	log.Printf("warning: ignoring unsupported DEFAULT_LANGUAGE=%q (supported: auto, %s)", raw, strings.Join(domain.SupportedLanguages, ", "))
}
