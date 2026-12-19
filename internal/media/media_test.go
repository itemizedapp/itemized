package media

import (
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func testStoreContract(t *testing.T, store BlobStore) {
	t.Helper()
	ctx := context.Background()
	id, err := NewID()
	if err != nil {
		t.Fatal(err)
	}
	if !IsValidID(id) {
		t.Fatalf("generated id %q failed validation", id)
	}
	payload := []byte("hello image bytes")
	n, err := store.Put(ctx, id, bytes.NewReader(payload))
	if err != nil {
		t.Fatalf("Put: %v", err)
	}
	if n != int64(len(payload)) {
		t.Fatalf("Put wrote %d, want %d", n, len(payload))
	}
	rc, err := store.Open(ctx, id)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	got, err := io.ReadAll(rc)
	_ = rc.Close()
	if err != nil {
		t.Fatalf("ReadAll: %v", err)
	}
	if !bytes.Equal(got, payload) {
		t.Fatalf("got %q, want %q", got, payload)
	}
	if err := store.Delete(ctx, id); err != nil {
		t.Fatalf("Delete: %v", err)
	}
	if _, err := store.Open(ctx, id); !errors.Is(err, ErrNotFound) {
		t.Fatalf("Open after delete: got %v, want ErrNotFound", err)
	}
	if err := store.Delete(ctx, id); err != nil {
		t.Fatalf("Delete missing: %v", err)
	}
}

func TestMemoryStoreContract(t *testing.T) {
	testStoreContract(t, NewMemoryStore())
}

func TestDiskStoreContract(t *testing.T) {
	store, err := NewDiskStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	testStoreContract(t, store)
}

func TestInvalidIDsRejected(t *testing.T) {
	ctx := context.Background()
	store, err := NewDiskStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	mem := NewMemoryStore()
	bad := []string{
		"",
		"../etc/passwd",
		"../../abc",
		"ABCDEF0123456789abcdef0123456789",
		"0123456789abcdef0123456789abc",
		"0123456789abcdef0123456789abcde",
		"0123456789abcdef0123456789abcdeg",
		"aa/bb",
	}
	for _, id := range bad {
		if IsValidID(id) {
			t.Errorf("IsValidID(%q) = true, want false", id)
		}
		if _, err := store.Put(ctx, id, bytes.NewReader([]byte("x"))); err == nil {
			t.Errorf("DiskStore.Put(%q) succeeded, want error", id)
		}
		if _, err := store.Open(ctx, id); err == nil {
			t.Errorf("DiskStore.Open(%q) succeeded, want error", id)
		}
		if err := store.Delete(ctx, id); err == nil {
			t.Errorf("DiskStore.Delete(%q) succeeded, want error", id)
		}
		if _, err := mem.Put(ctx, id, bytes.NewReader([]byte("x"))); err == nil {
			t.Errorf("MemoryStore.Put(%q) succeeded, want error", id)
		}
		if _, err := mem.Open(ctx, id); err == nil {
			t.Errorf("MemoryStore.Open(%q) succeeded, want error", id)
		}
		if err := mem.Delete(ctx, id); err == nil {
			t.Errorf("MemoryStore.Delete(%q) succeeded, want error", id)
		}
	}
}

func TestDiskStoreMissingBlob(t *testing.T) {
	store, err := NewDiskStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	id, _ := NewID()
	if _, err := store.Open(context.Background(), id); !errors.Is(err, ErrNotFound) {
		t.Fatalf("Open missing: got %v, want ErrNotFound", err)
	}
}

func TestDiskStoreShardedLayoutAndSweep(t *testing.T) {
	root := t.TempDir()
	store, err := NewDiskStore(root)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	id, _ := NewID()
	if _, err := store.Put(ctx, id, bytes.NewReader([]byte("abc"))); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(root, id[:2], id)
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("expected sharded file at %s: %v", path, err)
	}

	oldID, _ := NewID()
	oldPath := filepath.Join(root, oldID[:2], oldID)
	if err := os.MkdirAll(filepath.Dir(oldPath), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(oldPath, []byte("old"), 0o644); err != nil {
		t.Fatal(err)
	}
	oldTime := time.Now().Add(-48 * time.Hour)
	if err := os.Chtimes(oldPath, oldTime, oldTime); err != nil {
		t.Fatal(err)
	}

	known := map[string]bool{id: true}
	n, err := store.SweepUnknown(known, 24*time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	if n != 1 {
		t.Fatalf("SweepUnknown removed %d, want 1", n)
	}
	if _, err := os.Stat(oldPath); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("old unknown blob still exists: %v", err)
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("known blob was removed: %v", err)
	}
}
