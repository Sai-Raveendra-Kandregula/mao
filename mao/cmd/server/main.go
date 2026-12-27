package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"mao/internal/api"
	"mao/internal/db"
	"mao/internal/media"
	"mao/internal/mediainfo"
	"mao/internal/scanner"
	"mao/internal/tmdb"
)

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	dbPath := os.Getenv("DB_PATH")
	if dbPath == "" {
		dbPath = "./data/mao.db"
	}

	mediaDir := os.Getenv("MEDIA_DIR")
	if mediaDir == "" {
		mediaDir = "./data/images"
	}

	log.Printf("Starting Mao Media Backend on :%s", port)
	log.Printf("Database path: %s", dbPath)
	log.Printf("Media directory: %s", mediaDir)

	if os.Getenv("TMDB_TOKEN") == "" {
		log.Printf("WARNING: TMDB_TOKEN environment variable is not set. Sync operations from TMDB will fail until provided.")
	}

	// 1. Initialize SQLite database (modernc.org/sqlite)
	database, err := db.Open(dbPath)
	if err != nil {
		log.Fatalf("Failed to initialize database: %v", err)
	}
	defer database.Close()

	// 2. Initialize media storage
	mediaStore, err := media.NewStorage(mediaDir)
	if err != nil {
		log.Fatalf("Failed to initialize media storage: %v", err)
	}

	// 3. Initialize TMDB client (token read from TMDB_TOKEN env var)
	tmdbClient, err := tmdb.NewClient()
	if err != nil {
		log.Printf("TMDB client initialized with warning: %v", err)
	}

	// 4. Setup API server and router with Gin and kin-openapi
	server := api.NewServer(database, mediaStore, tmdbClient)

	// 5. Initialize MediaInfo inspector, scanner, and filesystem watcher
	miInspector := mediainfo.NewInspector()
	scannerService := scanner.NewScanner(database, miInspector, tmdbClient, server.SyncMovie)
	scannerService.SetSyncShowFunc(server.SyncShowSeason)
	watcherService, err := scanner.NewWatcher(scannerService, database)
	if err != nil {
		log.Printf("Warning: failed to initialize filesystem watcher: %v", err)
	} else {
		if err := watcherService.Start(context.Background()); err != nil {
			log.Printf("Warning: failed to start filesystem watcher: %v", err)
		}
		defer watcherService.Stop()
	}
	server.SetScannerAndWatcher(scannerService, watcherService)

	router, err := api.SetupRouter(server, mediaDir)
	if err != nil {
		log.Fatalf("Failed to setup router: %v", err)
	}

	// 6. Start listening with timeouts and graceful shutdown
	sigCtx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	// Periodically purge expired sessions so the sessions table stays bounded
	go func() {
		ticker := time.NewTicker(time.Hour)
		defer ticker.Stop()
		for {
			select {
			case <-sigCtx.Done():
				return
			case <-ticker.C:
				if n, err := database.DeleteExpiredSessions(sigCtx); err != nil {
					log.Printf("Warning: failed to purge expired sessions: %v", err)
				} else if n > 0 {
					log.Printf("Purged %d expired session(s)", n)
				}
			}
		}
	}()

	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           router,
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
		WriteTimeout:      0, // keep open for long-running video streams
	}

	go func() {
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("Server terminated with error: %v", err)
		}
	}()

	<-sigCtx.Done()
	log.Printf("Shutting down gracefully...")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("Warning: graceful shutdown error: %v", err)
	}
}
