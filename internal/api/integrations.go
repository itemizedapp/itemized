package api

import "net/http"

// apiVersion is the integration-facing API contract version. Capability keys,
// not the application release, are the feature-detection mechanism.
const apiVersion = "1"

type integrationsResponse struct {
	APIVersion   string          `json:"api_version"`
	AppVersion   string          `json:"app_version"`
	Capabilities map[string]bool `json:"capabilities"`
}

func (s *Server) handleIntegrations(w http.ResponseWriter, _ *http.Request) {
	appVersion := s.AppVersion
	if appVersion == "" {
		appVersion = "dev"
	}
	writeJSON(w, http.StatusOK, integrationsResponse{
		APIVersion: apiVersion,
		AppVersion: appVersion,
		Capabilities: map[string]bool{
			"items.list":             true,
			"items.custom_fields":    true,
			"items.notes":            true,
			"items.consumed_filters": true,
			"summary.read":           true,
			"summary.next_item_id":   true,
			"shopping_list.read":     true,
			"shopping_list.check":    true,
			"shopping_list.add":      true,
			"shopping_list.remove":   true,
			"shopping_list.put_away": true,
			"products.resolve":       true,
			"events.stream":          true,
		},
	})
}
