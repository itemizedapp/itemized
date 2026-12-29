package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"

	"itemized/internal/domain"
	"itemized/internal/llm"
	"itemized/internal/notify"
)

// notifyPrefsChanged invokes the optional embedder callback with a fresh
// notification schedule snapshot.
func (s *Server) notifyPrefsChanged(ctx context.Context) {
	if s.OnNotificationPrefsChanged == nil || s.NotifyStore == nil {
		return
	}
	snap, err := s.NotifyStore.NotificationSchedule(ctx)
	if err != nil {
		log.Printf("notifications: build schedule snapshot: %v", err)
		return
	}
	s.OnNotificationPrefsChanged(ctx, snap)
}

func (s *Server) handleGetSettings(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	oidcCfg := s.oidcConfig(ctx, r)
	llmCfg := s.llmConfig(ctx)
	llmManaged := s.LLMOverride != nil
	llmProvider := llmCfg.Provider
	llmModel := llmCfg.Model
	llmReceiptModel := llmCfg.ReceiptModel
	llmBaseURL := llmCfg.BaseURL
	if s.DemoMode || llmManaged {
		// Never expose internal LLM hostnames or URL-embedded credentials, and
		// never reveal provider/model metadata for operator-managed configs.
		llmBaseURL = ""
	}
	if llmManaged {
		llmProvider = ""
		llmModel = ""
		llmReceiptModel = ""
	}
	resolution := s.resolveBaseURL(ctx, r)
	_, resolvedTZ := s.NotifyStore.ResolveLocation(ctx)
	updateRes := s.resolveUpdateCheck(ctx)
	langRes := s.resolveDefaultLanguage(ctx)
	writeJSON(w, http.StatusOK, map[string]any{
		"timezone":                    resolvedTZ,
		"timezone_configured":         s.getSetting(ctx, "timezone", "", ""),
		"base_url":                    resolution.URL,
		"base_url_source":             resolution.Source,
		"base_url_configured":         resolution.Configured,
		"due_date_average_count":      s.dueDateAverageCount(ctx),
		"currency_code":               s.currencyCode(ctx),
		"default_language":            langRes.Language,
		"default_language_source":     langRes.Source,
		"default_language_configured": langRes.Configured,
		"default_label_print_mode":    s.defaultLabelPrintMode(ctx),
		"default_printer_id":          s.resolvedHouseholdDefaultPrinterID(ctx),
		"audit_interval_days":         s.auditIntervalDays(ctx),
		"app_version":                 updateRes.AppVersion,
		"update_check_enabled":        updateRes.Enabled,
		"update_check_source":         updateRes.Source,
		"update_latest_version":       updateRes.LatestVersion,
		"update_release_url":          updateRes.ReleaseURL,
		"update_checked_at":           updateRes.CheckedAt,
		"oidc_issuer":                 oidcCfg.Issuer,
		"oidc_client_id":              oidcCfg.ClientID,
		"oidc_has_secret":             oidcCfg.ClientSecret != "",
		"oidc_scopes":                 oidcCfg.Scopes,
		"oidc_groups_claim":           oidcCfg.GroupsClaim,
		"oidc_admin_group":            oidcCfg.AdminGroup,
		"oidc_auto_provision":         oidcCfg.AutoProvision,
		"oidc_force":                  oidcCfg.ForceActive(),
		"llm_managed":                 llmManaged,
		"llm_provider":                llmProvider,
		"llm_model":                   llmModel,
		"llm_receipt_model":           llmReceiptModel,
		"llm_base_url":                llmBaseURL,
		"llm_has_api_key":             llmCfg.APIKey != "",
	})
}

// settingsPatch captures raw JSON fields for PATCH /api/settings so presence,
// explicit null, mixed legacy representations (bool/string, int/string), and
// HTTP 422 type-validation errors are preserved without an untyped map.
type settingsPatch struct {
	BaseURL               json.RawMessage `json:"base_url"`
	Timezone              json.RawMessage `json:"timezone"`
	DueDateAverageCount   json.RawMessage `json:"due_date_average_count"`
	CurrencyCode          json.RawMessage `json:"currency_code"`
	DefaultLanguage       json.RawMessage `json:"default_language"`
	DefaultLabelPrintMode json.RawMessage `json:"default_label_print_mode"`
	DefaultPrinterID      json.RawMessage `json:"default_printer_id"`
	AuditIntervalDays     json.RawMessage `json:"audit_interval_days"`
	UpdateCheckEnabled    json.RawMessage `json:"update_check_enabled"`
	OIDCIssuer            json.RawMessage `json:"oidc_issuer"`
	OIDCClientID          json.RawMessage `json:"oidc_client_id"`
	OIDCClientSecret      json.RawMessage `json:"oidc_client_secret"`
	OIDCScopes            json.RawMessage `json:"oidc_scopes"`
	OIDCGroupsClaim       json.RawMessage `json:"oidc_groups_claim"`
	OIDCAdminGroup        json.RawMessage `json:"oidc_admin_group"`
	OIDCAutoProvision     json.RawMessage `json:"oidc_auto_provision"`
	OIDCForce             json.RawMessage `json:"oidc_force"`
	LLMProvider           json.RawMessage `json:"llm_provider"`
	LLMModel              json.RawMessage `json:"llm_model"`
	LLMReceiptModel       json.RawMessage `json:"llm_receipt_model"`
	LLMAPIKey             json.RawMessage `json:"llm_api_key"`
	LLMBaseURL            json.RawMessage `json:"llm_base_url"`
}

func (p settingsPatch) hasAnyOIDC() bool {
	return rawPresent(p.OIDCIssuer) || rawPresent(p.OIDCClientID) || rawPresent(p.OIDCClientSecret) ||
		rawPresent(p.OIDCScopes) || rawPresent(p.OIDCGroupsClaim) || rawPresent(p.OIDCAdminGroup) ||
		rawPresent(p.OIDCAutoProvision) || rawPresent(p.OIDCForce)
}

func (p settingsPatch) hasAnyLLM() bool {
	return rawPresent(p.LLMProvider) || rawPresent(p.LLMModel) || rawPresent(p.LLMReceiptModel) ||
		rawPresent(p.LLMAPIKey) || rawPresent(p.LLMBaseURL)
}

func rawPresent(raw json.RawMessage) bool {
	return len(bytes.TrimSpace(raw)) > 0
}

func rawIsNull(raw json.RawMessage) bool {
	return bytes.Equal(bytes.TrimSpace(raw), []byte("null"))
}

func parsePatchStrictString(raw json.RawMessage, field string) (string, bool, error) {
	if !rawPresent(raw) {
		return "", false, nil
	}
	var s string
	if rawIsNull(raw) || json.Unmarshal(raw, &s) != nil {
		return "", false, fmt.Errorf("invalid %s", field)
	}
	return s, true, nil
}

func parsePatchNullableString(raw json.RawMessage, field string) (string, bool, error) {
	if !rawPresent(raw) || rawIsNull(raw) {
		return "", false, nil
	}
	var s string
	if json.Unmarshal(raw, &s) != nil {
		return "", false, fmt.Errorf("invalid %s", field)
	}
	return s, true, nil
}

func parsePatchStrictBool(raw json.RawMessage, field string) (bool, bool, error) {
	if !rawPresent(raw) {
		return false, false, nil
	}
	var b bool
	if rawIsNull(raw) || json.Unmarshal(raw, &b) != nil {
		return false, false, fmt.Errorf("invalid %s", field)
	}
	return b, true, nil
}

func parsePatchNullablePosInt64(raw json.RawMessage, field string) (val *int64, present bool, err error) {
	if !rawPresent(raw) {
		return nil, false, nil
	}
	if rawIsNull(raw) {
		return nil, true, nil
	}
	var n int64
	if json.Unmarshal(raw, &n) != nil || n <= 0 {
		return nil, false, fmt.Errorf("invalid %s", field)
	}
	return &n, true, nil
}

func parsePatchBoundedInt(raw json.RawMessage, field string, minVal, maxVal int) (int, bool, error) {
	if !rawPresent(raw) {
		return 0, false, nil
	}
	var n int
	if rawIsNull(raw) || json.Unmarshal(raw, &n) != nil {
		return 0, false, fmt.Errorf("invalid %s", field)
	}
	if n < minVal || n > maxVal {
		return 0, false, fmt.Errorf("%s must be an integer between %d and %d", field, minVal, maxVal)
	}
	return n, true, nil
}

func parsePatchFlexibleBoolString(raw json.RawMessage, field string) (string, bool, error) {
	if !rawPresent(raw) || rawIsNull(raw) {
		return "", false, nil
	}
	var b bool
	if json.Unmarshal(raw, &b) == nil {
		if b {
			return "true", true, nil
		}
		return "false", true, nil
	}
	var s string
	if json.Unmarshal(raw, &s) == nil {
		return s, true, nil
	}
	return "", false, fmt.Errorf("invalid %s", field)
}

func parsePatchFlexibleIntString(raw json.RawMessage, field string) (string, bool, error) {
	if !rawPresent(raw) || rawIsNull(raw) {
		return "", false, nil
	}
	var num json.Number
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	if err := dec.Decode(&num); err == nil {
		return num.String(), true, nil
	}
	var s string
	if json.Unmarshal(raw, &s) == nil {
		return s, true, nil
	}
	return "", false, fmt.Errorf("invalid %s", field)
}

type settingsUpdatePlan struct {
	set        map[string]string
	deleteKeys []string
	tzChanged  bool
}

func newSettingsUpdatePlan() *settingsUpdatePlan {
	return &settingsUpdatePlan{set: make(map[string]string)}
}

func (p *settingsUpdatePlan) setOrDelete(key, normalized string) {
	if normalized == "" {
		p.deleteKeys = append(p.deleteKeys, key)
	} else {
		p.set[key] = normalized
	}
}

func (s *Server) checkSettingsAccessGuards(req settingsPatch) (int, string) {
	if s.isHomeAssistantMode() && req.hasAnyOIDC() {
		return http.StatusForbidden, "OIDC is disabled in Home Assistant mode"
	}
	if s.LLMOverride != nil && req.hasAnyLLM() {
		return http.StatusForbidden, "LLM configuration is managed by the operator"
	}
	return 0, ""
}

func (s *Server) buildSettingsUpdatePlan(ctx context.Context, r *http.Request, req settingsPatch) (*settingsUpdatePlan, int, string) {
	plan := newSettingsUpdatePlan()

	if urlStr, ok, err := parsePatchStrictString(req.BaseURL, "base_url"); err != nil {
		return nil, http.StatusUnprocessableEntity, err.Error()
	} else if ok {
		normalized := normalizeBaseURL(urlStr)
		if strings.Contains(normalized, "/api/hassio_ingress/") {
			return nil, http.StatusUnprocessableEntity, "base_url must not contain an /api/hassio_ingress/ path"
		}
		if managed := normalizeBaseURL(s.BaseURLOverride); managed != "" {
			if normalized != managed {
				return nil, http.StatusConflict, "base_url is managed by the operator"
			}
		} else if env := normalizeBaseURL(os.Getenv("BASE_URL")); env != "" && !s.DisableEnvFallback {
			if normalized != env {
				return nil, http.StatusConflict, "base_url is managed by the BASE_URL environment variable"
			}
		} else {
			plan.setOrDelete("base_url", normalized)
		}
	}

	if enabledVal, ok, err := parsePatchStrictBool(req.UpdateCheckEnabled, "update_check_enabled"); err != nil {
		return nil, http.StatusUnprocessableEntity, err.Error()
	} else if ok {
		updateRes := s.resolveUpdateCheck(ctx)
		if updateRes.Source == "managed" {
			if enabledVal != updateRes.Enabled {
				return nil, http.StatusConflict, "update check setting is managed by the operator"
			}
		} else if updateRes.Source == "env" {
			if enabledVal != updateRes.Enabled {
				return nil, http.StatusConflict, "update check setting is managed by the DISABLE_UPDATE_CHECK environment variable"
			}
		} else if !s.DemoMode && s.UpdateChecker != nil {
			plan.set["update_check_enabled"] = strconv.FormatBool(enabledVal)
		}
	}

	if langStr, ok, err := parsePatchStrictString(req.DefaultLanguage, "default_language"); err != nil {
		return nil, http.StatusUnprocessableEntity, err.Error()
	} else if ok {
		normLang := ""
		if strings.TrimSpace(langStr) != "" {
			normLang, err = domain.NormalizeLanguageCode(langStr)
			if err != nil {
				return nil, http.StatusUnprocessableEntity, fmt.Sprintf("default_language must be empty or one of %s", strings.Join(domain.SupportedLanguages, ", "))
			}
		}
		langRes := s.resolveDefaultLanguage(ctx)
		if langRes.Source == "env" {
			if normLang != langRes.Language {
				return nil, http.StatusConflict, "default_language is managed by the DEFAULT_LANGUAGE environment variable"
			}
		} else if s.DemoMode {
			if normLang != langRes.Language {
				return nil, http.StatusForbidden, "default_language cannot be changed in demo mode"
			}
		} else {
			plan.set["default_language"] = normLang
		}
	}

	if avgStr, ok, err := parsePatchFlexibleIntString(req.DueDateAverageCount, "due_date_average_count"); err != nil {
		return nil, http.StatusUnprocessableEntity, err.Error()
	} else if ok {
		plan.set["due_date_average_count"] = avgStr
	}

	if curStr, ok, err := parsePatchStrictString(req.CurrencyCode, "currency_code"); err != nil {
		return nil, http.StatusUnprocessableEntity, err.Error()
	} else if ok {
		normCur, err := domain.NormalizeCurrencyCode(curStr)
		if err != nil {
			return nil, http.StatusUnprocessableEntity, err.Error()
		}
		plan.set["currency_code"] = normCur
	}

	if modeStr, ok, err := parsePatchStrictString(req.DefaultLabelPrintMode, "default_label_print_mode"); err != nil {
		return nil, http.StatusUnprocessableEntity, err.Error()
	} else if ok {
		modeStr = strings.TrimSpace(modeStr)
		if !isValidLabelPrintMode(modeStr) {
			return nil, http.StatusUnprocessableEntity, "default_label_print_mode must be one of per_item, single, or none"
		}
		plan.set["default_label_print_mode"] = modeStr
	}

	if printerID, ok, err := parsePatchNullablePosInt64(req.DefaultPrinterID, "default_printer_id"); err != nil {
		return nil, http.StatusUnprocessableEntity, err.Error()
	} else if ok {
		if printerID == nil {
			plan.deleteKeys = append(plan.deleteKeys, "default_printer_id")
		} else {
			if status, msg := s.validateDefaultPrinterSelection(ctx, *printerID); status != 0 {
				return nil, status, msg
			}
			plan.set["default_printer_id"] = strconv.FormatInt(*printerID, 10)
		}
	}

	if days, ok, err := parsePatchBoundedInt(req.AuditIntervalDays, "audit_interval_days", 0, maxAuditIntervalDays); err != nil {
		return nil, http.StatusUnprocessableEntity, err.Error()
	} else if ok {
		plan.set["audit_interval_days"] = strconv.Itoa(days)
	}

	if tzStr, ok, err := parsePatchStrictString(req.Timezone, "timezone"); err != nil {
		return nil, http.StatusUnprocessableEntity, err.Error()
	} else if ok {
		tzStr = strings.TrimSpace(tzStr)
		if err := notify.ValidateTimezone(tzStr); err != nil {
			return nil, http.StatusUnprocessableEntity, err.Error()
		}
		if tzStr != s.getSetting(ctx, "timezone", "", "") {
			plan.tzChanged = true
		}
		plan.setOrDelete("timezone", tzStr)
	}

	if !s.DemoMode {
		if status, msg := s.planOIDCSettings(ctx, r, req, plan); status != 0 {
			return nil, status, msg
		}
		if status, msg := planLLMSettings(req, plan); status != 0 {
			return nil, status, msg
		}
	}

	return plan, 0, ""
}

func (s *Server) planOIDCSettings(ctx context.Context, r *http.Request, req settingsPatch, plan *settingsUpdatePlan) (int, string) {
	oidcCfg := s.oidcConfig(ctx, r)
	nextIssuer := oidcCfg.Issuer
	nextClientID := oidcCfg.ClientID
	nextForce := oidcCfg.Force
	explicitForce := false

	if v, ok, err := parsePatchNullableString(req.OIDCIssuer, "oidc_issuer"); err != nil {
		return http.StatusUnprocessableEntity, err.Error()
	} else if ok {
		nextIssuer = strings.TrimSpace(v)
		plan.set["oidc_issuer"] = v
	}
	if v, ok, err := parsePatchNullableString(req.OIDCClientID, "oidc_client_id"); err != nil {
		return http.StatusUnprocessableEntity, err.Error()
	} else if ok {
		nextClientID = strings.TrimSpace(v)
		plan.set["oidc_client_id"] = v
	}
	if v, ok, err := parsePatchNullableString(req.OIDCClientSecret, "oidc_client_secret"); err != nil {
		return http.StatusUnprocessableEntity, err.Error()
	} else if ok {
		plan.set["oidc_client_secret"] = v
	}
	if v, ok, err := parsePatchNullableString(req.OIDCScopes, "oidc_scopes"); err != nil {
		return http.StatusUnprocessableEntity, err.Error()
	} else if ok {
		plan.setOrDelete("oidc_scopes", strings.Join(strings.Fields(v), " "))
	}
	if v, ok, err := parsePatchNullableString(req.OIDCGroupsClaim, "oidc_groups_claim"); err != nil {
		return http.StatusUnprocessableEntity, err.Error()
	} else if ok {
		plan.setOrDelete("oidc_groups_claim", strings.TrimSpace(v))
	}
	if v, ok, err := parsePatchNullableString(req.OIDCAdminGroup, "oidc_admin_group"); err != nil {
		return http.StatusUnprocessableEntity, err.Error()
	} else if ok {
		plan.setOrDelete("oidc_admin_group", strings.TrimSpace(v))
	}
	if v, ok, err := parsePatchFlexibleBoolString(req.OIDCAutoProvision, "oidc_auto_provision"); err != nil {
		return http.StatusUnprocessableEntity, err.Error()
	} else if ok {
		plan.set["oidc_auto_provision"] = v
	}
	if v, ok, err := parsePatchFlexibleBoolString(req.OIDCForce, "oidc_force"); err != nil {
		return http.StatusUnprocessableEntity, err.Error()
	} else if ok {
		nextForce = strings.EqualFold(strings.TrimSpace(v), "true")
		explicitForce = true
	}

	nextEnabled := nextIssuer != "" && nextClientID != ""
	if nextForce && !nextEnabled {
		if explicitForce {
			return http.StatusUnprocessableEntity, "configure OIDC issuer and client ID before forcing OIDC"
		}
		plan.set["oidc_force"] = "false"
	} else if explicitForce {
		plan.set["oidc_force"] = strconv.FormatBool(nextForce)
	}
	return 0, ""
}

func planLLMSettings(req settingsPatch, plan *settingsUpdatePlan) (int, string) {
	fields := []struct {
		key string
		raw json.RawMessage
	}{
		{"llm_provider", req.LLMProvider},
		{"llm_model", req.LLMModel},
		{"llm_receipt_model", req.LLMReceiptModel},
		{"llm_api_key", req.LLMAPIKey},
		{"llm_base_url", req.LLMBaseURL},
	}
	for _, f := range fields {
		v, ok, err := parsePatchNullableString(f.raw, f.key)
		if err != nil {
			return http.StatusUnprocessableEntity, err.Error()
		}
		if ok {
			plan.set[f.key] = v
		}
	}
	return 0, ""
}

func (s *Server) applySettingsUpdatePlan(ctx context.Context, plan *settingsUpdatePlan) error {
	for _, k := range plan.deleteKeys {
		if err := s.deleteSetting(ctx, k); err != nil {
			return err
		}
	}
	for k, v := range plan.set {
		if err := s.setSetting(ctx, k, v); err != nil {
			return err
		}
	}
	if plan.tzChanged {
		s.notifyPrefsChanged(ctx)
	}
	return nil
}

func (s *Server) handleUpdateSettings(w http.ResponseWriter, r *http.Request) {
	var req settingsPatch
	if !decodeJSON(w, r, &req) {
		return
	}
	if status, msg := s.checkSettingsAccessGuards(req); status != 0 {
		writeError(w, status, msg)
		return
	}
	plan, status, msg := s.buildSettingsUpdatePlan(r.Context(), r, req)
	if status != 0 {
		if status == http.StatusInternalServerError {
			writeInternalError(w, "validate settings", errors.New(msg))
		} else {
			writeError(w, status, msg)
		}
		return
	}
	if err := s.applySettingsUpdatePlan(r.Context(), plan); err != nil {
		writeInternalError(w, "update setting", err)
		return
	}
	s.handleGetSettings(w, r)
}

type llmFeatureProbeResult struct {
	Tested bool   `json:"tested"`
	OK     bool   `json:"ok"`
	Error  string `json:"error,omitempty"`
}

func (s *Server) handleTestLLMSettings(w http.ResponseWriter, r *http.Request) {
	if s.DemoMode {
		writeError(w, http.StatusForbidden, "disabled in demo mode")
		return
	}
	if s.LLMOverride != nil {
		writeError(w, http.StatusForbidden, "LLM configuration is managed by the operator")
		return
	}

	var req struct {
		Provider     string `json:"llm_provider"`
		Model        string `json:"llm_model"`
		ReceiptModel string `json:"llm_receipt_model"`
		BaseURL      string `json:"llm_base_url"`
		APIKey       string `json:"llm_api_key"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}

	provider := strings.ToLower(strings.TrimSpace(req.Provider))
	model := strings.TrimSpace(req.Model)
	receiptModel := strings.TrimSpace(req.ReceiptModel)
	baseURL := strings.TrimRight(strings.TrimSpace(req.BaseURL), "/")

	switch provider {
	case "anthropic", "openai", "gemini", "openai-compatible":
	default:
		writeError(w, http.StatusUnprocessableEntity, "unsupported llm_provider")
		return
	}
	if model == "" && receiptModel == "" {
		writeError(w, http.StatusUnprocessableEntity, "provide at least one model to test")
		return
	}

	apiKey := strings.TrimSpace(req.APIKey)
	if apiKey == "" {
		saved := s.llmConfig(r.Context())
		if strings.EqualFold(provider, strings.TrimSpace(saved.Provider)) &&
			baseURL == strings.TrimRight(strings.TrimSpace(saved.BaseURL), "/") {
			apiKey = saved.APIKey
		}
	}

	cfg := llm.Config{
		Provider:     provider,
		Model:        model,
		ReceiptModel: receiptModel,
		BaseURL:      baseURL,
		APIKey:       apiKey,
	}

	overallOK := true
	var classificationRes llmFeatureProbeResult
	if cfg.Enabled() {
		classificationRes.Tested = true
		if err := s.LLM.TestClassification(r.Context(), cfg); err != nil {
			log.Printf("llm test classification failed (provider=%s model=%s): %v", cfg.Provider, cfg.Model, err)
			classificationRes.Error = llm.SanitizeProbeError(err)
			overallOK = false
		} else {
			classificationRes.OK = true
		}
	}

	var receiptRes llmFeatureProbeResult
	if cfg.ReceiptEnabled() {
		receiptRes.Tested = true
		if err := s.LLM.TestReceiptVision(r.Context(), cfg); err != nil {
			log.Printf("llm test receipt vision failed (provider=%s model=%s): %v", cfg.Provider, cfg.ReceiptModel, err)
			receiptRes.Error = llm.SanitizeProbeError(err)
			overallOK = false
		} else {
			receiptRes.OK = true
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"ok":             overallOK,
		"classification": classificationRes,
		"receipt":        receiptRes,
	})
}
