import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Clock, Search, ShoppingCart, X } from "lucide-react";
import { apiFetch, Product } from "../api";
import i18n from "../i18n";
import { ModalBackdrop } from "./ModalBackdrop";

export function formatMatchedNames(
  variantNames?: string[],
  itemNames?: string[]
): string | null {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const list of [variantNames, itemNames]) {
    if (!list) continue;
    for (const raw of list) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      cleaned.push(trimmed);
    }
  }
  if (cleaned.length === 0) return null;
  if (cleaned.length <= 2) return cleaned.join(", ");
  return i18n.t("quickSearch.moreMatchedNames", {
    names: cleaned.slice(0, 2).join(", "),
    count: cleaned.length - 2,
  });
}

export function formatMatchedItemNames(names?: string[]): string | null {
  return formatMatchedNames(undefined, names);
}

export interface QuickSearchContentProps {
  mode: "modal" | "page";
  query: string;
  onQueryChange: (value: string) => void;
  onSelectProduct: (product: Product) => void;
  onClose?: () => void;
  onResultsSettled?: () => void;
  autoFocus?: boolean;
}

export const QuickSearchContent: React.FC<QuickSearchContentProps> = ({
  mode,
  query,
  onQueryChange,
  onSelectProduct,
  onClose,
  onResultsSettled,
  autoFocus = true,
}) => {
  const { t } = useTranslation();
  const listboxId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [activeIndex, setActiveIndex] = useState(0);

  const trimmedQuery = query.trim();
  const hasQuery = trimmedQuery.length > 0;

  const { data, isLoading } = useQuery({
    queryKey: ["quick-search", trimmedQuery],
    queryFn: () =>
      apiFetch<{ products: Product[] }>(
        `/api/products?status=all&q=${encodeURIComponent(trimmedQuery)}`
      ),
    enabled: hasQuery,
  });

  const products = hasQuery ? data?.products || [] : [];

  useEffect(() => {
    setActiveIndex(products.length > 0 ? 0 : -1);
  }, [trimmedQuery, products.length]);

  useEffect(() => {
    if (!isLoading && data !== undefined && hasQuery) {
      onResultsSettled?.();
    }
  }, [isLoading, data, hasQuery, onResultsSettled]);

  const safeActiveIndex =
    products.length > 0
      ? Math.min(Math.max(activeIndex, 0), products.length - 1)
      : -1;
  const activeProduct = safeActiveIndex >= 0 ? products[safeActiveIndex] : null;
  const activeOptionId = activeProduct ? `${listboxId}-opt-${activeProduct.id}` : undefined;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      if (products.length === 0) return;
      e.preventDefault();
      const next = (safeActiveIndex + 1) % products.length;
      setActiveIndex(next);
      optionRefs.current[next]?.scrollIntoView?.({ block: "nearest" });
      return;
    }
    if (e.key === "ArrowUp") {
      if (products.length === 0) return;
      e.preventDefault();
      const next = (safeActiveIndex - 1 + products.length) % products.length;
      setActiveIndex(next);
      optionRefs.current[next]?.scrollIntoView?.({ block: "nearest" });
      return;
    }
    if (e.key === "Enter") {
      if (products.length === 0) return;
      e.preventDefault();
      const chosen = products[safeActiveIndex >= 0 ? safeActiveIndex : 0];
      if (chosen) onSelectProduct(chosen);
      return;
    }
    if (e.key === "Escape" && onClose) {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };

  const showPageResults =
    mode === "page" && hasQuery && (products.length > 0 || (!isLoading && data !== undefined));
  const showResultsBody = mode === "modal" || showPageResults;

  return (
    <>
      {mode === "page" ? (
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-600 dark:text-slate-400" />
          <input
            ref={inputRef}
            autoFocus={autoFocus}
            type="text"
            role="combobox"
            aria-label={t("quickSearch.searchAriaLabel")}
            aria-autocomplete="list"
            aria-expanded={hasQuery && products.length > 0}
            aria-controls={listboxId}
            aria-activedescendant={activeOptionId}
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t("quickSearch.searchPlaceholder")}
            className="w-full bg-transparent py-2 pl-9 pr-9 text-base text-slate-900 placeholder-slate-400 outline-none dark:text-white dark:placeholder-slate-500 sm:text-sm"
          />
          {query && (
            <button
              type="button"
              aria-label={t("quickSearch.clearSearch")}
              onClick={() => {
                onQueryChange("");
                inputRef.current?.focus();
              }}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-2 border-b border-slate-200 px-3 dark:border-slate-800">
          <div className="relative flex min-w-0 flex-1 items-center">
            <Search className="pointer-events-none absolute left-1 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
            <input
              ref={inputRef}
              autoFocus={autoFocus}
              type="text"
              role="combobox"
              aria-label={t("quickSearch.searchAriaLabel")}
              aria-autocomplete="list"
              aria-expanded={hasQuery && products.length > 0}
              aria-controls={listboxId}
              aria-activedescendant={activeOptionId}
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={t("quickSearch.searchPlaceholder")}
              className="w-full bg-transparent py-3 pl-7 pr-8 text-base text-slate-900 placeholder-slate-400 outline-none dark:text-white dark:placeholder-slate-500 sm:text-sm"
            />
            {query && (
              <button
                type="button"
                aria-label={t("quickSearch.clearSearch")}
                onClick={() => {
                  onQueryChange("");
                  inputRef.current?.focus();
                }}
                className="absolute right-1 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          {onClose && (
            <button
              type="button"
              aria-label={t("quickSearch.closeQuickSearch")}
              onClick={onClose}
              className="shrink-0 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      {showResultsBody && (
        <>
          {mode === "page" && <hr className="border-slate-200 dark:border-slate-800" />}
          <div
            className={
              mode === "modal"
                ? "max-h-[min(60dvh,24rem)] overflow-y-auto p-2"
                : "p-2"
            }
          >
            {!hasQuery ? (
              <p className="px-3 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                {t("quickSearch.emptyPrompt")}
              </p>
            ) : isLoading && data === undefined ? (
              <p className="px-3 py-6 text-center text-sm text-slate-500 dark:text-slate-400">
                {t("quickSearch.searching")}
              </p>
            ) : products.length > 0 ? (
              <div
                id={listboxId}
                role="listbox"
                aria-label={t("quickSearch.resultsAriaLabel")}
                className="space-y-1"
              >
                {products.map((p, idx) => {
                  const isActive = idx === safeActiveIndex;
                  const optionId = `${listboxId}-opt-${p.id}`;
                  const matchedItemsText = formatMatchedNames(
                    p.matched_variant_names,
                    p.matched_item_names
                  );
                  const locationName = p.next_location_name || p.default_location_name;
                  const metadata = [p.category_name, locationName].filter(Boolean).join(" • ");
                  const hasBadges = Boolean(p.overdue || p.due_soon || p.on_shopping_list);

                  return (
                    <button
                      key={p.id}
                      ref={(el) => {
                        optionRefs.current[idx] = el;
                      }}
                      id={optionId}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => onSelectProduct(p)}
                      className={`flex w-full flex-col rounded-xl px-3 py-2.5 text-left transition ${
                        isActive
                          ? "bg-indigo-50 ring-1 ring-inset ring-indigo-200 dark:bg-indigo-600/20 dark:ring-indigo-500/40"
                          : "hover:bg-slate-100 dark:hover:bg-slate-800/70"
                      }`}
                    >
                      <div className="flex w-full items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 text-sm leading-snug">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {p.name}
                          </span>
                          {matchedItemsText && (
                            <>
                              <span className="text-slate-400 dark:text-slate-500"> · </span>
                              <span className="font-medium text-indigo-700 dark:text-indigo-300">
                                {matchedItemsText}
                              </span>
                            </>
                          )}
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
                            p.in_stock_count > 0
                              ? "bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200"
                              : "bg-slate-100/70 text-slate-500 dark:bg-slate-800/60 dark:text-slate-400"
                          }`}
                        >
                          {t("quickSearch.inStockCount", { count: p.in_stock_count })}
                        </span>
                      </div>

                      {metadata && (
                        <div className="mt-0.5 truncate text-xs text-slate-600 dark:text-slate-400">
                          {metadata}
                        </div>
                      )}

                      {hasBadges && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          {p.overdue && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                              <AlertTriangle className="h-3 w-3" />
                              {p.next_due_on_date ? t("quickSearch.overdueDate", { date: p.next_due_on_date }) : t("quickSearch.overdue")}
                            </span>
                          )}
                          {!p.overdue && p.due_soon && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                              <Clock className="h-3 w-3" />
                              {p.next_due_on_date ? t("quickSearch.dueDate", { date: p.next_due_on_date }) : t("quickSearch.dueSoon")}
                            </span>
                          )}
                          {p.on_shopping_list && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                              <ShoppingCart className="h-3 w-3" />
                              {p.low_stock_amount ? t("quickSearch.needAmount", { amount: p.low_stock_amount }) : t("quickSearch.shoppingList")}
                            </span>
                          )}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="py-3 text-center text-sm text-slate-600 dark:text-slate-400">
                {t("quickSearch.noMatches")}
              </p>
            )}
          </div>
        </>
      )}
    </>
  );
};

export interface QuickSearchModalProps {
  open: boolean;
  onClose: () => void;
  onSelectProduct: (product: Product) => void;
}

export const QuickSearchModal: React.FC<QuickSearchModalProps> = ({
  open,
  onClose,
  onSelectProduct,
}) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");

  const handleClose = useCallback(() => {
    setQuery("");
    onClose();
  }, [onClose]);

  const handleSelect = useCallback(
    (product: Product) => {
      setQuery("");
      onSelectProduct(product);
    },
    [onSelectProduct]
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        handleClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, handleClose]);

  if (!open) return null;

  return (
    <ModalBackdrop
      onClose={handleClose}
      ariaLabel={t("quickSearch.title")}
      className="flex items-start justify-center p-3 pt-[calc(0.75rem+env(safe-area-inset-top))] sm:p-4 sm:pt-20"
    >
      <div className="flex w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
        <QuickSearchContent
          mode="modal"
          query={query}
          onQueryChange={setQuery}
          onSelectProduct={handleSelect}
          onClose={handleClose}
          autoFocus
        />
        <div className="hidden items-center justify-between border-t border-slate-200 bg-slate-50/70 px-4 py-2 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400 sm:flex">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-700 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700">
                ↑↓
              </kbd>{" "}
              {t("quickSearch.hintNavigate")}
            </span>
            <span>
              <kbd className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-700 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700">
                ↵
              </kbd>{" "}
              {t("quickSearch.hintOpen")}
            </span>
            <span>
              <kbd className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-700 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700">
                Esc
              </kbd>{" "}
              {t("common.close")}
            </span>
          </div>
          <span>{t("quickSearch.footerScope")}</span>
        </div>
      </div>
    </ModalBackdrop>
  );
};
