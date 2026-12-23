package api

import (
	"net/http"
	"sort"
)

type SummaryCounts struct {
	InStockProducts int `json:"in_stock_products"`
	InStockItems    int `json:"in_stock_items"`
	AllProducts     int `json:"all_products"`
	DueSoon         int `json:"due_soon"`
	Overdue         int `json:"overdue"`
	ShoppingList    int `json:"shopping_list"`
	LowStock        int `json:"low_stock"`
}

type SummaryProduct struct {
	ID                          int64   `json:"id"`
	Name                        string  `json:"name"`
	InStockCount                int     `json:"in_stock_count"`
	NextDueOnDate               *string `json:"next_due_on_date"`
	NextLocationName            string  `json:"next_location_name,omitempty"`
	NextItemID                  *int64  `json:"next_item_id"`
	LowStockAmount              *int    `json:"low_stock_amount"`
	ManuallyAddedToShoppingList bool    `json:"manually_added_to_shopping_list"`
}

func toSummaryProduct(p Product) SummaryProduct {
	return SummaryProduct{
		ID:                          p.ID,
		Name:                        p.Name,
		InStockCount:                p.InStockCount,
		NextDueOnDate:               p.NextDueOnDate,
		NextLocationName:            p.NextLocationName,
		NextItemID:                  p.NextItemID,
		LowStockAmount:              p.LowStockAmount,
		ManuallyAddedToShoppingList: p.ManuallyAddedToShoppingList,
	}
}

func sortSummaryByDueDate(list []SummaryProduct) {
	sort.SliceStable(list, func(i, j int) bool {
		a, b := list[i].NextDueOnDate, list[j].NextDueOnDate
		if a == nil && b == nil {
			return list[i].Name < list[j].Name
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
		return list[i].Name < list[j].Name
	})
}

func (s *Server) handleSummary(w http.ResponseWriter, r *http.Request) {
	result, err := s.GetSummary(r.Context())
	if err != nil {
		writeInternalError(w, "summary load products", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"counts":                 result.Counts,
		"due_soon_products":      result.DueSoonProducts,
		"overdue_products":       result.OverdueProducts,
		"shopping_list_products": result.ShoppingListProducts,
	})
}
