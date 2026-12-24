package demo

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
	"time"
)

const (
	// DemoAdminEmail is the email address of the seeded demo administrator account.
	DemoAdminEmail = "demo@itemizedapp.com"
	// DefaultResetInterval is the default interval between automatic demo resets.
	DefaultResetInterval = time.Hour

	// Non-usable placeholder hash; password login is disabled in demo mode.
	demoDisabledPasswordHash = "$2a$10$demo.disabled.password.hash.placeholder0000000000000000000"
	dateLayout               = "2006-01-02"
)

// Seed populates a clean database transaction with a realistic household inventory
// dataset whose item dates are computed relative to now (UTC).
func Seed(ctx context.Context, tx *sql.Tx, now time.Time) error {
	nowUTC := now.UTC()
	nowStr := nowUTC.Format(time.RFC3339)
	today := time.Date(nowUTC.Year(), nowUTC.Month(), nowUTC.Day(), 0, 0, 0, 0, time.UTC)
	dateOffset := func(days int) string {
		return today.AddDate(0, 0, days).Format(dateLayout)
	}
	intPtr := func(v int) *int { return &v }
	int64Ptr := func(v int64) *int64 { return &v }
	floatPtr := func(v float64) *float64 { return &v }
	strPtr := func(v string) *string { return &v }

	// 1. Users
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO users (email, password_hash, role, created_at, updated_at)
		VALUES (?, ?, 'admin', ?, ?), (?, ?, 'member', ?, ?)
	`, DemoAdminEmail, demoDisabledPasswordHash, nowStr, nowStr,
		"chris@itemizedapp.com", demoDisabledPasswordHash, nowStr, nowStr); err != nil {
		return fmt.Errorf("seed users: %w", err)
	}

	// 2. Settings
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO settings (key, value, updated_at) VALUES ('due_date_average_count', '3', ?)
	`, nowStr); err != nil {
		return fmt.Errorf("seed settings: %w", err)
	}

	// 3. Locations (hierarchical, including freezers)
	insertLocation := func(name string, parentID *int64, isFreezer bool) (int64, error) {
		fz := 0
		if isFreezer {
			fz = 1
		}
		res, err := tx.ExecContext(ctx, `
			INSERT INTO locations (name, parent_id, is_freezer, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?)
		`, name, parentID, fz, nowStr, nowStr)
		if err != nil {
			return 0, fmt.Errorf("seed location %q: %w", name, err)
		}
		return res.LastInsertId()
	}

	kitchenID, err := insertLocation("Kitchen", nil, false)
	if err != nil {
		return err
	}
	pantryID, err := insertLocation("Pantry", &kitchenID, false)
	if err != nil {
		return err
	}
	fridgeID, err := insertLocation("Refrigerator", &kitchenID, false)
	if err != nil {
		return err
	}
	crisperID, err := insertLocation("Crisper Drawer", &fridgeID, false)
	if err != nil {
		return err
	}
	freezerID, err := insertLocation("Freezer", &kitchenID, true)
	if err != nil {
		return err
	}
	garageID, err := insertLocation("Garage", nil, false)
	if err != nil {
		return err
	}
	chestFreezerID, err := insertLocation("Chest Freezer", &garageID, true)
	if err != nil {
		return err
	}
	storageShelfID, err := insertLocation("Storage Shelf", &garageID, false)
	if err != nil {
		return err
	}

	// 4. Categories (hierarchical, with curated default locations)
	insertCategory := func(name string, parentID *int64, defaultLocID *int64) (int64, error) {
		res, err := tx.ExecContext(ctx, `
			INSERT INTO categories (name, parent_id, default_location_id, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?)
		`, name, parentID, defaultLocID, nowStr, nowStr)
		if err != nil {
			return 0, fmt.Errorf("seed category %q: %w", name, err)
		}
		return res.LastInsertId()
	}

	foodID, err := insertCategory("Food", nil, &pantryID)
	if err != nil {
		return err
	}
	pantryCatID, err := insertCategory("Pantry Staples", &foodID, nil)
	if err != nil {
		return err
	}
	dairyCatID, err := insertCategory("Dairy & Eggs", &foodID, &fridgeID)
	if err != nil {
		return err
	}
	produceCatID, err := insertCategory("Produce", &foodID, &crisperID)
	if err != nil {
		return err
	}
	frozenCatID, err := insertCategory("Frozen", &foodID, &freezerID)
	if err != nil {
		return err
	}
	beveragesCatID, err := insertCategory("Beverages", nil, &pantryID)
	if err != nil {
		return err
	}
	householdCatID, err := insertCategory("Household", nil, nil)
	if err != nil {
		return err
	}
	cleaningCatID, err := insertCategory("Cleaning", &householdCatID, &storageShelfID)
	if err != nil {
		return err
	}
	paperCatID, err := insertCategory("Paper Goods", &householdCatID, &storageShelfID)
	if err != nil {
		return err
	}

	// 4b. Sample Stores for Shopping Mode & price tracking
	res, err := tx.ExecContext(ctx, `
		INSERT INTO store_layouts (name, created_at, updated_at)
		VALUES ('Neighborhood Market', ?, ?)
	`, nowStr, nowStr)
	if err != nil {
		return fmt.Errorf("seed store layout: %w", err)
	}
	marketStoreID, err := res.LastInsertId()
	if err != nil {
		return fmt.Errorf("seed store layout id: %w", err)
	}
	layoutRules := []struct {
		catID    int64
		order    int
		excluded int
	}{
		{produceCatID, 1, 0},
		{dairyCatID, 2, 0},
		{pantryCatID, 3, 0},
		{beveragesCatID, 4, 0},
		{frozenCatID, 5, 0},
		{paperCatID, 6, 0},
		{cleaningCatID, 7, 1},
	}
	for _, r := range layoutRules {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO store_layout_categories (store_layout_id, category_id, sort_order, excluded)
			VALUES (?, ?, ?, ?)
		`, marketStoreID, r.catID, r.order, r.excluded); err != nil {
			return fmt.Errorf("seed store layout category %d: %w", r.catID, err)
		}
	}

	res, err = tx.ExecContext(ctx, `
		INSERT INTO store_layouts (name, created_at, updated_at)
		VALUES ('Valley Bulk Club', ?, ?)
	`, nowStr, nowStr)
	if err != nil {
		return fmt.Errorf("seed second store: %w", err)
	}
	bulkStoreID, err := res.LastInsertId()
	if err != nil {
		return fmt.Errorf("seed second store id: %w", err)
	}

	res, err = tx.ExecContext(ctx, `
		INSERT INTO store_layouts (name, created_at, updated_at)
		VALUES ('Corner Co-op', ?, ?)
	`, nowStr, nowStr)
	if err != nil {
		return fmt.Errorf("seed third store: %w", err)
	}
	coopStoreID, err := res.LastInsertId()
	if err != nil {
		return fmt.Errorf("seed third store id: %w", err)
	}

	// 5. Products, Variants, Barcodes, Items
	type productSeed struct {
		name           string
		categoryID     int64
		defaultLocID   int64
		dueDays        *int
		dueDaysOpen    *int
		dueDaysFreeze  *int
		dueDaysThaw    *int
		useAvgDue      bool
		useItemNames   bool
		labelPrintMode string
		minValue       *int
		manualShop     bool
		volVal         *float64
		volUnit        *string
		wtVal          *float64
		wtUnit         *string
		cntVal         *float64
		cntUnit        *string
	}

	insertProduct := func(p productSeed) (int64, error) {
		mode := p.labelPrintMode
		if mode == "" {
			mode = "per_item"
		}
		useAvg := 0
		if p.useAvgDue {
			useAvg = 1
		}
		useNames := 0
		if p.useItemNames {
			useNames = 1
		}
		manualShop := 0
		if p.manualShop {
			manualShop = 1
		}
		res, err := tx.ExecContext(ctx, `
			INSERT INTO products (
				name, category_id, default_location_id,
				default_due_days, default_due_days_on_open, default_due_days_on_freeze, default_due_days_on_thaw,
				use_average_for_due_date, use_item_names, label_print_mode, minimum_value, manually_added_to_shopping_list,
				volume_value, volume_unit, weight_value, weight_unit, count_value, count_unit,
				created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, p.name, p.categoryID, p.defaultLocID,
			p.dueDays, p.dueDaysOpen, p.dueDaysFreeze, p.dueDaysThaw,
			useAvg, useNames, mode, p.minValue, manualShop,
			p.volVal, p.volUnit, p.wtVal, p.wtUnit, p.cntVal, p.cntUnit,
			nowStr, nowStr)
		if err != nil {
			return 0, fmt.Errorf("seed product %q: %w", p.name, err)
		}
		return res.LastInsertId()
	}

	insertVariant := func(productID int64, name string, volVal *float64, volUnit *string, wtVal *float64, wtUnit *string, cntVal *float64, cntUnit *string) (int64, error) {
		res, err := tx.ExecContext(ctx, `
			INSERT INTO variants (product_id, name, volume_value, volume_unit, weight_value, weight_unit, count_value, count_unit, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, productID, name, volVal, volUnit, wtVal, wtUnit, cntVal, cntUnit, nowStr, nowStr)
		if err != nil {
			return 0, fmt.Errorf("seed variant %q: %w", name, err)
		}
		return res.LastInsertId()
	}

	insertBarcode := func(variantID int64, code string, defaultQty int) error {
		if defaultQty <= 0 {
			defaultQty = 1
		}
		_, err := tx.ExecContext(ctx, `
			INSERT INTO barcodes (variant_id, barcode, default_quantity, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?)
		`, variantID, code, defaultQty, nowStr, nowStr)
		if err != nil {
			return fmt.Errorf("seed barcode %q: %w", code, err)
		}
		return nil
	}

	type itemSeed struct {
		productID  int64
		variantID  *int64
		locID      int64
		name       string
		storeID    *int64
		priceCents *int64
		purchased  *string
		opened     *string
		due        *string
		consumed   *string
		notes      *string
	}

	insertItem := func(it itemSeed) error {
		var name any
		if trimmed := strings.TrimSpace(it.name); trimmed != "" {
			name = trimmed
		}
		_, err := tx.ExecContext(ctx, `
			INSERT INTO items (product_id, variant_id, location_id, name, store_id, price_cents, purchased_on_date, opened_on_date, due_on_date, consumed_on_date, notes, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, it.productID, it.variantID, it.locID, name, it.storeID, it.priceCents, it.purchased, it.opened, it.due, it.consumed, it.notes, nowStr, nowStr)
		if err != nil {
			return fmt.Errorf("seed item for product %d: %w", it.productID, err)
		}
		return nil
	}

	type historyPurchase struct {
		qty             int
		purchasedOffset int
		dueOffset       *int
		consumedOffset  int
		storeID         int64
		variantID       *int64
		priceCents      int64
	}

	seedHistory := func(productID, locID int64, entries []historyPurchase) error {
		for _, e := range entries {
			qty := e.qty
			if qty <= 0 {
				qty = 1
			}
			var due *string
			if e.dueOffset != nil {
				due = strPtr(dateOffset(*e.dueOffset))
			}
			sID := e.storeID
			pCents := e.priceCents
			for i := 0; i < qty; i++ {
				if err := insertItem(itemSeed{
					productID:  productID,
					variantID:  e.variantID,
					locID:      locID,
					storeID:    &sID,
					priceCents: &pCents,
					purchased:  strPtr(dateOffset(e.purchasedOffset)),
					due:        due,
					consumed:   strPtr(dateOffset(e.consumedOffset)),
				}); err != nil {
					return err
				}
			}
		}
		return nil
	}
	// Remove unused blank identifiers once seedHistory & coopStoreID are wired.

	// Milk, Whole: Due Soon + Opened + Consumed history for rolling-average due date & price history
	milkID, err := insertProduct(productSeed{
		name: "Milk, Whole", categoryID: dairyCatID, defaultLocID: fridgeID,
		dueDays: intPtr(10), dueDaysOpen: intPtr(5), useAvgDue: true, minValue: intPtr(1),
		volVal: floatPtr(1), volUnit: strPtr("gal"),
	})
	if err != nil {
		return err
	}
	milkGalID, err := insertVariant(milkID, "1 Gallon Jug", floatPtr(1), strPtr("gal"), nil, nil, nil, nil)
	if err != nil {
		return err
	}
	milkHalfID, err := insertVariant(milkID, "Half Gallon Carton", floatPtr(64), strPtr("fl_oz"), nil, nil, nil, nil)
	if err != nil {
		return err
	}
	if err := insertBarcode(milkGalID, "004190007561", 1); err != nil {
		return err
	}
	if err := insertBarcode(milkHalfID, "004190007562", 1); err != nil {
		return err
	}
	if err := insertItem(itemSeed{
		productID: milkID, variantID: &milkGalID, locID: fridgeID,
		storeID: &marketStoreID, priceCents: int64Ptr(479),
		purchased: strPtr(dateOffset(-6)), opened: strPtr(dateOffset(-3)), due: strPtr(dateOffset(2)),
	}); err != nil {
		return err
	}
	if err := seedHistory(milkID, fridgeID, []historyPurchase{
		{purchasedOffset: -16, dueOffset: intPtr(-6), consumedOffset: -8, storeID: marketStoreID, variantID: &milkGalID, priceCents: 469},
		{purchasedOffset: -26, dueOffset: intPtr(-16), consumedOffset: -17, storeID: coopStoreID, variantID: &milkHalfID, priceCents: 329},
		{purchasedOffset: -36, dueOffset: intPtr(-26), consumedOffset: -28, storeID: bulkStoreID, variantID: &milkGalID, priceCents: 399},
		{purchasedOffset: -58, dueOffset: intPtr(-48), consumedOffset: -49, storeID: marketStoreID, variantID: &milkGalID, priceCents: 459},
		{purchasedOffset: -78, dueOffset: intPtr(-68), consumedOffset: -69, storeID: coopStoreID, variantID: &milkHalfID, priceCents: 319},
		{purchasedOffset: -120, dueOffset: intPtr(-110), consumedOffset: -112, storeID: bulkStoreID, variantID: &milkGalID, priceCents: 389},
		{purchasedOffset: -175, dueOffset: intPtr(-165), consumedOffset: -167, storeID: marketStoreID, variantID: &milkGalID, priceCents: 449},
		{purchasedOffset: -230, dueOffset: intPtr(-220), consumedOffset: -222, storeID: coopStoreID, variantID: &milkHalfID, priceCents: 309},
		{purchasedOffset: -295, dueOffset: intPtr(-285), consumedOffset: -287, storeID: bulkStoreID, variantID: &milkGalID, priceCents: 379},
		{purchasedOffset: -390, dueOffset: intPtr(-380), consumedOffset: -382, storeID: marketStoreID, variantID: &milkGalID, priceCents: 429},
		{purchasedOffset: -445, dueOffset: intPtr(-435), consumedOffset: -437, storeID: coopStoreID, variantID: &milkHalfID, priceCents: 299},
		{purchasedOffset: -500, dueOffset: intPtr(-490), consumedOffset: -492, storeID: bulkStoreID, variantID: &milkGalID, priceCents: 369},
	}); err != nil {
		return err
	}

	// Spinach, Baby: Due Soon + multi-size variants
	spinachID, err := insertProduct(productSeed{
		name: "Spinach, Baby", categoryID: produceCatID, defaultLocID: crisperID,
		dueDays: intPtr(7), wtVal: floatPtr(5), wtUnit: strPtr("oz"),
	})
	if err != nil {
		return err
	}
	spinach5ID, err := insertVariant(spinachID, "5 oz Clamshell", nil, nil, floatPtr(5), strPtr("oz"), nil, nil)
	if err != nil {
		return err
	}
	spinach16ID, err := insertVariant(spinachID, "16 oz Club Tub", nil, nil, floatPtr(16), strPtr("oz"), nil, nil)
	if err != nil {
		return err
	}
	if err := insertItem(itemSeed{
		productID: spinachID, variantID: &spinach5ID, locID: crisperID,
		storeID: &marketStoreID, priceCents: int64Ptr(399),
		purchased: strPtr(dateOffset(-4)), due: strPtr(dateOffset(3)),
	}); err != nil {
		return err
	}
	if err := seedHistory(spinachID, crisperID, []historyPurchase{
		{purchasedOffset: -18, dueOffset: intPtr(-11), consumedOffset: -13, storeID: bulkStoreID, variantID: &spinach16ID, priceCents: 549},
		{purchasedOffset: -42, dueOffset: intPtr(-35), consumedOffset: -37, storeID: coopStoreID, variantID: &spinach5ID, priceCents: 429},
		{purchasedOffset: -72, dueOffset: intPtr(-65), consumedOffset: -67, storeID: marketStoreID, variantID: &spinach5ID, priceCents: 379},
		{purchasedOffset: -125, dueOffset: intPtr(-118), consumedOffset: -120, storeID: bulkStoreID, variantID: &spinach16ID, priceCents: 499},
		{purchasedOffset: -195, dueOffset: intPtr(-188), consumedOffset: -190, storeID: marketStoreID, variantID: &spinach5ID, priceCents: 349},
		{purchasedOffset: -265, dueOffset: intPtr(-258), consumedOffset: -260, storeID: coopStoreID, variantID: &spinach5ID, priceCents: 399},
		{purchasedOffset: -330, dueOffset: intPtr(-323), consumedOffset: -325, storeID: bulkStoreID, variantID: &spinach16ID, priceCents: 529},
		{purchasedOffset: -410, dueOffset: intPtr(-403), consumedOffset: -405, storeID: marketStoreID, variantID: &spinach5ID, priceCents: 369},
		{purchasedOffset: -490, dueOffset: intPtr(-483), consumedOffset: -485, storeID: coopStoreID, variantID: &spinach5ID, priceCents: 389},
	}); err != nil {
		return err
	}

	// Yogurt, Greek: Due Soon + Opened + shrinkflation showcase (32 oz -> 24 oz)
	yogurtID, err := insertProduct(productSeed{
		name: "Yogurt, Greek", categoryID: dairyCatID, defaultLocID: fridgeID,
		dueDays: intPtr(14), dueDaysOpen: intPtr(7), wtVal: floatPtr(32), wtUnit: strPtr("oz"),
	})
	if err != nil {
		return err
	}
	yogurt32ID, err := insertVariant(yogurtID, "Plain 32 oz Tub", nil, nil, floatPtr(32), strPtr("oz"), nil, nil)
	if err != nil {
		return err
	}
	yogurt24ID, err := insertVariant(yogurtID, "Plain 24 oz Tub", nil, nil, floatPtr(24), strPtr("oz"), nil, nil)
	if err != nil {
		return err
	}
	if err := insertBarcode(yogurt32ID, "089470001004", 1); err != nil {
		return err
	}
	if err := insertItem(itemSeed{
		productID: yogurtID, variantID: &yogurt24ID, locID: fridgeID,
		storeID: &marketStoreID, priceCents: int64Ptr(529),
		purchased: strPtr(dateOffset(-9)), opened: strPtr(dateOffset(-5)), due: strPtr(dateOffset(2)),
	}); err != nil {
		return err
	}
	if err := seedHistory(yogurtID, fridgeID, []historyPurchase{
		{purchasedOffset: -28, dueOffset: intPtr(-14), consumedOffset: -18, storeID: coopStoreID, variantID: &yogurt24ID, priceCents: 549},
		{purchasedOffset: -52, dueOffset: intPtr(-38), consumedOffset: -42, storeID: bulkStoreID, variantID: &yogurt32ID, priceCents: 499},
		{purchasedOffset: -80, dueOffset: intPtr(-66), consumedOffset: -70, storeID: marketStoreID, variantID: &yogurt32ID, priceCents: 549},
		{purchasedOffset: -140, dueOffset: intPtr(-126), consumedOffset: -130, storeID: coopStoreID, variantID: &yogurt32ID, priceCents: 589},
		{purchasedOffset: -210, dueOffset: intPtr(-196), consumedOffset: -200, storeID: bulkStoreID, variantID: &yogurt32ID, priceCents: 489},
		{purchasedOffset: -285, dueOffset: intPtr(-271), consumedOffset: -275, storeID: marketStoreID, variantID: &yogurt32ID, priceCents: 559},
		{purchasedOffset: -340, dueOffset: intPtr(-326), consumedOffset: -330, storeID: coopStoreID, variantID: &yogurt32ID, priceCents: 579},
		{purchasedOffset: -420, dueOffset: intPtr(-406), consumedOffset: -410, storeID: bulkStoreID, variantID: &yogurt32ID, priceCents: 479},
		{purchasedOffset: -505, dueOffset: intPtr(-491), consumedOffset: -495, storeID: marketStoreID, variantID: &yogurt32ID, priceCents: 549},
	}); err != nil {
		return err
	}

	// Stock, Chicken: 1 Overdue + Opened in Fridge, 2 In Stock in Pantry + steady trend
	stockID, err := insertProduct(productSeed{
		name: "Stock, Chicken", categoryID: pantryCatID, defaultLocID: pantryID,
		dueDays: intPtr(180), dueDaysOpen: intPtr(4), volVal: floatPtr(32), volUnit: strPtr("fl_oz"),
	})
	if err != nil {
		return err
	}
	stock32ID, err := insertVariant(stockID, "Low Sodium 32 fl_oz Carton", floatPtr(32), strPtr("fl_oz"), nil, nil, nil, nil)
	if err != nil {
		return err
	}
	stock48ID, err := insertVariant(stockID, "Organic 48 fl_oz Carton", floatPtr(48), strPtr("fl_oz"), nil, nil, nil, nil)
	if err != nil {
		return err
	}
	if err := insertBarcode(stock32ID, "005100001251", 1); err != nil {
		return err
	}
	for _, it := range []itemSeed{
		{productID: stockID, variantID: &stock32ID, locID: fridgeID, storeID: &marketStoreID, priceCents: int64Ptr(299), purchased: strPtr(dateOffset(-20)), opened: strPtr(dateOffset(-7)), due: strPtr(dateOffset(-3)), notes: strPtr("Opened for weeknight soup")},
		{productID: stockID, variantID: &stock32ID, locID: pantryID, storeID: &marketStoreID, priceCents: int64Ptr(299), purchased: strPtr(dateOffset(-20)), due: strPtr(dateOffset(160))},
		{productID: stockID, variantID: &stock32ID, locID: pantryID, storeID: &marketStoreID, priceCents: int64Ptr(299), purchased: strPtr(dateOffset(-20)), due: strPtr(dateOffset(160))},
	} {
		if err := insertItem(it); err != nil {
			return err
		}
	}
	if err := seedHistory(stockID, pantryID, []historyPurchase{
		{purchasedOffset: -62, dueOffset: intPtr(118), consumedOffset: -32, storeID: coopStoreID, variantID: &stock48ID, priceCents: 449},
		{purchasedOffset: -120, dueOffset: intPtr(60), consumedOffset: -90, storeID: bulkStoreID, variantID: &stock48ID, priceCents: 439},
		{purchasedOffset: -190, dueOffset: intPtr(-10), consumedOffset: -160, storeID: marketStoreID, variantID: &stock32ID, priceCents: 299},
		{purchasedOffset: -260, dueOffset: intPtr(-80), consumedOffset: -230, storeID: coopStoreID, variantID: &stock48ID, priceCents: 459},
		{purchasedOffset: -335, dueOffset: intPtr(-155), consumedOffset: -305, storeID: bulkStoreID, variantID: &stock48ID, priceCents: 439},
		{purchasedOffset: -400, dueOffset: intPtr(-220), consumedOffset: -370, storeID: marketStoreID, variantID: &stock32ID, priceCents: 299},
		{purchasedOffset: -455, dueOffset: intPtr(-275), consumedOffset: -425, storeID: coopStoreID, variantID: &stock48ID, priceCents: 449},
		{purchasedOffset: -510, dueOffset: intPtr(-330), consumedOffset: -480, storeID: bulkStoreID, variantID: &stock48ID, priceCents: 445},
	}); err != nil {
		return err
	}

	// Salsa, Fresh: Overdue + Opened, variantless product-level measurement fallback
	salsaID, err := insertProduct(productSeed{
		name: "Salsa, Fresh", categoryID: produceCatID, defaultLocID: fridgeID,
		dueDays: intPtr(10), dueDaysOpen: intPtr(5), wtVal: floatPtr(16), wtUnit: strPtr("oz"),
	})
	if err != nil {
		return err
	}
	if err := insertItem(itemSeed{
		productID: salsaID, locID: fridgeID,
		storeID: &coopStoreID, priceCents: int64Ptr(449),
		purchased: strPtr(dateOffset(-12)), opened: strPtr(dateOffset(-7)), due: strPtr(dateOffset(-2)),
	}); err != nil {
		return err
	}
	if err := seedHistory(salsaID, fridgeID, []historyPurchase{
		{purchasedOffset: -38, dueOffset: intPtr(-28), consumedOffset: -30, storeID: marketStoreID, priceCents: 429},
		{purchasedOffset: -70, dueOffset: intPtr(-60), consumedOffset: -62, storeID: coopStoreID, priceCents: 469},
		{purchasedOffset: -130, dueOffset: intPtr(-120), consumedOffset: -122, storeID: marketStoreID, priceCents: 399},
		{purchasedOffset: -200, dueOffset: intPtr(-190), consumedOffset: -192, storeID: coopStoreID, priceCents: 449},
		{purchasedOffset: -275, dueOffset: intPtr(-265), consumedOffset: -267, storeID: marketStoreID, priceCents: 419},
		{purchasedOffset: -340, dueOffset: intPtr(-330), consumedOffset: -332, storeID: coopStoreID, priceCents: 459},
		{purchasedOffset: -415, dueOffset: intPtr(-405), consumedOffset: -407, storeID: marketStoreID, priceCents: 399},
		{purchasedOffset: -480, dueOffset: intPtr(-470), consumedOffset: -472, storeID: coopStoreID, priceCents: 429},
	}); err != nil {
		return err
	}

	// Pasta, Whole Grain: In Stock with imperial & metric variants (oz <-> 100g conversion)
	pastaID, err := insertProduct(productSeed{
		name: "Pasta, Whole Grain", categoryID: pantryCatID, defaultLocID: pantryID,
		dueDays: intPtr(365), wtVal: floatPtr(16), wtUnit: strPtr("oz"),
	})
	if err != nil {
		return err
	}
	penneVarID, err := insertVariant(pastaID, "Penne 16 oz Box", nil, nil, floatPtr(16), strPtr("oz"), nil, nil)
	if err != nil {
		return err
	}
	spaghettiVarID, err := insertVariant(pastaID, "Spaghetti 16 oz Box", nil, nil, floatPtr(16), strPtr("oz"), nil, nil)
	if err != nil {
		return err
	}
	fusilliMetricID, err := insertVariant(pastaID, "Imported Fusilli 500 g Bag", nil, nil, floatPtr(500), strPtr("g"), nil, nil)
	if err != nil {
		return err
	}
	if err := insertBarcode(penneVarID, "007680828009", 1); err != nil {
		return err
	}
	if err := insertBarcode(spaghettiVarID, "007680828008", 1); err != nil {
		return err
	}
	for _, vid := range []int64{penneVarID, penneVarID, spaghettiVarID} {
		v := vid
		if err := insertItem(itemSeed{
			productID: pastaID, variantID: &v, locID: pantryID,
			storeID: &marketStoreID, priceCents: int64Ptr(249),
			purchased: strPtr(dateOffset(-15)), due: strPtr(dateOffset(350)),
		}); err != nil {
			return err
		}
	}
	if err := seedHistory(pastaID, pantryID, []historyPurchase{
		{purchasedOffset: -40, dueOffset: intPtr(325), consumedOffset: -15, storeID: coopStoreID, variantID: &fusilliMetricID, priceCents: 299},
		{qty: 2, purchasedOffset: -74, dueOffset: intPtr(291), consumedOffset: -49, storeID: bulkStoreID, variantID: &penneVarID, priceCents: 199},
		{purchasedOffset: -135, dueOffset: intPtr(230), consumedOffset: -110, storeID: marketStoreID, variantID: &spaghettiVarID, priceCents: 239},
		{purchasedOffset: -205, dueOffset: intPtr(160), consumedOffset: -180, storeID: coopStoreID, variantID: &fusilliMetricID, priceCents: 289},
		{qty: 2, purchasedOffset: -280, dueOffset: intPtr(85), consumedOffset: -255, storeID: bulkStoreID, variantID: &penneVarID, priceCents: 189},
		{purchasedOffset: -345, dueOffset: intPtr(20), consumedOffset: -320, storeID: marketStoreID, variantID: &penneVarID, priceCents: 229},
		{purchasedOffset: -430, dueOffset: intPtr(-65), consumedOffset: -405, storeID: coopStoreID, variantID: &fusilliMetricID, priceCents: 279},
		{qty: 2, purchasedOffset: -515, dueOffset: intPtr(-150), consumedOffset: -490, storeID: bulkStoreID, variantID: &spaghettiVarID, priceCents: 179},
	}); err != nil {
		return err
	}

	// Oil, Olive, Extra Virgin: In Stock + Opened + slower cadence (1 in 3M, multi in 1Y/All)
	oliveOilID, err := insertProduct(productSeed{
		name: "Oil, Olive, Extra Virgin", categoryID: pantryCatID, defaultLocID: pantryID,
		dueDays: intPtr(365), volVal: floatPtr(750), volUnit: strPtr("ml"),
	})
	if err != nil {
		return err
	}
	olive500ID, err := insertVariant(oliveOilID, "500 ml Bottle", floatPtr(500), strPtr("ml"), nil, nil, nil, nil)
	if err != nil {
		return err
	}
	olive750ID, err := insertVariant(oliveOilID, "750 ml Bottle", floatPtr(750), strPtr("ml"), nil, nil, nil, nil)
	if err != nil {
		return err
	}
	olive1000ID, err := insertVariant(oliveOilID, "1 L Bulk Tin", floatPtr(1), strPtr("l"), nil, nil, nil, nil)
	if err != nil {
		return err
	}
	if err := insertItem(itemSeed{
		productID: oliveOilID, variantID: &olive750ID, locID: pantryID,
		storeID: &coopStoreID, priceCents: int64Ptr(1499),
		purchased: strPtr(dateOffset(-40)), opened: strPtr(dateOffset(-30)), due: strPtr(dateOffset(325)),
	}); err != nil {
		return err
	}
	if err := seedHistory(oliveOilID, pantryID, []historyPurchase{
		{purchasedOffset: -115, dueOffset: intPtr(250), consumedOffset: -55, storeID: bulkStoreID, variantID: &olive1000ID, priceCents: 1599},
		{purchasedOffset: -210, dueOffset: intPtr(155), consumedOffset: -150, storeID: marketStoreID, variantID: &olive500ID, priceCents: 1149},
		{purchasedOffset: -305, dueOffset: intPtr(60), consumedOffset: -245, storeID: coopStoreID, variantID: &olive750ID, priceCents: 1449},
		{purchasedOffset: -395, dueOffset: intPtr(-30), consumedOffset: -335, storeID: bulkStoreID, variantID: &olive1000ID, priceCents: 1499},
		{purchasedOffset: -460, dueOffset: intPtr(-95), consumedOffset: -400, storeID: marketStoreID, variantID: &olive750ID, priceCents: 1399},
		{purchasedOffset: -520, dueOffset: intPtr(-155), consumedOffset: -460, storeID: coopStoreID, variantID: &olive500ID, priceCents: 1099},
	}); err != nil {
		return err
	}

	// Beans, Black: In Stock + multi-qty batches + downward trend & Lowest deal badge
	beansID, err := insertProduct(productSeed{
		name: "Beans, Black", categoryID: pantryCatID, defaultLocID: pantryID,
		dueDays: intPtr(730), wtVal: floatPtr(15), wtUnit: strPtr("oz"),
	})
	if err != nil {
		return err
	}
	beans15ID, err := insertVariant(beansID, "15 oz Can", nil, nil, floatPtr(15), strPtr("oz"), nil, nil)
	if err != nil {
		return err
	}
	beans29ID, err := insertVariant(beansID, "29 oz Family Can", nil, nil, floatPtr(29), strPtr("oz"), nil, nil)
	if err != nil {
		return err
	}
	if err := insertBarcode(beans15ID, "003940001614", 1); err != nil {
		return err
	}
	for i := 0; i < 4; i++ {
		if err := insertItem(itemSeed{
			productID: beansID, variantID: &beans15ID, locID: pantryID,
			storeID: &bulkStoreID, priceCents: int64Ptr(99),
			purchased: strPtr(dateOffset(-30)), due: strPtr(dateOffset(700)),
		}); err != nil {
			return err
		}
	}
	if err := seedHistory(beansID, pantryID, []historyPurchase{
		{qty: 2, purchasedOffset: -55, dueOffset: intPtr(675), consumedOffset: -30, storeID: marketStoreID, variantID: &beans15ID, priceCents: 139},
		{qty: 2, purchasedOffset: -80, dueOffset: intPtr(650), consumedOffset: -55, storeID: coopStoreID, variantID: &beans29ID, priceCents: 249},
		{qty: 4, purchasedOffset: -140, dueOffset: intPtr(590), consumedOffset: -115, storeID: bulkStoreID, variantID: &beans15ID, priceCents: 119},
		{qty: 2, purchasedOffset: -210, dueOffset: intPtr(520), consumedOffset: -185, storeID: marketStoreID, variantID: &beans15ID, priceCents: 135},
		{qty: 2, purchasedOffset: -280, dueOffset: intPtr(450), consumedOffset: -255, storeID: coopStoreID, variantID: &beans29ID, priceCents: 239},
		{qty: 6, purchasedOffset: -340, dueOffset: intPtr(390), consumedOffset: -315, storeID: bulkStoreID, variantID: &beans15ID, priceCents: 115},
		{qty: 3, purchasedOffset: -420, dueOffset: intPtr(310), consumedOffset: -395, storeID: marketStoreID, variantID: &beans15ID, priceCents: 129},
		{qty: 4, purchasedOffset: -500, dueOffset: intPtr(230), consumedOffset: -475, storeID: bulkStoreID, variantID: &beans15ID, priceCents: 109},
	}); err != nil {
		return err
	}

	// Berries, Mixed: In Stock in Kitchen Freezer + seasonal swings + Near lowest deal
	berriesID, err := insertProduct(productSeed{
		name: "Berries, Mixed", categoryID: frozenCatID, defaultLocID: freezerID,
		dueDays: intPtr(180), dueDaysFreeze: intPtr(180), dueDaysThaw: intPtr(3),
		wtVal: floatPtr(48), wtUnit: strPtr("oz"),
	})
	if err != nil {
		return err
	}
	berries16ID, err := insertVariant(berriesID, "16 oz Bag", nil, nil, floatPtr(16), strPtr("oz"), nil, nil)
	if err != nil {
		return err
	}
	berries48ID, err := insertVariant(berriesID, "48 oz Club Bag", nil, nil, floatPtr(48), strPtr("oz"), nil, nil)
	if err != nil {
		return err
	}
	for i := 0; i < 2; i++ {
		if err := insertItem(itemSeed{
			productID: berriesID, variantID: &berries48ID, locID: freezerID,
			storeID: &bulkStoreID, priceCents: int64Ptr(949),
			purchased: strPtr(dateOffset(-25)), due: strPtr(dateOffset(155)),
		}); err != nil {
			return err
		}
	}
	if err := seedHistory(berriesID, freezerID, []historyPurchase{
		{purchasedOffset: -52, dueOffset: intPtr(128), consumedOffset: -32, storeID: marketStoreID, variantID: &berries16ID, priceCents: 479},
		{purchasedOffset: -78, dueOffset: intPtr(102), consumedOffset: -58, storeID: coopStoreID, variantID: &berries16ID, priceCents: 529},
		{purchasedOffset: -145, dueOffset: intPtr(35), consumedOffset: -125, storeID: bulkStoreID, variantID: &berries48ID, priceCents: 919},
		{purchasedOffset: -215, dueOffset: intPtr(-35), consumedOffset: -195, storeID: marketStoreID, variantID: &berries16ID, priceCents: 429},
		{purchasedOffset: -285, dueOffset: intPtr(-105), consumedOffset: -265, storeID: coopStoreID, variantID: &berries16ID, priceCents: 549},
		{purchasedOffset: -345, dueOffset: intPtr(-165), consumedOffset: -325, storeID: bulkStoreID, variantID: &berries48ID, priceCents: 999},
		{purchasedOffset: -430, dueOffset: intPtr(-250), consumedOffset: -410, storeID: marketStoreID, variantID: &berries16ID, priceCents: 459},
		{purchasedOffset: -510, dueOffset: intPtr(-330), consumedOffset: -490, storeID: bulkStoreID, variantID: &berries48ID, priceCents: 929},
	}); err != nil {
		return err
	}

	// Beef, Ground: In Stock in Garage Chest Freezer + upward inflation trend
	beefID, err := insertProduct(productSeed{
		name: "Beef, Ground", categoryID: frozenCatID, defaultLocID: chestFreezerID,
		dueDays: intPtr(4), dueDaysFreeze: intPtr(120), dueDaysThaw: intPtr(2),
		wtVal: floatPtr(1), wtUnit: strPtr("lb"),
	})
	if err != nil {
		return err
	}
	beef1ID, err := insertVariant(beefID, "1 lb Pack", nil, nil, floatPtr(1), strPtr("lb"), nil, nil)
	if err != nil {
		return err
	}
	beef3ID, err := insertVariant(beefID, "3 lb Family Pack", nil, nil, floatPtr(3), strPtr("lb"), nil, nil)
	if err != nil {
		return err
	}
	for i := 0; i < 3; i++ {
		if err := insertItem(itemSeed{
			productID: beefID, variantID: &beef1ID, locID: chestFreezerID,
			storeID: &marketStoreID, priceCents: int64Ptr(749),
			purchased: strPtr(dateOffset(-14)), due: strPtr(dateOffset(106)),
			notes: strPtr("Vacuum sealed 1 lb pack"),
		}); err != nil {
			return err
		}
	}
	if err := seedHistory(beefID, chestFreezerID, []historyPurchase{
		{purchasedOffset: -34, dueOffset: intPtr(86), consumedOffset: -16, storeID: bulkStoreID, variantID: &beef3ID, priceCents: 1799},
		{purchasedOffset: -60, dueOffset: intPtr(60), consumedOffset: -42, storeID: coopStoreID, variantID: &beef1ID, priceCents: 799},
		{purchasedOffset: -82, dueOffset: intPtr(38), consumedOffset: -64, storeID: marketStoreID, variantID: &beef1ID, priceCents: 719},
		{purchasedOffset: -130, dueOffset: intPtr(-10), consumedOffset: -112, storeID: bulkStoreID, variantID: &beef3ID, priceCents: 1699},
		{purchasedOffset: -195, dueOffset: intPtr(-75), consumedOffset: -177, storeID: marketStoreID, variantID: &beef1ID, priceCents: 679},
		{purchasedOffset: -265, dueOffset: intPtr(-145), consumedOffset: -247, storeID: coopStoreID, variantID: &beef1ID, priceCents: 749},
		{purchasedOffset: -335, dueOffset: intPtr(-215), consumedOffset: -317, storeID: bulkStoreID, variantID: &beef3ID, priceCents: 1649},
		{purchasedOffset: -405, dueOffset: intPtr(-285), consumedOffset: -387, storeID: marketStoreID, variantID: &beef1ID, priceCents: 649},
		{purchasedOffset: -460, dueOffset: intPtr(-340), consumedOffset: -442, storeID: coopStoreID, variantID: &beef1ID, priceCents: 699},
		{purchasedOffset: -515, dueOffset: intPtr(-395), consumedOffset: -497, storeID: bulkStoreID, variantID: &beef3ID, priceCents: 1549},
	}); err != nil {
		return err
	}

	// Paper Towels: Low Stock -> Shopping List + count (ct) unit pricing & cheaper_store hint
	paperTowelsID, err := insertProduct(productSeed{
		name: "Paper Towels", categoryID: paperCatID, defaultLocID: storageShelfID,
		labelPrintMode: "none", minValue: intPtr(2),
		cntVal: floatPtr(6), cntUnit: strPtr("ct"),
	})
	if err != nil {
		return err
	}
	paper6ID, err := insertVariant(paperTowelsID, "6-Roll Pack", nil, nil, nil, nil, floatPtr(6), strPtr("ct"))
	if err != nil {
		return err
	}
	paper12ID, err := insertVariant(paperTowelsID, "12-Roll Mega Pack", nil, nil, nil, nil, floatPtr(12), strPtr("ct"))
	if err != nil {
		return err
	}
	if err := insertItem(itemSeed{
		productID: paperTowelsID, variantID: &paper6ID, locID: storageShelfID,
		storeID: &marketStoreID, priceCents: int64Ptr(1199),
		purchased: strPtr(dateOffset(-10)),
	}); err != nil {
		return err
	}
	if err := seedHistory(paperTowelsID, storageShelfID, []historyPurchase{
		{purchasedOffset: -44, consumedOffset: -19, storeID: bulkStoreID, variantID: &paper12ID, priceCents: 1699},
		{purchasedOffset: -76, consumedOffset: -51, storeID: coopStoreID, variantID: &paper6ID, priceCents: 1249},
		{purchasedOffset: -140, consumedOffset: -115, storeID: marketStoreID, variantID: &paper6ID, priceCents: 1149},
		{purchasedOffset: -210, consumedOffset: -185, storeID: bulkStoreID, variantID: &paper12ID, priceCents: 1649},
		{purchasedOffset: -285, consumedOffset: -260, storeID: coopStoreID, variantID: &paper6ID, priceCents: 1199},
		{purchasedOffset: -345, consumedOffset: -320, storeID: marketStoreID, variantID: &paper6ID, priceCents: 1099},
		{purchasedOffset: -425, consumedOffset: -400, storeID: bulkStoreID, variantID: &paper12ID, priceCents: 1599},
		{purchasedOffset: -510, consumedOffset: -485, storeID: marketStoreID, variantID: &paper6ID, priceCents: 1049},
	}); err != nil {
		return err
	}

	// Water, Sparkling: Low Stock -> Shopping List (multi-pack barcode, grouped batches & cheaper_store hint)
	waterID, err := insertProduct(productSeed{
		name: "Water, Sparkling", categoryID: beveragesCatID, defaultLocID: pantryID,
		dueDays: intPtr(180), minValue: intPtr(4), volVal: floatPtr(12), volUnit: strPtr("fl_oz"),
	})
	if err != nil {
		return err
	}
	water12ID, err := insertVariant(waterID, "Lime 12-Pack", floatPtr(12), strPtr("fl_oz"), nil, nil, nil, nil)
	if err != nil {
		return err
	}
	water16ID, err := insertVariant(waterID, "Grapefruit 16 fl_oz Can", floatPtr(16), strPtr("fl_oz"), nil, nil, nil, nil)
	if err != nil {
		return err
	}
	if err := insertBarcode(water12ID, "001299310101", 12); err != nil {
		return err
	}
	for i := 0; i < 2; i++ {
		if err := insertItem(itemSeed{
			productID: waterID, variantID: &water12ID, locID: pantryID,
			storeID: &marketStoreID, priceCents: int64Ptr(50),
			purchased: strPtr(dateOffset(-12)), due: strPtr(dateOffset(168)),
		}); err != nil {
			return err
		}
	}
	if err := seedHistory(waterID, pantryID, []historyPurchase{
		{qty: 12, purchasedOffset: -32, dueOffset: intPtr(148), consumedOffset: -12, storeID: bulkStoreID, variantID: &water12ID, priceCents: 39},
		{qty: 2, purchasedOffset: -64, dueOffset: intPtr(116), consumedOffset: -44, storeID: coopStoreID, variantID: &water16ID, priceCents: 129},
		{qty: 12, purchasedOffset: -115, dueOffset: intPtr(65), consumedOffset: -95, storeID: marketStoreID, variantID: &water12ID, priceCents: 48},
		{qty: 12, purchasedOffset: -175, dueOffset: intPtr(5), consumedOffset: -155, storeID: bulkStoreID, variantID: &water12ID, priceCents: 38},
		{qty: 2, purchasedOffset: -245, dueOffset: intPtr(-65), consumedOffset: -225, storeID: coopStoreID, variantID: &water16ID, priceCents: 119},
		{qty: 12, purchasedOffset: -320, dueOffset: intPtr(-140), consumedOffset: -300, storeID: marketStoreID, variantID: &water12ID, priceCents: 46},
		{qty: 12, purchasedOffset: -395, dueOffset: intPtr(-215), consumedOffset: -375, storeID: bulkStoreID, variantID: &water12ID, priceCents: 37},
		{qty: 2, purchasedOffset: -450, dueOffset: intPtr(-270), consumedOffset: -430, storeID: coopStoreID, variantID: &water16ID, priceCents: 115},
		{qty: 12, purchasedOffset: -495, dueOffset: intPtr(-315), consumedOffset: -475, storeID: marketStoreID, variantID: &water12ID, priceCents: 45},
	}); err != nil {
		return err
	}

	// Coffee, Whole Bean: Manually added to Shopping List + rising trend + cheaper_store hint
	coffeeID, err := insertProduct(productSeed{
		name: "Coffee, Whole Bean", categoryID: beveragesCatID, defaultLocID: pantryID,
		dueDays: intPtr(90), manualShop: true, wtVal: floatPtr(12), wtUnit: strPtr("oz"),
	})
	if err != nil {
		return err
	}
	coffee12ID, err := insertVariant(coffeeID, "12 oz Roaster Bag", nil, nil, floatPtr(12), strPtr("oz"), nil, nil)
	if err != nil {
		return err
	}
	coffee32ID, err := insertVariant(coffeeID, "2 lb Club Bag", nil, nil, floatPtr(2), strPtr("lb"), nil, nil)
	if err != nil {
		return err
	}
	if err := insertItem(itemSeed{
		productID: coffeeID, variantID: &coffee12ID, locID: pantryID,
		storeID: &marketStoreID, priceCents: int64Ptr(1299),
		purchased: strPtr(dateOffset(-14)), opened: strPtr(dateOffset(-10)), due: strPtr(dateOffset(76)),
	}); err != nil {
		return err
	}
	if err := seedHistory(coffeeID, pantryID, []historyPurchase{
		{purchasedOffset: -35, dueOffset: intPtr(55), consumedOffset: -13, storeID: bulkStoreID, variantID: &coffee32ID, priceCents: 2199},
		{purchasedOffset: -68, dueOffset: intPtr(22), consumedOffset: -46, storeID: coopStoreID, variantID: &coffee12ID, priceCents: 1399},
		{purchasedOffset: -115, dueOffset: intPtr(-25), consumedOffset: -93, storeID: marketStoreID, variantID: &coffee12ID, priceCents: 1199},
		{purchasedOffset: -175, dueOffset: intPtr(-85), consumedOffset: -153, storeID: bulkStoreID, variantID: &coffee32ID, priceCents: 2099},
		{purchasedOffset: -240, dueOffset: intPtr(-150), consumedOffset: -218, storeID: coopStoreID, variantID: &coffee12ID, priceCents: 1299},
		{purchasedOffset: -310, dueOffset: intPtr(-220), consumedOffset: -288, storeID: marketStoreID, variantID: &coffee12ID, priceCents: 1149},
		{purchasedOffset: -350, dueOffset: intPtr(-260), consumedOffset: -328, storeID: bulkStoreID, variantID: &coffee32ID, priceCents: 1999},
		{purchasedOffset: -410, dueOffset: intPtr(-320), consumedOffset: -388, storeID: coopStoreID, variantID: &coffee12ID, priceCents: 1249},
		{purchasedOffset: -465, dueOffset: intPtr(-375), consumedOffset: -443, storeID: marketStoreID, variantID: &coffee12ID, priceCents: 1099},
		{purchasedOffset: -520, dueOffset: intPtr(-430), consumedOffset: -498, storeID: bulkStoreID, variantID: &coffee32ID, priceCents: 1899},
	}); err != nil {
		return err
	}

	// Soap, Dish: In Stock + slower cadence (1 in 3M, multi in 1Y/All) + refill jug savings
	soapID, err := insertProduct(productSeed{
		name: "Soap, Dish", categoryID: cleaningCatID, defaultLocID: kitchenID,
		labelPrintMode: "none", volVal: floatPtr(24), volUnit: strPtr("fl_oz"),
	})
	if err != nil {
		return err
	}
	soap24ID, err := insertVariant(soapID, "24 fl_oz Bottle", floatPtr(24), strPtr("fl_oz"), nil, nil, nil, nil)
	if err != nil {
		return err
	}
	soap56ID, err := insertVariant(soapID, "56 fl_oz Refill Jug", floatPtr(56), strPtr("fl_oz"), nil, nil, nil, nil)
	if err != nil {
		return err
	}
	for i := 0; i < 2; i++ {
		if err := insertItem(itemSeed{
			productID: soapID, variantID: &soap24ID, locID: kitchenID,
			storeID: &marketStoreID, priceCents: int64Ptr(429),
			purchased: strPtr(dateOffset(-20)),
		}); err != nil {
			return err
		}
	}
	if err := seedHistory(soapID, kitchenID, []historyPurchase{
		{purchasedOffset: -110, consumedOffset: -45, storeID: bulkStoreID, variantID: &soap56ID, priceCents: 699},
		{purchasedOffset: -205, consumedOffset: -140, storeID: coopStoreID, variantID: &soap24ID, priceCents: 479},
		{purchasedOffset: -300, consumedOffset: -235, storeID: marketStoreID, variantID: &soap24ID, priceCents: 419},
		{purchasedOffset: -390, consumedOffset: -325, storeID: bulkStoreID, variantID: &soap56ID, priceCents: 679},
		{purchasedOffset: -450, consumedOffset: -385, storeID: coopStoreID, variantID: &soap24ID, priceCents: 469},
		{purchasedOffset: -505, consumedOffset: -440, storeID: marketStoreID, variantID: &soap24ID, priceCents: 399},
	}); err != nil {
		return err
	}

	// Leftovers: custom per-item names across due-soon, frozen, and consumed states
	leftoversID, err := insertProduct(productSeed{
		name: "Leftovers", categoryID: foodID, defaultLocID: fridgeID,
		dueDays: intPtr(4), dueDaysFreeze: intPtr(90),
		useItemNames: true, labelPrintMode: "per_item",
	})
	if err != nil {
		return err
	}
	for _, it := range []itemSeed{
		{productID: leftoversID, locID: fridgeID, name: "Chicken Tortilla Soup",
			purchased: strPtr(dateOffset(-2)), due: strPtr(dateOffset(2))},
		{productID: leftoversID, locID: freezerID, name: "Beef Chili",
			purchased: strPtr(dateOffset(-10)), due: strPtr(dateOffset(80))},
		{productID: leftoversID, locID: fridgeID, name: "Roasted Vegetable Lasagna",
			purchased: strPtr(dateOffset(-8)), due: strPtr(dateOffset(-4)), consumed: strPtr(dateOffset(-5))},
	} {
		if err := insertItem(it); err != nil {
			return err
		}
	}

	// 6. Sample disabled printer
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO printers (name, description, driver, endpoint, printer_model, enabled, created_at, updated_at)
		VALUES (?, ?, 'ipp_zpl', ?, ?, 0, ?, ?)
	`, "Kitchen Zebra ZSB", "Sample LAN label printer (printing disabled in demo mode)",
		"http://192.168.1.50:631/ipp/print", "Zebra ZSB", nowStr, nowStr); err != nil {
		return fmt.Errorf("seed printer: %w", err)
	}

	return nil
}
