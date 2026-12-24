package mcp

import (
	"context"
	"sync"
	"testing"

	"itemized/internal/api"
	"itemized/internal/auth"
	"itemized/internal/printer"
)

// recordingDriver records Print calls so tests can assert that no label print
// job was queued.
type recordingDriver struct {
	mu     sync.Mutex
	prints int
}

func (d *recordingDriver) Print(_ context.Context, _ printer.PrinterConfig, _ *printer.RenderedLabel) error {
	d.mu.Lock()
	d.prints++
	d.mu.Unlock()
	return nil
}

func (d *recordingDriver) MediaReady(_ context.Context, _ string) (string, error) {
	return "om_label_62x29mm", nil
}

func (d *recordingDriver) count() int {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.prints
}

// setupPrintingServer seeds a per_item product and an enabled printer backed
// by a recording driver, so any label print job would be observable.
func setupPrintingServer(t *testing.T) (*api.Server, *auth.User, *recordingDriver) {
	t.Helper()
	srv, user := setupTestServer(t)
	drv := &recordingDriver{}
	srv.Printer.RegisterDriver(printer.DriverIPPPDF, drv)
	ctx := context.Background()
	now := "2026-01-01T00:00:00Z"
	if _, err := srv.DB.ExecContext(ctx, `UPDATE products SET label_print_mode = 'per_item' WHERE id = 1`); err != nil {
		t.Fatalf("set per_item print mode: %v", err)
	}
	if _, err := srv.DB.ExecContext(ctx, `INSERT INTO printers (name, driver, endpoint, enabled, created_at, updated_at) VALUES ('Test', 'ipp_pdf', 'ipp://test.local/printers/test', 1, ?, ?)`, now, now); err != nil {
		t.Fatalf("seed printer: %v", err)
	}
	return srv, user, drv
}

// TestCreateItemsToolDoesNotPrint verifies that create_items queues no print
// job even for a per_item product with an active printer (task 3.2).
func TestCreateItemsToolDoesNotPrint(t *testing.T) {
	srv, user, drv := setupPrintingServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	if _, _, err := d.createItems(ctx, nil, createItemsInput{ProductID: 1, Quantity: 2}); err != nil {
		t.Fatalf("createItems: %v", err)
	}
	if n := drv.count(); n != 0 {
		t.Fatalf("expected no print jobs, got %d", n)
	}
}

// TestPurchaseItemToolDoesNotPrint verifies the same for purchase_item.
func TestPurchaseItemToolDoesNotPrint(t *testing.T) {
	srv, user, drv := setupPrintingServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	if _, _, err := d.purchaseItem(ctx, nil, purchaseItemInput{ProductID: 1, Quantity: 2}); err != nil {
		t.Fatalf("purchaseItem: %v", err)
	}
	if n := drv.count(); n != 0 {
		t.Fatalf("expected no print jobs, got %d", n)
	}
}

// TestOpenItemToolDoesNotPrint verifies that open_item queues no reprint even
// when the due date changes on a per_item product (task 3.5).
func TestOpenItemToolDoesNotPrint(t *testing.T) {
	srv, user, drv := setupPrintingServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)

	// Make opening change the due date (the open rule keeps the earlier of
	// today+days and the existing date, so the existing date must be later),
	// so the REST route would reprint.
	if _, err := srv.DB.ExecContext(ctx, `UPDATE products SET default_due_days_on_open = 5 WHERE id = 1`); err != nil {
		t.Fatalf("set default_due_days_on_open: %v", err)
	}
	if _, err := srv.DB.ExecContext(ctx, `UPDATE items SET due_on_date = '2027-06-01' WHERE id = 1`); err != nil {
		t.Fatalf("set future due date: %v", err)
	}

	if _, _, err := d.openItem(ctx, nil, itemIDInput{ID: 1}); err != nil {
		t.Fatalf("openItem: %v", err)
	}
	if n := drv.count(); n != 0 {
		t.Fatalf("expected no print jobs, got %d", n)
	}
}

// TestTransferItemToolDoesNotPrint verifies that transfer_item queues no
// reprint even when a freezer transfer changes the due date on a per_item
// product (task 3.5).
func TestTransferItemToolDoesNotPrint(t *testing.T) {
	srv, user, drv := setupPrintingServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)
	now := "2026-01-01T00:00:00Z"

	// A freezer target and a freeze rule, so the transfer changes the due date
	// and the REST route would reprint.
	if _, err := srv.DB.ExecContext(ctx, `INSERT INTO locations (id, name, is_freezer, created_at, updated_at) VALUES (2, 'Freezer', 1, ?, ?)`, now, now); err != nil {
		t.Fatalf("seed freezer: %v", err)
	}
	if _, err := srv.DB.ExecContext(ctx, `UPDATE products SET default_due_days_on_freeze = 10 WHERE id = 1`); err != nil {
		t.Fatalf("set default_due_days_on_freeze: %v", err)
	}

	if _, _, err := d.transferItem(ctx, nil, transferItemInput{ID: 1, LocationID: 2}); err != nil {
		t.Fatalf("transferItem: %v", err)
	}
	if n := drv.count(); n != 0 {
		t.Fatalf("expected no print jobs, got %d", n)
	}
}
