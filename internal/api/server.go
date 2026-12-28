package api

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io/fs"
	"log"
	"net/http"
	"net/netip"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"itemized/internal/auth"
	"itemized/internal/basepath"
	"itemized/internal/db"
	"itemized/internal/demo"
	"itemized/internal/domain"
	"itemized/internal/llm"
	"itemized/internal/media"
	"itemized/internal/notify"
	"itemized/internal/oauth"
	"itemized/internal/printer"
	"itemized/internal/upc"
	"itemized/internal/updates"
)

const (
	maxJSONBodyBytes  = 1 << 20 // 1 MiB
	maxBatchQuantity  = 500
	demoUPCRateLimit  = 5
	demoUPCRateWindow = time.Minute
	demoLLMRateLimit  = 5
	demoLLMRateWindow = time.Minute

	defaultAuditIntervalDays = 90
	maxAuditIntervalDays     = 3650
)

type Server struct {
	DB                     *sql.DB
	Auth                   *auth.Service
	OIDC                   *auth.OIDCManager
	Printer                *printer.Service
	MediaStore             media.BlobStore
	MediaMaxFileSize       int64
	UPC                    *upc.Client
	LLM                    *llm.Classifier
	LLMOverride            *llm.Config
	NotifyStore            *notify.Store
	NotifyDispatcher       *notify.Dispatcher
	ShoppingBroker         *ShoppingBroker
	EventBroker            *EventBroker
	Pairing                *pairingStore
	StaticFS               fs.FS
	LoginLimiter           *loginRateLimiter
	PairingStartLimiter    *loginRateLimiter
	PairingPollLimiter     *loginRateLimiter
	DemoUPCLimiter         *loginRateLimiter
	DemoLLMLimiter         *loginRateLimiter
	DemoMode               bool
	DemoManager            *demo.Manager
	TrustProxy             bool
	BaseURLOverride        string
	DisableEnvFallback     bool
	DisableNetworkPrinters bool
	BasePath               string
	TrustIngressHeader     bool
	AuthMode               string
	HATrustedProxies       []netip.Prefix
	HAAppSlug              string
	AppVersion             string
	UpdateChecker          *updates.Checker
	OAuth                  *oauth.Service
	MCPOAuthEnabled        bool
	OAuthTokenLimiter      *loginRateLimiter
	oauthWarningMu         sync.Mutex
	lastOAuthWarning       string
	// MCPHandler is the MCP server handler, set externally to avoid a
	// circular import between api and mcp packages.
	MCPHandler http.Handler

	// authedAPI is the protected API route table, set by Handler and built
	// lazily by ServeAuthed for in-process MCP tool calls.
	authedAPI http.Handler
	authedMu  sync.Mutex

	// OnNotificationPrefsChanged is an optional embedder hook invoked after
	// notification preferences or the household timezone change.
	OnNotificationPrefsChanged func(context.Context, notify.NotificationScheduleSnapshot)

	// afterConsumeAllCommitHook is an optional test hook invoked immediately after
	// handleConsumeAllProductItems commits its transaction.
	afterConsumeAllCommitHook func()

	langWarnMu             sync.Mutex
	lastInvalidDefaultLang string
}

func NewServer(conn *sql.DB, staticFS fs.FS) *Server {
	notifyStore := notify.NewStore(conn)
	webPushCh := notify.NewWebPushChannel(notifyStore)
	defaultProxies, _ := ParseTrustedProxies("")
	return &Server{
		DB:                  conn,
		Auth:                auth.NewService(conn),
		OIDC:                auth.NewOIDCManager(),
		Printer:             printer.NewService(),
		MediaMaxFileSize:    media.DefaultMaxFileSize,
		UPC:                 upc.NewClient(),
		LLM:                 llm.NewClassifier(),
		NotifyStore:         notifyStore,
		NotifyDispatcher:    notify.NewDispatcher(notifyStore, webPushCh),
		ShoppingBroker:      newShoppingBroker(),
		EventBroker:         newEventBroker(),
		Pairing:             newPairingStore(),
		StaticFS:            staticFS,
		LoginLimiter:        newLoginRateLimiter(defaultLoginRateLimit, defaultLoginRateWindow),
		PairingStartLimiter: newLoginRateLimiter(defaultPairingStartRateLim, defaultPairingRateLimWindow),
		PairingPollLimiter:  newLoginRateLimiter(defaultPairingPollRateLim, defaultPairingRateLimWindow),
		OAuth:               oauth.NewService(conn),
		OAuthTokenLimiter:   newLoginRateLimiter(30, time.Minute),
		TrustProxy:          strings.EqualFold(strings.TrimSpace(os.Getenv("TRUST_PROXY")), "true"),
		BasePath:            "/",
		AuthMode:            AuthModeLocal,
		HATrustedProxies:    defaultProxies,
		AppVersion:          "dev",
	}
}

// EnableDemoMode configures the server to run in public demo mode with the given reset manager.
func (s *Server) EnableDemoMode(mgr *demo.Manager) {
	s.DemoMode = true
	s.DemoManager = mgr
	s.DemoUPCLimiter = newLoginRateLimiter(demoUPCRateLimit, demoUPCRateWindow)
	s.DemoLLMLimiter = newLoginRateLimiter(demoLLMRateLimit, demoLLMRateWindow)
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()

	// Healthcheck
	mux.HandleFunc("GET /up", s.handleHealth)

	// Public auth routes
	mux.HandleFunc("GET /api/auth/status", s.handleAuthStatus)
	mux.HandleFunc("POST /api/auth/setup", s.handleAuthSetup)
	mux.HandleFunc("POST /api/auth/login", s.handleAuthLogin)
	mux.HandleFunc("POST /api/auth/logout", s.handleAuthLogout)
	mux.HandleFunc("GET /api/auth/oidc/login", s.handleOIDCLogin)
	mux.HandleFunc("GET /api/auth/oidc/callback", s.handleOIDCCallback)
	mux.HandleFunc("POST /api/auth/pairing", s.handleStartPairing)
	mux.HandleFunc("POST /api/auth/pairing/poll", s.handlePollPairing)

	mux.HandleFunc("GET /.well-known/", s.handleOAuthWellKnown)
	mux.HandleFunc("GET /oauth/authorize", s.handleOAuthAuthorize)
	mux.HandleFunc("POST /oauth/token", s.handleOAuthToken)
	mux.HandleFunc("POST /oauth/revoke", s.handleOAuthRevoke)
	mux.HandleFunc("GET /oauth/consent", s.handleOAuthConsentPage)
	mux.HandleFunc("POST /oauth/approve", s.handleOAuthApprove)
	mux.HandleFunc("POST /oauth/deny", s.handleOAuthDeny)
	mux.HandleFunc("POST /oauth/consent", s.handleOAuthConsentDecision)

	// Protected API routes
	authed := s.authedRoutes()
	s.authedAPI = authed
	mux.Handle("/api/", s.requireAuthMiddleware(authed))

	// MCP server endpoint (streamable HTTP), behind the same auth middleware.
	if s.MCPHandler != nil {
		mux.Handle("/mcp", s.requireAuthMiddleware(s.MCPHandler))
	}

	// SPA static file fallback
	if s.StaticFS != nil {
		mux.Handle("/", s.spaHandler())
	}

	var allowIngressPeer func(*http.Request) bool
	if s.isHomeAssistantMode() {
		allowIngressPeer = s.peerTrustedByHA
	}

	if s.DemoMode && s.DemoManager != nil {
		return basepath.MiddlewareWithTrust(s.demoResetMiddleware(mux), s.BasePath, s.TrustIngressHeader, allowIngressPeer)
	}

	return basepath.MiddlewareWithTrust(mux, s.BasePath, s.TrustIngressHeader, allowIngressPeer)
}

// authedRoutes builds the protected API route table. It is a method rather
// than inline in Handler so the MCP bridge can serve the same table
// in-process via ServeAuthed, without the authentication middleware.
func (s *Server) authedRoutes() http.Handler {
	authed := http.NewServeMux()
	authed.HandleFunc("GET /api/auth/me", s.handleAuthMe)
	authed.HandleFunc("PATCH /api/auth/account", s.handleUpdateAccount)
	authed.HandleFunc("POST /api/auth/oidc/link", s.handleOIDCLink)
	authed.HandleFunc("GET /api/oauth/consent", s.handleOAuthConsentDetails)
	authed.HandleFunc("GET /api/auth/tokens", s.handleListAPITokens)
	authed.HandleFunc("POST /api/auth/tokens", s.handleCreateAPIToken)
	authed.HandleFunc("DELETE /api/auth/tokens/{id}", s.handleDeleteAPIToken)
	authed.HandleFunc("GET /api/auth/pairing/{code}", s.handleGetPairing)
	authed.HandleFunc("POST /api/auth/pairing/{code}/approve", s.handleApprovePairing)
	authed.HandleFunc("POST /api/auth/pairing/{code}/deny", s.handleDenyPairing)
	authed.HandleFunc("GET /api/summary", s.handleSummary)
	authed.HandleFunc("GET /api/resolve", s.handleResolveProductName)
	authed.HandleFunc("GET /api/integrations", s.handleIntegrations)
	authed.HandleFunc("GET /api/events", s.handleEvents)

	// Shopping list (pending-aware check-off resource)
	authed.HandleFunc("GET /api/shopping-list", s.handleListShoppingList)
	authed.HandleFunc("POST /api/shopping-list", s.handleAddShoppingListProduct)
	authed.HandleFunc("PUT /api/shopping-list/{id}", s.handleCheckShoppingListProduct)
	authed.HandleFunc("DELETE /api/shopping-list/{id}", s.handleRemoveShoppingListProduct)
	authed.HandleFunc("POST /api/shopping-list/{id}/put-away", s.handlePutAwayShoppingListProduct)

	// Notifications (per-user)
	authed.HandleFunc("GET /api/notifications/config", s.handleGetNotificationConfig)
	authed.HandleFunc("GET /api/notifications/preferences", s.handleGetNotificationPreferences)
	authed.HandleFunc("PATCH /api/notifications/preferences", s.handleUpdateNotificationPreferences)
	authed.HandleFunc("GET /api/notifications/targets", s.handleListNotificationTargets)
	authed.HandleFunc("POST /api/notifications/targets", s.handleCreateNotificationTarget)
	authed.HandleFunc("DELETE /api/notifications/targets/{id}", s.handleDeleteNotificationTarget)
	authed.HandleFunc("POST /api/notifications/test", s.handleTestNotification)

	// Admin user management
	adminOnly := func(h http.HandlerFunc) http.Handler {
		return auth.RequireAdmin(h)
	}
	authed.Handle("GET /api/users", adminOnly(s.handleListUsers))
	authed.Handle("POST /api/users", adminOnly(s.handleCreateUser))
	authed.Handle("PATCH /api/users/{id}", adminOnly(s.handleUpdateUser))
	authed.Handle("POST /api/users/{id}/reset-password", adminOnly(s.handleResetUserPassword))
	authed.Handle("DELETE /api/users/{id}", adminOnly(s.handleDeleteUser))

	// Settings (Admin-only)
	authed.Handle("GET /api/settings", adminOnly(s.handleGetSettings))
	authed.Handle("PATCH /api/settings", adminOnly(s.handleUpdateSettings))
	authed.Handle("POST /api/settings/update-check", adminOnly(s.handleCheckUpdates))
	authed.Handle("POST /api/settings/llm/test", adminOnly(s.handleTestLLMSettings))

	// OAuth client management (browser sessions only; enforced by the handlers).
	authed.HandleFunc("GET /api/oauth/clients", s.handleListOAuthClients)
	authed.HandleFunc("POST /api/oauth/clients", s.handleCreateOAuthClient)
	authed.HandleFunc("DELETE /api/oauth/clients/{id}", s.handleDeleteOAuthClient)
	authed.Handle("GET /api/admin/oauth/clients", adminOnly(s.handleAdminListOAuthClients))
	authed.Handle("DELETE /api/admin/oauth/clients/{id}", adminOnly(s.handleAdminDeleteOAuthClient))

	// Onboarding
	authed.HandleFunc("POST /api/onboarding/starter-taxonomy", s.handleStarterTaxonomy)

	// Categories
	authed.HandleFunc("GET /api/categories", s.handleListCategories)
	authed.HandleFunc("POST /api/categories", s.handleCreateCategory)
	authed.HandleFunc("GET /api/categories/{id}", s.handleGetCategory)
	authed.HandleFunc("PATCH /api/categories/{id}", s.handleUpdateCategory)
	authed.HandleFunc("DELETE /api/categories/{id}", s.handleDeleteCategory)
	interactiveOnly := func(h http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if auth.IsAPITokenAuth(r.Context()) {
				writeError(w, http.StatusForbidden, "personal api tokens cannot modify custom field definitions")
				return
			}
			h(w, r)
		}
	}
	authed.HandleFunc("GET /api/categories/{id}/fields", s.handleListCategoryFields)
	authed.HandleFunc("POST /api/categories/{id}/fields", interactiveOnly(s.handleCreateCategoryField))
	authed.HandleFunc("PUT /api/categories/{id}/fields/reorder", interactiveOnly(s.handleReorderCategoryFields))
	authed.HandleFunc("PATCH /api/categories/{id}/fields/{fieldId}", interactiveOnly(s.handleUpdateCategoryField))
	authed.HandleFunc("DELETE /api/categories/{id}/fields/{fieldId}", interactiveOnly(s.handleDeleteCategoryField))

	// Locations
	authed.HandleFunc("GET /api/locations", s.handleListLocations)
	authed.HandleFunc("POST /api/locations", s.handleCreateLocation)
	authed.HandleFunc("GET /api/locations/{id}", s.handleGetLocation)
	authed.HandleFunc("PATCH /api/locations/{id}", s.handleUpdateLocation)
	authed.HandleFunc("DELETE /api/locations/{id}", s.handleDeleteLocation)
	authed.HandleFunc("POST /api/locations/{id}/print-label", s.handlePrintLocationLabel)

	// Custom field images
	authed.HandleFunc("POST /api/custom-field-images", s.handleUploadCustomFieldImage)
	authed.HandleFunc("GET /api/custom-field-images/{id}", s.handleGetCustomFieldImage)

	// Products, Variants, Barcodes
	authed.HandleFunc("GET /api/products", s.handleListProducts)
	authed.HandleFunc("POST /api/products", s.handleCreateProduct)
	authed.HandleFunc("POST /api/products/merge", s.handleMergeProducts)
	authed.HandleFunc("POST /api/products/reclassify/suggest", s.handleReclassifySuggest)
	authed.HandleFunc("POST /api/products/reclassify/apply", s.handleReclassifyApply)
	authed.HandleFunc("POST /api/products/bulk", s.handleBulkProducts)
	authed.HandleFunc("GET /api/products/{id}", s.handleGetProduct)
	authed.HandleFunc("GET /api/products/{id}/price-history", s.handleGetProductPriceHistory)
	authed.HandleFunc("PATCH /api/products/{id}", s.handleUpdateProduct)
	authed.HandleFunc("DELETE /api/products/{id}", s.handleDeleteProduct)
	authed.HandleFunc("POST /api/products/{id}/toggle-shopping-list", s.handleToggleShoppingList)
	authed.HandleFunc("POST /api/products/{id}/consume-next", s.handleConsumeNextProductItem)
	authed.HandleFunc("POST /api/products/{id}/open-next", s.handleOpenNextProductItem)
	authed.HandleFunc("POST /api/products/{id}/consume-all", s.handleConsumeAllProductItems)
	authed.HandleFunc("POST /api/products/{id}/print-label", s.handlePrintProductLabel)
	authed.HandleFunc("POST /api/products/{id}/variants", s.handleCreateVariant)
	authed.HandleFunc("PATCH /api/variants/{id}", s.handleUpdateVariant)
	authed.HandleFunc("DELETE /api/variants/{id}", s.handleDeleteVariant)
	authed.HandleFunc("POST /api/variants/{id}/barcodes", s.handleCreateBarcode)
	authed.HandleFunc("DELETE /api/barcodes/{id}", s.handleDeleteBarcode)

	// Items
	authed.HandleFunc("GET /api/items", s.handleListItems)
	authed.HandleFunc("POST /api/items", s.handleCreateItems)
	authed.HandleFunc("PATCH /api/items/{id}", s.handleUpdateItem)
	authed.HandleFunc("DELETE /api/items/{id}", s.handleDeleteItem)
	authed.HandleFunc("POST /api/items/{id}/consume", s.handleConsumeItem)
	authed.HandleFunc("POST /api/items/{id}/open", s.handleOpenItem)
	authed.HandleFunc("POST /api/items/{id}/transfer", s.handleTransferItem)
	authed.HandleFunc("POST /api/items/{id}/print-label", s.handlePrintItemLabel)
	authed.HandleFunc("POST /api/items/bulk", s.handleBulkItems)

	// Unified scan & workflows
	authed.HandleFunc("POST /api/scan/resolve", s.handleScanResolve)
	authed.HandleFunc("GET /api/workflows/purchase/shortcuts", s.handlePurchaseShortcuts)
	authed.HandleFunc("POST /api/workflows/purchase", s.handlePurchaseWorkflow)
	authed.HandleFunc("POST /api/workflows/inventory/summary", s.handleInventorySummary)
	authed.HandleFunc("POST /api/workflows/inventory/apply", s.handleInventoryApply)

	// Store Layouts & Unified Shopping
	authed.HandleFunc("GET /api/store-layouts", s.handleListStoreLayouts)
	authed.HandleFunc("POST /api/store-layouts", s.handleCreateStoreLayout)
	authed.HandleFunc("GET /api/store-layouts/{id}", s.handleGetStoreLayout)
	authed.HandleFunc("PATCH /api/store-layouts/{id}", s.handleUpdateStoreLayout)
	authed.HandleFunc("DELETE /api/store-layouts/{id}", s.handleDeleteStoreLayout)
	authed.HandleFunc("GET /api/shopping", s.handleGetShopping)
	authed.HandleFunc("GET /api/shopping/events", s.handleShoppingEvents)
	authed.HandleFunc("POST /api/shopping/dismiss", s.handleDismissShoppingProduct)
	authed.HandleFunc("PATCH /api/shopping/list/{productId}", s.handleUpdateShoppingListNeededQuantity)
	authed.HandleFunc("DELETE /api/shopping/dismiss/{productId}", s.handleUndismissShoppingProduct)
	authed.HandleFunc("POST /api/shopping/cart", s.handleAddShoppingCartItem)
	authed.HandleFunc("PATCH /api/shopping/cart/{cartItemId}", s.handleUpdateShoppingCartItem)
	authed.HandleFunc("DELETE /api/shopping/cart/{cartItemId}", s.handleDeleteShoppingCartItem)
	authed.HandleFunc("DELETE /api/shopping/cart", s.handleClearShoppingCart)
	authed.HandleFunc("POST /api/shopping/cart/commit", s.handleCommitShoppingCart)
	authed.HandleFunc("POST /api/shopping/cart/match-receipt", s.handleMatchReceipt)
	authed.HandleFunc("POST /api/shopping/cart/apply-receipt", s.handleApplyReceipt)
	authed.HandleFunc("POST /api/shopping/put-away/transfer", s.handleTransferPutAwayItems)
	authed.HandleFunc("POST /api/shopping/put-away/done", s.handleCompletePutAway)

	// UPC & LLM
	authed.HandleFunc("POST /api/upc/lookup", s.handleUPCLookup)
	authed.HandleFunc("POST /api/upc/classify", s.handleUPCClassify)

	// Printers & Label Templates (Admin-only)
	authed.Handle("GET /api/printers", adminOnly(s.handleListPrinters))
	authed.Handle("POST /api/printers", adminOnly(s.handleCreatePrinter))
	authed.Handle("PATCH /api/printers/{id}", adminOnly(s.handleUpdatePrinter))
	authed.Handle("DELETE /api/printers/{id}", adminOnly(s.handleDeletePrinter))
	authed.Handle("POST /api/printers/{id}/test", adminOnly(s.handleTestPrinter))
	authed.Handle("POST /api/printers/{id}/detect-media", adminOnly(s.handleDetectPrinterMedia))
	authed.Handle("GET /api/label-templates", adminOnly(s.handleListLabelTemplates))
	authed.Handle("POST /api/label-templates/preview", adminOnly(s.handlePreviewLabelTemplate))
	authed.Handle("PUT /api/label-templates/{entityType}", adminOnly(s.handleUpsertLabelTemplate))
	authed.Handle("DELETE /api/label-templates/{entityType}", adminOnly(s.handleResetLabelTemplate))
	authed.HandleFunc("GET /api/labels/batch/pdf", s.handleRenderBatchLabelPDF)
	authed.HandleFunc("GET /api/labels/{entityType}/{id}/pdf", s.handleRenderLabelPDF)
	return authed
}

func (s *Server) demoResetMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/up" {
			if err := s.DemoManager.EnsureFresh(r.Context()); err != nil {
				writeInternalError(w, "demo reset", err)
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) demoUser(ctx context.Context) (*auth.User, error) {
	return s.Auth.GetUserByEmail(ctx, demo.DemoAdminEmail)
}

func (s *Server) requireAuthMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if s.DemoMode {
			u, err := s.demoUser(r.Context())
			if err != nil {
				writeInternalError(w, "demo auth user lookup", err)
				return
			}
			next.ServeHTTP(w, r.WithContext(auth.WithAuth(r.Context(), u, nil)))
			return
		}
		if s.isHomeAssistantMode() {
			if u, tokenPresent := s.resolveHABearer(r.Context(), r); tokenPresent {
				if u == nil {
					writeError(w, http.StatusUnauthorized, "unauthorized")
					return
				}
				next.ServeHTTP(w, r.WithContext(auth.WithAPITokenAuth(auth.WithAuth(r.Context(), u, nil), true)))
				return
			}
			if !s.peerTrustedByHA(r) {
				writeError(w, http.StatusForbidden, "Home Assistant access is required")
				return
			}
			if strings.TrimSpace(r.Header.Get(haHeaderUserID)) == "" {
				writeError(w, http.StatusForbidden, "Home Assistant user headers are missing")
				return
			}
			if isMutatingMethod(r.Method) && strings.EqualFold(strings.TrimSpace(r.Header.Get("Sec-Fetch-Site")), "cross-site") {
				writeError(w, http.StatusForbidden, "cross-site request rejected")
				return
			}
			u := s.trustedHAUser(r.Context(), r)
			if u == nil {
				writeError(w, http.StatusForbidden, "Home Assistant authentication failed")
				return
			}
			next.ServeHTTP(w, r.WithContext(auth.WithAuth(r.Context(), u, nil)))
			return
		}
		s.requireLocalAuth(next).ServeHTTP(w, r)
	})
}

var shellRefPattern = regexp.MustCompile(`(?i)(<(?:script|link)\b[^>]*?\b(?:src|href)=")\./([^"]*)(")`)

func oauthConsentShell(r *http.Request) bool {
	base := strings.ToLower(basepath.BasePathFromContext(r.Context()))
	if strings.HasPrefix(base, "/api/hassio_ingress/") {
		return false
	}
	return strings.EqualFold(strings.TrimRight(r.URL.Path, "/"), "/oauth/consent")
}

func (s *Server) spaHandler() http.Handler {
	fileServer := http.FileServer(http.FS(s.StaticFS))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") {
			writeError(w, http.StatusNotFound, "not found")
			return
		}
		clean := strings.TrimPrefix(r.URL.Path, "/")
		if clean != "" {
			if f, err := s.StaticFS.Open(clean); err == nil {
				_ = f.Close()
				if clean == "sw.js" {
					w.Header().Set("Cache-Control", "no-cache")
				}
				fileServer.ServeHTTP(w, r)
				return
			}
		}
		indexBytes, err := fs.ReadFile(s.StaticFS, "index.html")
		if err != nil {
			http.NotFound(w, r)
			return
		}
		shell := s.transformSPAShell(string(indexBytes), basepath.BasePathFromContext(r.Context()))
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Vary", "X-Ingress-Path")
		if oauthConsentShell(r) {
			w.Header().Set("Content-Security-Policy", "frame-ancestors 'none'")
		}
		_, _ = w.Write([]byte(shell))
	})
}

// transformSPAShell injects the resolved base path into the SPA shell and
// rewrites relative entry and public asset references to absolute URLs beneath
// that prefix, without adding a <base> element.
func (s *Server) transformSPAShell(index, base string) string {
	meta := `<meta name="itemized-base-path" content="` + html.EscapeString(base) + `">`

	if idx := strings.Index(strings.ToLower(index), "<head"); idx >= 0 {
		if end := strings.Index(index[idx:], ">"); end >= 0 {
			insertAt := idx + end + 1
			index = index[:insertAt] + "\n    " + meta + index[insertAt:]
		} else {
			index = meta + index
		}
	} else {
		index = meta + index
	}

	return shellRefPattern.ReplaceAllStringFunc(index, func(match string) string {
		parts := shellRefPattern.FindStringSubmatch(match)
		return parts[1] + basepath.Join(base, "/"+parts[2]) + parts[3]
	})
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func writeInternalError(w http.ResponseWriter, contextMsg string, err error) {
	log.Printf("%s: %v", contextMsg, err)
	writeError(w, http.StatusInternalServerError, "internal server error")
}

func decodeJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, maxJSONBodyBytes)
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(dst); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeError(w, http.StatusRequestEntityTooLarge, "request body too large")
			return false
		}
		writeError(w, http.StatusBadRequest, "invalid json")
		return false
	}
	return true
}

func parseIDParam(r *http.Request, name string) (int64, error) {
	return strconv.ParseInt(r.PathValue(name), 10, 64)
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

// --- Settings helpers ---

func (s *Server) getSetting(ctx context.Context, key, envFallback, defaultVal string) string {
	var val string
	err := s.DB.QueryRowContext(ctx, `SELECT value FROM settings WHERE key = ?`, key).Scan(&val)
	if err == nil && strings.TrimSpace(val) != "" {
		return strings.TrimSpace(val)
	}
	if envFallback != "" && !s.DisableEnvFallback {
		if ev := strings.TrimSpace(os.Getenv(envFallback)); ev != "" {
			return ev
		}
	}
	return defaultVal
}

func (s *Server) setSetting(ctx context.Context, key, value string) error {
	now := db.NowUTC()
	_, err := s.DB.ExecContext(ctx, `
		INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
		ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
	`, key, value, now)
	return err
}

func (s *Server) deleteSetting(ctx context.Context, key string) error {
	_, err := s.DB.ExecContext(ctx, `DELETE FROM settings WHERE key = ?`, key)
	return err
}

// normalizeBaseURL trims surrounding whitespace and trailing slashes.
func normalizeBaseURL(v string) string {
	return strings.TrimRight(strings.TrimSpace(v), "/")
}

// storedBaseURL returns the normalized persisted settings.base_url value, or "".
func (s *Server) storedBaseURL(ctx context.Context) string {
	var val string
	if err := s.DB.QueryRowContext(ctx, `SELECT value FROM settings WHERE key = 'base_url'`).Scan(&val); err != nil {
		return ""
	}
	return normalizeBaseURL(val)
}

// baseURLResolution is the effective durable URL and where it came from.
type baseURLResolution struct {
	URL        string
	Source     string // "managed", "env", "db", or "request"
	Configured string // explicit persisted override, normalized, or ""
}

// resolveBaseURL applies precedence: BaseURLOverride (managed) > BASE_URL env >
// persisted settings.base_url > request-derived fallback. The environment step
// is skipped entirely when DisableEnvFallback is set.
func (s *Server) resolveBaseURL(ctx context.Context, r *http.Request) baseURLResolution {
	stored := s.storedBaseURL(ctx)
	if managed := normalizeBaseURL(s.BaseURLOverride); managed != "" {
		return baseURLResolution{URL: managed, Source: "managed", Configured: stored}
	}
	if !s.DisableEnvFallback {
		if env := normalizeBaseURL(os.Getenv("BASE_URL")); env != "" {
			return baseURLResolution{URL: env, Source: "env", Configured: stored}
		}
	}
	if stored != "" {
		return baseURLResolution{URL: stored, Source: "db", Configured: stored}
	}
	return baseURLResolution{URL: s.requestBaseURL(r), Source: "request"}
}

// requestBaseURL derives a non-persisted durable URL from the request. When
// TrustProxy is enabled it prefers X-Forwarded-Proto and a sanitized
// X-Forwarded-Host; otherwise it uses the request scheme and Host. It always
// appends the static BasePath and never an ingress header prefix.
func (s *Server) requestBaseURL(r *http.Request) string {
	if r == nil || r.Host == "" {
		return "http://localhost:8080"
	}
	scheme := "http"
	if r.TLS != nil {
		scheme = "https"
	}
	host := r.Host
	if s.trustForwardedHeaders(r) {
		if proto := firstForwardedValue(r.Header.Get("X-Forwarded-Proto")); proto != "" {
			if strings.EqualFold(proto, "https") {
				scheme = "https"
			} else if strings.EqualFold(proto, "http") {
				scheme = "http"
			}
		}
		if forwarded := sanitizeForwardedHost(r.Header.Get("X-Forwarded-Host")); forwarded != "" {
			host = forwarded
		}
	}
	base := scheme + "://" + host
	if s.isHomeAssistantMode() && s.HAAppSlug != "" {
		return base + "/app/" + s.HAAppSlug
	}
	if s.BasePath != "" && s.BasePath != "/" {
		base += s.BasePath
	}
	return base
}

// trustForwardedHeaders reports whether X-Forwarded-Proto and X-Forwarded-Host
// may influence request-derived URLs. Local mode keeps the existing TRUST_PROXY
// behavior; HA mode additionally requires a trusted Supervisor peer.
func (s *Server) trustForwardedHeaders(r *http.Request) bool {
	if !s.TrustProxy {
		return false
	}
	if !s.isHomeAssistantMode() {
		return true
	}
	return s.peerTrustedByHA(r)
}

func firstForwardedValue(raw string) string {
	if i := strings.Index(raw, ","); i >= 0 {
		raw = raw[:i]
	}
	return strings.TrimSpace(raw)
}

// sanitizeForwardedHost takes the first comma-separated host and rejects any
// value containing whitespace, path separators, query/fragment markers, or
// control characters. An empty result signals the caller to fall back.
func sanitizeForwardedHost(raw string) string {
	host := firstForwardedValue(raw)
	if host == "" {
		return ""
	}
	for _, r := range host {
		if r <= 0x20 || r == 0x7f || r == '/' || r == '\\' || r == '?' || r == '#' {
			return ""
		}
	}
	return host
}

func (s *Server) baseURL(ctx context.Context, r *http.Request) string {
	return s.resolveBaseURL(ctx, r).URL
}

// WarnShadowedBaseURL logs a startup notice when BASE_URL takes precedence over
// a different persisted settings.base_url value.
func (s *Server) WarnShadowedBaseURL(ctx context.Context) {
	if s.DisableEnvFallback || normalizeBaseURL(s.BaseURLOverride) != "" {
		return
	}
	env := normalizeBaseURL(os.Getenv("BASE_URL"))
	if env == "" {
		return
	}
	stored := s.storedBaseURL(ctx)
	if stored == "" || stored == env {
		return
	}
	log.Printf("config: BASE_URL %q overrides persisted settings.base_url %q; the environment value takes precedence", env, stored)
}

func (s *Server) dueDateAverageCount(ctx context.Context) int {
	raw := s.getSetting(ctx, "due_date_average_count", "", "3")
	n, err := strconv.Atoi(raw)
	if err != nil || n <= 0 {
		return 3
	}
	return n
}

func (s *Server) currencyCode(ctx context.Context) string {
	raw := s.getSetting(ctx, "currency_code", "", domain.DefaultCurrencyCode)
	code, err := domain.NormalizeCurrencyCode(raw)
	if err != nil {
		return domain.DefaultCurrencyCode
	}
	return code
}

// auditIntervalDays returns the configured location audit cadence in days.
// Missing or invalid stored values fall back to the default.
func (s *Server) auditIntervalDays(ctx context.Context) int {
	raw := s.getSetting(ctx, "audit_interval_days", "", strconv.Itoa(defaultAuditIntervalDays))
	n, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil || n < 0 || n > maxAuditIntervalDays {
		return defaultAuditIntervalDays
	}
	return n
}

func (s *Server) oidcConfig(ctx context.Context, r *http.Request) auth.OIDCConfig {
	if s.DemoMode {
		return auth.OIDCConfig{}
	}
	autoProv := strings.EqualFold(s.getSetting(ctx, "oidc_auto_provision", "OIDC_AUTO_PROVISION", "false"), "true")
	force := strings.EqualFold(s.getSetting(ctx, "oidc_force", "OIDC_FORCE", "false"), "true")
	return auth.OIDCConfig{
		Issuer:        s.getSetting(ctx, "oidc_issuer", "OIDC_ISSUER", ""),
		ClientID:      s.getSetting(ctx, "oidc_client_id", "OIDC_CLIENT_ID", ""),
		ClientSecret:  s.getSetting(ctx, "oidc_client_secret", "OIDC_CLIENT_SECRET", ""),
		RedirectURL:   s.baseURL(ctx, r) + "/api/auth/oidc/callback",
		Scopes:        s.getSetting(ctx, "oidc_scopes", "OIDC_SCOPES", ""),
		GroupsClaim:   s.getSetting(ctx, "oidc_groups_claim", "OIDC_GROUPS_CLAIM", ""),
		AdminGroup:    s.getSetting(ctx, "oidc_admin_group", "OIDC_ADMIN_GROUP", ""),
		AutoProvision: autoProv,
		Force: force,
	}
}

func (s *Server) oidcForceActive(cfg auth.OIDCConfig) bool {
	return cfg.ForceActive() && !strings.EqualFold(os.Getenv("OIDC_RECOVERY"), "true")
}

func (s *Server) llmConfig(ctx context.Context) llm.Config {
	if s.LLMOverride != nil {
		// Operator-managed configuration is resolved exclusively from the
		// injected override and never touches SQLite settings or the environment.
		return *s.LLMOverride
	}
	if s.DemoMode {
		// Demo mode resolves LLM configuration exclusively from the process
		// environment so visitors cannot read or mutate it via SQLite settings.
		return llm.Config{
			Provider:     strings.TrimSpace(os.Getenv("LLM_PROVIDER")),
			Model:        strings.TrimSpace(os.Getenv("LLM_MODEL")),
			ReceiptModel: strings.TrimSpace(os.Getenv("LLM_RECEIPT_MODEL")),
			APIKey:       strings.TrimSpace(os.Getenv("LLM_API_KEY")),
			BaseURL:      strings.TrimSpace(os.Getenv("LLM_BASE_URL")),
		}
	}
	return llm.Config{
		Provider:     s.getSetting(ctx, "llm_provider", "LLM_PROVIDER", ""),
		Model:        s.getSetting(ctx, "llm_model", "LLM_MODEL", ""),
		ReceiptModel: s.getSetting(ctx, "llm_receipt_model", "LLM_RECEIPT_MODEL", ""),
		APIKey:       s.getSetting(ctx, "llm_api_key", "LLM_API_KEY", ""),
		BaseURL:      s.getSetting(ctx, "llm_base_url", "LLM_BASE_URL", ""),
	}
}

func isValidLabelPrintMode(mode string) bool {
	return mode == "per_item" || mode == "single" || mode == "none"
}

func (s *Server) defaultLabelPrintMode(ctx context.Context) string {
	raw := strings.TrimSpace(s.getSetting(ctx, "default_label_print_mode", "", "per_item"))
	if isValidLabelPrintMode(raw) {
		return raw
	}
	return "per_item"
}

func (s *Server) configuredDefaultPrinterID(ctx context.Context) *int64 {
	raw := strings.TrimSpace(s.getSetting(ctx, "default_printer_id", "", ""))
	if raw == "" {
		return nil
	}
	id, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || id <= 0 {
		return nil
	}
	return &id
}

func (s *Server) resolvedHouseholdDefaultPrinterID(ctx context.Context) *int64 {
	configured := s.configuredDefaultPrinterID(ctx)
	if configured == nil {
		return nil
	}
	allowed, err := s.listAllowedEnabledPrinters(ctx)
	if err != nil {
		return nil
	}
	for _, pr := range allowed {
		if pr.ID == *configured {
			v := pr.ID
			return &v
		}
	}
	return nil
}

type availablePrinter struct {
	ID            int64   `json:"id"`
	Name          string  `json:"name"`
	Driver        string  `json:"driver"`
	LabelWidthMM  float64 `json:"label_width_mm"`
	LabelHeightMM float64 `json:"label_height_mm"`
}

func (s *Server) availablePrintersForStatus(ctx context.Context) []availablePrinter {
	allowed, err := s.listAllowedEnabledPrinters(ctx)
	if err != nil {
		return []availablePrinter{}
	}
	out := make([]availablePrinter, 0, len(allowed))
	for _, pr := range allowed {
		out = append(out, availablePrinter{
			ID:            pr.ID,
			Name:          pr.Name,
			Driver:        pr.Driver,
			LabelWidthMM:  pr.LabelWidthMM,
			LabelHeightMM: pr.LabelHeightMM,
		})
	}
	return out
}

func (s *Server) validateDefaultPrinterSelection(ctx context.Context, printerID int64) (int, string) {
	if printerID <= 0 {
		return http.StatusUnprocessableEntity, "invalid default_printer_id"
	}
	p, err := s.getPrinterByID(ctx, printerID)
	if errors.Is(err, sql.ErrNoRows) {
		return http.StatusUnprocessableEntity, "printer not found"
	}
	if err != nil {
		return http.StatusInternalServerError, "failed to load printer"
	}
	if s.DisableNetworkPrinters && p.Driver != printer.DriverBrowserPDF {
		return http.StatusForbidden, "network printers are disabled"
	}
	if !p.Enabled {
		return http.StatusUnprocessableEntity, "printer is disabled"
	}
	return 0, ""
}

func parseStrictPositiveInt64(raw json.RawMessage) (int64, bool) {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 {
		return 0, false
	}
	for _, b := range trimmed {
		if b < '0' || b > '9' {
			return 0, false
		}
	}
	id, err := strconv.ParseInt(string(trimmed), 10, 64)
	if err != nil || id <= 0 {
		return 0, false
	}
	return id, true
}

func (s *Server) hasPrinters(ctx context.Context) (bool, error) {
	q := `SELECT COUNT(1) FROM printers WHERE enabled = 1`
	if s.DisableNetworkPrinters {
		q = `SELECT COUNT(1) FROM printers WHERE enabled = 1 AND driver = 'browser_pdf'`
	}
	if s.DemoMode {
		q = `SELECT COUNT(1) FROM printers`
	}
	var n int
	if err := s.DB.QueryRowContext(ctx, q).Scan(&n); err != nil {
		return false, err
	}
	return n > 0, nil
}

// --- Auth & User Handlers ---

func (s *Server) handleAuthStatus(w http.ResponseWriter, r *http.Request) {
	printersEnabled, err := s.hasPrinters(r.Context())
	if err != nil {
		writeInternalError(w, "auth status printers", err)
		return
	}
	if s.DemoMode {
		u, err := s.demoUser(r.Context())
		if err != nil {
			writeInternalError(w, "demo auth status user", err)
			return
		}
		llmCfg := s.llmConfig(r.Context())
		resp := map[string]any{
			"initialized":              true,
			"auth_mode":                AuthModeLocal,
			"oidc_enabled":             false,
			"oidc_force":               false,
			"llm_enabled":              llmCfg.Enabled(),
			"receipt_scan_enabled":     llmCfg.ReceiptEnabled(),
			"printers_enabled":         printersEnabled,
			"network_printers_enabled": !s.DisableNetworkPrinters,
			"default_label_print_mode": s.defaultLabelPrintMode(r.Context()),
			"default_printer_id":       s.resolvedHouseholdDefaultPrinterID(r.Context()),
			"available_printers":       s.availablePrintersForStatus(r.Context()),
			"currency_code":            s.currencyCode(r.Context()),
			"default_language":         s.resolveDefaultLanguage(r.Context()).Language,
			"audit_interval_days":      s.auditIntervalDays(r.Context()),
			"pairing_enabled":          false,
			"mcp_oauth_enabled":        false,
			"demo_mode":                true,
			"media_uploads_enabled":    false,
			"media_max_file_size":      s.mediaMaxFileSize(),
			"user":                     u,
		}
		if s.DemoManager != nil {
			resp["demo_reset_at"] = s.DemoManager.NextResetAt().UTC().Format(time.RFC3339)
		}
		writeJSON(w, http.StatusOK, resp)
		return
	}

	count, err := s.Auth.LocalUserCount(r.Context())
	if err != nil {
		writeInternalError(w, "auth status user count", err)
		return
	}
	var currentUser *auth.User
	oidcEnabled := false
	oidcForce := false
	if s.isHomeAssistantMode() {
		if u, _ := s.bearerOrHAUser(r.Context(), r); u != nil {
			currentUser = u
		}
	} else {
		if tok := auth.ExtractToken(r); tok != "" {
			if u, _, err := s.Auth.ValidateToken(r.Context(), tok); err == nil {
				currentUser = u
			}
		}
		oidcCfg := s.oidcConfig(r.Context(), r)
		oidcEnabled = oidcCfg.Enabled()
		oidcForce = s.oidcForceActive(oidcCfg)
	}
	resp := map[string]any{
		"initialized":              count > 0,
		"auth_mode":                s.AuthMode,
		"oidc_enabled":             oidcEnabled,
		"oidc_force":               oidcForce,
		"llm_enabled":              s.llmConfig(r.Context()).Enabled(),
		"receipt_scan_enabled":     s.llmConfig(r.Context()).ReceiptEnabled(),
		"printers_enabled":         printersEnabled,
		"network_printers_enabled": !s.DisableNetworkPrinters,
		"default_label_print_mode": s.defaultLabelPrintMode(r.Context()),
		"currency_code":            s.currencyCode(r.Context()),
		"default_language":         s.resolveDefaultLanguage(r.Context()).Language,
		"audit_interval_days":      s.auditIntervalDays(r.Context()),
		"pairing_enabled":          true,
		"mcp_oauth_enabled":        s.oauthEnabledStatus(r),
		"demo_mode":                false,
		"media_uploads_enabled":    s.MediaStore != nil,
		"media_max_file_size":      s.mediaMaxFileSize(),
		"user":                     currentUser,
	}
	if currentUser != nil {
		resp["default_printer_id"] = s.resolvedHouseholdDefaultPrinterID(r.Context())
		resp["available_printers"] = s.availablePrintersForStatus(r.Context())
	}
	if s.isHomeAssistantMode() && s.HAAppSlug != "" {
		resp["ha_app_slug"] = s.HAAppSlug
	}
	if currentUser != nil && currentUser.Role == auth.RoleAdmin {
		if avail := s.availableUpdateForAdmin(r.Context()); avail != nil {
			resp["update_available"] = avail
		}
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleAuthSetup(w http.ResponseWriter, r *http.Request) {
	if s.isHomeAssistantMode() {
		writeError(w, http.StatusForbidden, "local setup is disabled in Home Assistant mode")
		return
	}
	if s.DemoMode {
		writeError(w, http.StatusForbidden, "disabled in demo mode")
		return
	}
	var req struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	user, err := s.Auth.SetupAdmin(r.Context(), req.Email, req.Password)
	if errors.Is(err, auth.ErrAlreadyInitialized) {
		writeError(w, http.StatusForbidden, "setup already completed")
		return
	}
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	raw, _, err := s.Auth.CreateSession(r.Context(), user.ID, auth.SessionKindCookie, r.UserAgent(), clientIP(r, s.TrustProxy), auth.DefaultSessionTTL)
	if err != nil {
		writeInternalError(w, "setup create session", err)
		return
	}
	auth.SetSessionCookie(w, r, raw, auth.DefaultSessionTTL, basepath.CookiePath(r.Context()))
	writeJSON(w, http.StatusCreated, map[string]any{"user": user})
}

func (s *Server) handleAuthLogin(w http.ResponseWriter, r *http.Request) {
	if s.isHomeAssistantMode() {
		writeError(w, http.StatusForbidden, "local login is disabled in Home Assistant mode")
		return
	}
	if s.DemoMode {
		writeError(w, http.StatusForbidden, "disabled in demo mode")
		return
	}
	if s.oidcForceActive(s.oidcConfig(r.Context(), r)) {
		writeError(w, http.StatusForbidden, "local password login is disabled; sign in with OIDC")
		return
	}
	ip := clientIP(r, s.TrustProxy)
	if s.LoginLimiter != nil && !s.LoginLimiter.Allow("ip:"+ip) {
		writeError(w, http.StatusTooManyRequests, "too many login attempts, please try again later")
		return
	}
	var req struct {
		Email    string `json:"email"`
		Password string `json:"password"`
		Mode     string `json:"mode"` // "cookie" (default) or "bearer"
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if normEmail := strings.ToLower(strings.TrimSpace(req.Email)); normEmail != "" {
		if s.LoginLimiter != nil && !s.LoginLimiter.Allow("email:"+normEmail) {
			writeError(w, http.StatusTooManyRequests, "too many login attempts, please try again later")
			return
		}
	}
	user, err := s.Auth.Authenticate(r.Context(), req.Email, req.Password)
	if errors.Is(err, auth.ErrInvalidCredentials) {
		writeError(w, http.StatusUnauthorized, "invalid email or password")
		return
	}
	if err != nil {
		writeInternalError(w, "login authenticate", err)
		return
	}

	kind := auth.SessionKindCookie
	if strings.EqualFold(req.Mode, auth.SessionKindBearer) {
		kind = auth.SessionKindBearer
	}
	raw, _, err := s.Auth.CreateSession(r.Context(), user.ID, kind, r.UserAgent(), ip, auth.DefaultSessionTTL)
	if err != nil {
		writeInternalError(w, "login create session", err)
		return
	}

	resp := map[string]any{"user": user}
	if kind == auth.SessionKindBearer {
		resp["token"] = raw
	} else {
		auth.SetSessionCookie(w, r, raw, auth.DefaultSessionTTL, basepath.CookiePath(r.Context()))
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleAuthLogout(w http.ResponseWriter, r *http.Request) {
	if s.isHomeAssistantMode() {
		writeError(w, http.StatusForbidden, "logout is managed by Home Assistant")
		return
	}
	if s.DemoMode {
		writeError(w, http.StatusForbidden, "disabled in demo mode")
		return
	}
	if tok := auth.ExtractToken(r); tok != "" {
		_ = s.Auth.RevokeToken(r.Context(), tok)
	}
	auth.ClearSessionCookie(w, r, basepath.CookiePath(r.Context()))
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleOIDCLogin(w http.ResponseWriter, r *http.Request) {
	if s.isHomeAssistantMode() {
		writeError(w, http.StatusForbidden, "OIDC is disabled in Home Assistant mode")
		return
	}
	if s.DemoMode {
		writeError(w, http.StatusForbidden, "disabled in demo mode")
		return
	}
	cfg := s.oidcConfig(r.Context(), r)
	if !cfg.Enabled() {
		writeError(w, http.StatusNotFound, "oidc not configured")
		return
	}
	kind := auth.SessionKindCookie
	if strings.EqualFold(r.URL.Query().Get("mode"), auth.SessionKindBearer) {
		kind = auth.SessionKindBearer
	}
	nextPath := auth.SanitizeNextPath(r.URL.Query().Get("next"))
	authURL, err := s.OIDC.BeginAuth(r.Context(), cfg, kind, nextPath)
	if err != nil {
		log.Printf("oidc begin auth: %v", err)
		writeError(w, http.StatusBadGateway, "oidc provider unavailable")
		return
	}
	http.Redirect(w, r, authURL, http.StatusFound)
}

func (s *Server) handleOIDCCallback(w http.ResponseWriter, r *http.Request) {
	if s.isHomeAssistantMode() {
		writeError(w, http.StatusForbidden, "OIDC is disabled in Home Assistant mode")
		return
	}
	if s.DemoMode {
		writeError(w, http.StatusForbidden, "disabled in demo mode")
		return
	}
	cfg := s.oidcConfig(r.Context(), r)
	res, err := s.OIDC.CompleteAuth(r.Context(), cfg, r.URL.Query().Get("state"), r.URL.Query().Get("code"))
	if err != nil {
		log.Printf("oidc complete auth: %v", err)
		writeError(w, http.StatusUnauthorized, "oidc authentication failed")
		return
	}
	if res.LinkUserID != 0 {
		s.completeOIDCLink(w, r, res)
		return
	}
	opts := auth.OIDCUserOptions{
		AutoProvision: cfg.AutoProvision,
		EmailVerified: res.EmailVerified,
	}
	if cfg.AdminGroupEnabled() {
		opts.SyncRole = true
		if cfg.MatchesAdminGroup(res.Groups) {
			opts.Role = auth.RoleAdmin
		} else {
			opts.Role = auth.RoleMember
		}
	}
	userRes, err := s.Auth.FindOrLinkOIDCUserWithOptions(r.Context(), res.Issuer, res.Subject, res.Email, opts)
	if err != nil {
		log.Printf("oidc: resolve account: %v", err)
		msg := "no matching household account"
		if errors.Is(err, auth.ErrEmailNotVerified) || errors.Is(err, auth.ErrLinkRefused) {
			msg = "this account is not linked to single sign-on: sign in with your password and link it under Settings"
		}
		writeError(w, http.StatusForbidden, msg)
		return
	}
	user := userRes.User
	if userRes.RoleDemotionSkipped {
		log.Printf("oidc: skipped demoting last admin user %s (not in admin group %q)", user.Email, strings.TrimSpace(cfg.AdminGroup))
	}
	raw, _, err := s.Auth.CreateSession(r.Context(), user.ID, res.SessionKind, r.UserAgent(), clientIP(r, s.TrustProxy), auth.DefaultSessionTTL)
	if err != nil {
		writeInternalError(w, "oidc create session", err)
		return
	}
	if res.SessionKind == auth.SessionKindBearer {
		writeJSON(w, http.StatusOK, map[string]any{"user": user, "token": raw})
		return
	}
	auth.SetSessionCookie(w, r, raw, auth.DefaultSessionTTL, basepath.CookiePath(r.Context()))
	http.Redirect(w, r, basepath.Join(basepath.BasePathFromContext(r.Context()), auth.SanitizeNextPath(res.Next)), http.StatusFound)
}

// handleOIDCLink starts linking the signed-in account to an identity. It asks
// for the password so that a stolen session cannot add a lasting way in.
func (s *Server) handleOIDCLink(w http.ResponseWriter, r *http.Request) {
	if s.isHomeAssistantMode() || s.DemoMode {
		writeError(w, http.StatusForbidden, "single sign-on linking is not available in this mode")
		return
	}
	sess := auth.SessionFromContext(r.Context())
	if sess == nil || sess.Kind != auth.SessionKindCookie || auth.IsAPITokenAuth(r.Context()) {
		writeError(w, http.StatusForbidden, "linking requires a browser session")
		return
	}
	cfg := s.oidcConfig(r.Context(), r)
	if !cfg.Enabled() {
		writeError(w, http.StatusNotFound, "oidc not configured")
		return
	}
	if s.LoginLimiter != nil && !s.LoginLimiter.Allow("ip:"+clientIP(r, s.TrustProxy)) {
		writeError(w, http.StatusTooManyRequests, "too many attempts, please try again later")
		return
	}
	var req struct {
		CurrentPassword string `json:"current_password"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	u := auth.UserFromContext(r.Context())
	ok, err := s.Auth.VerifyPassword(r.Context(), u.ID, req.CurrentPassword)
	if err != nil {
		writeInternalError(w, "oidc link verify password", err)
		return
	}
	if !ok {
		writeError(w, http.StatusUnprocessableEntity, "current password is incorrect")
		return
	}
	authURL, err := s.OIDC.BeginLink(r.Context(), cfg, u.ID, "/settings")
	if err != nil {
		log.Printf("oidc begin link: %v", err)
		writeError(w, http.StatusBadGateway, "oidc provider unavailable")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"url": authURL})
}

// completeOIDCLink finishes handleOIDCLink. The browser must still hold a
// session of the user who started it, so a forwarded callback URL does nothing.
func (s *Server) completeOIDCLink(w http.ResponseWriter, r *http.Request, res *auth.OIDCResult) {
	u, sess, err := s.Auth.ValidateToken(r.Context(), auth.ExtractToken(r))
	if err != nil || u == nil || sess == nil || sess.Kind != auth.SessionKindCookie || u.ID != res.LinkUserID {
		writeError(w, http.StatusForbidden, "sign in to the account you are linking and try again")
		return
	}
	err = s.Auth.LinkOIDC(r.Context(), u.ID, res.Issuer, res.Subject)
	if errors.Is(err, auth.ErrOIDCAlreadyLinked) {
		writeError(w, http.StatusConflict, "this identity is already linked to another account")
		return
	}
	if err != nil {
		writeInternalError(w, "oidc link", err)
		return
	}
	http.Redirect(w, r, basepath.Join(basepath.BasePathFromContext(r.Context()), auth.SanitizeNextPath(res.Next)), http.StatusFound)
}

func (s *Server) handleAuthMe(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"user": auth.UserFromContext(r.Context())})
}

func (s *Server) handleUpdateAccount(w http.ResponseWriter, r *http.Request) {
	if s.DemoMode {
		writeError(w, http.StatusForbidden, "disabled in demo mode")
		return
	}
	var req struct {
		Email               string          `json:"email"`
		CurrentPassword     string          `json:"current_password"`
		NewPassword         string          `json:"new_password"`
		Theme               string          `json:"theme"`
		QuickActionsEnabled *bool           `json:"quick_actions_enabled"`
		Language            *string         `json:"language"`
		DefaultPrinterID    json.RawMessage `json:"default_printer_id"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	defaultPrinterIDSet := false
	var defaultPrinterIDVal *int64
	if len(req.DefaultPrinterID) > 0 {
		trimmed := bytes.TrimSpace(req.DefaultPrinterID)
		if len(trimmed) > 0 {
			defaultPrinterIDSet = true
			if bytes.Equal(trimmed, []byte("null")) {
				defaultPrinterIDVal = nil
			} else {
				id, ok := parseStrictPositiveInt64(trimmed)
				if !ok {
					writeError(w, http.StatusUnprocessableEntity, "invalid default_printer_id")
					return
				}
				if status, msg := s.validateDefaultPrinterSelection(r.Context(), id); status != 0 {
					if status == http.StatusInternalServerError {
						writeInternalError(w, "validate default printer", errors.New(msg))
					} else {
						writeError(w, status, msg)
					}
					return
				}
				defaultPrinterIDVal = &id
			}
		}
	}
	u := auth.UserFromContext(r.Context())
	var sessID int64
	if sess := auth.SessionFromContext(r.Context()); sess != nil {
		sessID = sess.ID
	}
	updated, err := s.Auth.UpdateAccount(r.Context(), u.ID, sessID, req.Email, req.CurrentPassword, req.NewPassword, req.Theme, req.QuickActionsEnabled, req.Language, defaultPrinterIDSet, defaultPrinterIDVal)
	if errors.Is(err, auth.ErrForbidden) {
		writeError(w, http.StatusForbidden, "email and password are managed by Home Assistant")
		return
	}
	if errors.Is(err, auth.ErrInvalidCredentials) {
		writeError(w, http.StatusUnprocessableEntity, "current password is incorrect")
		return
	}
	if errors.Is(err, auth.ErrInvalidTheme) {
		writeError(w, http.StatusUnprocessableEntity, "theme must be one of system, light, or dark")
		return
	}
	if errors.Is(err, auth.ErrInvalidLanguage) {
		writeError(w, http.StatusUnprocessableEntity, fmt.Sprintf("language must be empty or one of %s", strings.Join(domain.SupportedLanguages, ", ")))
		return
	}
	if errors.Is(err, auth.ErrDuplicateEmail) {
		writeError(w, http.StatusConflict, "email already in use")
		return
	}
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": updated})
}

func (s *Server) handleListUsers(w http.ResponseWriter, r *http.Request) {
	users, err := s.Auth.ListUsers(r.Context())
	if err != nil {
		writeInternalError(w, "list users", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"users": users})
}

func (s *Server) handleCreateUser(w http.ResponseWriter, r *http.Request) {
	if s.isHomeAssistantMode() {
		writeError(w, http.StatusForbidden, "users are managed by Home Assistant")
		return
	}
	var req struct {
		Email    string `json:"email"`
		Password string `json:"password"`
		Role     string `json:"role"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	u, err := s.Auth.CreateUser(r.Context(), req.Email, req.Password, req.Role)
	if errors.Is(err, auth.ErrDuplicateEmail) {
		writeError(w, http.StatusConflict, "email already in use")
		return
	}
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"user": u})
}

func (s *Server) isProtectedDemoAdmin(ctx context.Context, userID int64) bool {
	if !s.DemoMode {
		return false
	}
	u, err := s.Auth.GetUser(ctx, userID)
	return err == nil && strings.EqualFold(u.Email, demo.DemoAdminEmail)
}

func (s *Server) handleUpdateUser(w http.ResponseWriter, r *http.Request) {
	if s.isHomeAssistantMode() {
		writeError(w, http.StatusForbidden, "roles are managed by Home Assistant")
		return
	}
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid user id")
		return
	}
	if s.isProtectedDemoAdmin(r.Context(), id) {
		writeError(w, http.StatusForbidden, "cannot modify the demo administrator account in demo mode")
		return
	}
	if current := auth.UserFromContext(r.Context()); current != nil && current.ID == id {
		writeError(w, http.StatusUnprocessableEntity, "cannot change your own role")
		return
	}
	var req struct {
		Role string `json:"role"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	u, err := s.Auth.UpdateUserRole(r.Context(), id, req.Role)
	if errors.Is(err, auth.ErrUserNotFound) {
		writeError(w, http.StatusNotFound, "user not found")
		return
	}
	if errors.Is(err, auth.ErrLastAdmin) {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": u})
}

func (s *Server) handleResetUserPassword(w http.ResponseWriter, r *http.Request) {
	if s.isHomeAssistantMode() {
		writeError(w, http.StatusForbidden, "passwords are managed by Home Assistant")
		return
	}
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid user id")
		return
	}
	if s.isProtectedDemoAdmin(r.Context(), id) {
		writeError(w, http.StatusForbidden, "cannot modify the demo administrator account in demo mode")
		return
	}
	var req struct {
		Password string `json:"password"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	err = s.Auth.ResetPassword(r.Context(), id, req.Password)
	if errors.Is(err, auth.ErrUserNotFound) {
		writeError(w, http.StatusNotFound, "user not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleDeleteUser(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid user id")
		return
	}
	if s.isProtectedDemoAdmin(r.Context(), id) {
		writeError(w, http.StatusForbidden, "cannot modify the demo administrator account in demo mode")
		return
	}
	if current := auth.UserFromContext(r.Context()); current != nil && current.ID == id {
		writeError(w, http.StatusUnprocessableEntity, "cannot delete your own account")
		return
	}
	if err := s.Auth.DeleteUser(r.Context(), id); errors.Is(err, auth.ErrUserNotFound) {
		writeError(w, http.StatusNotFound, "user not found")
		return
	} else if err != nil {
		writeInternalError(w, "delete user", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// --- Settings Handlers ---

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
		"app_version":            updateRes.AppVersion,
		"update_check_enabled":   updateRes.Enabled,
		"update_check_source":    updateRes.Source,
		"update_latest_version":  updateRes.LatestVersion,
		"update_release_url":     updateRes.ReleaseURL,
		"update_checked_at":      updateRes.CheckedAt,
		"oidc_issuer":            oidcCfg.Issuer,
		"oidc_client_id":         oidcCfg.ClientID,
		"oidc_has_secret":        oidcCfg.ClientSecret != "",
		"oidc_scopes":            oidcCfg.Scopes,
		"oidc_groups_claim":      oidcCfg.GroupsClaim,
		"oidc_admin_group":       oidcCfg.AdminGroup,
		"oidc_auto_provision":    oidcCfg.AutoProvision,
		"oidc_force":             oidcCfg.ForceActive(),
		"llm_managed":            llmManaged,
		"llm_provider":           llmProvider,
		"llm_model":              llmModel,
		"llm_receipt_model":      llmReceiptModel,
		"llm_base_url":           llmBaseURL,
		"llm_has_api_key":        llmCfg.APIKey != "",
	})
}

func (s *Server) handleUpdateSettings(w http.ResponseWriter, r *http.Request) {
	var req map[string]any
	if !decodeJSON(w, r, &req) {
		return
	}

	if s.isHomeAssistantMode() {
		for _, key := range []string{"oidc_issuer", "oidc_client_id", "oidc_client_secret", "oidc_scopes", "oidc_groups_claim", "oidc_admin_group", "oidc_auto_provision", "oidc_force"} {
			if _, ok := req[key]; ok {
				writeError(w, http.StatusForbidden, "OIDC is disabled in Home Assistant mode")
				return
			}
		}
	}

	if s.LLMOverride != nil {
		for _, key := range []string{"llm_provider", "llm_model", "llm_receipt_model", "llm_api_key", "llm_base_url"} {
			if _, ok := req[key]; ok {
				writeError(w, http.StatusForbidden, "LLM configuration is managed by the operator")
				return
			}
		}
	}

	if rawURL, hasURL := req["base_url"]; hasURL {
		urlStr, ok := rawURL.(string)
		if !ok {
			writeError(w, http.StatusUnprocessableEntity, "invalid base_url")
			return
		}
		normalized := normalizeBaseURL(urlStr)
		if strings.Contains(normalized, "/api/hassio_ingress/") {
			writeError(w, http.StatusUnprocessableEntity, "base_url must not contain an /api/hassio_ingress/ path")
			return
		}
		if managed := normalizeBaseURL(s.BaseURLOverride); managed != "" {
			if normalized != managed {
				writeError(w, http.StatusConflict, "base_url is managed by the operator")
				return
			}
			// Identical to the managed value: accept the request without persisting.
			delete(req, "base_url")
		} else if env := normalizeBaseURL(os.Getenv("BASE_URL")); env != "" && !s.DisableEnvFallback {
			if normalized != env {
				writeError(w, http.StatusConflict, "base_url is managed by the BASE_URL environment variable")
				return
			}
			// Identical to the env-managed value: accept the request without persisting.
			delete(req, "base_url")
		}
	}

	if rawUpdate, hasUpdate := req["update_check_enabled"]; hasUpdate {
		enabledVal, ok := rawUpdate.(bool)
		if !ok {
			writeError(w, http.StatusUnprocessableEntity, "invalid update_check_enabled")
			return
		}
		updateRes := s.resolveUpdateCheck(r.Context())
		if updateRes.Source == "managed" {
			if enabledVal != updateRes.Enabled {
				writeError(w, http.StatusConflict, "update check setting is managed by the operator")
				return
			}
			delete(req, "update_check_enabled")
		} else if updateRes.Source == "env" {
			if enabledVal != updateRes.Enabled {
				writeError(w, http.StatusConflict, "update check setting is managed by the DISABLE_UPDATE_CHECK environment variable")
				return
			}
			delete(req, "update_check_enabled")
		} else {
			if enabledVal {
				req["update_check_enabled"] = "true"
			} else {
				req["update_check_enabled"] = "false"
			}
		}
	}

	if rawLang, hasLang := req["default_language"]; hasLang {
		langStr, ok := rawLang.(string)
		if !ok {
			writeError(w, http.StatusUnprocessableEntity, "invalid default_language")
			return
		}
		normLang := ""
		if strings.TrimSpace(langStr) != "" {
			var err error
			normLang, err = domain.NormalizeLanguageCode(langStr)
			if err != nil {
				writeError(w, http.StatusUnprocessableEntity, fmt.Sprintf("default_language must be empty or one of %s", strings.Join(domain.SupportedLanguages, ", ")))
				return
			}
		}
		langRes := s.resolveDefaultLanguage(r.Context())
		if langRes.Source == "env" {
			if normLang != langRes.Language {
				writeError(w, http.StatusConflict, "default_language is managed by the DEFAULT_LANGUAGE environment variable")
				return
			}
			// Identical to the env-managed value: accept without persisting.
			delete(req, "default_language")
		} else if s.DemoMode {
			if normLang != langRes.Language {
				writeError(w, http.StatusForbidden, "default_language cannot be changed in demo mode")
				return
			}
			delete(req, "default_language")
		} else {
			req["default_language"] = normLang
		}
	}

	allowed := map[string]bool{
		"base_url":               true,
		"timezone":               true,
		"due_date_average_count": true,
		"currency_code":            true,
		"default_language":         !s.DemoMode,
		"default_label_print_mode": true,
		"default_printer_id":       true,
		"audit_interval_days":      true,
		"update_check_enabled":   !s.DemoMode && s.UpdateChecker != nil,
		"oidc_issuer":            !s.DemoMode,
		"oidc_client_id":         !s.DemoMode,
		"oidc_client_secret":     !s.DemoMode,
		"oidc_scopes":            !s.DemoMode,
		"oidc_groups_claim":      !s.DemoMode,
		"oidc_admin_group":       !s.DemoMode,
		"oidc_auto_provision":    !s.DemoMode,
		"oidc_force":             !s.DemoMode,
		"llm_provider":           !s.DemoMode,
		"llm_model":              !s.DemoMode,
		"llm_receipt_model":      !s.DemoMode,
		"llm_api_key":            !s.DemoMode,
		"llm_base_url":           !s.DemoMode,
	}

	if rawCur, hasCur := req["currency_code"]; hasCur {
		curStr, ok := rawCur.(string)
		if !ok {
			writeError(w, http.StatusUnprocessableEntity, "invalid currency_code")
			return
		}
		normCur, err := domain.NormalizeCurrencyCode(curStr)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
		req["currency_code"] = normCur
	}

	if rawMode, hasMode := req["default_label_print_mode"]; hasMode {
		modeStr, ok := rawMode.(string)
		if !ok {
			writeError(w, http.StatusUnprocessableEntity, "invalid default_label_print_mode")
			return
		}
		modeStr = strings.TrimSpace(modeStr)
		if !isValidLabelPrintMode(modeStr) {
			writeError(w, http.StatusUnprocessableEntity, "default_label_print_mode must be one of per_item, single, or none")
			return
		}
		req["default_label_print_mode"] = modeStr
	}

	clearDefaultPrinter := false
	if rawPrinter, hasPrinter := req["default_printer_id"]; hasPrinter {
		if rawPrinter == nil {
			clearDefaultPrinter = true
			delete(req, "default_printer_id")
		} else {
			num, ok := rawPrinter.(float64)
			if !ok {
				writeError(w, http.StatusUnprocessableEntity, "invalid default_printer_id")
				return
			}
			id := int64(num)
			if float64(id) != num || id <= 0 {
				writeError(w, http.StatusUnprocessableEntity, "invalid default_printer_id")
				return
			}
			if status, msg := s.validateDefaultPrinterSelection(r.Context(), id); status != 0 {
				if status == http.StatusInternalServerError {
					writeInternalError(w, "validate default printer", errors.New(msg))
				} else {
					writeError(w, status, msg)
				}
				return
			}
			req["default_printer_id"] = strconv.FormatInt(id, 10)
		}
	}

	if raw, has := req["audit_interval_days"]; has {
		num, ok := raw.(float64)
		if !ok {
			writeError(w, http.StatusUnprocessableEntity, "invalid audit_interval_days")
			return
		}
		n := int(num)
		if float64(n) != num || n < 0 || n > maxAuditIntervalDays {
			writeError(w, http.StatusUnprocessableEntity, "audit_interval_days must be an integer between 0 and 3650")
			return
		}
		req["audit_interval_days"] = strconv.Itoa(n)
	}

	if rawTZ, hasTZ := req["timezone"]; hasTZ {
		tzStr, ok := rawTZ.(string)
		if !ok {
			writeError(w, http.StatusUnprocessableEntity, "invalid timezone")
			return
		}
		tzStr = strings.TrimSpace(tzStr)
		if err := notify.ValidateTimezone(tzStr); err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
		req["timezone"] = tzStr
	}

	if !s.DemoMode {
		oidcCfg := s.oidcConfig(r.Context(), r)
		nextIssuer := oidcCfg.Issuer
		nextClientID := oidcCfg.ClientID
		nextForce := oidcCfg.Force
		explicitForce := false

		if v, ok := req["oidc_issuer"]; ok && v != nil {
			nextIssuer = strings.TrimSpace(fmt.Sprintf("%v", v))
		}
		if v, ok := req["oidc_client_id"]; ok && v != nil {
			nextClientID = strings.TrimSpace(fmt.Sprintf("%v", v))
		}
		if v, ok := req["oidc_force"]; ok && v != nil {
			nextForce = strings.EqualFold(strings.TrimSpace(fmt.Sprintf("%v", v)), "true")
			explicitForce = true
		}

		nextEnabled := nextIssuer != "" && nextClientID != ""
		if nextForce && !nextEnabled {
			if explicitForce {
				writeError(w, http.StatusUnprocessableEntity, "configure OIDC issuer and client ID before forcing OIDC")
				return
			}
			req["oidc_force"] = "false"
		} else if explicitForce {
			if nextForce {
				req["oidc_force"] = "true"
			} else {
				req["oidc_force"] = "false"
			}
		}
	}

	tzChanged := false
	if clearDefaultPrinter {
		if err := s.deleteSetting(r.Context(), "default_printer_id"); err != nil {
			writeInternalError(w, "clear default printer setting", err)
			return
		}
	}
	for k, v := range req {
		if !allowed[k] || v == nil {
			continue
		}
		if k == "base_url" {
			normalized := normalizeBaseURL(fmt.Sprintf("%v", v))
			var err error
			if normalized == "" {
				err = s.deleteSetting(r.Context(), k)
			} else {
				err = s.setSetting(r.Context(), k, normalized)
			}
			if err != nil {
				writeInternalError(w, "update setting", err)
				return
			}
			continue
		}
		if k == "timezone" {
			tzStr := strings.TrimSpace(fmt.Sprintf("%v", v))
			if tzStr != s.getSetting(r.Context(), "timezone", "", "") {
				tzChanged = true
			}
			var err error
			if tzStr == "" {
				err = s.deleteSetting(r.Context(), k)
			} else {
				err = s.setSetting(r.Context(), k, tzStr)
			}
			if err != nil {
				writeInternalError(w, "update setting", err)
				return
			}
			continue
		}
		if k == "oidc_scopes" {
			normalized := strings.Join(strings.Fields(fmt.Sprintf("%v", v)), " ")
			var err error
			if normalized == "" {
				err = s.deleteSetting(r.Context(), k)
			} else {
				err = s.setSetting(r.Context(), k, normalized)
			}
			if err != nil {
				writeInternalError(w, "update setting", err)
				return
			}
			continue
		}
		if k == "oidc_groups_claim" || k == "oidc_admin_group" {
			normalized := strings.TrimSpace(fmt.Sprintf("%v", v))
			var err error
			if normalized == "" {
				err = s.deleteSetting(r.Context(), k)
			} else {
				err = s.setSetting(r.Context(), k, normalized)
			}
			if err != nil {
				writeInternalError(w, "update setting", err)
				return
			}
			continue
		}
		if err := s.setSetting(r.Context(), k, fmt.Sprintf("%v", v)); err != nil {
			writeInternalError(w, "update setting", err)
			return
		}
	}
	if tzChanged {
		s.notifyPrefsChanged(r.Context())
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

func todayUTC() time.Time {
	now := time.Now().UTC()
	return time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
}
