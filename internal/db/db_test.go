package db

import (
	"database/sql"
	"fmt"
	"io/fs"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"testing"
)

func TestOpenMigrateAndIdempotency(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "itemized.db")

	conn, err := Open(dbPath)
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer conn.Close()

	// Re-running Migrate must be idempotent.
	if err := Migrate(conn); err != nil {
		t.Fatalf("second Migrate failed: %v", err)
	}

	// Verify all 12 core tables exist.
	tables := []string{
		"users", "sessions", "settings", "categories", "locations",
		"products", "product_merges", "variants", "barcodes", "items", "printers", "label_templates",
	}
	for _, tbl := range tables {
		var name string
		err := conn.QueryRow(`SELECT name FROM sqlite_master WHERE type='table' AND name=?`, tbl).Scan(&name)
		if err != nil {
			t.Fatalf("expected table %q to exist: %v", tbl, err)
		}
	}

	// Verify WAL mode and foreign_keys are active.
	var fk int
	if err := conn.QueryRow(`PRAGMA foreign_keys`).Scan(&fk); err != nil || fk != 1 {
		t.Fatalf("expected foreign_keys=1, got %d (err=%v)", fk, err)
	}
	var jm string
	if err := conn.QueryRow(`PRAGMA journal_mode`).Scan(&jm); err != nil || jm != "wal" {
		t.Fatalf("expected journal_mode=wal, got %q (err=%v)", jm, err)
	}

	// Verify users.theme column defaults to 'system' and enforces valid theme values.
	now := NowUTC()
	if _, err := conn.Exec(`
		INSERT INTO users (email, password_hash, role, created_at, updated_at)
		VALUES ('theme-check@example.com', 'hash', 'member', ?, ?)
	`, now, now); err != nil {
		t.Fatalf("insert user without explicit theme: %v", err)
	}
	var theme string
	if err := conn.QueryRow(`SELECT theme FROM users WHERE email = 'theme-check@example.com'`).Scan(&theme); err != nil || theme != "system" {
		t.Fatalf("expected default theme 'system', got %q (err=%v)", theme, err)
	}
	if _, err := conn.Exec(`UPDATE users SET theme = 'sepia' WHERE email = 'theme-check@example.com'`); err == nil {
		t.Fatalf("expected CHECK constraint error for invalid theme value")
	}
}

func TestForeignKeysAndFTSTriggers(t *testing.T) {
	conn, err := Open(":memory:")
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer conn.Close()

	now := NowUTC()

	// Foreign key enforcement: inserting a product with non-existent category must fail.
	if _, err := conn.Exec(`
		INSERT INTO products (name, category_id, default_location_id, created_at, updated_at)
		VALUES ('Orphan', 999, 999, ?, ?)
	`, now, now); err == nil {
		t.Fatalf("expected FK violation inserting product with missing category/location")
	}

	res, err := conn.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Snacks', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert category: %v", err)
	}
	catID, _ := res.LastInsertId()

	res, err = conn.Exec(`INSERT INTO locations (name, legacy_uuid, is_freezer, created_at, updated_at) VALUES ('Pantry', '11111111-1111-1111-1111-111111111111', 0, ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert location: %v", err)
	}
	locID, _ := res.LastInsertId()

	// Duplicate legacy_uuid must fail.
	if _, err := conn.Exec(`INSERT INTO locations (name, legacy_uuid, is_freezer, created_at, updated_at) VALUES ('Dup', '11111111-1111-1111-1111-111111111111', 0, ?, ?)`, now, now); err == nil {
		t.Fatalf("expected unique violation on duplicate legacy_uuid")
	}

	res, err = conn.Exec(`
		INSERT INTO products (name, category_id, default_location_id, created_at, updated_at)
		VALUES ('Nuts, Cashews, Whole', ?, ?, ?, ?)
	`, catID, locID, now, now)
	if err != nil {
		t.Fatalf("insert product: %v", err)
	}
	prodID, _ := res.LastInsertId()

	// FTS5 trigram substring search should match "cash".
	var foundID int64
	if err := conn.QueryRow(`SELECT rowid FROM products_fts WHERE products_fts MATCH '"cash"'`).Scan(&foundID); err != nil {
		t.Fatalf("expected FTS5 trigram match for 'cash': %v", err)
	}
	if foundID != prodID {
		t.Fatalf("expected rowid %d, got %d", prodID, foundID)
	}

	// Update trigger should re-index new name.
	if _, err := conn.Exec(`UPDATE products SET name = 'Nuts, Almonds, Roasted' WHERE id = ?`, prodID); err != nil {
		t.Fatalf("update product: %v", err)
	}
	var countOld int
	if err := conn.QueryRow(`SELECT COUNT(1) FROM products_fts WHERE products_fts MATCH '"cash"'`).Scan(&countOld); err != nil || countOld != 0 {
		t.Fatalf("expected old name 'cash' removed from FTS, got count=%d err=%v", countOld, err)
	}
	var countNew int
	if err := conn.QueryRow(`SELECT COUNT(1) FROM products_fts WHERE products_fts MATCH '"almo"'`).Scan(&countNew); err != nil || countNew != 1 {
		t.Fatalf("expected new name 'almo' indexed in FTS, got count=%d err=%v", countNew, err)
	}

	// Delete trigger should remove entry.
	if _, err := conn.Exec(`DELETE FROM products WHERE id = ?`, prodID); err != nil {
		t.Fatalf("delete product: %v", err)
	}
	if err := conn.QueryRow(`SELECT COUNT(1) FROM products_fts WHERE products_fts MATCH '"almo"'`).Scan(&countNew); err != nil || countNew != 0 {
		t.Fatalf("expected deleted product removed from FTS, got count=%d err=%v", countNew, err)
	}
}

func TestMigration007UniversalLabelPrinting(t *testing.T) {
	// 1. Fresh DB supports all 6 drivers and media columns.
	conn, err := Open(":memory:")
	if err != nil {
		t.Fatalf("Open fresh DB: %v", err)
	}
	defer conn.Close()

	now := NowUTC()
	for _, drv := range []string{"ipp_zpl", "raw_tcp_zpl", "ipp_pdf", "brother_ql_tcp", "tspl_tcp", "browser_pdf"} {
		if _, err := conn.Exec(`
			INSERT INTO printers (name, driver, endpoint, label_width_mm, label_height_mm, dpi, media_type, auto_detect_media, created_at, updated_at)
			VALUES (?, ?, '', 62, 29, 300, 'die_cut', 0, ?, ?)
		`, "Printer "+drv, drv, now, now); err != nil {
			t.Fatalf("insert driver %q failed: %v", drv, err)
		}
	}
	if _, err := conn.Exec(`INSERT INTO printers (name, driver, endpoint, created_at, updated_at) VALUES ('Bad', 'unknown_drv', '', ?, ?)`, now, now); err == nil {
		t.Fatalf("expected CHECK violation for invalid driver")
	}
	if _, err := conn.Exec(`INSERT INTO printers (name, driver, endpoint, media_type, created_at, updated_at) VALUES ('BadMedia', 'ipp_pdf', '', 'rolled', ?, ?)`, now, now); err == nil {
		t.Fatalf("expected CHECK violation for invalid media_type")
	}

	// 2. Upgraded DB migrates existing printers and clears legacy raw ZPL templates while preserving JSON templates.
	dbPath := filepath.Join(t.TempDir(), "upgrade.db")
	rawDB, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	defer rawDB.Close()

	if _, err := rawDB.Exec(`CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`); err != nil {
		t.Fatalf("create schema_migrations: %v", err)
	}
	for _, m := range []string{
		"001_initial.sql",
		"002_product_merges.sql",
		"003_user_theme.sql",
		"004_user_quick_actions.sql",
		"005_api_tokens.sql",
		"006_notifications.sql",
	} {
		body, err := migrationsFS.ReadFile("migrations/" + m)
		if err != nil {
			t.Fatalf("read %s: %v", m, err)
		}
		if _, err := rawDB.Exec(string(body)); err != nil {
			t.Fatalf("exec %s: %v", m, err)
		}
		if _, err := rawDB.Exec(`INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`, m, now); err != nil {
			t.Fatalf("record %s: %v", m, err)
		}
	}

	// Seed pre-007 printers and templates.
	if _, err := rawDB.Exec(`
		INSERT INTO printers (name, driver, endpoint, enabled, created_at, updated_at)
		VALUES ('ZSB', 'ipp_zpl', 'http://192.168.1.10:631/ipp/print', 1, ?, ?),
		       ('ZD420', 'raw_tcp_zpl', '192.168.1.11:9100', 1, ?, ?)
	`, now, now, now, now); err != nil {
		t.Fatalf("seed pre-007 printers: %v", err)
	}
	if _, err := rawDB.Exec(`
		INSERT INTO label_templates (entity_type, content, updated_at)
		VALUES ('item', '^XA^FDLegacy^FS^XZ', ?),
		       ('product', '{"version":1,"layout":"auto"}', ?)
	`, now, now); err != nil {
		t.Fatalf("seed pre-007 templates: %v", err)
	}

	if err := Migrate(rawDB); err != nil {
		t.Fatalf("Migrate 007 failed: %v", err)
	}

	var zsbDPI, zsbAuto int
	var zsbW, zsbH float64
	if err := rawDB.QueryRow(`SELECT label_width_mm, label_height_mm, dpi, auto_detect_media FROM printers WHERE name = 'ZSB'`).Scan(&zsbW, &zsbH, &zsbDPI, &zsbAuto); err != nil {
		t.Fatalf("query migrated ZSB: %v", err)
	}
	if zsbDPI != 300 || zsbAuto != 1 || zsbW != 57.15 || zsbH != 31.75 {
		t.Fatalf("unexpected migrated ZSB defaults: w=%v h=%v dpi=%d auto=%d", zsbW, zsbH, zsbDPI, zsbAuto)
	}

	var zdDPI, zdAuto int
	if err := rawDB.QueryRow(`SELECT dpi, auto_detect_media FROM printers WHERE name = 'ZD420'`).Scan(&zdDPI, &zdAuto); err != nil {
		t.Fatalf("query migrated ZD420: %v", err)
	}
	if zdDPI != 203 || zdAuto != 0 {
		t.Fatalf("unexpected migrated ZD420 defaults: dpi=%d auto=%d", zdDPI, zdAuto)
	}

	var itemCount, prodCount int
	_ = rawDB.QueryRow(`SELECT COUNT(1) FROM label_templates WHERE entity_type = 'item'`).Scan(&itemCount)
	_ = rawDB.QueryRow(`SELECT COUNT(1) FROM label_templates WHERE entity_type = 'product'`).Scan(&prodCount)
	if itemCount != 0 || prodCount != 1 {
		t.Fatalf("expected legacy ZPL cleared and JSON kept; item=%d product=%d", itemCount, prodCount)
	}
}

func TestCleanIngressBaseURLMigration(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "ingress.db")
	rawDB, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	defer rawDB.Close()

	if _, err := rawDB.Exec(`CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`); err != nil {
		t.Fatalf("create schema_migrations: %v", err)
	}
	preMigration := []string{
		"001_initial.sql",
		"002_product_merges.sql",
		"003_user_theme.sql",
		"004_user_quick_actions.sql",
		"005_api_tokens.sql",
		"006_notifications.sql",
		"007_universal_label_printing.sql",
		"008_shopping_mode.sql",
		"009_shopping_list_pending.sql",
		"010_unify_shopping.sql",
		"011_store_and_price_tracking.sql",
	}
	now := NowUTC()
	for _, m := range preMigration {
		body, err := migrationsFS.ReadFile("migrations/" + m)
		if err != nil {
			t.Fatalf("read %s: %v", m, err)
		}
		if _, err := rawDB.Exec(string(body)); err != nil {
			t.Fatalf("exec %s: %v", m, err)
		}
		if _, err := rawDB.Exec(`INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`, m, now); err != nil {
			t.Fatalf("record %s: %v", m, err)
		}
	}

	// Seed a polluted ingress URL alongside settings that must survive.
	if _, err := rawDB.Exec(`
		INSERT INTO settings (key, value, updated_at) VALUES
			('base_url', 'http://homeassistant.local/api/hassio_ingress/token123', ?),
			('currency_code', 'EUR', ?)
	`, now, now); err != nil {
		t.Fatalf("seed polluted settings: %v", err)
	}

	if err := Migrate(rawDB); err != nil {
		t.Fatalf("Migrate failed: %v", err)
	}

	var count int
	if err := rawDB.QueryRow(`SELECT COUNT(1) FROM settings WHERE key = 'base_url'`).Scan(&count); err != nil {
		t.Fatalf("count base_url: %v", err)
	}
	if count != 0 {
		t.Fatalf("expected polluted base_url row to be removed, found %d", count)
	}
	var currency string
	if err := rawDB.QueryRow(`SELECT value FROM settings WHERE key = 'currency_code'`).Scan(&currency); err != nil {
		t.Fatalf("currency_code was not preserved: %v", err)
	}
	if currency != "EUR" {
		t.Fatalf("currency_code = %q, want EUR", currency)
	}

	// A valid, non-ingress base_url must be preserved by a fresh migration run.
	if _, err := rawDB.Exec(`INSERT INTO settings (key, value, updated_at) VALUES ('base_url', 'https://pantry.example.com', ?)`, now); err != nil {
		t.Fatalf("seed valid base_url: %v", err)
	}
	body, err := migrationsFS.ReadFile("migrations/012_clean_ingress_base_url.sql")
	if err != nil {
		t.Fatalf("read migration 012: %v", err)
	}
	if _, err := rawDB.Exec(string(body)); err != nil {
		t.Fatalf("re-run migration 012: %v", err)
	}
	var valid string
	if err := rawDB.QueryRow(`SELECT value FROM settings WHERE key = 'base_url'`).Scan(&valid); err != nil {
		t.Fatalf("valid base_url was removed: %v", err)
	}
	if valid != "https://pantry.example.com" {
		t.Fatalf("base_url = %q, want https://pantry.example.com", valid)
	}
}

func TestHomeAssistantIdentityMigration(t *testing.T) {
	// Fresh database: migration adds the identity table and profile columns.
	fresh, err := Open(":memory:")
	if err != nil {
		t.Fatalf("open fresh db: %v", err)
	}
	defer fresh.Close()

	if _, err := fresh.Exec(`SELECT display_name, username FROM users LIMIT 1`); err != nil {
		t.Fatalf("fresh users columns missing: %v", err)
	}
	var identityTable string
	if err := fresh.QueryRow(`SELECT name FROM sqlite_master WHERE type='table' AND name='user_identities'`).Scan(&identityTable); err != nil {
		t.Fatalf("user_identities table missing: %v", err)
	}

	// Existing database: apply 001..012, then Migrate adds 013 non-destructively.
	dbPath := filepath.Join(t.TempDir(), "ha-identities.db")
	rawDB, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	defer rawDB.Close()
	if _, err := rawDB.Exec(`CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`); err != nil {
		t.Fatalf("create schema_migrations: %v", err)
	}
	preMigration := []string{
		"001_initial.sql", "002_product_merges.sql", "003_user_theme.sql",
		"004_user_quick_actions.sql", "005_api_tokens.sql", "006_notifications.sql",
		"007_universal_label_printing.sql", "008_shopping_mode.sql", "009_shopping_list_pending.sql",
		"010_unify_shopping.sql", "011_store_and_price_tracking.sql", "012_clean_ingress_base_url.sql",
	}
	now := NowUTC()
	for _, m := range preMigration {
		body, err := migrationsFS.ReadFile("migrations/" + m)
		if err != nil {
			t.Fatalf("read %s: %v", m, err)
		}
		if _, err := rawDB.Exec(string(body)); err != nil {
			t.Fatalf("exec %s: %v", m, err)
		}
		if _, err := rawDB.Exec(`INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`, m, now); err != nil {
			t.Fatalf("record %s: %v", m, err)
		}
	}
	if _, err := rawDB.Exec(`INSERT INTO users (email, password_hash, role, created_at, updated_at) VALUES ('local@example.com', 'hash', 'admin', ?, ?)`, now, now); err != nil {
		t.Fatalf("seed user: %v", err)
	}

	if err := Migrate(rawDB); err != nil {
		t.Fatalf("Migrate 013 failed: %v", err)
	}
	var email string
	var displayName, username sql.NullString
	if err := rawDB.QueryRow(`SELECT email, display_name, username FROM users WHERE email = 'local@example.com'`).Scan(&email, &displayName, &username); err != nil {
		t.Fatalf("existing user not preserved: %v", err)
	}
	if email != "local@example.com" || displayName.Valid || username.Valid {
		t.Fatalf("unexpected migrated user: email=%q display=%v username=%v", email, displayName, username)
	}
}

func TestShoppingListPendingMigration(t *testing.T) {
	conn, err := Open(":memory:")
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer conn.Close()

	// Re-running migrations must remain safe after 009 has been applied.
	if err := Migrate(conn); err != nil {
		t.Fatalf("repeat Migrate failed: %v", err)
	}

	var name string
	if err := conn.QueryRow(`SELECT name FROM sqlite_master WHERE type='table' AND name='shopping_cart_items'`).Scan(&name); err != nil {
		t.Fatalf("expected shopping_cart_items table: %v", err)
	}

	now := NowUTC()
	res, err := conn.Exec(`INSERT INTO users (email, password_hash, role, created_at, updated_at) VALUES ('pending@example.com', 'hash', 'member', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert user: %v", err)
	}
	userID, _ := res.LastInsertId()

	res, err = conn.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Pending Category', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert category: %v", err)
	}
	catID, _ := res.LastInsertId()

	res, err = conn.Exec(`INSERT INTO locations (name, is_freezer, created_at, updated_at) VALUES ('Pending Shelf', 0, ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert location: %v", err)
	}
	locID, _ := res.LastInsertId()

	res, err = conn.Exec(`
		INSERT INTO products (name, category_id, default_location_id, created_at, updated_at)
		VALUES ('Pending Product', ?, ?, ?, ?)
	`, catID, locID, now, now)
	if err != nil {
		t.Fatalf("insert product: %v", err)
	}
	prodID, _ := res.LastInsertId()

	if _, err := conn.Exec(`
		INSERT INTO shopping_cart_items (product_id, quantity, purchased_on_date, details_confirmed, added_by_user_id, created_at, updated_at)
		VALUES (?, 2, '2026-11-30', 0, ?, ?, ?)
	`, prodID, userID, now, now); err != nil {
		t.Fatalf("insert cart row: %v", err)
	}

	// Multiple cart rows per product are allowed (e.g. distinct variants or confirmed vs unreviewed).
	if _, err := conn.Exec(`
		INSERT INTO shopping_cart_items (product_id, quantity, details_confirmed, created_at, updated_at)
		VALUES (?, 1, 1, ?, ?)
	`, prodID, now, now); err != nil {
		t.Fatalf("expected second cart row for same product to succeed: %v", err)
	}

	// Positive quantity enforcement.
	res, err = conn.Exec(`
		INSERT INTO products (name, category_id, default_location_id, created_at, updated_at)
		VALUES ('Pending Product 2', ?, ?, ?, ?)
	`, catID, locID, now, now)
	if err != nil {
		t.Fatalf("insert second product: %v", err)
	}
	prod2ID, _ := res.LastInsertId()
	if _, err := conn.Exec(`
		INSERT INTO shopping_cart_items (product_id, quantity, created_at, updated_at)
		VALUES (?, 0, ?, ?)
	`, prod2ID, now, now); err == nil {
		t.Fatalf("expected CHECK violation for non-positive cart quantity")
	}
	if _, err := conn.Exec(`UPDATE shopping_cart_items SET quantity = 0 WHERE product_id = ?`, prodID); err == nil {
		t.Fatalf("expected CHECK violation when updating cart quantity to zero")
	}

	// Product deletion cascades to cart state.
	if _, err := conn.Exec(`DELETE FROM products WHERE id = ?`, prodID); err != nil {
		t.Fatalf("delete product: %v", err)
	}
	var cartCount int
	if err := conn.QueryRow(`SELECT COUNT(1) FROM shopping_cart_items WHERE product_id = ?`, prodID).Scan(&cartCount); err != nil {
		t.Fatalf("count cart after product delete: %v", err)
	}
	if cartCount != 0 {
		t.Fatalf("expected cart rows removed with product, got %d", cartCount)
	}

	// User deletion keeps the cart row and nulls added_by_user_id.
	if _, err := conn.Exec(`
		INSERT INTO shopping_cart_items (product_id, quantity, details_confirmed, added_by_user_id, created_at, updated_at)
		VALUES (?, 1, 0, ?, ?, ?)
	`, prod2ID, userID, now, now); err != nil {
		t.Fatalf("insert cart row for second product: %v", err)
	}
	if _, err := conn.Exec(`DELETE FROM users WHERE id = ?`, userID); err != nil {
		t.Fatalf("delete user: %v", err)
	}
	var creator sql.NullInt64
	if err := conn.QueryRow(`SELECT added_by_user_id FROM shopping_cart_items WHERE product_id = ?`, prod2ID).Scan(&creator); err != nil {
		t.Fatalf("query cart creator after user delete: %v", err)
	}
	if creator.Valid {
		t.Fatalf("expected added_by_user_id to be NULL after creator deletion, got %d", creator.Int64)
	}
}

func TestUnifiedShoppingMigration(t *testing.T) {
	// Start with an in-memory DB running migrations 001..009 manually, seed both
	// legacy shopping_sessions and shopping_list_pending rows, then run 010 and
	// verify data preservation and cleanup.
	conn, err := sql.Open("sqlite", ":memory:?_pragma=foreign_keys(1)")
	if err != nil {
		t.Fatalf("sql.Open failed: %v", err)
	}
	defer conn.Close()

	if _, err := conn.Exec(`CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`); err != nil {
		t.Fatalf("create schema_migrations: %v", err)
	}

	pre010 := []string{
		"001_initial.sql",
		"002_product_merges.sql",
		"003_user_theme.sql",
		"004_user_quick_actions.sql",
		"005_api_tokens.sql",
		"006_notifications.sql",
		"007_universal_label_printing.sql",
		"008_shopping_mode.sql",
		"009_shopping_list_pending.sql",
	}
	for _, name := range pre010 {
		body, err := migrationsFS.ReadFile("migrations/" + name)
		if err != nil {
			t.Fatalf("read %s: %v", name, err)
		}
		if _, err := conn.Exec(string(body)); err != nil {
			t.Fatalf("exec %s: %v", name, err)
		}
		if _, err := conn.Exec(`INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`, name, NowUTC()); err != nil {
			t.Fatalf("record %s: %v", name, err)
		}
	}

	now := NowUTC()
	res, _ := conn.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Dairy', ?, ?)`, now, now)
	catID, _ := res.LastInsertId()
	res, _ = conn.Exec(`INSERT INTO locations (name, is_freezer, created_at, updated_at) VALUES ('Freezer', 1, ?, ?)`, now, now)
	freezerID, _ := res.LastInsertId()
	res, _ = conn.Exec(`INSERT INTO products (name, category_id, default_location_id, label_print_mode, created_at, updated_at) VALUES ('Ice Cream', ?, ?, 'single', ?, ?)`, catID, freezerID, now, now)
	p1, _ := res.LastInsertId()
	res, _ = conn.Exec(`INSERT INTO products (name, category_id, default_location_id, label_print_mode, created_at, updated_at) VALUES ('Milk', ?, ?, 'per_item', ?, ?)`, catID, freezerID, now, now)
	p2, _ := res.LastInsertId()
	res, _ = conn.Exec(`INSERT INTO products (name, category_id, default_location_id, label_print_mode, created_at, updated_at) VALUES ('Butter', ?, ?, 'per_item', ?, ?)`, catID, freezerID, now, now)
	p3, _ := res.LastInsertId()
	res, _ = conn.Exec(`INSERT INTO items (product_id, location_id, purchased_on_date, created_at, updated_at) VALUES (?, ?, '2026-11-30', ?, ?)`, p3, freezerID, now, now)
	itemID, _ := res.LastInsertId()

	res, _ = conn.Exec(`INSERT INTO store_layouts (name, created_at, updated_at) VALUES ('Costco', ?, ?)`, now, now)
	layout1, _ := res.LastInsertId()
	res, _ = conn.Exec(`INSERT INTO store_layouts (name, created_at, updated_at) VALUES ('Aldi', ?, ?)`, now, now)
	layout2, _ := res.LastInsertId()

	res, _ = conn.Exec(`INSERT INTO shopping_sessions (store_layout_id, phase, created_at, updated_at) VALUES (?, 'shopping', ?, ?)`, layout1, now, now)
	sessShopping, _ := res.LastInsertId()
	res, _ = conn.Exec(`INSERT INTO shopping_sessions (store_layout_id, phase, committed_at, created_at, updated_at) VALUES (?, 'transferring', ?, ?, ?)`, layout2, now, now, now)
	sessTransfer, _ := res.LastInsertId()

	// Seed active cart row, pending check-off row, active dismissal, and untransferred item.
	if _, err := conn.Exec(`INSERT INTO shopping_cart_items (session_id, product_id, quantity, going_to_freezer, label_print_mode, created_at, updated_at) VALUES (?, ?, 3, 1, 'single', ?, ?)`, sessShopping, p1, now, now); err != nil {
		t.Fatalf("seed cart: %v", err)
	}
	if _, err := conn.Exec(`INSERT INTO shopping_list_pending (product_id, quantity, purchased_on_date, created_at, updated_at) VALUES (?, 2, '2026-11-30', ?, ?)`, p2, now, now); err != nil {
		t.Fatalf("seed pending: %v", err)
	}
	if _, err := conn.Exec(`INSERT INTO shopping_session_dismissals (session_id, product_id, created_at) VALUES (?, ?, ?)`, sessShopping, p3, now); err != nil {
		t.Fatalf("seed dismissal: %v", err)
	}
	if _, err := conn.Exec(`INSERT INTO shopping_session_committed_items (session_id, item_id, going_to_freezer) VALUES (?, ?, 1)`, sessTransfer, itemID); err != nil {
		t.Fatalf("seed committed item: %v", err)
	}

	if err := Migrate(conn); err != nil {
		t.Fatalf("Migrate 010 failed: %v", err)
	}

	for _, removed := range []string{"shopping_sessions", "shopping_session_dismissals", "shopping_session_committed_items", "shopping_list_pending"} {
		var count int
		_ = conn.QueryRow(`SELECT COUNT(1) FROM sqlite_master WHERE type='table' AND name=?`, removed).Scan(&count)
		if count != 0 {
			t.Fatalf("expected legacy table %q to be dropped", removed)
		}
	}

	var confirmed int
	var qty int
	if err := conn.QueryRow(`SELECT quantity, details_confirmed FROM shopping_cart_items WHERE product_id = ?`, p1).Scan(&qty, &confirmed); err != nil || qty != 3 || confirmed != 1 {
		t.Fatalf("expected migrated cart row qty=3 details_confirmed=1, got qty=%d confirmed=%d err=%v", qty, confirmed, err)
	}
	var freezer int
	if err := conn.QueryRow(`SELECT quantity, details_confirmed, going_to_freezer FROM shopping_cart_items WHERE product_id = ?`, p2).Scan(&qty, &confirmed, &freezer); err != nil || qty != 2 || confirmed != 0 || freezer != 1 {
		t.Fatalf("expected migrated pending row qty=2 confirmed=0 freezer=1, got qty=%d confirmed=%d freezer=%d err=%v", qty, confirmed, freezer, err)
	}
	var dismissCount int
	if err := conn.QueryRow(`SELECT COUNT(1) FROM shopping_dismissals WHERE product_id = ?`, p3).Scan(&dismissCount); err != nil || dismissCount != 1 {
		t.Fatalf("expected migrated dismissal, got %d err=%v", dismissCount, err)
	}
	var putAwayCount int
	if err := conn.QueryRow(`SELECT COUNT(1) FROM shopping_put_away_items WHERE item_id = ? AND going_to_freezer = 1`, itemID).Scan(&putAwayCount); err != nil || putAwayCount != 1 {
		t.Fatalf("expected migrated put-away item, got %d err=%v", putAwayCount, err)
	}
}

func TestMigration014ShoppingListQuantity(t *testing.T) {
	// Fresh database: migration adds a nullable, positive-only column.
	fresh, err := Open(":memory:")
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer fresh.Close()

	now := NowUTC()
	res, err := fresh.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Dairy', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert category: %v", err)
	}
	catID, _ := res.LastInsertId()
	res, err = fresh.Exec(`INSERT INTO locations (name, is_freezer, created_at, updated_at) VALUES ('Fridge', 0, ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert location: %v", err)
	}
	locID, _ := res.LastInsertId()

	res, err = fresh.Exec(`INSERT INTO products (name, category_id, default_location_id, created_at, updated_at) VALUES ('Milk', ?, ?, ?, ?)`, catID, locID, now, now)
	if err != nil {
		t.Fatalf("insert product: %v", err)
	}
	prodID, _ := res.LastInsertId()

	var quantity sql.NullInt64
	if err := fresh.QueryRow(`SELECT shopping_list_quantity FROM products WHERE id = ?`, prodID).Scan(&quantity); err != nil {
		t.Fatalf("query default shopping_list_quantity: %v", err)
	}
	if quantity.Valid {
		t.Fatalf("expected default shopping_list_quantity to be NULL, got %d", quantity.Int64)
	}

	if _, err := fresh.Exec(`UPDATE products SET shopping_list_quantity = 4 WHERE id = ?`, prodID); err != nil {
		t.Fatalf("set valid shopping_list_quantity: %v", err)
	}
	if _, err := fresh.Exec(`UPDATE products SET shopping_list_quantity = 0 WHERE id = ?`, prodID); err == nil {
		t.Fatalf("expected CHECK violation for shopping_list_quantity = 0")
	}
	if _, err := fresh.Exec(`UPDATE products SET shopping_list_quantity = -1 WHERE id = ?`, prodID); err == nil {
		t.Fatalf("expected CHECK violation for negative shopping_list_quantity")
	}
	if _, err := fresh.Exec(`UPDATE products SET shopping_list_quantity = NULL WHERE id = ?`, prodID); err != nil {
		t.Fatalf("clear shopping_list_quantity: %v", err)
	}

	// Upgraded database: applying 014 non-destructively preserves existing rows.
	dbPath := filepath.Join(t.TempDir(), "shopping-quantity.db")
	rawDB, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	defer rawDB.Close()
	if _, err := rawDB.Exec(`CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`); err != nil {
		t.Fatalf("create schema_migrations: %v", err)
	}
	preMigration := []string{
		"001_initial.sql", "002_product_merges.sql", "003_user_theme.sql",
		"004_user_quick_actions.sql", "005_api_tokens.sql", "006_notifications.sql",
		"007_universal_label_printing.sql", "008_shopping_mode.sql", "009_shopping_list_pending.sql",
		"010_unify_shopping.sql", "011_store_and_price_tracking.sql", "012_clean_ingress_base_url.sql",
		"013_home_assistant_identities.sql",
	}
	for _, m := range preMigration {
		body, err := migrationsFS.ReadFile("migrations/" + m)
		if err != nil {
			t.Fatalf("read %s: %v", m, err)
		}
		if _, err := rawDB.Exec(string(body)); err != nil {
			t.Fatalf("exec %s: %v", m, err)
		}
		if _, err := rawDB.Exec(`INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`, m, now); err != nil {
			t.Fatalf("record %s: %v", m, err)
		}
	}
	res, err = rawDB.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Dairy', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert legacy category: %v", err)
	}
	legacyCatID, _ := res.LastInsertId()
	res, err = rawDB.Exec(`INSERT INTO locations (name, is_freezer, created_at, updated_at) VALUES ('Fridge', 0, ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert legacy location: %v", err)
	}
	legacyLocID, _ := res.LastInsertId()
	res, err = rawDB.Exec(`INSERT INTO products (name, category_id, default_location_id, created_at, updated_at) VALUES ('Legacy Milk', ?, ?, ?, ?)`, legacyCatID, legacyLocID, now, now)
	if err != nil {
		t.Fatalf("insert legacy product: %v", err)
	}
	legacyProdID, _ := res.LastInsertId()

	if err := Migrate(rawDB); err != nil {
		t.Fatalf("Migrate 014 failed: %v", err)
	}
	if err := rawDB.QueryRow(`SELECT shopping_list_quantity FROM products WHERE id = ?`, legacyProdID).Scan(&quantity); err != nil {
		t.Fatalf("query migrated product: %v", err)
	}
	if quantity.Valid {
		t.Fatalf("expected migrated product shopping_list_quantity NULL, got %d", quantity.Int64)
	}
}

func TestMigration011StoreAndPriceTracking(t *testing.T) {
	conn, err := Open(":memory:")
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer conn.Close()

	now := NowUTC()
	res, err := conn.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Dairy', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert category: %v", err)
	}
	catID, _ := res.LastInsertId()

	res, err = conn.Exec(`INSERT INTO locations (name, is_freezer, created_at, updated_at) VALUES ('Fridge', 0, ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert location: %v", err)
	}
	locID, _ := res.LastInsertId()

	res, err = conn.Exec(`INSERT INTO products (name, category_id, default_location_id, created_at, updated_at) VALUES ('Milk', ?, ?, ?, ?)`, catID, locID, now, now)
	if err != nil {
		t.Fatalf("insert product: %v", err)
	}
	prodID, _ := res.LastInsertId()

	res, err = conn.Exec(`INSERT INTO store_layouts (name, created_at, updated_at) VALUES ('Costco', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert store: %v", err)
	}
	storeID, _ := res.LastInsertId()

	// Negative price_cents on items and negative item_price_cents on shopping_cart_items must fail.
	if _, err := conn.Exec(`
		INSERT INTO items (product_id, location_id, store_id, price_cents, created_at, updated_at)
		VALUES (?, ?, ?, -1, ?, ?)
	`, prodID, locID, storeID, now, now); err == nil {
		t.Fatalf("expected CHECK constraint failure for negative items.price_cents")
	}
	if _, err := conn.Exec(`
		INSERT INTO shopping_cart_items (product_id, quantity, store_id, item_price_cents, created_at, updated_at)
		VALUES (?, 1, ?, -5, ?, ?)
	`, prodID, storeID, now, now); err == nil {
		t.Fatalf("expected CHECK constraint failure for negative shopping_cart_items.item_price_cents")
	}

	// Valid store_id + price_cents/item_price_cents succeed.
	res, err = conn.Exec(`
		INSERT INTO items (product_id, location_id, store_id, price_cents, created_at, updated_at)
		VALUES (?, ?, ?, 599, ?, ?)
	`, prodID, locID, storeID, now, now)
	if err != nil {
		t.Fatalf("insert item with price: %v", err)
	}
	itemID, _ := res.LastInsertId()

	res, err = conn.Exec(`
		INSERT INTO shopping_cart_items (product_id, quantity, store_id, item_price_cents, created_at, updated_at)
		VALUES (?, 2, ?, 599, ?, ?)
	`, prodID, storeID, now, now)
	if err != nil {
		t.Fatalf("insert cart item with price: %v", err)
	}
	cartID, _ := res.LastInsertId()

	// Deleting store sets store_id to NULL while preserving prices.
	if _, err := conn.Exec(`DELETE FROM store_layouts WHERE id = ?`, storeID); err != nil {
		t.Fatalf("delete store: %v", err)
	}

	var gotItemStore sql.NullInt64
	var gotItemPrice int64
	if err := conn.QueryRow(`SELECT store_id, price_cents FROM items WHERE id = ?`, itemID).Scan(&gotItemStore, &gotItemPrice); err != nil {
		t.Fatalf("query item after store delete: %v", err)
	}
	if gotItemStore.Valid || gotItemPrice != 599 {
		t.Fatalf("expected item store_id=NULL and price_cents=599, got store=%+v price=%d", gotItemStore, gotItemPrice)
	}

	var gotCartStore sql.NullInt64
	var gotCartPrice int64
	if err := conn.QueryRow(`SELECT store_id, item_price_cents FROM shopping_cart_items WHERE id = ?`, cartID).Scan(&gotCartStore, &gotCartPrice); err != nil {
		t.Fatalf("query cart after store delete: %v", err)
	}
	if gotCartStore.Valid || gotCartPrice != 599 {
		t.Fatalf("expected cart store_id=NULL and item_price_cents=599, got store=%+v price=%d", gotCartStore, gotCartPrice)
	}
}

func TestMigration017NamedItems(t *testing.T) {
	conn, err := Open(":memory:")
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer conn.Close()

	now := NowUTC()
	res, err := conn.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Meals', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert category: %v", err)
	}
	catID, _ := res.LastInsertId()
	res, err = conn.Exec(`INSERT INTO locations (name, is_freezer, created_at, updated_at) VALUES ('Fridge', 0, ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert location: %v", err)
	}
	locID, _ := res.LastInsertId()
	res, err = conn.Exec(`INSERT INTO products (name, category_id, default_location_id, created_at, updated_at) VALUES ('Leftovers', ?, ?, ?, ?)`, catID, locID, now, now)
	if err != nil {
		t.Fatalf("insert product: %v", err)
	}
	prodID, _ := res.LastInsertId()

	var useItemNames int
	if err := conn.QueryRow(`SELECT use_item_names FROM products WHERE id = ?`, prodID).Scan(&useItemNames); err != nil {
		t.Fatalf("query use_item_names: %v", err)
	}
	if useItemNames != 0 {
		t.Fatalf("expected default use_item_names = 0, got %d", useItemNames)
	}

	res, err = conn.Exec(`INSERT INTO items (product_id, location_id, name, created_at, updated_at) VALUES (?, ?, 'Chicken Tortilla Soup', ?, ?)`, prodID, locID, now, now)
	if err != nil {
		t.Fatalf("insert named item: %v", err)
	}
	itemID, _ := res.LastInsertId()

	var itemName sql.NullString
	if err := conn.QueryRow(`SELECT name FROM items WHERE id = ?`, itemID).Scan(&itemName); err != nil {
		t.Fatalf("query item name: %v", err)
	}
	if !itemName.Valid || itemName.String != "Chicken Tortilla Soup" {
		t.Fatalf("expected Chicken Tortilla Soup, got %+v", itemName)
	}
}

func TestMigration018CountMeasurement(t *testing.T) {
	// Fresh database: migration adds nullable count columns to products and variants.
	fresh, err := Open(":memory:")
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer fresh.Close()

	now := NowUTC()
	res, err := fresh.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Pantry', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert category: %v", err)
	}
	catID, _ := res.LastInsertId()
	res, err = fresh.Exec(`INSERT INTO locations (name, is_freezer, created_at, updated_at) VALUES ('Pantry', 0, ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert location: %v", err)
	}
	locID, _ := res.LastInsertId()

	res, err = fresh.Exec(`INSERT INTO products (name, category_id, default_location_id, created_at, updated_at) VALUES ('Eggs', ?, ?, ?, ?)`, catID, locID, now, now)
	if err != nil {
		t.Fatalf("insert product: %v", err)
	}
	prodID, _ := res.LastInsertId()

	var countValue sql.NullFloat64
	var countUnit sql.NullString
	if err := fresh.QueryRow(`SELECT count_value, count_unit FROM products WHERE id = ?`, prodID).Scan(&countValue, &countUnit); err != nil {
		t.Fatalf("query default product count measurement: %v", err)
	}
	if countValue.Valid || countUnit.Valid {
		t.Fatalf("expected default product count measurement to be NULL, got value=%+v unit=%+v", countValue, countUnit)
	}

	if _, err := fresh.Exec(`UPDATE products SET count_value = 12, count_unit = 'ct' WHERE id = ?`, prodID); err != nil {
		t.Fatalf("set product count measurement: %v", err)
	}
	res, err = fresh.Exec(`INSERT INTO variants (product_id, name, count_value, count_unit, created_at, updated_at) VALUES (?, 'Large', 18, 'ct', ?, ?)`, prodID, now, now)
	if err != nil {
		t.Fatalf("insert variant with count measurement: %v", err)
	}
	variantID, _ := res.LastInsertId()
	var gotValue float64
	var gotUnit string
	if err := fresh.QueryRow(`SELECT count_value, count_unit FROM variants WHERE id = ?`, variantID).Scan(&gotValue, &gotUnit); err != nil {
		t.Fatalf("query variant count measurement: %v", err)
	}
	if gotValue != 18 || gotUnit != "ct" {
		t.Fatalf("expected variant count 18 ct, got %v %q", gotValue, gotUnit)
	}

	// Upgraded database: applying 018 non-destructively preserves existing rows.
	dbPath := filepath.Join(t.TempDir(), "count-measurement.db")
	rawDB, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	defer rawDB.Close()
	if _, err := rawDB.Exec(`CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`); err != nil {
		t.Fatalf("create schema_migrations: %v", err)
	}
	preMigration := []string{
		"001_initial.sql", "002_product_merges.sql", "003_user_theme.sql",
		"004_user_quick_actions.sql", "005_api_tokens.sql", "006_notifications.sql",
		"007_universal_label_printing.sql", "008_shopping_mode.sql", "009_shopping_list_pending.sql",
		"010_unify_shopping.sql", "011_store_and_price_tracking.sql", "012_clean_ingress_base_url.sql",
		"013_home_assistant_identities.sql", "014_shopping_list_quantity.sql", "015_consumed_reason.sql",
		"016_location_last_audited.sql", "017_named_items.sql",
	}
	for _, m := range preMigration {
		body, err := migrationsFS.ReadFile("migrations/" + m)
		if err != nil {
			t.Fatalf("read %s: %v", m, err)
		}
		if _, err := rawDB.Exec(string(body)); err != nil {
			t.Fatalf("exec %s: %v", m, err)
		}
		if _, err := rawDB.Exec(`INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`, m, now); err != nil {
			t.Fatalf("record %s: %v", m, err)
		}
	}
	res, err = rawDB.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Pantry', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert legacy category: %v", err)
	}
	legacyCatID, _ := res.LastInsertId()
	res, err = rawDB.Exec(`INSERT INTO locations (name, is_freezer, created_at, updated_at) VALUES ('Pantry', 0, ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert legacy location: %v", err)
	}
	legacyLocID, _ := res.LastInsertId()
	res, err = rawDB.Exec(`INSERT INTO products (name, category_id, default_location_id, created_at, updated_at) VALUES ('Legacy Eggs', ?, ?, ?, ?)`, legacyCatID, legacyLocID, now, now)
	if err != nil {
		t.Fatalf("insert legacy product: %v", err)
	}
	legacyProdID, _ := res.LastInsertId()

	if err := Migrate(rawDB); err != nil {
		t.Fatalf("Migrate 018 failed: %v", err)
	}
	if err := rawDB.QueryRow(`SELECT count_value, count_unit FROM products WHERE id = ?`, legacyProdID).Scan(&countValue, &countUnit); err != nil {
		t.Fatalf("query migrated product count measurement: %v", err)
	}
	if countValue.Valid || countUnit.Valid {
		t.Fatalf("expected migrated product count measurement to be NULL, got value=%+v unit=%+v", countValue, countUnit)
	}
}

func TestMigration019RenameItemPriceCents(t *testing.T) {
	now := NowUTC()
	dbPath := t.TempDir() + "/legacy_018.db"
	rawDB, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	defer rawDB.Close()

	if _, err := rawDB.Exec(`CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`); err != nil {
		t.Fatalf("create schema_migrations: %v", err)
	}
	preMigration := []string{
		"001_initial.sql", "002_product_merges.sql", "003_user_theme.sql",
		"004_user_quick_actions.sql", "005_api_tokens.sql", "006_notifications.sql",
		"007_universal_label_printing.sql", "008_shopping_mode.sql", "009_shopping_list_pending.sql",
		"010_unify_shopping.sql", "011_store_and_price_tracking.sql", "012_clean_ingress_base_url.sql",
		"013_home_assistant_identities.sql", "014_shopping_list_quantity.sql", "015_consumed_reason.sql",
		"016_location_last_audited.sql", "017_named_items.sql", "018_count_measurement.sql",
	}
	for _, m := range preMigration {
		body, err := migrationsFS.ReadFile("migrations/" + m)
		if err != nil {
			t.Fatalf("read %s: %v", m, err)
		}
		if _, err := rawDB.Exec(string(body)); err != nil {
			t.Fatalf("exec %s: %v", m, err)
		}
		if _, err := rawDB.Exec(`INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`, m, now); err != nil {
			t.Fatalf("record %s: %v", m, err)
		}
	}

	res, err := rawDB.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Pantry', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert category: %v", err)
	}
	catID, _ := res.LastInsertId()
	res, err = rawDB.Exec(`INSERT INTO locations (name, is_freezer, created_at, updated_at) VALUES ('Pantry', 0, ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert location: %v", err)
	}
	locID, _ := res.LastInsertId()
	res, err = rawDB.Exec(`INSERT INTO products (name, category_id, default_location_id, created_at, updated_at) VALUES ('Oats', ?, ?, ?, ?)`, catID, locID, now, now)
	if err != nil {
		t.Fatalf("insert product: %v", err)
	}
	prodID, _ := res.LastInsertId()

	res, err = rawDB.Exec(`
		INSERT INTO shopping_cart_items (product_id, quantity, unit_price_cents, created_at, updated_at)
		VALUES (?, 2, 429, ?, ?)
	`, prodID, now, now)
	if err != nil {
		t.Fatalf("insert pre-019 cart item: %v", err)
	}
	cartID, _ := res.LastInsertId()

	if err := Migrate(rawDB); err != nil {
		t.Fatalf("Migrate 019 failed: %v", err)
	}

	var gotPrice int64
	if err := rawDB.QueryRow(`SELECT item_price_cents FROM shopping_cart_items WHERE id = ?`, cartID).Scan(&gotPrice); err != nil {
		t.Fatalf("query item_price_cents after migration: %v", err)
	}
	if gotPrice != 429 {
		t.Fatalf("expected preserved item_price_cents=429, got %d", gotPrice)
	}

	if _, err := rawDB.Exec(`
		INSERT INTO shopping_cart_items (product_id, quantity, item_price_cents, created_at, updated_at)
		VALUES (?, 1, -10, ?, ?)
	`, prodID, now, now); err == nil {
		t.Fatalf("expected CHECK constraint failure for negative item_price_cents after migration")
	}
}

func TestMigration020CategoryCustomFields(t *testing.T) {
	conn, err := Open(":memory:")
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer conn.Close()

	// Verify all 4 tables exist.
	for _, tbl := range []string{
		"category_custom_fields",
		"product_custom_field_values",
		"variant_custom_field_values",
		"item_custom_field_values",
	} {
		var name string
		if err := conn.QueryRow(`SELECT name FROM sqlite_master WHERE type='table' AND name=?`, tbl).Scan(&name); err != nil {
			t.Fatalf("expected table %q: %v", tbl, err)
		}
	}

	now := NowUTC()
	res, err := conn.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Gift Cards', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert category: %v", err)
	}
	catID, _ := res.LastInsertId()

	res, err = conn.Exec(`INSERT INTO locations (name, is_freezer, created_at, updated_at) VALUES ('Wallet', 0, ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert location: %v", err)
	}
	locID, _ := res.LastInsertId()

	res, err = conn.Exec(`INSERT INTO products (name, category_id, default_location_id, created_at, updated_at) VALUES ('Target Gift Card', ?, ?, ?, ?)`, catID, locID, now, now)
	if err != nil {
		t.Fatalf("insert product: %v", err)
	}
	prodID, _ := res.LastInsertId()

	res, err = conn.Exec(`INSERT INTO variants (product_id, name, created_at, updated_at) VALUES (?, 'Digital', ?, ?)`, prodID, now, now)
	if err != nil {
		t.Fatalf("insert variant: %v", err)
	}
	varID, _ := res.LastInsertId()

	res, err = conn.Exec(`INSERT INTO items (product_id, variant_id, location_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`, prodID, varID, locID, now, now)
	if err != nil {
		t.Fatalf("insert item: %v", err)
	}
	itemID, _ := res.LastInsertId()

	// CHECK constraints on category_custom_fields.
	if _, err := conn.Exec(`
		INSERT INTO category_custom_fields (category_id, key, name, scope, field_type, created_at, updated_at)
		VALUES (?, 'bad_scope', 'Bad Scope', 'variant', 'text', ?, ?)
	`, catID, now, now); err == nil {
		t.Fatalf("expected CHECK violation for invalid scope")
	}
	if _, err := conn.Exec(`
		INSERT INTO category_custom_fields (category_id, key, name, scope, field_type, created_at, updated_at)
		VALUES (?, 'bad_type', 'Bad Type', 'item', 'date', ?, ?)
	`, catID, now, now); err == nil {
		t.Fatalf("expected CHECK violation for invalid field_type")
	}
	if _, err := conn.Exec(`
		INSERT INTO category_custom_fields (category_id, key, name, scope, field_type, sensitive, created_at, updated_at)
		VALUES (?, 'bad_sens', 'Bad Sens', 'item', 'text', 2, ?, ?)
	`, catID, now, now); err == nil {
		t.Fatalf("expected CHECK violation for invalid sensitive flag")
	}

	// Valid fields + UNIQUE(category_id, key).
	res, err = conn.Exec(`
		INSERT INTO category_custom_fields (category_id, key, name, scope, field_type, sensitive, sort_order, created_at, updated_at)
		VALUES (?, 'card_number', 'Card Number', 'item', 'text', 1, 0, ?, ?)
	`, catID, now, now)
	if err != nil {
		t.Fatalf("insert card_number field: %v", err)
	}
	cardFieldID, _ := res.LastInsertId()

	if _, err := conn.Exec(`
		INSERT INTO category_custom_fields (category_id, key, name, scope, field_type, created_at, updated_at)
		VALUES (?, 'card_number', 'Dup', 'item', 'text', ?, ?)
	`, catID, now, now); err == nil {
		t.Fatalf("expected UNIQUE violation for duplicate (category_id, key)")
	}

	res, err = conn.Exec(`
		INSERT INTO category_custom_fields (category_id, key, name, scope, field_type, sensitive, sort_order, created_at, updated_at)
		VALUES (?, 'pin', 'PIN', 'item', 'text', 1, 1, ?, ?)
	`, catID, now, now)
	if err != nil {
		t.Fatalf("insert pin field: %v", err)
	}
	pinFieldID, _ := res.LastInsertId()

	res, err = conn.Exec(`
		INSERT INTO category_custom_fields (category_id, key, name, scope, field_type, sensitive, sort_order, created_at, updated_at)
		VALUES (?, 'reloadable', 'Reloadable', 'product', 'boolean', 0, 0, ?, ?)
	`, catID, now, now)
	if err != nil {
		t.Fatalf("insert reloadable field: %v", err)
	}
	reloadFieldID, _ := res.LastInsertId()

	// Preserve leading zeros and long digit strings verbatim.
	if _, err := conn.Exec(`
		INSERT INTO item_custom_field_values (item_id, field_id, value_text, updated_at)
		VALUES (?, ?, '6006491234567890', ?), (?, ?, '0042', ?)
	`, itemID, cardFieldID, now, itemID, pinFieldID, now); err != nil {
		t.Fatalf("insert item custom field values: %v", err)
	}
	var gotCard, gotPin string
	if err := conn.QueryRow(`SELECT value_text FROM item_custom_field_values WHERE item_id = ? AND field_id = ?`, itemID, cardFieldID).Scan(&gotCard); err != nil || gotCard != "6006491234567890" {
		t.Fatalf("card_number = %q (err=%v), want 6006491234567890", gotCard, err)
	}
	if err := conn.QueryRow(`SELECT value_text FROM item_custom_field_values WHERE item_id = ? AND field_id = ?`, itemID, pinFieldID).Scan(&gotPin); err != nil || gotPin != "0042" {
		t.Fatalf("pin = %q (err=%v), want 0042", gotPin, err)
	}

	// CHECK constraint on value_bool.
	if _, err := conn.Exec(`
		INSERT INTO product_custom_field_values (product_id, field_id, value_bool, updated_at)
		VALUES (?, ?, 2, ?)
	`, prodID, reloadFieldID, now); err == nil {
		t.Fatalf("expected CHECK violation for invalid value_bool")
	}

	// Valid product & variant values.
	if _, err := conn.Exec(`
		INSERT INTO product_custom_field_values (product_id, field_id, value_bool, updated_at)
		VALUES (?, ?, 1, ?)
	`, prodID, reloadFieldID, now); err != nil {
		t.Fatalf("insert product value: %v", err)
	}
	if _, err := conn.Exec(`
		INSERT INTO variant_custom_field_values (variant_id, field_id, value_bool, updated_at)
		VALUES (?, ?, 0, ?)
	`, varID, reloadFieldID, now); err != nil {
		t.Fatalf("insert variant value: %v", err)
	}

	// ON DELETE CASCADE when deleting field definition.
	if _, err := conn.Exec(`DELETE FROM category_custom_fields WHERE id = ?`, pinFieldID); err != nil {
		t.Fatalf("delete pin field: %v", err)
	}
	var cnt int
	_ = conn.QueryRow(`SELECT COUNT(1) FROM item_custom_field_values WHERE field_id = ?`, pinFieldID).Scan(&cnt)
	if cnt != 0 {
		t.Fatalf("expected pin item value cascaded, got %d", cnt)
	}

	// ON DELETE CASCADE when deleting item, variant, product.
	if _, err := conn.Exec(`DELETE FROM items WHERE id = ?`, itemID); err != nil {
		t.Fatalf("delete item: %v", err)
	}
	_ = conn.QueryRow(`SELECT COUNT(1) FROM item_custom_field_values WHERE item_id = ?`, itemID).Scan(&cnt)
	if cnt != 0 {
		t.Fatalf("expected item values cascaded, got %d", cnt)
	}

	if _, err := conn.Exec(`DELETE FROM variants WHERE id = ?`, varID); err != nil {
		t.Fatalf("delete variant: %v", err)
	}
	_ = conn.QueryRow(`SELECT COUNT(1) FROM variant_custom_field_values WHERE variant_id = ?`, varID).Scan(&cnt)
	if cnt != 0 {
		t.Fatalf("expected variant values cascaded, got %d", cnt)
	}

	if _, err := conn.Exec(`DELETE FROM products WHERE id = ?`, prodID); err != nil {
		t.Fatalf("delete product: %v", err)
	}
	_ = conn.QueryRow(`SELECT COUNT(1) FROM product_custom_field_values WHERE product_id = ?`, prodID).Scan(&cnt)
	if cnt != 0 {
		t.Fatalf("expected product values cascaded, got %d", cnt)
	}

	// ON DELETE CASCADE when deleting category removes its field definitions.
	if _, err := conn.Exec(`DELETE FROM categories WHERE id = ?`, catID); err != nil {
		t.Fatalf("delete category: %v", err)
	}
	_ = conn.QueryRow(`SELECT COUNT(1) FROM category_custom_fields WHERE category_id = ?`, catID).Scan(&cnt)
	if cnt != 0 {
		t.Fatalf("expected category custom fields cascaded, got %d", cnt)
	}

	// Upgrade from 001..019 succeeds non-destructively and is idempotent.
	dbPath := filepath.Join(t.TempDir(), "upgrade_019.db")
	rawDB, err := sql.Open("sqlite", dbPath+"?_pragma=foreign_keys(1)")
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	defer rawDB.Close()

	if _, err := rawDB.Exec(`CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`); err != nil {
		t.Fatalf("create schema_migrations: %v", err)
	}
	preMigration := []string{
		"001_initial.sql", "002_product_merges.sql", "003_user_theme.sql",
		"004_user_quick_actions.sql", "005_api_tokens.sql", "006_notifications.sql",
		"007_universal_label_printing.sql", "008_shopping_mode.sql", "009_shopping_list_pending.sql",
		"010_unify_shopping.sql", "011_store_and_price_tracking.sql", "012_clean_ingress_base_url.sql",
		"013_home_assistant_identities.sql", "014_shopping_list_quantity.sql", "015_consumed_reason.sql",
		"016_location_last_audited.sql", "017_named_items.sql", "018_count_measurement.sql",
		"019_rename_item_price_cents.sql",
	}
	for _, m := range preMigration {
		body, err := migrationsFS.ReadFile("migrations/" + m)
		if err != nil {
			t.Fatalf("read %s: %v", m, err)
		}
		if _, err := rawDB.Exec(string(body)); err != nil {
			t.Fatalf("exec %s: %v", m, err)
		}
		if _, err := rawDB.Exec(`INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`, m, now); err != nil {
			t.Fatalf("record %s: %v", m, err)
		}
	}
	if _, err := rawDB.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Food', ?, ?)`, now, now); err != nil {
		t.Fatalf("seed category: %v", err)
	}
	if err := Migrate(rawDB); err != nil {
		t.Fatalf("Migrate 020 failed: %v", err)
	}
	if err := Migrate(rawDB); err != nil {
		t.Fatalf("idempotent re-Migrate 020 failed: %v", err)
	}
	var existingCat string
	if err := rawDB.QueryRow(`SELECT name FROM categories WHERE name = 'Food'`).Scan(&existingCat); err != nil || existingCat != "Food" {
		t.Fatalf("existing category not preserved: %v", err)
	}

	// Verify category_custom_fields.required defaults to 0, accepts 1, and enforces CHECK (0, 1).
	var foodCatID int64
	if err := rawDB.QueryRow(`SELECT id FROM categories WHERE name = 'Food'`).Scan(&foodCatID); err != nil {
		t.Fatalf("lookup food category: %v", err)
	}
	res, err = rawDB.Exec(`
		INSERT INTO category_custom_fields (category_id, key, name, scope, field_type, sensitive, sort_order, created_at, updated_at)
		VALUES (?, 'organic', 'Organic', 'product', 'boolean', 0, 0, ?, ?)
	`, foodCatID, now, now)
	if err != nil {
		t.Fatalf("insert default required field: %v", err)
	}
	orgFieldID, _ := res.LastInsertId()
	var reqDefault int
	if err := rawDB.QueryRow(`SELECT required FROM category_custom_fields WHERE id = ?`, orgFieldID).Scan(&reqDefault); err != nil || reqDefault != 0 {
		t.Fatalf("expected required default 0, got %d err=%v", reqDefault, err)
	}
	if _, err := rawDB.Exec(`UPDATE category_custom_fields SET required = 1 WHERE id = ?`, orgFieldID); err != nil {
		t.Fatalf("expected required=1 to succeed: %v", err)
	}
	if _, err := rawDB.Exec(`UPDATE category_custom_fields SET required = 2 WHERE id = ?`, orgFieldID); err == nil {
		t.Fatalf("expected CHECK violation for required=2")
	}
}

func TestMigration022ImageCustomFields(t *testing.T) {
	now := NowUTC()
	dbPath := filepath.Join(t.TempDir(), "upgrade_021.db")
	rawDB, err := sql.Open("sqlite", dbPath+"?_pragma=foreign_keys(1)")
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	defer rawDB.Close()

	if _, err := rawDB.Exec(`CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`); err != nil {
		t.Fatalf("create schema_migrations: %v", err)
	}
	preMigration := []string{
		"001_initial.sql", "002_product_merges.sql", "003_user_theme.sql",
		"004_user_quick_actions.sql", "005_api_tokens.sql", "006_notifications.sql",
		"007_universal_label_printing.sql", "008_shopping_mode.sql", "009_shopping_list_pending.sql",
		"010_unify_shopping.sql", "011_store_and_price_tracking.sql", "012_clean_ingress_base_url.sql",
		"013_home_assistant_identities.sql", "014_shopping_list_quantity.sql", "015_consumed_reason.sql",
		"016_location_last_audited.sql", "017_named_items.sql", "018_count_measurement.sql",
		"019_rename_item_price_cents.sql", "020_category_custom_fields.sql", "021_category_custom_field_required.sql",
	}
	for _, m := range preMigration {
		body, err := migrationsFS.ReadFile("migrations/" + m)
		if err != nil {
			t.Fatalf("read %s: %v", m, err)
		}
		if _, err := rawDB.Exec(string(body)); err != nil {
			t.Fatalf("exec %s: %v", m, err)
		}
		if _, err := rawDB.Exec(`INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`, m, now); err != nil {
			t.Fatalf("record %s: %v", m, err)
		}
	}

	res, err := rawDB.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Food', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("seed category: %v", err)
	}
	catID, _ := res.LastInsertId()
	res, err = rawDB.Exec(`INSERT INTO locations (name, is_freezer, created_at, updated_at) VALUES ('Pantry', 0, ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("seed location: %v", err)
	}
	locID, _ := res.LastInsertId()
	res, err = rawDB.Exec(`INSERT INTO products (name, category_id, default_location_id, created_at, updated_at) VALUES ('Meal', ?, ?, ?, ?)`, catID, locID, now, now)
	if err != nil {
		t.Fatalf("seed product: %v", err)
	}
	prodID, _ := res.LastInsertId()
	res, err = rawDB.Exec(`INSERT INTO variants (product_id, name, created_at, updated_at) VALUES (?, 'Large', ?, ?)`, prodID, now, now)
	if err != nil {
		t.Fatalf("seed variant: %v", err)
	}
	varID, _ := res.LastInsertId()
	res, err = rawDB.Exec(`INSERT INTO items (product_id, variant_id, location_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`, prodID, varID, locID, now, now)
	if err != nil {
		t.Fatalf("seed item: %v", err)
	}
	itemID, _ := res.LastInsertId()

	res, err = rawDB.Exec(`
		INSERT INTO category_custom_fields (category_id, key, name, scope, field_type, required, sensitive, sort_order, created_at, updated_at)
		VALUES (?, 'brand', 'Brand', 'product', 'text', 1, 0, 0, ?, ?)
	`, catID, now, now)
	if err != nil {
		t.Fatalf("seed product field: %v", err)
	}
	brandFieldID, _ := res.LastInsertId()
	res, err = rawDB.Exec(`
		INSERT INTO category_custom_fields (category_id, key, name, scope, field_type, required, sensitive, sort_order, created_at, updated_at)
		VALUES (?, 'pin', 'PIN', 'item', 'text', 0, 1, 1, ?, ?)
	`, catID, now, now)
	if err != nil {
		t.Fatalf("seed item field: %v", err)
	}
	pinFieldID, _ := res.LastInsertId()

	if _, err := rawDB.Exec(`INSERT INTO product_custom_field_values (product_id, field_id, value_text, updated_at) VALUES (?, ?, 'Acme', ?)`, prodID, brandFieldID, now); err != nil {
		t.Fatalf("seed product value: %v", err)
	}
	if _, err := rawDB.Exec(`INSERT INTO variant_custom_field_values (variant_id, field_id, value_text, updated_at) VALUES (?, ?, 'Acme Large', ?)`, varID, brandFieldID, now); err != nil {
		t.Fatalf("seed variant value: %v", err)
	}
	if _, err := rawDB.Exec(`INSERT INTO item_custom_field_values (item_id, field_id, value_text, updated_at) VALUES (?, ?, '0451', ?)`, itemID, pinFieldID, now); err != nil {
		t.Fatalf("seed item value: %v", err)
	}

	if err := Migrate(rawDB); err != nil {
		t.Fatalf("Migrate 022 failed: %v", err)
	}

	var fk int
	if err := rawDB.QueryRow(`PRAGMA foreign_keys`).Scan(&fk); err != nil || fk != 1 {
		t.Fatalf("expected foreign_keys restored to 1, got %d err=%v", fk, err)
	}

	var count int
	for _, tc := range []struct {
		table string
		id    int64
	}{
		{"category_custom_fields", brandFieldID},
		{"category_custom_fields", pinFieldID},
		{"product_custom_field_values", prodID},
		{"variant_custom_field_values", varID},
		{"item_custom_field_values", itemID},
	} {
		if err := rawDB.QueryRow(`SELECT COUNT(1) FROM `+tc.table+` WHERE `+map[string]string{
			"category_custom_fields":      "id",
			"product_custom_field_values": "product_id",
			"variant_custom_field_values": "variant_id",
			"item_custom_field_values":    "item_id",
		}[tc.table]+` = ?`, tc.id).Scan(&count); err != nil || count != 1 {
			t.Fatalf("expected row in %s id=%d to survive (count=%d err=%v)", tc.table, tc.id, count, err)
		}
	}
	var brandVal, variantVal, pinVal string
	_ = rawDB.QueryRow(`SELECT value_text FROM product_custom_field_values WHERE product_id = ?`, prodID).Scan(&brandVal)
	_ = rawDB.QueryRow(`SELECT value_text FROM variant_custom_field_values WHERE variant_id = ?`, varID).Scan(&variantVal)
	_ = rawDB.QueryRow(`SELECT value_text FROM item_custom_field_values WHERE item_id = ?`, itemID).Scan(&pinVal)
	if brandVal != "Acme" || variantVal != "Acme Large" || pinVal != "0451" {
		t.Fatalf("values not preserved: %q %q %q", brandVal, variantVal, pinVal)
	}
	var req int
	if err := rawDB.QueryRow(`SELECT required FROM category_custom_fields WHERE id = ?`, brandFieldID).Scan(&req); err != nil || req != 1 {
		t.Fatalf("required flag lost: %d err=%v", req, err)
	}

	res, err = rawDB.Exec(`
		INSERT INTO category_custom_fields (category_id, key, name, scope, field_type, required, sensitive, sort_order, created_at, updated_at)
		VALUES (?, 'cooking_instructions', 'Cooking Instructions', 'product', 'image', 0, 0, 2, ?, ?)
	`, catID, now, now)
	if err != nil {
		t.Fatalf("insert image field: %v", err)
	}
	imageFieldID, _ := res.LastInsertId()

	imgID := "0123456789abcdef0123456789abcdef"
	if _, err := rawDB.Exec(`INSERT INTO custom_field_images (id, mime_type, size_bytes, created_at) VALUES (?, 'image/png', 123, ?)`, imgID, now); err != nil {
		t.Fatalf("insert image metadata: %v", err)
	}
	if _, err := rawDB.Exec(`INSERT INTO product_custom_field_values (product_id, field_id, value_image_id, updated_at) VALUES (?, ?, ?, ?)`, prodID, imageFieldID, imgID, now); err != nil {
		t.Fatalf("insert product image value: %v", err)
	}
	var gotImg sql.NullString
	if err := rawDB.QueryRow(`SELECT value_image_id FROM product_custom_field_values WHERE product_id = ? AND field_id = ?`, prodID, imageFieldID).Scan(&gotImg); err != nil || !gotImg.Valid || gotImg.String != imgID {
		t.Fatalf("value_image_id = %+v err=%v", gotImg, err)
	}

	rows, err := rawDB.Query(`PRAGMA foreign_key_check`)
	if err != nil {
		t.Fatalf("foreign_key_check: %v", err)
	}
	defer rows.Close()
	if rows.Next() {
		t.Fatalf("foreign_key_check returned violations")
	}
	if err := rows.Err(); err != nil {
		t.Fatalf("foreign_key_check rows: %v", err)
	}
}

func TestMigration023VariableItemMeasurements(t *testing.T) {
	fresh, err := Open(":memory:")
	if err != nil {
		t.Fatalf("Open fresh DB: %v", err)
	}
	defer fresh.Close()

	now := NowUTC()
	res, err := fresh.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Produce', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert category: %v", err)
	}
	catID, _ := res.LastInsertId()
	res, err = fresh.Exec(`INSERT INTO locations (name, is_freezer, created_at, updated_at) VALUES ('Pantry', 0, ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert location: %v", err)
	}
	locID, _ := res.LastInsertId()
	res, err = fresh.Exec(`INSERT INTO products (name, category_id, default_location_id, created_at, updated_at) VALUES ('Tomatoes', ?, ?, ?, ?)`, catID, locID, now, now)
	if err != nil {
		t.Fatalf("insert product: %v", err)
	}
	prodID, _ := res.LastInsertId()

	var useMeasurements int
	if err := fresh.QueryRow(`SELECT use_item_measurements FROM products WHERE id = ?`, prodID).Scan(&useMeasurements); err != nil {
		t.Fatalf("query use_item_measurements: %v", err)
	}
	if useMeasurements != 0 {
		t.Fatalf("expected default use_item_measurements=0, got %d", useMeasurements)
	}
	if _, err := fresh.Exec(`UPDATE products SET use_item_measurements = 1 WHERE id = ?`, prodID); err != nil {
		t.Fatalf("set use_item_measurements: %v", err)
	}

	res, err = fresh.Exec(`INSERT INTO items (product_id, location_id, weight_value, weight_unit, created_at, updated_at) VALUES (?, ?, 1.44, 'lb', ?, ?)`, prodID, locID, now, now)
	if err != nil {
		t.Fatalf("insert item with measurement: %v", err)
	}
	itemID, _ := res.LastInsertId()
	var itemWt sql.NullFloat64
	var itemUnit sql.NullString
	if err := fresh.QueryRow(`SELECT weight_value, weight_unit FROM items WHERE id = ?`, itemID).Scan(&itemWt, &itemUnit); err != nil {
		t.Fatalf("query item measurement: %v", err)
	}
	if !itemWt.Valid || itemWt.Float64 != 1.44 || !itemUnit.Valid || itemUnit.String != "lb" {
		t.Fatalf("unexpected item measurement: %+v %+v", itemWt, itemUnit)
	}

	if _, err := fresh.Exec(`INSERT INTO shopping_cart_items (product_id, quantity, count_value, count_unit, created_at, updated_at) VALUES (?, 1, 3, 'ct', ?, ?)`, prodID, now, now); err != nil {
		t.Fatalf("insert cart item with measurement: %v", err)
	}

	// Upgraded database: applying 023 non-destructively preserves existing rows.
	dbPath := filepath.Join(t.TempDir(), "variable-item-measurements.db")
	rawDB, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	defer rawDB.Close()
	if _, err := rawDB.Exec(`CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`); err != nil {
		t.Fatalf("create schema_migrations: %v", err)
	}
	preMigration := []string{
		"001_initial.sql", "002_product_merges.sql", "003_user_theme.sql",
		"004_user_quick_actions.sql", "005_api_tokens.sql", "006_notifications.sql",
		"007_universal_label_printing.sql", "008_shopping_mode.sql", "009_shopping_list_pending.sql",
		"010_unify_shopping.sql", "011_store_and_price_tracking.sql", "012_clean_ingress_base_url.sql",
		"013_home_assistant_identities.sql", "014_shopping_list_quantity.sql", "015_consumed_reason.sql",
		"016_location_last_audited.sql", "017_named_items.sql", "018_count_measurement.sql",
		"019_rename_item_price_cents.sql", "020_category_custom_fields.sql",
		"021_category_custom_field_required.sql", "022_image_custom_fields.sql",
	}
	for _, m := range preMigration {
		body, err := migrationsFS.ReadFile("migrations/" + m)
		if err != nil {
			t.Fatalf("read %s: %v", m, err)
		}
		if _, err := rawDB.Exec(string(body)); err != nil {
			t.Fatalf("exec %s: %v", m, err)
		}
		if _, err := rawDB.Exec(`INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`, m, now); err != nil {
			t.Fatalf("record %s: %v", m, err)
		}
	}
	res, err = rawDB.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Produce', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("seed category: %v", err)
	}
	legacyCatID, _ := res.LastInsertId()
	res, err = rawDB.Exec(`INSERT INTO locations (name, is_freezer, created_at, updated_at) VALUES ('Pantry', 0, ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("seed location: %v", err)
	}
	legacyLocID, _ := res.LastInsertId()
	res, err = rawDB.Exec(`INSERT INTO products (name, category_id, default_location_id, created_at, updated_at) VALUES ('Legacy Produce', ?, ?, ?, ?)`, legacyCatID, legacyLocID, now, now)
	if err != nil {
		t.Fatalf("seed product: %v", err)
	}
	legacyProdID, _ := res.LastInsertId()
	res, err = rawDB.Exec(`INSERT INTO items (product_id, location_id, created_at, updated_at) VALUES (?, ?, ?, ?)`, legacyProdID, legacyLocID, now, now)
	if err != nil {
		t.Fatalf("seed item: %v", err)
	}
	legacyItemID, _ := res.LastInsertId()

	if err := Migrate(rawDB); err != nil {
		t.Fatalf("Migrate 023 failed: %v", err)
	}
	if err := rawDB.QueryRow(`SELECT use_item_measurements FROM products WHERE id = ?`, legacyProdID).Scan(&useMeasurements); err != nil || useMeasurements != 0 {
		t.Fatalf("expected migrated product use_item_measurements=0, got %d err=%v", useMeasurements, err)
	}
	if err := rawDB.QueryRow(`SELECT volume_value, weight_value, length_value, count_value FROM items WHERE id = ?`, legacyItemID).Scan(&itemWt, &itemWt, &itemWt, &itemWt); err != nil {
		t.Fatalf("query migrated item measurement columns: %v", err)
	}
	if itemWt.Valid {
		t.Fatalf("expected migrated item measurements NULL, got %+v", itemWt)
	}
	if err := rawDB.QueryRow(`SELECT volume_value, volume_unit, weight_value, weight_unit, length_value, length_unit, count_value, count_unit FROM shopping_cart_items LIMIT 1`).Scan(&itemWt, &itemUnit, &itemWt, &itemUnit, &itemWt, &itemUnit, &itemWt, &itemUnit); err != nil && err != sql.ErrNoRows {
		t.Fatalf("expected migrated cart measurement columns to exist: %v", err)
	}
}

func TestCategoryDefaultLocationMigration(t *testing.T) {
	// Fresh database: column and index exist, ON DELETE SET NULL clears category reference.
	fresh, err := Open(":memory:")
	if err != nil {
		t.Fatalf("Open fresh DB: %v", err)
	}
	defer fresh.Close()

	var idxCount int
	if err := fresh.QueryRow(`SELECT COUNT(1) FROM sqlite_master WHERE type = 'index' AND name = 'idx_categories_default_location_id'`).Scan(&idxCount); err != nil {
		t.Fatalf("query index: %v", err)
	}
	if idxCount != 1 {
		t.Fatalf("expected idx_categories_default_location_id to exist, got %d", idxCount)
	}

	now := NowUTC()
	res, err := fresh.Exec(`INSERT INTO locations (name, is_freezer, created_at, updated_at) VALUES ('Fridge', 0, ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert location: %v", err)
	}
	locID, _ := res.LastInsertId()

	res, err = fresh.Exec(`INSERT INTO categories (name, default_location_id, created_at, updated_at) VALUES ('Dairy', ?, ?, ?)`, locID, now, now)
	if err != nil {
		t.Fatalf("insert category: %v", err)
	}
	catID, _ := res.LastInsertId()

	var gotLoc sql.NullInt64
	if err := fresh.QueryRow(`SELECT default_location_id FROM categories WHERE id = ?`, catID).Scan(&gotLoc); err != nil {
		t.Fatalf("query category default_location_id: %v", err)
	}
	if !gotLoc.Valid || gotLoc.Int64 != locID {
		t.Fatalf("expected default_location_id=%d, got %+v", locID, gotLoc)
	}

	if _, err := fresh.Exec(`DELETE FROM locations WHERE id = ?`, locID); err != nil {
		t.Fatalf("delete location referenced only by category should succeed: %v", err)
	}
	if err := fresh.QueryRow(`SELECT default_location_id FROM categories WHERE id = ?`, catID).Scan(&gotLoc); err != nil {
		t.Fatalf("query category default_location_id after delete: %v", err)
	}
	if gotLoc.Valid {
		t.Fatalf("expected default_location_id NULL after location delete, got %+v", gotLoc)
	}

	// Upgraded database from migration 023 preserves existing categories with NULL default_location_id.
	dbPath := filepath.Join(t.TempDir(), "category-default-location.db")
	rawDB, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	defer rawDB.Close()
	if _, err := rawDB.Exec(`CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`); err != nil {
		t.Fatalf("create schema_migrations: %v", err)
	}
	preMigration := []string{
		"001_initial.sql", "002_product_merges.sql", "003_user_theme.sql",
		"004_user_quick_actions.sql", "005_api_tokens.sql", "006_notifications.sql",
		"007_universal_label_printing.sql", "008_shopping_mode.sql", "009_shopping_list_pending.sql",
		"010_unify_shopping.sql", "011_store_and_price_tracking.sql", "012_clean_ingress_base_url.sql",
		"013_home_assistant_identities.sql", "014_shopping_list_quantity.sql", "015_consumed_reason.sql",
		"016_location_last_audited.sql", "017_named_items.sql", "018_count_measurement.sql",
		"019_rename_item_price_cents.sql", "020_category_custom_fields.sql",
		"021_category_custom_field_required.sql", "022_image_custom_fields.sql",
		"023_variable_item_measurements.sql",
	}
	for _, m := range preMigration {
		body, err := migrationsFS.ReadFile("migrations/" + m)
		if err != nil {
			t.Fatalf("read %s: %v", m, err)
		}
		if _, err := rawDB.Exec(string(body)); err != nil {
			t.Fatalf("exec %s: %v", m, err)
		}
		if _, err := rawDB.Exec(`INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`, m, now); err != nil {
			t.Fatalf("record %s: %v", m, err)
		}
	}
	res, err = rawDB.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Legacy Category', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("seed category: %v", err)
	}
	legacyCatID, _ := res.LastInsertId()

	if err := Migrate(rawDB); err != nil {
		t.Fatalf("Migrate 024 failed: %v", err)
	}
	if err := rawDB.QueryRow(`SELECT default_location_id FROM categories WHERE id = ?`, legacyCatID).Scan(&gotLoc); err != nil {
		t.Fatalf("query migrated category default_location_id: %v", err)
	}
	if gotLoc.Valid {
		t.Fatalf("expected migrated category default_location_id NULL, got %+v", gotLoc)
	}
}

func TestDisableDueDateMigration(t *testing.T) {
	// Fresh database has products.disable_due_date defaulting to 0.
	fresh, err := Open(":memory:")
	if err != nil {
		t.Fatalf("open fresh db: %v", err)
	}
	defer fresh.Close()

	now := NowUTC()
	res, err := fresh.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Household', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert category: %v", err)
	}
	catID, _ := res.LastInsertId()
	res, err = fresh.Exec(`INSERT INTO locations (name, is_freezer, created_at, updated_at) VALUES ('Closet', 0, ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert location: %v", err)
	}
	locID, _ := res.LastInsertId()
	res, err = fresh.Exec(`INSERT INTO products (name, category_id, default_location_id, created_at, updated_at) VALUES ('Paper Towels', ?, ?, ?, ?)`, catID, locID, now, now)
	if err != nil {
		t.Fatalf("insert product: %v", err)
	}
	prodID, _ := res.LastInsertId()

	var disabled int
	if err := fresh.QueryRow(`SELECT disable_due_date FROM products WHERE id = ?`, prodID).Scan(&disabled); err != nil {
		t.Fatalf("query disable_due_date: %v", err)
	}
	if disabled != 0 {
		t.Fatalf("expected default disable_due_date=0, got %d", disabled)
	}

	// Upgraded database from migration 024 populates disable_due_date=0 on existing products.
	dbPath := filepath.Join(t.TempDir(), "disable-due-date.db")
	rawDB, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	defer rawDB.Close()
	if _, err := rawDB.Exec(`CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`); err != nil {
		t.Fatalf("create schema_migrations: %v", err)
	}
	preMigration := []string{
		"001_initial.sql", "002_product_merges.sql", "003_user_theme.sql",
		"004_user_quick_actions.sql", "005_api_tokens.sql", "006_notifications.sql",
		"007_universal_label_printing.sql", "008_shopping_mode.sql", "009_shopping_list_pending.sql",
		"010_unify_shopping.sql", "011_store_and_price_tracking.sql", "012_clean_ingress_base_url.sql",
		"013_home_assistant_identities.sql", "014_shopping_list_quantity.sql", "015_consumed_reason.sql",
		"016_location_last_audited.sql", "017_named_items.sql", "018_count_measurement.sql",
		"019_rename_item_price_cents.sql", "020_category_custom_fields.sql",
		"021_category_custom_field_required.sql", "022_image_custom_fields.sql",
		"023_variable_item_measurements.sql", "024_category_default_location.sql",
	}
	for _, m := range preMigration {
		body, err := migrationsFS.ReadFile("migrations/" + m)
		if err != nil {
			t.Fatalf("read %s: %v", m, err)
		}
		if _, err := rawDB.Exec(string(body)); err != nil {
			t.Fatalf("exec %s: %v", m, err)
		}
		if _, err := rawDB.Exec(`INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`, m, now); err != nil {
			t.Fatalf("record %s: %v", m, err)
		}
	}
	res, err = rawDB.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Legacy Cat', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("seed category: %v", err)
	}
	legacyCatID, _ := res.LastInsertId()
	res, err = rawDB.Exec(`INSERT INTO locations (name, is_freezer, created_at, updated_at) VALUES ('Legacy Loc', 0, ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("seed location: %v", err)
	}
	legacyLocID, _ := res.LastInsertId()
	res, err = rawDB.Exec(`INSERT INTO products (name, category_id, default_location_id, created_at, updated_at) VALUES ('Legacy Product', ?, ?, ?, ?)`, legacyCatID, legacyLocID, now, now)
	if err != nil {
		t.Fatalf("seed product: %v", err)
	}
	legacyProdID, _ := res.LastInsertId()

	if err := Migrate(rawDB); err != nil {
		t.Fatalf("Migrate 025 failed: %v", err)
	}
	if err := rawDB.QueryRow(`SELECT disable_due_date FROM products WHERE id = ?`, legacyProdID).Scan(&disabled); err != nil {
		t.Fatalf("query migrated disable_due_date: %v", err)
	}
	if disabled != 0 {
		t.Fatalf("expected migrated disable_due_date=0, got %d", disabled)
	}
}

func TestMigration026PrinterRotation(t *testing.T) {
	now := NowUTC()

	// 1. Fresh DB defaults rotation to 0 and enforces CHECK (rotation IN (0, 90, 180, 270)).
	conn, err := Open(":memory:")
	if err != nil {
		t.Fatalf("Open fresh DB: %v", err)
	}
	defer conn.Close()

	res, err := conn.Exec(`
		INSERT INTO printers (name, driver, endpoint, created_at, updated_at)
		VALUES ('Default Rot', 'browser_pdf', '', ?, ?)
	`, now, now)
	if err != nil {
		t.Fatalf("insert default rotation printer: %v", err)
	}
	defID, _ := res.LastInsertId()
	var rot int
	if err := conn.QueryRow(`SELECT rotation FROM printers WHERE id = ?`, defID).Scan(&rot); err != nil {
		t.Fatalf("select default rotation: %v", err)
	}
	if rot != 0 {
		t.Fatalf("expected default rotation 0, got %d", rot)
	}

	for _, deg := range []int{0, 90, 180, 270} {
		if _, err := conn.Exec(`
			INSERT INTO printers (name, driver, endpoint, rotation, created_at, updated_at)
			VALUES (?, 'browser_pdf', '', ?, ?, ?)
		`, "Rot "+string(rune('0'+deg/90)), deg, now, now); err != nil {
			t.Fatalf("insert valid rotation %d failed: %v", deg, err)
		}
	}
	for _, bad := range []int{45, -90, 360} {
		if _, err := conn.Exec(`
			INSERT INTO printers (name, driver, endpoint, rotation, created_at, updated_at)
			VALUES ('Bad Rot', 'browser_pdf', '', ?, ?, ?)
		`, bad, now, now); err == nil {
			t.Fatalf("expected CHECK violation for rotation %d", bad)
		}
	}

	// 2. Upgraded DB defaults pre-existing printers to rotation 0.
	dbPath := filepath.Join(t.TempDir(), "rotation_upgrade.db")
	rawDB, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	defer rawDB.Close()

	if _, err := rawDB.Exec(`CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`); err != nil {
		t.Fatalf("create schema_migrations: %v", err)
	}
	entries, err := fs.ReadDir(migrationsFS, "migrations")
	if err != nil {
		t.Fatalf("read migrations dir: %v", err)
	}
	var names []string
	for _, e := range entries {
		if !e.IsDir() && e.Name() != "026_printer_rotation.sql" {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names)
	for _, m := range names {
		body, err := migrationsFS.ReadFile("migrations/" + m)
		if err != nil {
			t.Fatalf("read %s: %v", m, err)
		}
		if _, err := rawDB.Exec(string(body)); err != nil {
			t.Fatalf("exec %s: %v", m, err)
		}
		if _, err := rawDB.Exec(`INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`, m, now); err != nil {
			t.Fatalf("record %s: %v", m, err)
		}
	}

	res, err = rawDB.Exec(`
		INSERT INTO printers (name, driver, endpoint, label_width_mm, label_height_mm, dpi, media_type, auto_detect_media, created_at, updated_at)
		VALUES ('Legacy QL', 'brother_ql_tcp', '192.168.1.50:9100', 62, 100, 300, 'continuous', 0, ?, ?)
	`, now, now)
	if err != nil {
		t.Fatalf("seed legacy printer: %v", err)
	}
	legacyID, _ := res.LastInsertId()

	if err := Migrate(rawDB); err != nil {
		t.Fatalf("Migrate 026 failed: %v", err)
	}
	if err := rawDB.QueryRow(`SELECT rotation FROM printers WHERE id = ?`, legacyID).Scan(&rot); err != nil {
		t.Fatalf("query migrated rotation: %v", err)
	}
	if rot != 0 {
		t.Fatalf("expected migrated rotation=0, got %d", rot)
	}
}

func TestMigration027UserDefaultPrinter(t *testing.T) {
	now := NowUTC()

	conn, err := Open(":memory:")
	if err != nil {
		t.Fatalf("Open fresh DB: %v", err)
	}
	defer conn.Close()

	res, err := conn.Exec(`
		INSERT INTO users (email, password_hash, role, created_at, updated_at)
		VALUES ('u@example.com', 'hash', 'member', ?, ?)
	`, now, now)
	if err != nil {
		t.Fatalf("insert user: %v", err)
	}
	userID, _ := res.LastInsertId()

	var defaultPrinter sql.NullInt64
	if err := conn.QueryRow(`SELECT default_printer_id FROM users WHERE id = ?`, userID).Scan(&defaultPrinter); err != nil {
		t.Fatalf("select default_printer_id: %v", err)
	}
	if defaultPrinter.Valid {
		t.Fatalf("expected NULL default_printer_id by default, got %d", defaultPrinter.Int64)
	}

	res, err = conn.Exec(`
		INSERT INTO printers (name, driver, endpoint, created_at, updated_at)
		VALUES ('Kitchen', 'browser_pdf', '', ?, ?)
	`, now, now)
	if err != nil {
		t.Fatalf("insert printer: %v", err)
	}
	printerID, _ := res.LastInsertId()

	if _, err := conn.Exec(`UPDATE users SET default_printer_id = ? WHERE id = ?`, printerID, userID); err != nil {
		t.Fatalf("set user default_printer_id: %v", err)
	}

	// Deleting the referenced printer clears users.default_printer_id via ON DELETE SET NULL.
	if _, err := conn.Exec(`DELETE FROM printers WHERE id = ?`, printerID); err != nil {
		t.Fatalf("delete printer: %v", err)
	}
	if err := conn.QueryRow(`SELECT default_printer_id FROM users WHERE id = ?`, userID).Scan(&defaultPrinter); err != nil {
		t.Fatalf("re-select default_printer_id: %v", err)
	}
	if defaultPrinter.Valid {
		t.Fatalf("expected NULL default_printer_id after printer deletion, got %d", defaultPrinter.Int64)
	}
}

func TestMigration028PerDigestSchedules(t *testing.T) {
	now := NowUTC()

	rawDB, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	defer rawDB.Close()
	rawDB.SetMaxOpenConns(1)
	if err := applyPragmas(rawDB); err != nil {
		t.Fatalf("apply pragmas: %v", err)
	}
	if _, err := rawDB.Exec(`
		CREATE TABLE schema_migrations (
			version TEXT PRIMARY KEY,
			applied_at TEXT NOT NULL
		)
	`); err != nil {
		t.Fatalf("create schema_migrations: %v", err)
	}

	entries, err := fs.ReadDir(migrationsFS, "migrations")
	if err != nil {
		t.Fatalf("read migrations: %v", err)
	}
	var names []string
	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(e.Name(), ".sql") && e.Name() < "028_per_digest_schedules.sql" {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names)
	for _, m := range names {
		body, err := migrationsFS.ReadFile("migrations/" + m)
		if err != nil {
			t.Fatalf("read %s: %v", m, err)
		}
		if _, err := rawDB.Exec(string(body)); err != nil {
			t.Fatalf("exec %s: %v", m, err)
		}
		if _, err := rawDB.Exec(`INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`, m, now); err != nil {
			t.Fatalf("record %s: %v", m, err)
		}
	}

	res, err := rawDB.Exec(`
		INSERT INTO users (email, password_hash, role, created_at, updated_at)
		VALUES ('legacy@example.com', 'hash', 'admin', ?, ?)
	`, now, now)
	if err != nil {
		t.Fatalf("insert user: %v", err)
	}
	userID, _ := res.LastInsertId()

	if _, err := rawDB.Exec(`
		INSERT INTO notification_preferences (
			user_id, digest_time, expiration_enabled, shopping_list_enabled,
			expiration_last_sent_date, updated_at
		) VALUES (?, '09:45', 1, 0, '2026-12-25', ?)
	`, userID, now); err != nil {
		t.Fatalf("seed legacy notification_preferences: %v", err)
	}

	if err := Migrate(rawDB); err != nil {
		t.Fatalf("Migrate 028 failed: %v", err)
	}

	var expTime, shopTime, expDays, shopDays string
	var expEnabled, shopEnabled int
	var expLastSent sql.NullString
	if err := rawDB.QueryRow(`
		SELECT expiration_digest_time, shopping_list_digest_time,
		       expiration_days, shopping_list_days,
		       expiration_enabled, shopping_list_enabled, expiration_last_sent_date
		FROM notification_preferences WHERE user_id = ?
	`, userID).Scan(&expTime, &shopTime, &expDays, &shopDays, &expEnabled, &shopEnabled, &expLastSent); err != nil {
		t.Fatalf("query migrated row: %v", err)
	}

	if expTime != "09:45" || shopTime != "09:45" {
		t.Fatalf("migrated times = (%q, %q), want (09:45, 09:45)", expTime, shopTime)
	}
	if expDays != "[0,1,2,3,4,5,6]" || shopDays != "[0,1,2,3,4,5,6]" {
		t.Fatalf("migrated days = (%q, %q), want [0,1,2,3,4,5,6]", expDays, shopDays)
	}
	if expEnabled != 1 || shopEnabled != 0 {
		t.Fatalf("migrated enabled = (%d, %d), want (1, 0)", expEnabled, shopEnabled)
	}
	if !expLastSent.Valid || expLastSent.String != "2026-12-25" {
		t.Fatalf("migrated expiration_last_sent_date = %v, want 2026-12-25", expLastSent)
	}

	rows, err := rawDB.Query(`PRAGMA table_info(notification_preferences)`)
	if err != nil {
		t.Fatalf("pragma table_info: %v", err)
	}
	defer rows.Close()
	for rows.Next() {
		var cid, notNull, pk int
		var name, colType string
		var dflt sql.NullString
		if err := rows.Scan(&cid, &name, &colType, &notNull, &dflt, &pk); err != nil {
			t.Fatalf("scan table_info: %v", err)
		}
		if name == "digest_time" {
			t.Fatalf("legacy digest_time column should have been dropped")
		}
	}
	if err := rows.Err(); err != nil {
		t.Fatalf("iterate table_info: %v", err)
	}
}

func TestMigration029PartialStockTracking(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "partial-stock.db")
	rawDB, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	defer rawDB.Close()

	if _, err := rawDB.Exec(`CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`); err != nil {
		t.Fatalf("create schema_migrations: %v", err)
	}
	entries, err := fs.ReadDir(migrationsFS, "migrations")
	if err != nil {
		t.Fatalf("read migrations dir: %v", err)
	}
	var pre029 []string
	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(e.Name(), ".sql") && e.Name() < "029_" {
			pre029 = append(pre029, e.Name())
		}
	}
	sort.Strings(pre029)

	now := NowUTC()
	for _, m := range pre029 {
		body, err := migrationsFS.ReadFile("migrations/" + m)
		if err != nil {
			t.Fatalf("read %s: %v", m, err)
		}
		if _, err := rawDB.Exec(string(body)); err != nil {
			t.Fatalf("exec %s: %v", m, err)
		}
		if _, err := rawDB.Exec(`INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`, m, now); err != nil {
			t.Fatalf("record %s: %v", m, err)
		}
	}

	res, err := rawDB.Exec(`INSERT INTO categories (name, created_at, updated_at) VALUES ('Staples', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert category: %v", err)
	}
	catID, _ := res.LastInsertId()
	res, err = rawDB.Exec(`INSERT INTO locations (name, is_freezer, created_at, updated_at) VALUES ('Pantry', 0, ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert location: %v", err)
	}
	locID, _ := res.LastInsertId()
	res, err = rawDB.Exec(`INSERT INTO products (name, category_id, default_location_id, created_at, updated_at) VALUES ('Flour', ?, ?, ?, ?)`, catID, locID, now, now)
	if err != nil {
		t.Fatalf("insert legacy product: %v", err)
	}
	prodID, _ := res.LastInsertId()
	res, err = rawDB.Exec(`INSERT INTO items (product_id, location_id, created_at, updated_at) VALUES (?, ?, ?, ?)`, prodID, locID, now, now)
	if err != nil {
		t.Fatalf("insert legacy item: %v", err)
	}
	itemID, _ := res.LastInsertId()

	if err := Migrate(rawDB); err != nil {
		t.Fatalf("Migrate 029 failed: %v", err)
	}

	var track int
	var lead sql.NullInt64
	if err := rawDB.QueryRow(`SELECT track_partial_stock, replenish_lead_days FROM products WHERE id = ?`, prodID).Scan(&track, &lead); err != nil {
		t.Fatalf("query migrated product: %v", err)
	}
	if track != 0 || lead.Valid {
		t.Fatalf("expected defaults track=0 lead=NULL, got track=%d lead=%+v", track, lead)
	}

	var remPct sql.NullInt64
	var remUpd sql.NullString
	if err := rawDB.QueryRow(`SELECT remaining_percent, remaining_updated_at FROM items WHERE id = ?`, itemID).Scan(&remPct, &remUpd); err != nil {
		t.Fatalf("query migrated item: %v", err)
	}
	if remPct.Valid || remUpd.Valid {
		t.Fatalf("expected defaults remaining_percent=NULL remaining_updated_at=NULL, got %+v %+v", remPct, remUpd)
	}

	// Valid updates succeed.
	if _, err := rawDB.Exec(`UPDATE products SET track_partial_stock = 1, replenish_lead_days = 7 WHERE id = ?`, prodID); err != nil {
		t.Fatalf("valid product update failed: %v", err)
	}
	for _, validPct := range []int{1, 50, 100} {
		if _, err := rawDB.Exec(`UPDATE items SET remaining_percent = ?, remaining_updated_at = '2026-12-26' WHERE id = ?`, validPct, itemID); err != nil {
			t.Fatalf("valid remaining_percent=%d failed: %v", validPct, err)
		}
	}

	// Invalid CHECK values fail.
	for _, badLead := range []int{0, -2} {
		if _, err := rawDB.Exec(`UPDATE products SET replenish_lead_days = ? WHERE id = ?`, badLead, prodID); err == nil {
			t.Fatalf("expected CHECK violation for replenish_lead_days=%d", badLead)
		}
	}
	for _, badPct := range []int{0, -1, 101} {
		if _, err := rawDB.Exec(`UPDATE items SET remaining_percent = ? WHERE id = ?`, badPct, itemID); err == nil {
			t.Fatalf("expected CHECK violation for remaining_percent=%d", badPct)
		}
	}
}

var migrationFilenameRE = regexp.MustCompile(`^[0-9]{3}_[a-z0-9_]+\.sql$`)

var grandfatheredMigrationDuplicates = map[string]map[string]bool{
	"024": {
		"024_category_default_location.sql": true,
		"024_user_language.sql":             true,
	},
}

func validateMigrationFilenames(names []string) error {
	if len(names) == 0 {
		return fmt.Errorf("no migration files found")
	}
	seenFiles := make(map[string]bool, len(names))
	seenPrefixes := make(map[string]string, len(names))

	for _, name := range names {
		if !migrationFilenameRE.MatchString(name) {
			return fmt.Errorf("invalid migration filename %q: must match %s", name, migrationFilenameRE.String())
		}
		if seenFiles[name] {
			return fmt.Errorf("duplicate migration filename %q", name)
		}
		seenFiles[name] = true

		prefix := name[:3]
		if allowlist, ok := grandfatheredMigrationDuplicates[prefix]; ok {
			if !allowlist[name] {
				return fmt.Errorf("unexpected migration %q using grandfathered prefix %s", name, prefix)
			}
			continue
		}
		if prev, exists := seenPrefixes[prefix]; exists {
			return fmt.Errorf("duplicate migration prefix %s: %q and %q", prefix, prev, name)
		}
		seenPrefixes[prefix] = name
	}
	return nil
}

func TestMigrationFilenamesAndUniquePrefixes(t *testing.T) {
	t.Run("embedded migrations", func(t *testing.T) {
		entries, err := fs.ReadDir(migrationsFS, "migrations")
		if err != nil {
			t.Fatalf("read embedded migrations: %v", err)
		}
		names := make([]string, 0, len(entries))
		for _, e := range entries {
			if e.IsDir() {
				t.Fatalf("unexpected directory %q inside internal/db/migrations", e.Name())
			}
			names = append(names, e.Name())
		}
		if err := validateMigrationFilenames(names); err != nil {
			t.Fatalf("migration validation failed: %v", err)
		}
	})

	t.Run("valid unique list with grandfathered 024 pair", func(t *testing.T) {
		err := validateMigrationFilenames([]string{
			"023_prev.sql",
			"024_category_default_location.sql",
			"024_user_language.sql",
			"025_next.sql",
		})
		if err != nil {
			t.Fatalf("expected valid list, got error: %v", err)
		}
	})

	t.Run("rejects duplicate non-024 prefix", func(t *testing.T) {
		err := validateMigrationFilenames([]string{
			"030_first.sql",
			"030_second.sql",
		})
		if err == nil {
			t.Fatalf("expected error for duplicate prefix 030")
		}
	})

	t.Run("rejects third 024 file", func(t *testing.T) {
		err := validateMigrationFilenames([]string{
			"024_category_default_location.sql",
			"024_user_language.sql",
			"024_extra.sql",
		})
		if err == nil {
			t.Fatalf("expected error for third 024_ migration")
		}
	})

	t.Run("rejects renamed 024 file", func(t *testing.T) {
		for _, names := range [][]string{
			{"024_category_default_location.sql", "024_renamed.sql"},
			{"024_renamed.sql"},
		} {
			if err := validateMigrationFilenames(names); err == nil {
				t.Fatalf("expected error for renamed 024_ migration list %v", names)
			}
		}
	})

	t.Run("rejects invalid filenames", func(t *testing.T) {
		for _, bad := range []string{
			"24_short.sql",
			"030_Upper.sql",
			"030_bad-dash.sql",
			"030_notes.txt",
			"README.md",
		} {
			if err := validateMigrationFilenames([]string{bad}); err == nil {
				t.Fatalf("expected error for invalid filename %q", bad)
			}
		}
	})
}
