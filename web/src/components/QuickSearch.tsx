import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Camera, Clock, QrCode, Search, ShoppingCart, X } from "lucide-react";
import { apiFetch, Product, ScanResolution } from "../api";
import i18n from "../i18n";
import {
  isBareUuid,
  parseItemizedQrTarget,
  qrPathFromScanResolution,
  type ItemizedQrKind,
} from "../utils/qrNavigation";
import { summarizeLocationCounts } from "../utils/locationCounts";
import { BarcodeCameraViewfinder } from "./BarcodeScanner";
import { HierarchyPath } from "./HierarchyPath";
import { LocationBreakdownList } from "./LocationBreakdown";
import { ModalBackdrop } from "./ModalBackdrop";

const QUICK_SEARCH_CAMERA_HOLD_MS = 220;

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

function qrLabelKeyForKind(kind: ItemizedQrKind) {
  switch (kind) {
    case "i":
      return "quickSearch.openItemQr" as const;
    case "p":
      return "quickSearch.openProductQr" as const;
    case "l":
      return "quickSearch.openLocationQr" as const;
  }
}

export interface QuickSearchContentProps {
  mode: "modal" | "page";
  query: string;
  onQueryChange: (value: string) => void;
  onSelectProduct: (product: Product) => void;
  onNavigate?: (path: string) => void;
  onClose?: () => void;
  onResultsSettled?: () => void;
  autoFocus?: boolean;
}

export const QuickSearchContent: React.FC<QuickSearchContentProps> = ({
  mode,
  query,
  onQueryChange,
  onSelectProduct,
  onNavigate,
  onClose,
  onResultsSettled,
  autoFocus = true,
}) => {
  const { t } = useTranslation();
  const listboxId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const cameraHoldTimerRef = useRef<number | null>(null);
  const resolveSeqRef = useRef(0);
  const [activeIndex, setActiveIndex] = useState(0);
  // Quick Search camera is always OFF by default, ignoring Scan's auto-start preference.
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [cameraDecodeLocked, setCameraDecodeLocked] = useState(false);
  const [resolvingUuid, setResolvingUuid] = useState(false);
  const [unmatchedUuidQuery, setUnmatchedUuidQuery] = useState<string | null>(null);

  const hasRawQuery = query.length > 0;
  const trimmedQuery = query.trim();
  const hasQuery = trimmedQuery.length > 0;
  const qrTarget = hasQuery ? parseItemizedQrTarget(trimmedQuery) : null;
  const bareUuid = hasQuery && !qrTarget && isBareUuid(trimmedQuery);
  const isUuidUnmatched = bareUuid && unmatchedUuidQuery === trimmedQuery;

  const clearPendingCameraHold = useCallback(() => {
    if (cameraHoldTimerRef.current !== null) {
      window.clearTimeout(cameraHoldTimerRef.current);
      cameraHoldTimerRef.current = null;
    }
    setCameraDecodeLocked(false);
  }, []);

  useEffect(() => {
    return () => {
      if (cameraHoldTimerRef.current !== null) {
        window.clearTimeout(cameraHoldTimerRef.current);
        cameraHoldTimerRef.current = null;
      }
      resolveSeqRef.current += 1;
    };
  }, []);

  const stopCamera = useCallback(() => {
    clearPendingCameraHold();
    setCameraEnabled(false);
  }, [clearPendingCameraHold]);

  const handleDirectNavigate = useCallback(
    (path: string) => {
      resolveSeqRef.current += 1;
      stopCamera();
      onNavigate?.(path);
    },
    [onNavigate, stopCamera]
  );

  const resolveUuidAndNavigate = useCallback(
    async (rawUuid: string) => {
      const normalized = rawUuid.trim();
      if (!normalized) return;
      const seq = resolveSeqRef.current + 1;
      resolveSeqRef.current = seq;
      setResolvingUuid(true);
      setUnmatchedUuidQuery(null);
      try {
        const resolved = await apiFetch<ScanResolution>("/api/scan/resolve", {
          method: "POST",
          body: JSON.stringify({ input: normalized }),
        });
        if (resolveSeqRef.current !== seq) return;
        const targetPath = qrPathFromScanResolution(resolved);
        if (targetPath) {
          stopCamera();
          onNavigate?.(targetPath);
          return;
        }
        setUnmatchedUuidQuery(normalized);
      } catch {
        if (resolveSeqRef.current !== seq) return;
        setUnmatchedUuidQuery(normalized);
      } finally {
        if (resolveSeqRef.current === seq) {
          setResolvingUuid(false);
        }
      }
    },
    [onNavigate, stopCamera]
  );

  const handleCameraScan = useCallback(
    (raw: string) => {
      const code = raw.trim();
      if (!code || cameraHoldTimerRef.current !== null) return;
      setCameraDecodeLocked(true);
      cameraHoldTimerRef.current = window.setTimeout(() => {
        cameraHoldTimerRef.current = null;
        setCameraDecodeLocked(false);
        setCameraEnabled(false);

        const target = parseItemizedQrTarget(code);
        if (target) {
          resolveSeqRef.current += 1;
          onNavigate?.(target.path);
          return;
        }
        if (isBareUuid(code)) {
          onQueryChange(code);
          void resolveUuidAndNavigate(code);
          return;
        }
        onQueryChange(code);
      }, QUICK_SEARCH_CAMERA_HOLD_MS);
    },
    [onNavigate, onQueryChange, resolveUuidAndNavigate]
  );

  const toggleCamera = () => {
    if (cameraEnabled) {
      stopCamera();
    } else {
      clearPendingCameraHold();
      setCameraEnabled(true);
    }
  };

  useEffect(() => {
    if (!bareUuid) {
      setResolvingUuid(false);
      setUnmatchedUuidQuery(null);
      resolveSeqRef.current += 1;
    } else if (unmatchedUuidQuery !== null && unmatchedUuidQuery !== trimmedQuery) {
      setUnmatchedUuidQuery(null);
    }
  }, [bareUuid, trimmedQuery, unmatchedUuidQuery]);

  const { data, isLoading } = useQuery({
    queryKey: ["quick-search", trimmedQuery],
    queryFn: () =>
      apiFetch<{ products: Product[] }>(
        `/api/products?status=all&q=${encodeURIComponent(trimmedQuery)}`
      ),
    enabled: hasQuery && !qrTarget && !bareUuid,
  });

  const products = hasQuery && !qrTarget && !bareUuid ? data?.products || [] : [];

  useEffect(() => {
    if (qrTarget || bareUuid) {
      setActiveIndex(0);
      return;
    }
    setActiveIndex(products.length > 0 ? 0 : -1);
  }, [trimmedQuery, products.length, qrTarget?.path, bareUuid]);

  useEffect(() => {
    if (!qrTarget && !bareUuid && !isLoading && data !== undefined && hasQuery) {
      onResultsSettled?.();
    }
  }, [qrTarget, bareUuid, isLoading, data, hasQuery, onResultsSettled]);

  const safeActiveIndex =
    products.length > 0
      ? Math.min(Math.max(activeIndex, 0), products.length - 1)
      : -1;
  const activeProduct = !qrTarget && !bareUuid && safeActiveIndex >= 0 ? products[safeActiveIndex] : null;
  const qrOptionId = qrTarget ? `${listboxId}-qr` : undefined;
  const uuidOptionId = bareUuid && !resolvingUuid && !isUuidUnmatched ? `${listboxId}-uuid` : undefined;
  const activeOptionId = qrTarget
    ? qrOptionId
    : bareUuid
      ? uuidOptionId
      : activeProduct
        ? `${listboxId}-opt-${activeProduct.id}`
        : undefined;

  const hasExpandedOptions = Boolean(qrTarget || uuidOptionId || products.length > 0);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      if (qrTarget || bareUuid || products.length === 0) return;
      e.preventDefault();
      const next = (safeActiveIndex + 1) % products.length;
      setActiveIndex(next);
      optionRefs.current[next]?.scrollIntoView?.({ block: "nearest" });
      return;
    }
    if (e.key === "ArrowUp") {
      if (qrTarget || bareUuid || products.length === 0) return;
      e.preventDefault();
      const next = (safeActiveIndex - 1 + products.length) % products.length;
      setActiveIndex(next);
      optionRefs.current[next]?.scrollIntoView?.({ block: "nearest" });
      return;
    }
    if (e.key === "Enter") {
      if (qrTarget) {
        e.preventDefault();
        handleDirectNavigate(qrTarget.path);
        return;
      }
      if (bareUuid) {
        e.preventDefault();
        stopCamera();
        void resolveUuidAndNavigate(trimmedQuery);
        return;
      }
      if (products.length === 0) return;
      e.preventDefault();
      const chosen = products[safeActiveIndex >= 0 ? safeActiveIndex : 0];
      if (chosen) {
        stopCamera();
        onSelectProduct(chosen);
      }
      return;
    }
    if (e.key === "Escape" && onClose) {
      e.preventDefault();
      e.stopPropagation();
      stopCamera();
      onClose();
    }
  };

  const cameraButtonLabel = cameraEnabled
    ? t("quickSearch.stopCamera")
    : t("quickSearch.startCamera");

  const showPageResults =
    mode === "page" &&
    hasQuery &&
    (Boolean(qrTarget) ||
      Boolean(bareUuid) ||
      products.length > 0 ||
      (!isLoading && data !== undefined));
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
            aria-expanded={hasExpandedOptions}
            aria-controls={listboxId}
            aria-activedescendant={activeOptionId}
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t("quickSearch.searchPlaceholder")}
            className={`w-full bg-transparent py-2 pl-9 text-base text-slate-900 placeholder-slate-400 outline-none dark:text-white dark:placeholder-slate-500 sm:text-sm ${
              query ? "pr-20" : "pr-11"
            }`}
          />
          <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
            {query && (
              <button
                type="button"
                aria-label={t("quickSearch.clearSearch")}
                title={t("quickSearch.clearSearch")}
                onClick={() => {
                  onQueryChange("");
                  inputRef.current?.focus();
                }}
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              aria-label={cameraButtonLabel}
              title={cameraButtonLabel}
              aria-pressed={cameraEnabled}
              onClick={toggleCamera}
              className={`rounded-lg p-1.5 transition ${
                cameraEnabled
                  ? "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/50"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              }`}
            >
              <Camera className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-1.5 border-b border-slate-200 px-3 dark:border-slate-800">
          <div className="relative flex min-w-0 flex-1 items-center">
            <Search className="pointer-events-none absolute left-1 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
            <input
              ref={inputRef}
              autoFocus={autoFocus}
              type="text"
              role="combobox"
              aria-label={t("quickSearch.searchAriaLabel")}
              aria-autocomplete="list"
              aria-expanded={hasExpandedOptions}
              aria-controls={listboxId}
              aria-activedescendant={activeOptionId}
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={t("quickSearch.searchPlaceholder")}
              className="w-full bg-transparent py-3 pl-7 pr-2 text-base text-slate-900 placeholder-slate-400 outline-none dark:text-white dark:placeholder-slate-500 sm:text-sm"
            />
          </div>
          <button
            type="button"
            aria-label={cameraButtonLabel}
            title={cameraButtonLabel}
            aria-pressed={cameraEnabled}
            onClick={toggleCamera}
            className={`shrink-0 rounded-lg p-1.5 transition ${
              cameraEnabled
                ? "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/50"
                : "text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            }`}
          >
            <Camera className="h-4 w-4" />
          </button>
          {(hasRawQuery || onClose) && (
            <button
              type="button"
              aria-label={hasRawQuery ? t("quickSearch.clearSearch") : t("quickSearch.closeQuickSearch")}
              title={hasRawQuery ? t("quickSearch.clearSearch") : t("quickSearch.closeQuickSearch")}
              onClick={
                hasRawQuery
                  ? () => {
                      onQueryChange("");
                      inputRef.current?.focus();
                    }
                  : () => {
                      stopCamera();
                      onClose?.();
                    }
              }
              className="shrink-0 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      {cameraEnabled && (
        <div
          className={
            mode === "modal"
              ? "border-b border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/50"
              : "border-t border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/50"
          }
        >
          <BarcodeCameraViewfinder
            active={cameraEnabled}
            decodeLocked={cameraDecodeLocked}
            allowQrCodes={true}
            onScan={handleCameraScan}
          />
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
            ) : qrTarget ? (
              <div
                id={listboxId}
                role="listbox"
                aria-label={t("quickSearch.resultsAriaLabel")}
                className="space-y-1"
              >
                <button
                  id={qrOptionId}
                  type="button"
                  role="option"
                  aria-selected="true"
                  onClick={() => handleDirectNavigate(qrTarget.path)}
                  className="flex w-full items-center gap-3 rounded-xl bg-indigo-50 px-3 py-2.5 text-left ring-1 ring-inset ring-indigo-200 transition hover:bg-indigo-100/80 dark:bg-indigo-600/20 dark:ring-indigo-500/40 dark:hover:bg-indigo-600/30"
                >
                  <QrCode className="h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-300" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {t(qrLabelKeyForKind(qrTarget.kind))}
                    </div>
                    <div className="truncate font-mono text-xs text-indigo-700 dark:text-indigo-300">
                      {qrTarget.path}
                    </div>
                  </div>
                </button>
              </div>
            ) : bareUuid ? (
              resolvingUuid ? (
                <p className="px-3 py-6 text-center text-sm text-slate-500 dark:text-slate-400">
                  {t("quickSearch.resolvingId")}
                </p>
              ) : isUuidUnmatched ? (
                <p className="py-3 text-center text-sm text-slate-600 dark:text-slate-400">
                  {t("quickSearch.noMatches")}
                </p>
              ) : (
                <div
                  id={listboxId}
                  role="listbox"
                  aria-label={t("quickSearch.resultsAriaLabel")}
                  className="space-y-1"
                >
                  <button
                    id={uuidOptionId}
                    type="button"
                    role="option"
                    aria-selected="true"
                    onClick={() => {
                      stopCamera();
                      void resolveUuidAndNavigate(trimmedQuery);
                    }}
                    className="flex w-full items-center gap-3 rounded-xl bg-indigo-50 px-3 py-2.5 text-left ring-1 ring-inset ring-indigo-200 transition hover:bg-indigo-100/80 dark:bg-indigo-600/20 dark:ring-indigo-500/40 dark:hover:bg-indigo-600/30"
                  >
                    <QrCode className="h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-300" />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">
                        {t("quickSearch.resolveUuid")}
                      </div>
                      <div className="truncate font-mono text-xs text-indigo-700 dark:text-indigo-300">
                        {trimmedQuery}
                      </div>
                    </div>
                  </button>
                </div>
              )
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
                  const locSummary = summarizeLocationCounts(
                    p.location_counts,
                    p.next_location_name || p.default_location_name
                  );
                  const singleOrFallback =
                    locSummary.kind === "single"
                      ? locSummary.label
                      : locSummary.kind === "empty"
                        ? locSummary.fallback
                        : "";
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
                      onClick={() => {
                        stopCamera();
                        onSelectProduct(p);
                      }}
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

                      {locSummary.kind === "multiple" ? (
                        <>
                          {p.category_name && (
                            <div className="mt-0.5 truncate text-xs text-slate-600 dark:text-slate-400">
                              <HierarchyPath name={p.category_name} />
                            </div>
                          )}
                          <LocationBreakdownList
                            summary={locSummary}
                            layout="inline"
                            moreLabel={t("products.locationsMore", { count: locSummary.hiddenCount })}
                            className="mt-1 text-xs text-slate-600 dark:text-slate-400"
                          />
                        </>
                      ) : (
                        (p.category_name || singleOrFallback) && (
                          <div className="mt-0.5 truncate text-xs text-slate-600 dark:text-slate-400">
                            {p.category_name ? <HierarchyPath name={p.category_name} /> : null}
                            {p.category_name && singleOrFallback ? " • " : null}
                            {singleOrFallback ? <HierarchyPath name={singleOrFallback} /> : null}
                          </div>
                        )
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
  onNavigate?: (path: string) => void;
}

export const QuickSearchModal: React.FC<QuickSearchModalProps> = ({
  open,
  onClose,
  onSelectProduct,
  onNavigate,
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

  const handleNavigate = useCallback(
    (path: string) => {
      setQuery("");
      onNavigate?.(path);
    },
    [onNavigate]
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
          onNavigate={handleNavigate}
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
