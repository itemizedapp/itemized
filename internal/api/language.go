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
	Source     string // "env", "db", or "auto"
	Configured string // persisted SQLite value ("" when unset or invalid)
}

func (s *Server) resolveDefaultLanguage(ctx context.Context) defaultLanguageResolution {
	rawDB := strings.TrimSpace(s.getSetting(ctx, "default_language", "", ""))
	configured := ""
	if rawDB != "" {
		if norm, err := domain.NormalizeLanguageCode(rawDB); err == nil {
			configured = norm
		}
	}

	if !s.DisableEnvFallback {
		if rawEnv := strings.TrimSpace(os.Getenv("DEFAULT_LANGUAGE")); rawEnv != "" {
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
	log.Printf("warning: ignoring unsupported DEFAULT_LANGUAGE=%q (supported: %s)", raw, strings.Join(domain.SupportedLanguages, ", "))
}
