package api

import (
	"net/http"
	"sort"
	"strconv"
	"strings"

	"itemized/internal/domain"
)

const (
	defaultResolveLimit = 10
	maxResolveLimit     = 50
)

// ResolveCandidate is one ranked product-name match. The category and location
// fields are always present so integrations can rely on a stable contract.
type ResolveCandidate struct {
	ProductID                   int64   `json:"product_id"`
	Name                        string  `json:"name"`
	MatchType                   string  `json:"match_type"`
	InStockCount                int     `json:"in_stock_count"`
	NextItemID                  *int64  `json:"next_item_id"`
	NextDueOnDate               *string `json:"next_due_on_date"`
	OnShoppingList              bool    `json:"on_shopping_list"`
	ManuallyAddedToShoppingList bool    `json:"manually_added_to_shopping_list"`
	LowStock                    bool    `json:"low_stock"`
	LowStockAmount              *int    `json:"low_stock_amount"`
	MinimumValue                *int    `json:"minimum_value"`
	CategoryID                  int64   `json:"category_id"`
	CategoryName                string  `json:"category_name"`
	DefaultLocationID           int64   `json:"default_location_id"`
	DefaultLocationName         string  `json:"default_location_name"`
}

// ResolveResponse is the read-only payload returned by GET /api/resolve.
type ResolveResponse struct {
	Query      string             `json:"query"`
	ExactMatch bool               `json:"exact_match"`
	Ambiguous  bool               `json:"ambiguous"`
	Candidates []ResolveCandidate `json:"candidates"`
}

func resolveMatchType(tier int) string {
	switch tier {
	case domain.MatchTierExact:
		return "exact"
	case domain.MatchTierPrefix:
		return "prefix"
	case domain.MatchTierWholeWord:
		return "whole_word"
	case domain.MatchTierSubstring:
		return "substring"
	case domain.MatchTierFuzzy:
		return "fuzzy"
	default:
		return ""
	}
}

func toResolveCandidate(p Product, tier int) ResolveCandidate {
	return ResolveCandidate{
		ProductID:                   p.ID,
		Name:                        p.Name,
		MatchType:                   resolveMatchType(tier),
		InStockCount:                p.InStockCount,
		NextItemID:                  p.NextItemID,
		NextDueOnDate:               p.NextDueOnDate,
		OnShoppingList:              p.OnShoppingList,
		ManuallyAddedToShoppingList: p.ManuallyAddedToShoppingList,
		LowStock:                    p.LowStock,
		LowStockAmount:              p.LowStockAmount,
		MinimumValue:                p.MinimumValue,
		CategoryID:                  p.CategoryID,
		CategoryName:                p.CategoryName,
		DefaultLocationID:           p.DefaultLocationID,
		DefaultLocationName:         p.DefaultLocationName,
	}
}

func (s *Server) handleResolveProductName(w http.ResponseWriter, r *http.Request) {
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if q == "" {
		writeError(w, http.StatusBadRequest, "q is required")
		return
	}

	cleanQuery := domain.NormalizeSearchQuery(q)
	keywords := domain.SearchKeywords(cleanQuery)
	if cleanQuery == "" || len(keywords) == 0 {
		writeError(w, http.StatusBadRequest, "q must contain at least one letter or number")
		return
	}

	limit := defaultResolveLimit
	if rawLimit := strings.TrimSpace(r.URL.Query().Get("limit")); rawLimit != "" {
		n, err := strconv.Atoi(rawLimit)
		if err != nil || n < 1 || n > maxResolveLimit {
			writeError(w, http.StatusBadRequest, "invalid limit")
			return
		}
		limit = n
	}

	products, err := s.loadProducts(r.Context(), "")
	if err != nil {
		writeInternalError(w, "resolve load products", err)
		return
	}

	type rankedProduct struct {
		product Product
		match   domain.SearchMatch
	}
	ranked := make([]rankedProduct, 0, len(products))
	for _, p := range products {
		m := domain.MatchProductSearch(p.Name, cleanQuery, keywords)
		if !m.Matched {
			continue
		}
		ranked = append(ranked, rankedProduct{product: p, match: m})
	}

	sort.SliceStable(ranked, func(i, j int) bool {
		a, b := ranked[i], ranked[j]
		if a.match.Tier != b.match.Tier {
			return a.match.Tier > b.match.Tier
		}
		if a.match.Similarity != b.match.Similarity {
			return a.match.Similarity > b.match.Similarity
		}
		aName := strings.ToLower(a.product.Name)
		bName := strings.ToLower(b.product.Name)
		if aName != bName {
			return aName < bName
		}
		return a.product.ID < b.product.ID
	})

	exactMatch := len(ranked) > 0 && ranked[0].match.Tier == domain.MatchTierExact
	ambiguous := len(ranked) > 1 && ranked[0].match.Tier == ranked[1].match.Tier

	if limit > len(ranked) {
		limit = len(ranked)
	}
	candidates := make([]ResolveCandidate, 0, limit)
	for _, rp := range ranked[:limit] {
		candidates = append(candidates, toResolveCandidate(rp.product, rp.match.Tier))
	}

	writeJSON(w, http.StatusOK, ResolveResponse{
		Query:      q,
		ExactMatch: exactMatch,
		Ambiguous:  ambiguous,
		Candidates: candidates,
	})
}
