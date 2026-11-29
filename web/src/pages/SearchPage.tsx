import React, { useEffect } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Search, X } from "lucide-react";
import { apiFetch, Product } from "../api";
import { restoreMainScrollPosition, saveMainScrollPosition } from "../scrollRestore";

export const SearchPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const query = searchParams.get("q") || "";
  const hasQuery = query.trim().length > 0;

  const { data, isLoading } = useQuery({
    queryKey: ["quick-search", query],
    queryFn: () => apiFetch<{ products: Product[] }>(`/api/products?status=all&q=${encodeURIComponent(query)}`),
    enabled: hasQuery,
  });

  const products = data?.products || [];
  const showResultsSection = hasQuery && (products.length > 0 || (!isLoading && data !== undefined));
  const currentSearchUrl = `${location.pathname}${location.search}`;

  useEffect(() => {
    if (!isLoading && data !== undefined) {
      restoreMainScrollPosition(currentSearchUrl);
    }
  }, [isLoading, data, currentSearchUrl]);

  const handleQueryChange = (value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) {
      next.set("q", value);
    } else {
      next.delete("q");
    }
    setSearchParams(next, { replace: true });
  };

  return (
    <div
      data-testid="search-page-box"
      className="mx-auto w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 focus-within:border-indigo-500"
    >
      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-600 dark:text-slate-400" />
        <input
          autoFocus
          value={query}
          onChange={(e) => handleQueryChange(e.target.value)}
          placeholder="Search products..."
          className="w-full bg-transparent py-2 pl-9 pr-9 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 outline-none"
        />
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => handleQueryChange("")}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      {showResultsSection && (
        <>
          <hr className="border-slate-200 dark:border-slate-800" />
          <div className="p-2">
            {products.length > 0 ? (
              <div className="space-y-1">
                {products.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      saveMainScrollPosition(currentSearchUrl);
                      navigate(`/products/${p.id}`, {
                        state: { from: currentSearchUrl },
                      });
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <span className="font-medium text-slate-900 dark:text-white">{p.name}</span>
                    <span className="text-xs text-slate-600 dark:text-slate-400">{p.in_stock_count} in stock</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="py-2 text-center text-sm text-slate-600 dark:text-slate-400">No products match this search.</p>
            )}
          </div>
        </>
      )}
    </div>
  );
};
