package domain

import (
	"strings"
	"time"
)

// CalculateStagedDueDates computes both the effective due date and the non-freezer
// baseline due date for a staged Shopping Mode cart item.
// When goingToFreezer is true and freezeDays is positive, the effective due date
// is always purchasedOn + freezeDays, overriding any manually entered or default
// non-freezer due date.
func CalculateStagedDueDates(
	purchasedOn time.Time,
	enteredDue *time.Time,
	defaultDueDays *int,
	useAverage bool,
	recentOffsets []int,
	goingToFreezer bool,
	freezeDays *int,
) (effectiveDue *time.Time, nonFreezerDue *time.Time) {
	if enteredDue != nil {
		d := dateOnly(*enteredDue)
		nonFreezerDue = &d
	} else {
		nonFreezerDue = CalculatePurchaseDueDate(purchasedOn, defaultDueDays, useAverage, recentOffsets)
	}

	if goingToFreezer && freezeDays != nil && *freezeDays > 0 {
		d := dateOnly(purchasedOn).AddDate(0, 0, *freezeDays)
		return &d, nonFreezerDue
	}
	return nonFreezerDue, nonFreezerDue
}

// LayoutCategoryNode describes a category in the hierarchy for Store Layout resolution.
type LayoutCategoryNode struct {
	ID            int64
	ParentID      *int64
	Name          string
	HierarchyName string
}

// StoreLayoutRule is a saved ordering/exclusion entry for a category in a Store Layout.
type StoreLayoutRule struct {
	CategoryID int64
	SortOrder  int
	Excluded   bool
}

// ResolvedLayoutCategory is the effective visibility and ordering rank of a category
// within a Store Layout after applying ancestor exclusion and ordering inheritance.
type ResolvedLayoutCategory struct {
	CategoryID    int64
	Excluded      bool
	HasOrder      bool
	SortOrder     int
	InheritedFrom bool
	HierarchyName string
}

// ResolveStoreLayoutCategories resolves exclusion inheritance and effective sort order
// for every category in nodes given a Store Layout's rules.
//
// Rules:
// - If a category or any ancestor is marked Excluded, the category is Excluded.
// - If a category has an explicit non-excluded rule, it uses that rule's SortOrder.
// - Otherwise, it inherits the SortOrder of its nearest ordered ancestor (marking InheritedFrom=true).
// - Categories with no rule and no ordered ancestor have HasOrder=false and sort at the bottom.
func ResolveStoreLayoutCategories(nodes []LayoutCategoryNode, rules []StoreLayoutRule) map[int64]ResolvedLayoutCategory {
	nodeByID := make(map[int64]LayoutCategoryNode, len(nodes))
	for _, n := range nodes {
		nodeByID[n.ID] = n
	}
	ruleByID := make(map[int64]StoreLayoutRule, len(rules))
	for _, r := range rules {
		ruleByID[r.CategoryID] = r
	}

	out := make(map[int64]ResolvedLayoutCategory, len(nodes))
	for _, n := range nodes {
		res := ResolvedLayoutCategory{
			CategoryID:    n.ID,
			HierarchyName: n.HierarchyName,
		}
		if res.HierarchyName == "" {
			res.HierarchyName = n.Name
		}

		// Walk from self up to root, guarding against cycles.
		visited := make(map[int64]bool)
		curID := n.ID
		for !visited[curID] {
			visited[curID] = true
			if r, ok := ruleByID[curID]; ok {
				if r.Excluded {
					res.Excluded = true
				}
				if !res.HasOrder && !r.Excluded {
					res.HasOrder = true
					res.SortOrder = r.SortOrder
					res.InheritedFrom = curID != n.ID
				}
			}
			cur, ok := nodeByID[curID]
			if !ok || cur.ParentID == nil {
				break
			}
			curID = *cur.ParentID
		}
		out[n.ID] = res
	}
	return out
}

// CompareResolvedLayoutCategories compares two resolved categories for Shopping Mode display order.
// Ordered categories come before unordered (new) categories; ties break by explicit-before-inherited,
// then case-insensitive HierarchyName, then CategoryID.
func CompareResolvedLayoutCategories(a, b ResolvedLayoutCategory) int {
	if a.HasOrder != b.HasOrder {
		if a.HasOrder {
			return -1
		}
		return 1
	}
	if a.HasOrder && a.SortOrder != b.SortOrder {
		if a.SortOrder < b.SortOrder {
			return -1
		}
		return 1
	}
	if a.InheritedFrom != b.InheritedFrom {
		if !a.InheritedFrom {
			return -1
		}
		return 1
	}
	an := strings.ToLower(a.HierarchyName)
	bn := strings.ToLower(b.HierarchyName)
	if an != bn {
		if an < bn {
			return -1
		}
		return 1
	}
	if a.CategoryID < b.CategoryID {
		return -1
	}
	if a.CategoryID > b.CategoryID {
		return 1
	}
	return 0
}
