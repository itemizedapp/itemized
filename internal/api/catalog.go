package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"

	"itemized/internal/auth"
	"itemized/internal/db"
	"itemized/internal/domain"
	"itemized/internal/printer"
)

type ProductLocationCount struct {
	LocationID   int64  `json:"location_id"`
	LocationName string `json:"location_name"`
	Count        int    `json:"count"`
}

type Product struct {
	ID                          int64          `json:"id"`
	LegacyUUID                  *string        `json:"legacy_uuid,omitempty"`
	Name                        string         `json:"name"`
	CategoryID                  int64          `json:"category_id"`
	CategoryName                string         `json:"category_name,omitempty"`
	DefaultLocationID           int64          `json:"default_location_id"`
	DefaultLocationName         string         `json:"default_location_name,omitempty"`
	DefaultDueDays              *int           `json:"default_due_days"`
	CalculatedDueDays           *int           `json:"calculated_due_days"`
	DefaultDueDaysOnOpen        *int           `json:"default_due_days_on_open"`
	DefaultDueDaysOnFreeze      *int           `json:"default_due_days_on_freeze"`
	DefaultDueDaysOnThaw        *int           `json:"default_due_days_on_thaw"`
	UseAverageForDueDate        bool           `json:"use_average_for_due_date"`
	DisableDueDate              bool           `json:"disable_due_date"`
	UseItemNames                bool           `json:"use_item_names"`
	UseItemMeasurements         bool           `json:"use_item_measurements"`
	LabelPrintMode              string                    `json:"label_print_mode"`
	MinimumValue                *int                      `json:"minimum_value"`
	ManuallyAddedToShoppingList bool                      `json:"manually_added_to_shopping_list"`
	ShoppingListQuantity        *int                      `json:"shopping_list_quantity"`
	TrackPartialStock           bool                      `json:"track_partial_stock"`
	ReplenishLeadDays           *int                      `json:"replenish_lead_days"`
	DepletionForecast           *domain.DepletionForecast `json:"depletion_forecast"`
	EffectiveStockCount         *float64                  `json:"effective_stock_count"`
	ProjectedShortage           int                       `json:"-"`
	VolumeValue                 *float64                  `json:"volume_value"`
	VolumeUnit                  *string                   `json:"volume_unit"`
	WeightValue                 *float64                  `json:"weight_value"`
	WeightUnit                  *string                   `json:"weight_unit"`
	LengthValue                 *float64                  `json:"length_value"`
	LengthUnit                  *string                   `json:"length_unit"`
	CountValue                  *float64                  `json:"count_value"`
	CountUnit                   *string                   `json:"count_unit"`
	InStockCount                int                       `json:"in_stock_count"`
	UnopenedCount               int                       `json:"unopened_count"`
	NextDueOnDate               *string                   `json:"next_due_on_date"`
	NextLocationName            string                    `json:"next_location_name,omitempty"`
	LocationCounts              []ProductLocationCount    `json:"location_counts"`
	NextItemID                  *int64                    `json:"-"`
	MatchedVariantNames         []string                  `json:"matched_variant_names,omitempty"`
	MatchedItemNames            []string                  `json:"matched_item_names,omitempty"`
	OnShoppingList              bool                      `json:"on_shopping_list"`
	LowStock                    bool                      `json:"low_stock"`
	LowStockAmount              *int                      `json:"low_stock_amount"`
	DueSoon                     bool                      `json:"due_soon"`
	Overdue                     bool                      `json:"overdue"`
	CustomFields                map[string]any            `json:"custom_fields"`
	SensitiveFieldsSet          []string                  `json:"sensitive_fields_set,omitempty"`
	CreatedAt                   string                    `json:"created_at"`
	UpdatedAt                   string                    `json:"updated_at"`
}

func (p Product) effectiveShortage() int {
	phys := domain.ShoppingListShortage(p.InStockCount, p.MinimumValue)
	if p.ProjectedShortage > phys {
		return p.ProjectedShortage
	}
	return phys
}


// --- Products, Variants, Barcodes ---

type productInput struct {
	Name                        string         `json:"name"`
	CategoryID                  int64          `json:"category_id"`
	DefaultLocationID           int64          `json:"default_location_id"`
	DefaultDueDays              *int           `json:"default_due_days"`
	CalculatedDueDays           *int           `json:"calculated_due_days"`
	DefaultDueDaysOnOpen        *int           `json:"default_due_days_on_open"`
	DefaultDueDaysOnFreeze      *int           `json:"default_due_days_on_freeze"`
	DefaultDueDaysOnThaw        *int           `json:"default_due_days_on_thaw"`
	UseAverageForDueDate        bool           `json:"use_average_for_due_date"`
	DisableDueDate              bool           `json:"disable_due_date"`
	UseItemNames                bool           `json:"use_item_names"`
	UseItemMeasurements         bool           `json:"use_item_measurements"`
	LabelPrintMode              string         `json:"label_print_mode"`
	MinimumValue                *int           `json:"minimum_value"`
	ManuallyAddedToShoppingList bool           `json:"manually_added_to_shopping_list"`
	TrackPartialStock           bool           `json:"track_partial_stock"`
	ReplenishLeadDays           *int           `json:"replenish_lead_days"`
	VolumeValue                 *float64       `json:"volume_value"`
	VolumeUnit                  *string        `json:"volume_unit"`
	WeightValue                 *float64       `json:"weight_value"`
	WeightUnit                  *string        `json:"weight_unit"`
	LengthValue                 *float64       `json:"length_value"`
	LengthUnit                  *string        `json:"length_unit"`
	CountValue                  *float64       `json:"count_value"`
	CountUnit                   *string        `json:"count_unit"`
	CustomFields                map[string]any `json:"custom_fields,omitempty"`
}

func (p *productInput) validate() error {
	return p.validateWithDefault("per_item")
}

func (p *productInput) validateWithDefault(defaultPrintMode string) error {
	p.Name = strings.TrimSpace(p.Name)
	if p.Name == "" {
		return errors.New("name is required")
	}
	if p.CategoryID <= 0 {
		return errors.New("category_id is required")
	}
	if p.DefaultLocationID <= 0 {
		return errors.New("default_location_id is required")
	}
	if p.LabelPrintMode == "" {
		if isValidLabelPrintMode(defaultPrintMode) {
			p.LabelPrintMode = defaultPrintMode
		} else {
			p.LabelPrintMode = "per_item"
		}
	}
	if !isValidLabelPrintMode(p.LabelPrintMode) {
		return errors.New("invalid label_print_mode")
	}
	if p.ReplenishLeadDays != nil {
		if *p.ReplenishLeadDays <= 0 {
			return errors.New("replenish_lead_days must be positive")
		}
		if !p.TrackPartialStock {
			return errors.New("replenish_lead_days requires track_partial_stock to be enabled")
		}
		if p.MinimumValue == nil || *p.MinimumValue < 1 {
			return errors.New("replenish_lead_days requires minimum_value of at least 1")
		}
	}
	return domain.ValidateProductMeasurement(domain.Measurement{
		VolumeValue: p.VolumeValue, VolumeUnit: p.VolumeUnit,
		WeightValue: p.WeightValue, WeightUnit: p.WeightUnit,
		LengthValue: p.LengthValue, LengthUnit: p.LengthUnit,
		CountValue: p.CountValue, CountUnit: p.CountUnit,
	}, p.UseItemMeasurements)
}

func (s *Server) loadProducts(ctx context.Context, searchQuery string) ([]Product, error) {
	products, _, err := s.loadProductsWithLocationScope(ctx, searchQuery, nil)
	return products, err
}

func (s *Server) loadProductsWithLocationScope(ctx context.Context, searchQuery string, allowedLocs map[int64]bool) ([]Product, map[int64]bool, error) {
	products, locMap, catMap, err := s.loadProductRows(ctx, searchQuery)
	if err != nil {
		return nil, nil, err
	}
	hasScopedItem, err := s.populateProductStats(ctx, products, catMap, locMap, allowedLocs)
	if err != nil {
		return nil, nil, err
	}
	return products, hasScopedItem, nil
}

func (s *Server) lookupExactBarcodeProductIDs(ctx context.Context, candidates []string) ([]any, error) {
	var rows *sql.Rows
	var err error
	if len(candidates) == 1 {
		rows, err = s.DB.QueryContext(ctx, `
			SELECT DISTINCT v.product_id
			FROM barcodes b
			JOIN variants v ON v.id = b.variant_id
			WHERE b.barcode = ?
		`, candidates[0])
	} else {
		placeholders := strings.TrimRight(strings.Repeat("?,", len(candidates)), ",")
		args := make([]any, len(candidates))
		for i, c := range candidates {
			args[i] = c
		}
		rows, err = s.DB.QueryContext(ctx, `
			SELECT DISTINCT v.product_id
			FROM barcodes b
			JOIN variants v ON v.id = b.variant_id
			WHERE b.barcode IN (`+placeholders+`)
		`, args...)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var matchedIDs []any
	for rows.Next() {
		var pid int64
		if scanErr := rows.Scan(&pid); scanErr != nil {
			return nil, scanErr
		}
		matchedIDs = append(matchedIDs, pid)
	}
	return matchedIDs, rows.Err()
}

func (s *Server) loadFuzzySearchNameIndexes(ctx context.Context) (map[int64][]string, map[int64][]string, error) {
	variantNames := make(map[int64][]string)
	vnRows, err := s.DB.QueryContext(ctx, `
		SELECT product_id, name
		FROM variants
		WHERE name IS NOT NULL AND TRIM(name) != ''
	`)
	if err != nil {
		return nil, nil, err
	}
	for vnRows.Next() {
		var pid int64
		var vname string
		if scanErr := vnRows.Scan(&pid, &vname); scanErr != nil {
			vnRows.Close()
			return nil, nil, scanErr
		}
		variantNames[pid] = append(variantNames[pid], vname)
	}
	if err := vnRows.Err(); err != nil {
		vnRows.Close()
		return nil, nil, err
	}
	vnRows.Close()

	activeItemNames := make(map[int64][]string)
	inRows, err := s.DB.QueryContext(ctx, `
		SELECT product_id, name
		FROM items
		WHERE consumed_on_date IS NULL AND name IS NOT NULL AND TRIM(name) != ''
	`)
	if err != nil {
		return nil, nil, err
	}
	for inRows.Next() {
		var pid int64
		var iname string
		if scanErr := inRows.Scan(&pid, &iname); scanErr != nil {
			inRows.Close()
			return nil, nil, scanErr
		}
		activeItemNames[pid] = append(activeItemNames[pid], iname)
	}
	if err := inRows.Err(); err != nil {
		inRows.Close()
		return nil, nil, err
	}
	inRows.Close()
	return variantNames, activeItemNames, nil
}

func matchChildSearchNames(productName string, names []string, cleanQ string, keywords []string, best *domain.SearchMatch) []string {
	type childNameMatch struct {
		name  string
		match domain.SearchMatch
	}
	matchedByKey := make(map[string]childNameMatch)
	for _, childName := range names {
		trimmedName := strings.TrimSpace(childName)
		if trimmedName == "" {
			continue
		}
		cm := domain.MatchProductChildSearch(productName, trimmedName, cleanQ, keywords)
		if !cm.Matched {
			continue
		}
		if !best.Matched || cm.Tier > best.Tier || (cm.Tier == best.Tier && cm.Similarity > best.Similarity) {
			*best = cm
		}
		key := strings.ToLower(trimmedName)
		prev, exists := matchedByKey[key]
		if !exists || cm.Tier > prev.match.Tier || (cm.Tier == prev.match.Tier && cm.Similarity > prev.match.Similarity) {
			matchedByKey[key] = childNameMatch{name: trimmedName, match: cm}
		}
	}
	if len(matchedByKey) == 0 {
		return nil
	}
	matched := make([]childNameMatch, 0, len(matchedByKey))
	for _, entry := range matchedByKey {
		matched = append(matched, entry)
	}
	sort.SliceStable(matched, func(i, j int) bool {
		if matched[i].match.Tier != matched[j].match.Tier {
			return matched[i].match.Tier > matched[j].match.Tier
		}
		if matched[i].match.Similarity != matched[j].match.Similarity {
			return matched[i].match.Similarity > matched[j].match.Similarity
		}
		return strings.ToLower(matched[i].name) < strings.ToLower(matched[j].name)
	})
	out := make([]string, len(matched))
	for i, entry := range matched {
		out[i] = entry.name
	}
	return out
}

func matchAndRankProducts(rows *sql.Rows, cleanQ string, keywords []string, variantNames, activeItemNames map[int64][]string, catMap map[int64]Category, locMap map[int64]Location) ([]Product, error) {
	type scoredProduct struct {
		product Product
		match   domain.SearchMatch
	}
	var scored []scoredProduct
	for rows.Next() {
		p, err := scanProduct(rows)
		if err != nil {
			return nil, err
		}
		m := domain.MatchProductSearch(p.Name, cleanQ, keywords)
		p.MatchedVariantNames = matchChildSearchNames(p.Name, variantNames[p.ID], cleanQ, keywords, &m)
		p.MatchedItemNames = matchChildSearchNames(p.Name, activeItemNames[p.ID], cleanQ, keywords, &m)
		if !m.Matched {
			continue
		}
		if c, ok := catMap[p.CategoryID]; ok {
			p.CategoryName = c.HierarchyName
		}
		if l, ok := locMap[p.DefaultLocationID]; ok {
			p.DefaultLocationName = l.HierarchyName
		}
		scored = append(scored, scoredProduct{product: p, match: m})
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	sort.SliceStable(scored, func(i, j int) bool {
		if scored[i].match.Tier != scored[j].match.Tier {
			return scored[i].match.Tier > scored[j].match.Tier
		}
		if scored[i].match.Similarity != scored[j].match.Similarity {
			return scored[i].match.Similarity > scored[j].match.Similarity
		}
		return strings.ToLower(scored[i].product.Name) < strings.ToLower(scored[j].product.Name)
	})
	products := make([]Product, len(scored))
	for i, sp := range scored {
		products[i] = sp.product
	}
	return products, nil
}

func (s *Server) loadProductRows(ctx context.Context, searchQuery string) ([]Product, map[int64]Location, map[int64]Category, error) {
	_, catMap, err := s.listAllCategories(ctx)
	if err != nil {
		return nil, nil, nil, err
	}
	_, locMap, err := s.listAllLocations(ctx)
	if err != nil {
		return nil, nil, nil, err
	}

	const selectProductCols = `
			SELECT p.id, p.legacy_uuid, p.name, p.category_id, p.default_location_id,
			       p.default_due_days, p.default_due_days_on_open, p.default_due_days_on_freeze, p.default_due_days_on_thaw,
			       p.use_average_for_due_date, p.disable_due_date, p.use_item_names, p.use_item_measurements, p.label_print_mode, p.minimum_value, p.manually_added_to_shopping_list,
			       p.shopping_list_quantity, p.track_partial_stock, p.replenish_lead_days,
			       p.volume_value, p.volume_unit, p.weight_value, p.weight_unit, p.length_value, p.length_unit,
			       p.count_value, p.count_unit,
			       p.created_at, p.updated_at
			FROM products p`

	q := strings.TrimSpace(searchQuery)
	var rows *sql.Rows
	var cleanQ string
	var keywords []string
	var variantNames, activeItemNames map[int64][]string
	fuzzyFilter := false

	switch {
	case q == "":
		rows, err = s.DB.QueryContext(ctx, selectProductCols+` ORDER BY p.name COLLATE NOCASE ASC`)
	case domain.IsBarcodeQuery(q):
		matchedIDs, bcErr := s.lookupExactBarcodeProductIDs(ctx, domain.BarcodeCandidates(q))
		if bcErr != nil {
			return nil, nil, nil, bcErr
		}
		if len(matchedIDs) > 0 {
			idPlaceholders := strings.TrimRight(strings.Repeat("?,", len(matchedIDs)), ",")
			rows, err = s.DB.QueryContext(ctx, selectProductCols+`
			WHERE p.id IN (`+idPlaceholders+`)
			ORDER BY p.name COLLATE NOCASE ASC`, matchedIDs...)
		} else {
			rows, err = s.DB.QueryContext(ctx, selectProductCols+`
			WHERE p.name LIKE ? COLLATE NOCASE
			ORDER BY p.name COLLATE NOCASE ASC`, "%"+q+"%")
		}
	default:
		exactMatchedIDs, exactErr := s.lookupExactBarcodeProductIDs(ctx, []string{q})
		if exactErr != nil {
			return nil, nil, nil, exactErr
		}
		if len(exactMatchedIDs) > 0 {
			idPlaceholders := strings.TrimRight(strings.Repeat("?,", len(exactMatchedIDs)), ",")
			rows, err = s.DB.QueryContext(ctx, selectProductCols+`
			WHERE p.id IN (`+idPlaceholders+`)
			ORDER BY p.name COLLATE NOCASE ASC`, exactMatchedIDs...)
		} else {
			cleanQ = domain.NormalizeSearchQuery(q)
			if cleanQ == "" {
				return []Product{}, nil, nil, nil
			}
			keywords = domain.SearchKeywords(cleanQ)
			fuzzyFilter = true
			variantNames, activeItemNames, err = s.loadFuzzySearchNameIndexes(ctx)
			if err != nil {
				return nil, nil, nil, err
			}
			rows, err = s.DB.QueryContext(ctx, selectProductCols+` ORDER BY p.name COLLATE NOCASE ASC`)
		}
	}
	if err != nil {
		return nil, nil, nil, err
	}
	defer rows.Close()

	if fuzzyFilter {
		products, err := matchAndRankProducts(rows, cleanQ, keywords, variantNames, activeItemNames, catMap, locMap)
		if err != nil {
			return nil, nil, nil, err
		}
		return products, locMap, catMap, nil
	}

	var products []Product
	for rows.Next() {
		p, err := scanProduct(rows)
		if err != nil {
			return nil, nil, nil, err
		}
		if c, ok := catMap[p.CategoryID]; ok {
			p.CategoryName = c.HierarchyName
		}
		if l, ok := locMap[p.DefaultLocationID]; ok {
			p.DefaultLocationName = l.HierarchyName
		}
		products = append(products, p)
	}
	if err := rows.Err(); err != nil {
		return nil, nil, nil, err
	}
	return products, locMap, catMap, nil
}

func buildLocationCounts(locCounts map[int64]int, firstLocID *int64, locMap map[int64]Location) []ProductLocationCount {
	if len(locCounts) == 0 {
		return []ProductLocationCount{}
	}
	out := make([]ProductLocationCount, 0, len(locCounts))
	for lid, count := range locCounts {
		loc, ok := locMap[lid]
		if !ok {
			continue
		}
		out = append(out, ProductLocationCount{
			LocationID:   lid,
			LocationName: loc.HierarchyName,
			Count:        count,
		})
	}
	if len(out) == 0 {
		return []ProductLocationCount{}
	}
	sort.Slice(out, func(i, j int) bool {
		if firstLocID != nil {
			iFirst := out[i].LocationID == *firstLocID
			jFirst := out[j].LocationID == *firstLocID
			if iFirst != jFirst {
				return iFirst
			}
		}
		if out[i].Count != out[j].Count {
			return out[i].Count > out[j].Count
		}
		ai := strings.ToLower(out[i].LocationName)
		aj := strings.ToLower(out[j].LocationName)
		if ai != aj {
			return ai < aj
		}
		return out[i].LocationID < out[j].LocationID
	})
	return out
}

func (s *Server) populateProductStats(ctx context.Context, products []Product, catMap map[int64]Category, locMap map[int64]Location, allowedLocs map[int64]bool) (map[int64]bool, error) {
	// Aggregate unconsumed item stats per product (ordered so first row per product is the next-due item, tie-broken by first entered).
	type stockStat struct {
		count         int
		unopenedCount int
		nextDue       *string
		nextLocID     *int64
		nextLocName   string
		nextItemID    *int64
		locCounts     map[int64]int
		itemIDs       []int64
	}
	record := func(m map[int64]*stockStat, pid, itemID int64, locID sql.NullInt64, due, opened sql.NullString) {
		st, ok := m[pid]
		if !ok {
			st = &stockStat{locCounts: make(map[int64]int)}
			nextID := itemID
			st.nextItemID = &nextID
			if due.Valid && due.String != "" {
				v := due.String
				st.nextDue = &v
			}
			if locID.Valid {
				if l, exists := locMap[locID.Int64]; exists {
					lid := locID.Int64
					st.nextLocID = &lid
					st.nextLocName = l.HierarchyName
				}
			}
			m[pid] = st
		}
		st.count++
		st.itemIDs = append(st.itemIDs, itemID)
		if !opened.Valid || opened.String == "" {
			st.unopenedCount++
		}
		if locID.Valid {
			if _, exists := locMap[locID.Int64]; exists {
				st.locCounts[locID.Int64]++
			}
		}
	}

	globalStats := make(map[int64]*stockStat)
	var scopedStats map[int64]*stockStat
	var hasScopedItem map[int64]bool
	if allowedLocs != nil {
		scopedStats = make(map[int64]*stockStat)
		hasScopedItem = make(map[int64]bool)
	}
	statRows, err := s.DB.QueryContext(ctx, `
		SELECT i.product_id, i.id, i.location_id, i.due_on_date, i.opened_on_date
		FROM items i
		JOIN products p ON p.id = i.product_id
		WHERE i.consumed_on_date IS NULL
		ORDER BY
			i.product_id ASC,
			` + itemDueDateOrderExpr)
	if err != nil {
		return nil, err
	}
	defer statRows.Close()
	for statRows.Next() {
		var pid, itemID int64
		var locID sql.NullInt64
		var due sql.NullString
		var opened sql.NullString
		if err := statRows.Scan(&pid, &itemID, &locID, &due, &opened); err != nil {
			return nil, err
		}
		record(globalStats, pid, itemID, locID, due, opened)
		if allowedLocs != nil && locID.Valid && allowedLocs[locID.Int64] {
			hasScopedItem[pid] = true
			record(scopedStats, pid, itemID, locID, due, opened)
		}
	}
	if err := statRows.Err(); err != nil {
		return nil, err
	}

	today := todayUTC()
	partialForecasts, err := db.LoadPartialStockForecasts(ctx, s.DB, nil, today)
	if err != nil {
		return nil, err
	}
	for i := range products {
		p := &products[i]
		globalCount := 0
		if gst, ok := globalStats[p.ID]; ok {
			globalCount = gst.count
		}
		// Keep replenishment state household-wide even when filtering by location.
		physShortage := domain.ShoppingListShortage(globalCount, p.MinimumValue)
		p.ProjectedShortage = physShortage
		pf := partialForecasts[p.ID]
		if pf != nil && pf.ProjectedShortage > p.ProjectedShortage {
			p.ProjectedShortage = pf.ProjectedShortage
		}
		p.LowStock = domain.IsLowStock(globalCount, p.MinimumValue)
		p.LowStockAmount = domain.LowStockAmount(globalCount, p.MinimumValue)
		p.OnShoppingList = domain.IsOnShoppingListWithShortage(p.ProjectedShortage, p.ManuallyAddedToShoppingList, p.ShoppingListQuantity)

		displayStat := globalStats[p.ID]
		if allowedLocs != nil {
			displayStat = scopedStats[p.ID]
		}
		if displayStat != nil {
			p.InStockCount = displayStat.count
			p.UnopenedCount = displayStat.unopenedCount
			if !p.DisableDueDate {
				p.NextDueOnDate = displayStat.nextDue
			}
			p.NextLocationName = displayStat.nextLocName
			p.NextItemID = displayStat.nextItemID
			p.LocationCounts = buildLocationCounts(displayStat.locCounts, displayStat.nextLocID, locMap)
		} else {
			p.InStockCount = 0
			p.UnopenedCount = 0
			p.NextDueOnDate = nil
			p.NextLocationName = ""
			p.NextItemID = nil
			p.LocationCounts = []ProductLocationCount{}
		}

		if pf != nil {
			if allowedLocs == nil {
				p.DepletionForecast = pf.ProductForecast
				p.EffectiveStockCount = pf.EffectiveStockCount
			} else if displayStat != nil && displayStat.count > 0 {
				sum := 0.0
				for _, itemID := range displayStat.itemIDs {
					if f, ok := pf.ItemForecasts[itemID]; ok && f != nil {
						sum += float64(f.EstimatedRemainingPercent) / 100.0
					} else {
						sum += 1.0
					}
				}
				rounded := math.Round(sum*100) / 100
				p.EffectiveStockCount = &rounded
				p.DepletionForecast = domain.SoonestDepletionForecast(pf.ItemForecasts, displayStat.itemIDs)
			} else {
				p.EffectiveStockCount = nil
				p.DepletionForecast = nil
			}
		}

		if p.DisableDueDate {
			p.NextDueOnDate = nil
			p.DueSoon = false
			p.Overdue = false
			p.CalculatedDueDays = nil
		} else {
			p.DueSoon = false
			p.Overdue = false
			if p.NextDueOnDate != nil {
				if t, err := domain.ParseDate(*p.NextDueOnDate); err == nil && t != nil {
					p.DueSoon = domain.IsDueSoon(t, today, 7)
					p.Overdue = domain.IsOverdue(t, today)
				}
			}
			if p.UseAverageForDueDate {
				p.CalculatedDueDays = s.productRollingAverageDueDays(ctx, p.ID)
			}
		}
	}
	if err := s.attachProductListCustomFields(ctx, products, catMap); err != nil {
		return nil, err
	}
	return hasScopedItem, nil
}

type rowScanner interface {
	Scan(dest ...any) error
}

func scanProduct(r rowScanner) (Product, error) {
	var p Product
	var lu, volU, wtU, lenU, cntU sql.NullString
	var defDue, openDue, frzDue, thawDue, minVal, shopQty, leadDays sql.NullInt64
	var volV, wtV, lenV, cntV sql.NullFloat64
	var useAvg, disableDue, useItemNames, useItemMeasurements, manShop, trackPartial int
	err := r.Scan(
		&p.ID, &lu, &p.Name, &p.CategoryID, &p.DefaultLocationID,
		&defDue, &openDue, &frzDue, &thawDue,
		&useAvg, &disableDue, &useItemNames, &useItemMeasurements, &p.LabelPrintMode, &minVal, &manShop,
		&shopQty, &trackPartial, &leadDays,
		&volV, &volU, &wtV, &wtU, &lenV, &lenU,
		&cntV, &cntU,
		&p.CreatedAt, &p.UpdatedAt,
	)
	if err != nil {
		return p, err
	}
	if lu.Valid {
		p.LegacyUUID = &lu.String
	}
	p.DefaultDueDays = nullIntPtr(defDue)
	p.DefaultDueDaysOnOpen = nullIntPtr(openDue)
	p.DefaultDueDaysOnFreeze = nullIntPtr(frzDue)
	p.DefaultDueDaysOnThaw = nullIntPtr(thawDue)
	p.MinimumValue = nullIntPtr(minVal)
	p.ShoppingListQuantity = nullIntPtr(shopQty)
	p.TrackPartialStock = trackPartial != 0
	p.ReplenishLeadDays = nullIntPtr(leadDays)
	p.UseAverageForDueDate = useAvg != 0
	p.DisableDueDate = disableDue != 0
	p.UseItemNames = useItemNames != 0
	p.UseItemMeasurements = useItemMeasurements != 0
	p.ManuallyAddedToShoppingList = manShop != 0
	p.VolumeValue, p.VolumeUnit = nullFloatPtr(volV), nullStrPtr(volU)
	p.WeightValue, p.WeightUnit = nullFloatPtr(wtV), nullStrPtr(wtU)
	p.LengthValue, p.LengthUnit = nullFloatPtr(lenV), nullStrPtr(lenU)
	p.CountValue, p.CountUnit = nullFloatPtr(cntV), nullStrPtr(cntU)
	p.LocationCounts = []ProductLocationCount{}
	p.CustomFields = map[string]any{}
	return p, nil
}

func (s *Server) handleListProducts(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	q := r.URL.Query().Get("q")
	status := r.URL.Query().Get("status")
	if status == "" {
		status = "in_stock"
	}

	// Optional category / location hierarchy filters
	var allowedCats map[int64]bool
	if rawCat := r.URL.Query().Get("category_id"); rawCat != "" {
		if cid, err := strconv.ParseInt(rawCat, 10, 64); err == nil {
			cats, _, _ := s.listAllCategories(ctx)
			allowedCats = collectDescendantCategoryIDs(cid, cats)
		}
	}

	var allowedLocs map[int64]bool
	if rawLoc := r.URL.Query().Get("location_id"); rawLoc != "" {
		if lid, err := strconv.ParseInt(rawLoc, 10, 64); err == nil {
			locs, _, _ := s.listAllLocations(ctx)
			allowedLocs = collectDescendantLocationIDs(lid, locs)
		}
	}

	allProducts, allowedLocProducts, err := s.loadProductsWithLocationScope(ctx, q, allowedLocs)
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}

	statusCounts := map[string]int{
		"in_stock":      0,
		"shopping_list": 0,
		"due_soon":      0,
		"overdue":       0,
		"all":           0,
	}

	var filtered []Product
	for _, p := range allProducts {
		if allowedCats != nil && !allowedCats[p.CategoryID] {
			continue
		}
		if allowedLocs != nil && !allowedLocs[p.DefaultLocationID] && !allowedLocProducts[p.ID] {
			continue
		}
		statusCounts["all"]++
		if p.InStockCount > 0 {
			statusCounts["in_stock"]++
		}
		if p.OnShoppingList {
			statusCounts["shopping_list"]++
		}
		if p.DueSoon {
			statusCounts["due_soon"]++
		}
		if p.Overdue {
			statusCounts["overdue"]++
		}

		match := false
		switch status {
		case "in_stock":
			match = p.InStockCount > 0
		case "shopping_list":
			match = p.OnShoppingList
		case "due_soon":
			match = p.DueSoon
		case "overdue":
			match = p.Overdue
		case "all":
			match = true
		default:
			match = p.InStockCount > 0
		}
		if match {
			filtered = append(filtered, p)
		}
	}

	compareName := func(a, b Product) bool {
		return strings.ToLower(a.Name) < strings.ToLower(b.Name)
	}
	switch r.URL.Query().Get("sort") {
	case "category":
		sort.SliceStable(filtered, func(i, j int) bool {
			a, b := strings.ToLower(filtered[i].CategoryName), strings.ToLower(filtered[j].CategoryName)
			if a == b {
				return compareName(filtered[i], filtered[j])
			}
			if a == "" {
				return false
			}
			if b == "" {
				return true
			}
			return a < b
		})
	case "location":
		sort.SliceStable(filtered, func(i, j int) bool {
			a, b := strings.ToLower(filtered[i].NextLocationName), strings.ToLower(filtered[j].NextLocationName)
			if a == b {
				return compareName(filtered[i], filtered[j])
			}
			if a == "" {
				return false
			}
			if b == "" {
				return true
			}
			return a < b
		})
	case "stock":
		sort.SliceStable(filtered, func(i, j int) bool {
			if filtered[i].InStockCount != filtered[j].InStockCount {
				return filtered[i].InStockCount > filtered[j].InStockCount
			}
			return compareName(filtered[i], filtered[j])
		})
	case "due_date":
		sort.SliceStable(filtered, func(i, j int) bool {
			a, b := filtered[i].NextDueOnDate, filtered[j].NextDueOnDate
			if a == nil && b == nil {
				return compareName(filtered[i], filtered[j])
			}
			if a == nil {
				return false
			}
			if b == nil {
				return true
			}
			if *a != *b {
				return *a < *b
			}
			return compareName(filtered[i], filtered[j])
		})
	case "shopping_list":
		sort.SliceStable(filtered, func(i, j int) bool {
			if filtered[i].OnShoppingList != filtered[j].OnShoppingList {
				return filtered[i].OnShoppingList
			}
			var aAmt, bAmt int
			if filtered[i].LowStockAmount != nil {
				aAmt = *filtered[i].LowStockAmount
			}
			if filtered[j].LowStockAmount != nil {
				bAmt = *filtered[j].LowStockAmount
			}
			if aAmt != bAmt {
				return aAmt > bAmt
			}
			return compareName(filtered[i], filtered[j])
		})
	}

	if filtered == nil {
		filtered = []Product{}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"products":      filtered,
		"status_counts": statusCounts,
	})
}

func (s *Server) getProductByID(ctx context.Context, id int64) (*Product, error) {
	all, err := s.loadProducts(ctx, "")
	if err != nil {
		return nil, err
	}
	for i := range all {
		if all[i].ID == id {
			return &all[i], nil
		}
	}
	return nil, sql.ErrNoRows
}

func (s *Server) getProductByIDWith(ctx context.Context, q sqlQuerier, id int64) (*Product, error) {
	row := q.QueryRowContext(ctx, `
		SELECT p.id, p.legacy_uuid, p.name, p.category_id, p.default_location_id,
		       p.default_due_days, p.default_due_days_on_open, p.default_due_days_on_freeze, p.default_due_days_on_thaw,
		       p.use_average_for_due_date, p.disable_due_date, p.use_item_names, p.use_item_measurements, p.label_print_mode, p.minimum_value, p.manually_added_to_shopping_list,
		       p.shopping_list_quantity, p.track_partial_stock, p.replenish_lead_days,
		       p.volume_value, p.volume_unit, p.weight_value, p.weight_unit, p.length_value, p.length_unit,
		       p.count_value, p.count_unit,
		       p.created_at, p.updated_at
		FROM products p
		WHERE p.id = ?
	`, id)
	p, err := scanProduct(row)
	if err != nil {
		return nil, err
	}
	return &p, nil
}


func (s *Server) handleGetProduct(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	includeSensitive := r.URL.Query().Get("include_sensitive") == "true"
	if includeSensitive && auth.IsAPITokenAuth(r.Context()) {
		writeError(w, http.StatusForbidden, "personal api tokens cannot reveal sensitive custom fields")
		return
	}
	p, err := s.getProductByID(r.Context(), id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "product not found")
		return
	}
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	variants, err := s.listVariantsWithBarcodes(r.Context(), id)
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	items, err := s.listItemsByProduct(r.Context(), id, r.URL.Query().Get("include_consumed") == "true")
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	if p.TrackPartialStock {
		if pfMap, pfErr := db.LoadPartialStockForecasts(r.Context(), s.DB, []int64{id}, todayUTC()); pfErr == nil {
			if pf := pfMap[id]; pf != nil {
				for i := range items {
					if items[i].ConsumedOnDate == nil {
						items[i].DepletionForecast = pf.ItemForecasts[items[i].ID]
					}
				}
			}
		} else {
			writeInternalError(w, "catalog partial stock error", pfErr)
			return
		}
	}
	priceHistory, err := s.buildProductPriceHistory(r.Context(), p, variants)
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	recentConsumed, err := s.listRecentConsumedByProduct(r.Context(), id)
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	categoryCustomFields, err := s.attachProductDetailCustomFields(r.Context(), p, variants, items, recentConsumed, includeSensitive)
	if err != nil {
		writeInternalError(w, "catalog custom fields error", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"product":                p,
		"variants":               variants,
		"items":                  items,
		"price_history":          priceHistory,
		"recent_consumed":        recentConsumed,
		"category_custom_fields": categoryCustomFields,
	})
}

func (s *Server) findProductByNormalizedName(ctx context.Context, exec sqlExecer, name string, excludeID int64) (int64, string, bool, error) {
	norm := strings.ToLower(strings.TrimSpace(name))
	if norm == "" {
		return 0, "", false, nil
	}
	var id int64
	var existingName string
	err := exec.QueryRowContext(ctx, `
		SELECT id, name FROM products
		WHERE LOWER(TRIM(name)) = ? AND id != ?
		ORDER BY id ASC
		LIMIT 1
	`, norm, excludeID).Scan(&id, &existingName)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, "", false, nil
	}
	if err != nil {
		return 0, "", false, err
	}
	return id, existingName, true, nil
}

func (s *Server) handleCreateProduct(w http.ResponseWriter, r *http.Request) {
	var req productInput
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.CategoryID > 0 || req.DefaultLocationID < 0 {
		resolvedLocID, err := resolveProductDefaultLocationTx(r.Context(), s.DB, req.CategoryID, req.DefaultLocationID)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
		req.DefaultLocationID = resolvedLocID
	}
	if err := req.validateWithDefault(s.defaultLabelPrintMode(r.Context())); err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	if existingID, existingName, found, err := s.findProductByNormalizedName(r.Context(), s.DB, req.Name, 0); err != nil {
		writeInternalError(w, "create product duplicate check", err)
		return
	} else if found {
		writeJSON(w, http.StatusConflict, map[string]any{
			"error": fmt.Sprintf("A product named %q already exists.", existingName),
			"existing_product": map[string]any{
				"id":   existingID,
				"name": existingName,
			},
		})
		return
	}
	cfOps, err := s.prepareCustomFieldOps(r.Context(), s.DB, req.CategoryID, "product_custom_field_values", "product_id", 0, customFieldScopeProduct, req.CustomFields)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	if err := s.validateRequiredCustomFields(r.Context(), s.DB, req.CategoryID, "product_custom_field_values", "product_id", 0, 0, customFieldScopeProduct, cfOps); err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		writeInternalError(w, "create product begin tx", err)
		return
	}
	defer tx.Rollback()
	id, err := s.insertProduct(r.Context(), tx, req)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	if len(cfOps) > 0 {
		if _, err := applyCustomFieldOpsTx(r.Context(), tx, "product_custom_field_values", "product_id", id, cfOps, db.NowUTC()); err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
	}
	if err := tx.Commit(); err != nil {
		writeInternalError(w, "create product commit", err)
		return
	}
	p, _ := s.getProductByID(r.Context(), id)
	if p != nil {
		_, _ = s.attachProductDetailCustomFields(r.Context(), p, nil, nil, nil, false)
	}
	s.publishInventoryChanged()
	writeJSON(w, http.StatusCreated, map[string]any{"product": p})
}

type sqlExecer interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

func (s *Server) insertProduct(ctx context.Context, exec sqlExecer, req productInput) (int64, error) {
	var nextID int64
	if err := exec.QueryRowContext(ctx, `
		SELECT COALESCE(MAX(id), 0) + 1 FROM (
			SELECT MAX(id) AS id FROM products
			UNION ALL
			SELECT MAX(source_product_id) AS id FROM product_merges
		)
	`).Scan(&nextID); err != nil {
		return 0, err
	}
	now := db.NowUTC()
	res, err := exec.ExecContext(ctx, `
		INSERT INTO products (
			id, name, category_id, default_location_id,
			default_due_days, default_due_days_on_open, default_due_days_on_freeze, default_due_days_on_thaw,
			use_average_for_due_date, disable_due_date, use_item_names, use_item_measurements, label_print_mode, minimum_value, manually_added_to_shopping_list,
			track_partial_stock, replenish_lead_days,
			volume_value, volume_unit, weight_value, weight_unit, length_value, length_unit,
			count_value, count_unit,
			created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, nextID, req.Name, req.CategoryID, req.DefaultLocationID,
		req.DefaultDueDays, req.DefaultDueDaysOnOpen, req.DefaultDueDaysOnFreeze, req.DefaultDueDaysOnThaw,
		boolToInt(req.UseAverageForDueDate), boolToInt(req.DisableDueDate), boolToInt(req.UseItemNames), boolToInt(req.UseItemMeasurements), req.LabelPrintMode, req.MinimumValue, boolToInt(req.ManuallyAddedToShoppingList),
		boolToInt(req.TrackPartialStock), req.ReplenishLeadDays,
		req.VolumeValue, req.VolumeUnit, req.WeightValue, req.WeightUnit, req.LengthValue, req.LengthUnit,
		req.CountValue, req.CountUnit,
		now, now)
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

func (s *Server) resolveProductIDByToken(ctx context.Context, token string) (int64, error) {
	var id int64
	if parsed, err := strconv.ParseInt(token, 10, 64); err == nil {
		if err := s.DB.QueryRowContext(ctx, `SELECT id FROM products WHERE id = ?`, parsed).Scan(&id); err == nil {
			return id, nil
		} else if !errors.Is(err, sql.ErrNoRows) {
			return 0, err
		}
		if err := s.DB.QueryRowContext(ctx, `SELECT target_product_id FROM product_merges WHERE source_product_id = ?`, parsed).Scan(&id); err != nil {
			return 0, err
		}
		return id, nil
	}
	lower := strings.ToLower(token)
	if err := s.DB.QueryRowContext(ctx, `SELECT id FROM products WHERE legacy_uuid = ?`, lower).Scan(&id); err == nil {
		return id, nil
	} else if !errors.Is(err, sql.ErrNoRows) {
		return 0, err
	}
	if err := s.DB.QueryRowContext(ctx, `SELECT target_product_id FROM product_merges WHERE source_legacy_uuid = ?`, lower).Scan(&id); err != nil {
		return 0, err
	}
	return id, nil
}


func (s *Server) handleUpdateProduct(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	var req productInput
	if !decodeJSON(w, r, &req) {
		return
	}
	if err := req.validate(); err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	var currentName string
	var currentUseMeasurements int
	var curVolV, curWtV, curLenV, curCntV sql.NullFloat64
	var curVolU, curWtU, curLenU, curCntU sql.NullString
	if err := s.DB.QueryRowContext(r.Context(), `
		SELECT name, use_item_measurements,
		       volume_value, volume_unit, weight_value, weight_unit,
		       length_value, length_unit, count_value, count_unit
		FROM products WHERE id = ?
	`, id).Scan(&currentName, &currentUseMeasurements,
		&curVolV, &curVolU, &curWtV, &curWtU, &curLenV, &curLenU, &curCntV, &curCntU); errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "product not found")
		return
	} else if err != nil {
		writeInternalError(w, "update product load current", err)
		return
	}

	var backfillPrior domain.Measurement
	backfillEnabled := false
	if currentUseMeasurements == 0 && req.UseItemMeasurements {
		prior := measurementFromSQL(curVolV, curVolU, curWtV, curWtU, curLenV, curLenU, curCntV, curCntU)
		if _, unit := firstPositiveMeasurementValueAndUnit(prior); unit != nil {
			backfillPrior = prior
			backfillEnabled = true
			reqMeas := domain.Measurement{
				VolumeValue: req.VolumeValue, VolumeUnit: req.VolumeUnit,
				WeightValue: req.WeightValue, WeightUnit: req.WeightUnit,
				LengthValue: req.LengthValue, LengthUnit: req.LengthUnit,
				CountValue: req.CountValue, CountUnit: req.CountUnit,
			}
			if !hasUnitOnlyMeasurement(reqMeas) {
				cleared := preserveUnitClearValue(prior)
				req.VolumeValue, req.VolumeUnit = cleared.VolumeValue, cleared.VolumeUnit
				req.WeightValue, req.WeightUnit = cleared.WeightValue, cleared.WeightUnit
				req.LengthValue, req.LengthUnit = cleared.LengthValue, cleared.LengthUnit
				req.CountValue, req.CountUnit = cleared.CountValue, cleared.CountUnit
			}
		}
	}
	if !strings.EqualFold(strings.TrimSpace(req.Name), strings.TrimSpace(currentName)) {
		if existingID, existingName, found, err := s.findProductByNormalizedName(r.Context(), s.DB, req.Name, id); err != nil {
			writeInternalError(w, "update product duplicate check", err)
			return
		} else if found {
			writeJSON(w, http.StatusConflict, map[string]any{
				"error": fmt.Sprintf("A product named %q already exists.", existingName),
				"existing_product": map[string]any{
					"id":   existingID,
					"name": existingName,
				},
			})
			return
		}
	}
	cfOps, err := s.prepareCustomFieldOps(r.Context(), s.DB, req.CategoryID, "product_custom_field_values", "product_id", id, customFieldScopeProduct, req.CustomFields)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		writeInternalError(w, "update product begin tx", err)
		return
	}
	defer tx.Rollback()
	now := db.NowUTC()
	res, err := tx.ExecContext(r.Context(), `
		UPDATE products SET
			name = ?, category_id = ?, default_location_id = ?,
			default_due_days = ?, default_due_days_on_open = ?, default_due_days_on_freeze = ?, default_due_days_on_thaw = ?,
			use_average_for_due_date = ?, disable_due_date = ?, use_item_names = ?, use_item_measurements = ?, label_print_mode = ?, minimum_value = ?, manually_added_to_shopping_list = ?,
			track_partial_stock = ?, replenish_lead_days = ?,
			volume_value = ?, volume_unit = ?, weight_value = ?, weight_unit = ?, length_value = ?, length_unit = ?,
			count_value = ?, count_unit = ?,
			updated_at = ?
		WHERE id = ?
	`, req.Name, req.CategoryID, req.DefaultLocationID,
		req.DefaultDueDays, req.DefaultDueDaysOnOpen, req.DefaultDueDaysOnFreeze, req.DefaultDueDaysOnThaw,
		boolToInt(req.UseAverageForDueDate), boolToInt(req.DisableDueDate), boolToInt(req.UseItemNames), boolToInt(req.UseItemMeasurements), req.LabelPrintMode, req.MinimumValue, boolToInt(req.ManuallyAddedToShoppingList),
		boolToInt(req.TrackPartialStock), req.ReplenishLeadDays,
		req.VolumeValue, req.VolumeUnit, req.WeightValue, req.WeightUnit, req.LengthValue, req.LengthUnit,
		req.CountValue, req.CountUnit,
		now, id)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "product not found")
		return
	}
	if backfillEnabled {
		if err := backfillProductMeasurementTx(r.Context(), tx, id, backfillPrior, now); err != nil {
			writeInternalError(w, "update product backfill item measurements", err)
			return
		}
	}
	if err := s.validateRequiredCustomFields(r.Context(), tx, req.CategoryID, "product_custom_field_values", "product_id", id, 0, customFieldScopeProduct, cfOps); err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	var detachedImages []string
	if len(cfOps) > 0 {
		detachedImages, err = applyCustomFieldOpsTx(r.Context(), tx, "product_custom_field_values", "product_id", id, cfOps, now)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
	}
	if err := tx.Commit(); err != nil {
		writeInternalError(w, "update product commit", err)
		return
	}
	s.cleanupUnreferencedImageIDs(r.Context(), detachedImages)
	p, _ := s.getProductByID(r.Context(), id)
	if p != nil {
		_, _ = s.attachProductDetailCustomFields(r.Context(), p, nil, nil, nil, false)
	}
	s.publishInventoryChanged()
	s.publishShoppingChanged("shopping_updated")
	writeJSON(w, http.StatusOK, map[string]any{"product": p})
}


func (s *Server) handleDeleteProduct(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	detached, err := s.imageIDCandidatesForProductDelete(r.Context(), id)
	if err != nil {
		writeInternalError(w, "delete product load image candidates", err)
		return
	}
	res, err := s.DB.ExecContext(r.Context(), `DELETE FROM products WHERE id = ?`, id)
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "product not found")
		return
	}
	s.cleanupUnreferencedImageIDs(r.Context(), detached)
	s.publishInventoryChanged()
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleToggleShoppingList(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	now := db.NowUTC()
	res, err := s.DB.ExecContext(r.Context(), `
		UPDATE products
		SET manually_added_to_shopping_list = CASE WHEN manually_added_to_shopping_list = 0 THEN 1 ELSE 0 END,
		    shopping_list_quantity = CASE WHEN manually_added_to_shopping_list = 0 THEN shopping_list_quantity ELSE NULL END,
		    updated_at = ?
		WHERE id = ?
	`, now, id)
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "product not found")
		return
	}
	p, _ := s.getProductByID(r.Context(), id)
	s.publishShoppingChanged("shopping_updated")
	writeJSON(w, http.StatusOK, map[string]any{"product": p})
}

func (s *Server) handlePrintProductLabel(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	p, err := s.getProductByID(r.Context(), id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "product not found")
		return
	}
	if err != nil {
		writeInternalError(w, "catalog internal error", err)
		return
	}
	payload := printer.LabelPayload{
		EntityType:   printer.EntityProduct,
		ProductID:    p.ID,
		ProductName:  p.Name,
		CategoryName: p.CategoryName,
		LocationName: p.DefaultLocationName,
		Barcode:      fmt.Sprintf("%s/go/p/%d", s.baseURL(r.Context(), r), p.ID),
	}
	warnings := s.printToActivePrinters(r.Context(), printer.EntityProduct, payload)
	pdfURLs := s.browserPDFURLs(r.Context(), printer.EntityProduct, p.ID)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "print_warnings": warnings, "pdf_urls": pdfURLs})
}


// --- Null helpers ---

func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

func nullIntPtr(n sql.NullInt64) *int {
	if !n.Valid {
		return nil
	}
	v := int(n.Int64)
	return &v
}

func nullInt64Ptr(n sql.NullInt64) *int64 {
	if !n.Valid {
		return nil
	}
	v := n.Int64
	return &v
}

func nullFloatPtr(n sql.NullFloat64) *float64 {
	if !n.Valid {
		return nil
	}
	v := n.Float64
	return &v
}

func nullStrPtr(n sql.NullString) *string {
	if !n.Valid {
		return nil
	}
	v := n.String
	return &v
}
