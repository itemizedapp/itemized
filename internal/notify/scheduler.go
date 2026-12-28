package notify

import (
	"context"
	"database/sql"
	"fmt"
	"log"
	"sort"
	"strings"
	"time"

	"itemized/internal/db"
	"itemized/internal/domain"
)

const (
	// defaultDueSoonDays matches itemized's standard due-soon horizon.
	defaultDueSoonDays = 7
	// catchUpGraceWindow bounds how late after digest_time a restart can still deliver today's digest.
	catchUpGraceWindow = 2 * time.Hour
	// maxPreviewItems limits item names shown in a mobile notification body.
	maxPreviewItems = 3
)

// DigestProduct is a lightweight product record used for digest formatting.
type DigestProduct struct {
	Name          string
	NextDueOnDate *string
}

// DigestSnapshot captures the current household inventory state for daily digests.
type DigestSnapshot struct {
	Overdue      []DigestProduct
	DueSoon      []DigestProduct
	ShoppingList []DigestProduct
}

// LoadDigestSnapshot queries products and unconsumed items from SQLite using the
// same due-soon, overdue, and shopping-list rules as the inventory summary endpoint.
func LoadDigestSnapshot(ctx context.Context, conn *sql.DB, today time.Time) (DigestSnapshot, error) {
	type prodRow struct {
		id             int64
		name           string
		minVal         *int
		shopQty        *int
		manualShop     bool
		disableDueDate bool
		inStock        int
		nextDue        *string
	}

	rows, err := conn.QueryContext(ctx, `
		SELECT id, name, minimum_value, manually_added_to_shopping_list, shopping_list_quantity, disable_due_date
		FROM products
		ORDER BY name COLLATE NOCASE ASC
	`)
	if err != nil {
		return DigestSnapshot{}, fmt.Errorf("load digest products: %w", err)
	}
	defer rows.Close()

	byID := map[int64]*prodRow{}
	order := make([]*prodRow, 0)
	for rows.Next() {
		var p prodRow
		var minVal, shopQty sql.NullInt64
		var manual, disableDue int
		if err := rows.Scan(&p.id, &p.name, &minVal, &manual, &shopQty, &disableDue); err != nil {
			return DigestSnapshot{}, fmt.Errorf("scan digest product: %w", err)
		}
		p.disableDueDate = disableDue != 0
		if minVal.Valid {
			v := int(minVal.Int64)
			p.minVal = &v
		}
		if shopQty.Valid {
			v := int(shopQty.Int64)
			p.shopQty = &v
		}
		p.manualShop = manual != 0
		byID[p.id] = &p
		order = append(order, &p)
	}
	if err := rows.Err(); err != nil {
		return DigestSnapshot{}, err
	}
	_ = rows.Close()

	type expKey struct {
		productID int64
		name      string
	}
	type expEntry struct {
		productName string
		itemName    string
		nextDue     string
	}
	overdueByKey := map[expKey]*expEntry{}
	dueSoonByKey := map[expKey]*expEntry{}
	recordExp := func(target map[expKey]*expEntry, p *prodRow, itemName, dueStr string) {
		k := expKey{productID: p.id, name: itemName}
		if cur, exists := target[k]; exists {
			if dueStr < cur.nextDue {
				cur.nextDue = dueStr
			}
			return
		}
		target[k] = &expEntry{
			productName: p.name,
			itemName:    itemName,
			nextDue:     dueStr,
		}
	}

	itemRows, err := conn.QueryContext(ctx, `
		SELECT product_id, due_on_date, name
		FROM items
		WHERE consumed_on_date IS NULL
	`)
	if err != nil {
		return DigestSnapshot{}, fmt.Errorf("load digest items: %w", err)
	}
	defer itemRows.Close()

	for itemRows.Next() {
		var pid int64
		var due, itemName sql.NullString
		if err := itemRows.Scan(&pid, &due, &itemName); err != nil {
			return DigestSnapshot{}, fmt.Errorf("scan digest item: %w", err)
		}
		p, ok := byID[pid]
		if !ok {
			continue
		}
		p.inStock++
		if !p.disableDueDate && due.Valid && due.String != "" {
			if p.nextDue == nil || due.String < *p.nextDue {
				d := due.String
				p.nextDue = &d
			}
			if t, err := time.Parse(domain.DateLayout, due.String); err == nil {
				trimmed := ""
				if itemName.Valid {
					trimmed = strings.TrimSpace(itemName.String)
				}
				if domain.IsOverdue(&t, today) {
					recordExp(overdueByKey, p, trimmed, due.String)
				} else if domain.IsDueSoon(&t, today, defaultDueSoonDays) {
					recordExp(dueSoonByKey, p, trimmed, due.String)
				}
			}
		}
	}
	if err := itemRows.Err(); err != nil {
		return DigestSnapshot{}, err
	}

	formatDigestName := func(productName, itemName string) string {
		if itemName == "" {
			return productName
		}
		return fmt.Sprintf("%s (%s)", productName, itemName)
	}

	partialForecasts, err := db.LoadPartialStockForecasts(ctx, conn, nil, today)
	if err != nil {
		return DigestSnapshot{}, fmt.Errorf("load digest partial stock forecasts: %w", err)
	}

	var snap DigestSnapshot
	for _, p := range order {
		effShortage := domain.ShoppingListShortage(p.inStock, p.minVal)
		if pf := partialForecasts[p.id]; pf != nil && pf.ProjectedShortage > effShortage {
			effShortage = pf.ProjectedShortage
		}
		if domain.IsOnShoppingListWithShortage(effShortage, p.manualShop, p.shopQty) {
			snap.ShoppingList = append(snap.ShoppingList, DigestProduct{
				Name:          p.name,
				NextDueOnDate: p.nextDue,
			})
		}
	}
	for _, entry := range overdueByKey {
		d := entry.nextDue
		snap.Overdue = append(snap.Overdue, DigestProduct{
			Name:          formatDigestName(entry.productName, entry.itemName),
			NextDueOnDate: &d,
		})
	}
	for _, entry := range dueSoonByKey {
		d := entry.nextDue
		snap.DueSoon = append(snap.DueSoon, DigestProduct{
			Name:          formatDigestName(entry.productName, entry.itemName),
			NextDueOnDate: &d,
		})
	}

	sortByDueDate(snap.Overdue)
	sortByDueDate(snap.DueSoon)
	return snap, nil
}

func sortByDueDate(list []DigestProduct) {
	sort.SliceStable(list, func(i, j int) bool {
		a, b := list[i].NextDueOnDate, list[j].NextDueOnDate
		if a != nil && b != nil && *a != *b {
			return *a < *b
		}
		return strings.ToLower(list[i].Name) < strings.ToLower(list[j].Name)
	})
}

func formatNamePreview(items []DigestProduct) string {
	if len(items) == 0 {
		return ""
	}
	n := len(items)
	if n > maxPreviewItems {
		n = maxPreviewItems
	}
	names := make([]string, 0, n)
	for i := 0; i < n; i++ {
		names = append(names, items[i].Name)
	}
	preview := strings.Join(names, ", ")
	if len(items) > maxPreviewItems {
		preview += fmt.Sprintf(" (+%d more)", len(items)-maxPreviewItems)
	}
	return preview
}

// FormatExpirationMessage builds the expiration/overdue digest notification, or
// returns (Message{}, false) when both overdue and due-soon lists are empty.
func FormatExpirationMessage(snap DigestSnapshot) (Message, bool) {
	overdueCount := len(snap.Overdue)
	dueSoonCount := len(snap.DueSoon)
	if overdueCount == 0 && dueSoonCount == 0 {
		return Message{}, false
	}

	var parts []string
	if overdueCount > 0 {
		parts = append(parts, fmt.Sprintf("%d overdue", overdueCount))
	}
	if dueSoonCount > 0 {
		parts = append(parts, fmt.Sprintf("%d due soon", dueSoonCount))
	}

	combined := make([]DigestProduct, 0, overdueCount+dueSoonCount)
	combined = append(combined, snap.Overdue...)
	combined = append(combined, snap.DueSoon...)

	title := "Itemized: Expiring Soon"
	url := "/?status=due_soon"
	if overdueCount > 0 {
		title = "Itemized: Overdue Items"
		url = "/?status=overdue"
	}

	return Message{
		Topic: TopicExpiration,
		Title: title,
		Body:  fmt.Sprintf("%s: %s", strings.Join(parts, ", "), formatNamePreview(combined)),
		URL:   url,
		Tag:   "itemized-expiration",
	}, true
}

// FormatShoppingListMessage builds the shopping list digest notification, or
// returns (Message{}, false) when the shopping list is empty.
func FormatShoppingListMessage(snap DigestSnapshot) (Message, bool) {
	count := len(snap.ShoppingList)
	if count == 0 {
		return Message{}, false
	}
	noun := "items"
	if count == 1 {
		noun = "item"
	}
	return Message{
		Topic: TopicShoppingList,
		Title: "Itemized: Shopping List",
		Body:  fmt.Sprintf("%d %s needed: %s", count, noun, formatNamePreview(snap.ShoppingList)),
		URL:   "/?status=shopping_list",
		Tag:   "itemized-shopping-list",
	}, true
}

// Scheduler periodically evaluates per-user daily digests and dispatches due notifications.
type Scheduler struct {
	Store      *Store
	Dispatcher *Dispatcher
	Now        func() time.Time
	Interval   time.Duration
}

// NewScheduler constructs a Scheduler with a 1-minute tick interval using time.Now (container TZ).
func NewScheduler(store *Store, dispatcher *Dispatcher) *Scheduler {
	return &Scheduler{
		Store:      store,
		Dispatcher: dispatcher,
		Now:        time.Now,
		Interval:   time.Minute,
	}
}

// Start runs the scheduler loop in a background goroutine until ctx is canceled.
func (s *Scheduler) Start(ctx context.Context) {
	interval := s.Interval
	if interval <= 0 {
		interval = time.Minute
	}
	go func() {
		// Run an initial check on startup so restarts within the grace window catch up.
		s.RunOnce(ctx)

		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				s.RunOnce(ctx)
			}
		}
	}()
}

// RunOnce evaluates all active users at the current local time and dispatches any due digests.
func (s *Scheduler) RunOnce(ctx context.Context) {
	s.RunOnceAt(ctx, s.Now())
}

// RunOnceAt evaluates all active users at the supplied instant, interpreting
// digest windows and dedup dates in the resolved household timezone. External
// schedulers can call it directly instead of starting a background loop.
func (s *Scheduler) RunOnceAt(ctx context.Context, now time.Time) {
	localNow := now
	if s.Store != nil {
		loc, _ := s.Store.ResolveLocation(ctx)
		if loc != nil {
			localNow = now.In(loc)
		}
	}
	todayStr := localNow.Format(domain.DateLayout)
	todayDate := time.Date(localNow.Year(), localNow.Month(), localNow.Day(), 0, 0, 0, 0, time.UTC)
	weekday := int(localNow.Weekday())

	prefs, err := s.Store.ListActivePreferences(ctx)
	if err != nil {
		log.Printf("notify scheduler: list active preferences: %v", err)
		return
	}
	if len(prefs) == 0 {
		return
	}

	var snapLoaded bool
	var snap DigestSnapshot

	for _, pref := range prefs {
		needExp := pref.ExpirationEnabled &&
			containsDay(pref.ExpirationDays, weekday) &&
			isDueWindow(localNow, pref.ExpirationDigestTime) &&
			(pref.ExpirationLastSentDate == nil || *pref.ExpirationLastSentDate != todayStr)
		needShop := pref.ShoppingListEnabled &&
			containsDay(pref.ShoppingListDays, weekday) &&
			isDueWindow(localNow, pref.ShoppingListDigestTime) &&
			(pref.ShoppingListLastSentDate == nil || *pref.ShoppingListLastSentDate != todayStr)
		if !needExp && !needShop {
			continue
		}

		if !snapLoaded {
			snap, err = LoadDigestSnapshot(ctx, s.Store.DB(), todayDate)
			if err != nil {
				log.Printf("notify scheduler: load digest snapshot: %v", err)
				return
			}
			snapLoaded = true
		}

		if needExp {
			if msg, ok := FormatExpirationMessage(snap); ok {
				if _, err := s.Dispatcher.SendToUser(ctx, pref.UserID, msg); err != nil {
					log.Printf("notify scheduler: dispatch expiration for user %d: %v", pref.UserID, err)
				}
			}
			if err := s.Store.MarkDigestSent(ctx, pref.UserID, TopicExpiration, todayStr); err != nil {
				log.Printf("notify scheduler: mark expiration sent for user %d: %v", pref.UserID, err)
			}
		}

		if needShop {
			if msg, ok := FormatShoppingListMessage(snap); ok {
				if _, err := s.Dispatcher.SendToUser(ctx, pref.UserID, msg); err != nil {
					log.Printf("notify scheduler: dispatch shopping_list for user %d: %v", pref.UserID, err)
				}
			}
			if err := s.Store.MarkDigestSent(ctx, pref.UserID, TopicShoppingList, todayStr); err != nil {
				log.Printf("notify scheduler: mark shopping_list sent for user %d: %v", pref.UserID, err)
			}
		}
	}
}

func containsDay(days []int, weekday int) bool {
	for _, d := range days {
		if d == weekday {
			return true
		}
	}
	return false
}

// isDueWindow returns true when now is at or after digestTime today and within catchUpGraceWindow.
func isDueWindow(now time.Time, digestTime string) bool {
	if err := ValidateDigestTime(digestTime); err != nil {
		return false
	}
	var hour, minute int
	if _, err := fmt.Sscanf(digestTime, "%d:%d", &hour, &minute); err != nil {
		return false
	}
	scheduled := time.Date(now.Year(), now.Month(), now.Day(), hour, minute, 0, 0, now.Location())
	if now.Before(scheduled) {
		return false
	}
	return now.Sub(scheduled) <= catchUpGraceWindow
}
