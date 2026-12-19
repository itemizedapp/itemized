// Package media provides opaque blob storage for user-uploaded media such as
// custom field images. Blob bytes live outside SQLite behind a small BlobStore
// interface with a sharded local-disk implementation and an in-memory test
// implementation.
package media

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

// BlobStore stores raw media bytes keyed by an opaque ID.
type BlobStore interface {
	Put(ctx context.Context, id string, r io.Reader) (int64, error)
	Open(ctx context.Context, id string) (io.ReadCloser, error)
	Delete(ctx context.Context, id string) error
}

// ErrNotFound is returned when a blob does not exist in the store.
var ErrNotFound = errors.New("media: blob not found")

var idPattern = regexp.MustCompile(`^[a-f0-9]{32}$`)

// NewID generates a cryptographically random 128-bit lowercase hex ID.
func NewID() (string, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", fmt.Errorf("media: generate id: %w", err)
	}
	return hex.EncodeToString(b[:]), nil
}

// IsValidID reports whether id is a well-formed opaque media identifier.
func IsValidID(id string) bool {
	return idPattern.MatchString(id)
}

// ValidateID returns an error if id is not a well-formed media identifier.
func ValidateID(id string) error {
	if !IsValidID(id) {
		return fmt.Errorf("media: invalid blob id")
	}
	return nil
}

// DiskStore stores blobs as sharded files under a root directory.
type DiskStore struct {
	root string
}

// NewDiskStore creates a DiskStore rooted at root, creating the directory if
// needed.
func NewDiskStore(root string) (*DiskStore, error) {
	if strings.TrimSpace(root) == "" {
		return nil, errors.New("media: disk store root is required")
	}
	if err := os.MkdirAll(root, 0o755); err != nil {
		return nil, fmt.Errorf("media: create root: %w", err)
	}
	return &DiskStore{root: root}, nil
}

// Root returns the configured root directory.
func (d *DiskStore) Root() string { return d.root }

func (d *DiskStore) blobPath(id string) (string, error) {
	if err := ValidateID(id); err != nil {
		return "", err
	}
	return filepath.Join(d.root, id[:2], id), nil
}

// Put writes r atomically to the sharded path for id, returning bytes written.
func (d *DiskStore) Put(ctx context.Context, id string, r io.Reader) (int64, error) {
	if err := ctx.Err(); err != nil {
		return 0, err
	}
	path, err := d.blobPath(id)
	if err != nil {
		return 0, err
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return 0, fmt.Errorf("media: create shard dir: %w", err)
	}
	tmp, err := os.CreateTemp(dir, ".tmp-*")
	if err != nil {
		return 0, fmt.Errorf("media: create temp file: %w", err)
	}
	tmpName := tmp.Name()
	cleanup := func() {
		_ = tmp.Close()
		_ = os.Remove(tmpName)
	}
	n, copyErr := io.Copy(tmp, r)
	if copyErr != nil {
		cleanup()
		return n, fmt.Errorf("media: write blob: %w", copyErr)
	}
	if syncErr := tmp.Sync(); syncErr != nil {
		cleanup()
		return n, fmt.Errorf("media: sync blob: %w", syncErr)
	}
	if closeErr := tmp.Close(); closeErr != nil {
		_ = os.Remove(tmpName)
		return n, fmt.Errorf("media: close blob: %w", closeErr)
	}
	if err := os.Rename(tmpName, path); err != nil {
		_ = os.Remove(tmpName)
		return n, fmt.Errorf("media: finalize blob: %w", err)
	}
	return n, nil
}

// Open opens the blob for reading.
func (d *DiskStore) Open(ctx context.Context, id string) (io.ReadCloser, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	path, err := d.blobPath(id)
	if err != nil {
		return nil, err
	}
	f, err := os.Open(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("media: open blob: %w", err)
	}
	return f, nil
}

// Delete removes the blob. Missing blobs are not an error.
func (d *DiskStore) Delete(ctx context.Context, id string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	path, err := d.blobPath(id)
	if err != nil {
		return err
	}
	if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("media: delete blob: %w", err)
	}
	return nil
}

// SweepUnknown deletes files on disk that are not in knownIDs and whose
// modification time is older than minAge. It is intended for startup/periodic
// orphan cleanup after a crash between blob write and metadata insert.
func (d *DiskStore) SweepUnknown(knownIDs map[string]bool, minAge time.Duration) (int, error) {
	cutoff := time.Now().Add(-minAge)
	removed := 0
	shards, err := os.ReadDir(d.root)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return 0, nil
		}
		return 0, err
	}
	for _, shard := range shards {
		if !shard.IsDir() || len(shard.Name()) != 2 {
			continue
		}
		shardDir := filepath.Join(d.root, shard.Name())
		entries, err := os.ReadDir(shardDir)
		if err != nil {
			continue
		}
		for _, e := range entries {
			if e.IsDir() {
				continue
			}
			name := e.Name()
			if strings.HasPrefix(name, ".tmp-") {
				continue
			}
			if !IsValidID(name) || knownIDs[name] {
				continue
			}
			info, err := e.Info()
			if err != nil || info.ModTime().After(cutoff) {
				continue
			}
			if err := os.Remove(filepath.Join(shardDir, name)); err == nil {
				removed++
			}
		}
	}
	return removed, nil
}

// MemoryStore stores blobs in memory for tests and embedded consumers.
type MemoryStore struct {
	mu    sync.RWMutex
	blobs map[string][]byte
}

// NewMemoryStore creates an empty MemoryStore.
func NewMemoryStore() *MemoryStore {
	return &MemoryStore{blobs: make(map[string][]byte)}
}

func (m *MemoryStore) Put(ctx context.Context, id string, r io.Reader) (int64, error) {
	if err := ctx.Err(); err != nil {
		return 0, err
	}
	if err := ValidateID(id); err != nil {
		return 0, err
	}
	data, err := io.ReadAll(r)
	if err != nil {
		return 0, err
	}
	m.mu.Lock()
	m.blobs[id] = data
	m.mu.Unlock()
	return int64(len(data)), nil
}

func (m *MemoryStore) Open(ctx context.Context, id string) (io.ReadCloser, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if err := ValidateID(id); err != nil {
		return nil, err
	}
	m.mu.RLock()
	data, ok := m.blobs[id]
	m.mu.RUnlock()
	if !ok {
		return nil, ErrNotFound
	}
	return io.NopCloser(bytes.NewReader(data)), nil
}

func (m *MemoryStore) Delete(ctx context.Context, id string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if err := ValidateID(id); err != nil {
		return err
	}
	m.mu.Lock()
	delete(m.blobs, id)
	m.mu.Unlock()
	return nil
}
