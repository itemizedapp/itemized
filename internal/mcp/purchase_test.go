package mcp

import (
	"strings"
	"testing"

	"itemized/internal/api"
)

// TestPurchaseItemRequiredCustomField verifies that purchase_item enforces
// required item custom fields and applies the sent values. Moved from the
// deleted shared_items_test.go, which tested the removed PurchaseItem method.
func TestPurchaseItemRequiredCustomField(t *testing.T) {
	srv, user := setupTestServer(t)
	d := &toolDeps{server: srv}
	ctx := authCtx(user)
	now := "2026-01-01T00:00:00Z"

	// Mark an item-scoped boolean field as required on category 1.
	if _, err := srv.DB.ExecContext(ctx, `INSERT INTO category_custom_fields (category_id, key, name, scope, field_type, required, created_at, updated_at) VALUES (1, 'tested', 'Tested', 'item', 'boolean', 1, ?, ?)`, now, now); err != nil {
		t.Fatalf("seed required field: %v", err)
	}

	// Purchase without the required custom field: error, no items created.
	if _, _, err := d.purchaseItem(ctx, nil, purchaseItemInput{ProductID: 1, Quantity: 2}); err == nil {
		t.Fatal("expected error purchasing without required custom field")
	} else if !strings.Contains(err.Error(), "required") {
		t.Fatalf("expected required-field error, got %q", err.Error())
	}
	var count int
	if err := srv.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM items WHERE product_id = 1`).Scan(&count); err != nil {
		t.Fatalf("count items: %v", err)
	}
	if count != 1 { // only the seeded item exists
		t.Fatalf("expected no new items after failed purchase, got %d total", count)
	}

	// Purchase with the required custom field succeeds.
	_, out, err := d.purchaseItem(ctx, nil, purchaseItemInput{
		ProductID:    1,
		Quantity:     2,
		CustomFields: map[string]any{"tested": true},
	})
	if err != nil {
		t.Fatalf("purchase with required custom field: %v", err)
	}
	items := out.(map[string]any)["items"].([]api.Item)
	if len(items) != 2 {
		t.Fatalf("expected 2 purchased items, got %d", len(items))
	}
	for _, it := range items {
		if it.CustomFields["tested"] != true {
			t.Fatalf("expected custom field tested=true on item %d, got %+v", it.ID, it.CustomFields)
		}
	}
	if err := srv.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM items WHERE product_id = 1`).Scan(&count); err != nil {
		t.Fatalf("count items: %v", err)
	}
	if count != 3 {
		t.Fatalf("expected 3 total items after successful purchase, got %d", count)
	}
}
