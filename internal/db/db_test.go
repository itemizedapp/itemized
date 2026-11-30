package db

import (
	"database/sql"
	"path/filepath"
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
	if err := conn.QueryRow(`SELECT name FROM sqlite_master WHERE type='table' AND name='shopping_list_pending'`).Scan(&name); err != nil {
		t.Fatalf("expected shopping_list_pending table: %v", err)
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
		INSERT INTO shopping_list_pending (product_id, quantity, purchased_on_date, created_by_user_id, created_at, updated_at)
		VALUES (?, 2, '2026-11-30', ?, ?, ?)
	`, prodID, userID, now, now); err != nil {
		t.Fatalf("insert pending row: %v", err)
	}

	// One row per product.
	if _, err := conn.Exec(`
		INSERT INTO shopping_list_pending (product_id, quantity, created_at, updated_at)
		VALUES (?, 1, ?, ?)
	`, prodID, now, now); err == nil {
		t.Fatalf("expected primary-key violation for a second pending row per product")
	}

	// Positive quantity enforcement (on a second, valid product so only the CHECK can fail).
	res, err = conn.Exec(`
		INSERT INTO products (name, category_id, default_location_id, created_at, updated_at)
		VALUES ('Pending Product 2', ?, ?, ?, ?)
	`, catID, locID, now, now)
	if err != nil {
		t.Fatalf("insert second product: %v", err)
	}
	prod2ID, _ := res.LastInsertId()
	if _, err := conn.Exec(`
		INSERT INTO shopping_list_pending (product_id, quantity, created_at, updated_at)
		VALUES (?, 0, ?, ?)
	`, prod2ID, now, now); err == nil {
		t.Fatalf("expected CHECK violation for non-positive pending quantity")
	}
	if _, err := conn.Exec(`UPDATE shopping_list_pending SET quantity = 0 WHERE product_id = ?`, prodID); err == nil {
		t.Fatalf("expected CHECK violation when updating pending quantity to zero")
	}

	// Product deletion cascades to pending state.
	if _, err := conn.Exec(`DELETE FROM products WHERE id = ?`, prodID); err != nil {
		t.Fatalf("delete product: %v", err)
	}
	var pendingCount int
	if err := conn.QueryRow(`SELECT COUNT(1) FROM shopping_list_pending WHERE product_id = ?`, prodID).Scan(&pendingCount); err != nil {
		t.Fatalf("count pending after product delete: %v", err)
	}
	if pendingCount != 0 {
		t.Fatalf("expected pending row removed with product, got %d", pendingCount)
	}

	// User deletion keeps the pending row and nulls the creator.
	if _, err := conn.Exec(`
		INSERT INTO shopping_list_pending (product_id, quantity, created_by_user_id, created_at, updated_at)
		VALUES (?, 1, ?, ?, ?)
	`, prod2ID, userID, now, now); err != nil {
		t.Fatalf("insert pending row for second product: %v", err)
	}
	if _, err := conn.Exec(`DELETE FROM users WHERE id = ?`, userID); err != nil {
		t.Fatalf("delete user: %v", err)
	}
	var creator sql.NullInt64
	if err := conn.QueryRow(`SELECT created_by_user_id FROM shopping_list_pending WHERE product_id = ?`, prod2ID).Scan(&creator); err != nil {
		t.Fatalf("query pending creator after user delete: %v", err)
	}
	if creator.Valid {
		t.Fatalf("expected created_by_user_id to be NULL after creator deletion, got %d", creator.Int64)
	}
}

func TestShoppingModeMigration(t *testing.T) {
	conn, err := Open(":memory:")
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer conn.Close()

	tables := []string{
		"store_layouts",
		"store_layout_categories",
		"shopping_sessions",
		"shopping_session_dismissals",
		"shopping_cart_items",
		"shopping_session_committed_items",
	}
	for _, tbl := range tables {
		var name string
		if err := conn.QueryRow(`SELECT name FROM sqlite_master WHERE type='table' AND name=?`, tbl).Scan(&name); err != nil {
			t.Fatalf("expected shopping mode table %q: %v", tbl, err)
		}
	}

	now := NowUTC()
	res, err := conn.Exec(`INSERT INTO store_layouts (name, created_at, updated_at) VALUES ('Costco', ?, ?)`, now, now)
	if err != nil {
		t.Fatalf("insert store layout: %v", err)
	}
	layoutID, _ := res.LastInsertId()

	// Insert first active session.
	if _, err := conn.Exec(`
		INSERT INTO shopping_sessions (store_layout_id, phase, created_at, updated_at)
		VALUES (?, 'shopping', ?, ?)
	`, layoutID, now, now); err != nil {
		t.Fatalf("insert first active session: %v", err)
	}

	// Second active session for the same layout must fail unique partial index.
	if _, err := conn.Exec(`
		INSERT INTO shopping_sessions (store_layout_id, phase, created_at, updated_at)
		VALUES (?, 'transferring', ?, ?)
	`, layoutID, now, now); err == nil {
		t.Fatalf("expected partial unique index violation for second active session on same layout")
	}

	// Completing the first session allows starting a new active session on the same layout.
	if _, err := conn.Exec(`UPDATE shopping_sessions SET phase = 'completed', completed_at = ? WHERE store_layout_id = ?`, now, layoutID); err != nil {
		t.Fatalf("complete first session: %v", err)
	}
	if _, err := conn.Exec(`
		INSERT INTO shopping_sessions (store_layout_id, phase, created_at, updated_at)
		VALUES (?, 'shopping', ?, ?)
	`, layoutID, now, now); err != nil {
		t.Fatalf("expected new active session after completing previous one: %v", err)
	}
}
