package scanner

import (
	"context"
	"log"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"
	"mao/internal/db"
)

type Watcher struct {
	fsWatcher *fsnotify.Watcher
	scanner   *Scanner
	db        *db.DB

	mu          sync.Mutex
	stopCh      chan struct{}
	debouncers  map[string]*time.Timer
	libMap      map[string]int // watched directory path -> library ID
}

func NewWatcher(scanner *Scanner, database *db.DB) (*Watcher, error) {
	fsw, err := fsnotify.NewWatcher()
	if err != nil {
		return nil, err
	}

	return &Watcher{
		fsWatcher:  fsw,
		scanner:    scanner,
		db:         database,
		stopCh:     make(chan struct{}),
		debouncers: make(map[string]*time.Timer),
		libMap:     make(map[string]int),
	}, nil
}

func (w *Watcher) Start(ctx context.Context) error {
	// Add all enabled libraries to watch list
	libs, err := w.db.ListLibraries(ctx)
	if err == nil {
		for _, lib := range libs {
			if lib.Enabled {
				_ = w.AddPath(lib.ID, lib.Path)
			}
		}
	}

	go w.eventLoop()
	return nil
}

func (w *Watcher) Stop() {
	close(w.stopCh)
	_ = w.fsWatcher.Close()
}

func (w *Watcher) AddPath(libraryID int, rootPath string) error {
	w.mu.Lock()
	defer w.mu.Unlock()

	return filepath.Walk(rootPath, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return nil
		}
		if info.IsDir() {
			base := filepath.Base(path)
			if stringsHasPrefix(base, ".") {
				return filepath.SkipDir
			}
			if err := w.fsWatcher.Add(path); err == nil {
				w.libMap[path] = libraryID
			}
		}
		return nil
	})
}

func (w *Watcher) RemovePath(rootPath string) {
	w.mu.Lock()
	defer w.mu.Unlock()

	for watchedPath := range w.libMap {
		if stringsHasPrefix(watchedPath, rootPath) {
			_ = w.fsWatcher.Remove(watchedPath)
			delete(w.libMap, watchedPath)
		}
	}
}

func (w *Watcher) eventLoop() {
	for {
		select {
		case <-w.stopCh:
			return

		case err, ok := <-w.fsWatcher.Errors:
			if !ok {
				return
			}
			log.Printf("[Watcher] fsnotify error: %v", err)

		case event, ok := <-w.fsWatcher.Events:
			if !ok {
				return
			}
			w.handleEvent(event)
		}
	}
}

func (w *Watcher) handleEvent(event fsnotify.Event) {
	filePath := event.Name

	// 1. Directory created: recursively add to watcher
	if event.Has(fsnotify.Create) {
		if fi, err := os.Stat(filePath); err == nil && fi.IsDir() {
			w.mu.Lock()
			libID := w.findLibraryID(filePath)
			w.mu.Unlock()
			if libID > 0 {
				_ = w.AddPath(libID, filePath)
			}
			return
		}
	}

	// 2. File removed or renamed: clean up DB record
	if event.Has(fsnotify.Remove) || event.Has(fsnotify.Rename) {
		if IsSupportedMediaFile(filePath) {
			_ = w.db.DeleteMediaFileByPath(context.Background(), filePath)
		}
		return
	}

	// 3. File created or written: debounce and process when write completes
	if (event.Has(fsnotify.Create) || event.Has(fsnotify.Write)) && IsSupportedMediaFile(filePath) {
		w.mu.Lock()
		libID := w.findLibraryID(filePath)
		if libID == 0 {
			w.mu.Unlock()
			return
		}

		if timer, exists := w.debouncers[filePath]; exists {
			timer.Stop()
		}

		// Wait 4 seconds after last write event to allow file writes to settle
		w.debouncers[filePath] = time.AfterFunc(4*time.Second, func() {
			w.mu.Lock()
			delete(w.debouncers, filePath)
			w.mu.Unlock()

			// Check file size stability
			if isFileSizeStable(filePath, 2*time.Second) {
				log.Printf("[Watcher] FS Event: Scraping and inspecting %q", filePath)
				_ = w.scanner.ProcessFile(context.Background(), libID, filePath)
			}
		})
		w.mu.Unlock()
	}
}

func (w *Watcher) findLibraryID(path string) int {
	dir := filepath.Dir(path)
	for d := dir; d != "" && d != "." && d != "/"; d = filepath.Dir(d) {
		if id, ok := w.libMap[d]; ok {
			return id
		}
	}
	return 0
}

func isFileSizeStable(filePath string, checkInterval time.Duration) bool {
	fi1, err := os.Stat(filePath)
	if err != nil {
		return false
	}
	if fi1.Size() == 0 {
		return false
	}

	time.Sleep(checkInterval)

	fi2, err := os.Stat(filePath)
	if err != nil {
		return false
	}

	return fi1.Size() == fi2.Size()
}

func stringsHasPrefix(s, prefix string) bool {
	return len(s) >= len(prefix) && s[:len(prefix)] == prefix
}
