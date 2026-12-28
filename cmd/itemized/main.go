package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"itemized/internal/api"
	"itemized/internal/basepath"
	"itemized/internal/db"
	"itemized/internal/demo"
	"itemized/internal/media"
	"itemized/internal/mcp"
	"itemized/internal/notify"
	"itemized/internal/updates"
	"itemized/web"
)

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	dbPath := os.Getenv("DB_PATH")
	if dbPath == "" {
		dbPath = "/data/itemized.db"
	}

	conn, err := db.Open(dbPath)
	if err != nil {
		log.Fatalf("failed to open database %s: %v", dbPath, err)
	}
	defer conn.Close()

	staticFS, err := web.DistFS()
	if err != nil {
		log.Fatalf("failed to load embedded web assets: %v", err)
	}

	srv := api.NewServer(conn, staticFS)
	srv.MCPOAuthEnabled = strings.EqualFold(strings.TrimSpace(os.Getenv("MCP_OAUTH_ENABLED")), "true")
	if v := web.AppVersion(); v != "" {
		srv.AppVersion = v
	}

	mediaMaxFileSize := media.DefaultMaxFileSize
	if raw := strings.TrimSpace(os.Getenv("MEDIA_MAX_FILE_SIZE")); raw != "" {
		parsed, err := media.ParseByteSize(raw)
		if err != nil {
			log.Fatalf("invalid MEDIA_MAX_FILE_SIZE %q: %v", raw, err)
		}
		mediaMaxFileSize = parsed
	}
	mediaPath := strings.TrimSpace(os.Getenv("MEDIA_PATH"))
	if mediaPath == "" {
		mediaPath = filepath.Join(filepath.Dir(dbPath), "media")
	}
	mediaStore, err := media.NewDiskStore(mediaPath)
	if err != nil {
		log.Fatalf("failed to initialize media store at %s: %v", mediaPath, err)
	}
	srv.MediaStore = mediaStore
	srv.MediaMaxFileSize = mediaMaxFileSize

	basePath, err := basepath.Normalize(os.Getenv("BASE_PATH"))
	if err != nil {
		log.Fatalf("invalid BASE_PATH %q: %v", os.Getenv("BASE_PATH"), err)
	}
	srv.BasePath = basePath
	srv.TrustIngressHeader = strings.EqualFold(strings.TrimSpace(os.Getenv("TRUST_INGRESS_HEADER")), "true")
	haConfig, err := api.ParseHAConfig(os.Getenv("AUTH_MODE"), os.Getenv("HA_TRUSTED_PROXIES"), os.Getenv("HA_APP_SLUG"))
	if err != nil {
		log.Fatalf("invalid Home Assistant auth configuration: %v", err)
	}
	srv.AuthMode = haConfig.AuthMode
	srv.HATrustedProxies = haConfig.TrustedProxies
	srv.HAAppSlug = haConfig.AppSlug
	srv.WarnShadowedBaseURL(context.Background())

	bgCtx, bgCancel := context.WithCancel(context.Background())
	defer bgCancel()

	go func() {
		runCleanup := func() {
			if err := srv.CleanupOrphanMedia(bgCtx, 24*time.Hour); err != nil && bgCtx.Err() == nil {
				log.Printf("orphan media cleanup failed: %v", err)
			}
		}
		runCleanup()
		ticker := time.NewTicker(6 * time.Hour)
		defer ticker.Stop()
		for {
			select {
			case <-bgCtx.Done():
				return
			case <-ticker.C:
				runCleanup()
			}
		}
	}()

	demoMode := strings.EqualFold(strings.TrimSpace(os.Getenv("DEMO_MODE")), "true")
	if demoMode {
		interval := demo.DefaultResetInterval
		if raw := strings.TrimSpace(os.Getenv("DEMO_RESET_INTERVAL")); raw != "" {
			if d, err := time.ParseDuration(raw); err == nil && d > 0 {
				interval = d
			} else {
				log.Printf("invalid DEMO_RESET_INTERVAL %q, falling back to %s", raw, demo.DefaultResetInterval)
			}
		}
		demoMgr, err := demo.NewManager(conn, interval)
		if err != nil {
			log.Fatalf("failed to initialize demo mode: %v", err)
		}
		srv.EnableDemoMode(demoMgr)
		demoMgr.Start(bgCtx)
		log.Printf("Demo mode enabled (reset interval: %s, next reset: %s)", interval, demoMgr.NextResetAt().Format(time.RFC3339))
	} else {
		sched := notify.NewScheduler(srv.NotifyStore, srv.NotifyDispatcher)
		sched.Start(bgCtx)
		log.Printf("Notification digest scheduler started (timezone: %s)", notify.LocalTimezoneName())

		disableUpdateCheck := strings.EqualFold(strings.TrimSpace(os.Getenv("DISABLE_UPDATE_CHECK")), "true")
		installMethod := updates.DetectInstallMethod(srv.AuthMode, srv.HAAppSlug, updates.OSFileExists)
		checker := updates.NewChecker(conn, srv.AppVersion, installMethod, disableUpdateCheck)
		srv.UpdateChecker = checker
		checker.Start(bgCtx)
	}

	// After all configuration: the handler reads the app version when built.
	srv.MCPHandler = mcp.NewHandler(srv)

	httpServer := &http.Server{
		Addr:              ":" + port,
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		log.Printf("Itemized listening on :%s (db: %s)", port, dbPath)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("http server error: %v", err)
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh

	bgCancel()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = httpServer.Shutdown(ctx)
}
