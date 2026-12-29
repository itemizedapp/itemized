import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  ArrowUpCircle,
  BookOpen,
  Box,
  Clock,
  FolderTree,
  HelpCircle,
  LayoutGrid,
  LogOut,
  MapPin,
  Menu,
  RefreshCw,
  ScanBarcode,
  Search,
  Settings,
  Snowflake,
  Store,
  X,
} from "lucide-react";
import { apiFetch, Category, Location, ShoppingState, UpdateAvailable, User } from "../api";
import { BrandLogo } from "./BrandLogo";
import { useHelp } from "./HelpContext";
import { useLanguage } from "./LanguageContext";
import { buildHierarchyTree, flattenHierarchyTree } from "./HierarchySelect";
import { ModalBackdrop } from "./ModalBackdrop";
import { QuickSearchModal } from "./QuickSearch";
import { ScanMode, ScannerDrawer } from "./ScannerDrawer";
import { PurchaseDestination } from "./shopping/PurchaseItemForm";
import i18n from "../i18n";
import { getLastInventoryUrl, saveMainScrollPosition, setLastInventoryUrl } from "../scrollRestore";
import { screenIdForPathname } from "../screens";
import { KEYBOARD_SHORTCUTS } from "../shortcuts";

interface ScannerControlContextValue {
  openScanner: (
    mode?: ScanMode,
    options?: { purchaseDestination?: PurchaseDestination; defaultStoreId?: number | null; defaultLocationId?: number | null }
  ) => void;
}

export const ScannerControlContext = createContext<ScannerControlContextValue>({
  openScanner: () => {},
});

export function useScannerControl(): ScannerControlContextValue {
  return useContext(ScannerControlContext);
}

interface MobileDockContextValue {
  setMobileDock: (content: React.ReactNode | null) => void;
}

export const MobileDockContext = createContext<MobileDockContextValue>({
  setMobileDock: () => {},
});

export function useMobileDock(): MobileDockContextValue {
  return useContext(MobileDockContext);
}

interface LayoutProps {
  user: User;
  onLogout: () => void;
  title: string;
  demoMode?: boolean;
  demoResetAt?: string;
  authMode?: "local" | "home_assistant";
  updateAvailable?: UpdateAvailable | null;
  headerActions?: React.ReactNode;
  splitPane?: boolean;
  children: React.ReactNode;
}

const DISMISSED_UPDATE_KEY = "itemized_dismissed_update_version";

function readDismissedUpdateVersion(): string | null {
  try {
    return window.localStorage.getItem(DISMISSED_UPDATE_KEY);
  } catch {
    return null;
  }
}

function writeDismissedUpdateVersion(version: string): void {
  try {
    window.localStorage.setItem(DISMISSED_UPDATE_KEY, version);
  } catch {
    // Ignore storage quota/privacy-mode errors.
  }
}

function shortcutLabel(keys: string, fallback: string, t: TFunction): string {
  switch (keys) {
    case "g i": return t("shortcuts.items.goInStock.label", { defaultValue: fallback });
    case "g s": return t("shortcuts.items.goShopping.label", { defaultValue: fallback });
    case "g d": return t("shortcuts.items.goDueSoon.label", { defaultValue: fallback });
    case "g o": return t("shortcuts.items.goOverdue.label", { defaultValue: fallback });
    case "g a": return t("shortcuts.items.goAllItems.label", { defaultValue: fallback });
    case "g ?": return t("shortcuts.items.openUserGuide.label", { defaultValue: fallback });
    case "Cmd/Ctrl+K or /": return t("shortcuts.items.quickSearch.label", { defaultValue: fallback });
    case "n": return t("shortcuts.items.newProduct.label", { defaultValue: fallback });
    case "Esc": return t("shortcuts.items.backClose.label", { defaultValue: fallback });
    case "?": return t("shortcuts.items.cheatSheet.label", { defaultValue: fallback });
    default: return fallback;
  }
}

function shortcutDescription(keys: string, fallback: string, t: TFunction): string {
  switch (keys) {
    case "g i": return t("shortcuts.items.goInStock.description", { defaultValue: fallback });
    case "g s": return t("shortcuts.items.goShopping.description", { defaultValue: fallback });
    case "g d": return t("shortcuts.items.goDueSoon.description", { defaultValue: fallback });
    case "g o": return t("shortcuts.items.goOverdue.description", { defaultValue: fallback });
    case "g a": return t("shortcuts.items.goAllItems.description", { defaultValue: fallback });
    case "g ?": return t("shortcuts.items.openUserGuide.description", { defaultValue: fallback });
    case "Cmd/Ctrl+K or /": return t("shortcuts.items.quickSearch.description", { defaultValue: fallback });
    case "n": return t("shortcuts.items.newProduct.description", { defaultValue: fallback });
    case "Esc": return t("shortcuts.items.backClose.description", { defaultValue: fallback });
    case "?": return t("shortcuts.items.cheatSheet.description", { defaultValue: fallback });
    default: return fallback;
  }
}

function formatDemoCountdown(resetAtIso: string | undefined, nowMs: number, locale?: string): string {
  if (!resetAtIso) {
    return i18n.t("nav.demoResetHourly");
  }
  const targetMs = Date.parse(resetAtIso);
  if (Number.isNaN(targetMs)) {
    return i18n.t("nav.demoResetHourly");
  }
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) {
    return i18n.t("nav.demoResetting");
  }
  const totalSec = Math.ceil(diffMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const timeLabel = new Date(targetMs).toLocaleTimeString(locale || undefined, { hour: "2-digit", minute: "2-digit" });
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return i18n.t("nav.demoResetInHours", { hours: hrs, minutes: remMins, time: timeLabel });
  }
  if (mins >= 1) {
    return i18n.t("nav.demoResetInMinutes", { minutes: mins, time: timeLabel });
  }
  return i18n.t("nav.demoResetInSeconds", { seconds: secs, time: timeLabel });
}

export const Layout: React.FC<LayoutProps> = ({ user, onLogout, title, demoMode = false, demoResetAt, authMode = "local", updateAvailable = null, headerActions, splitPane = false, children }) => {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const loc = useLocation();
  const { openHelpForScreen } = useHelp();
  const [searchParams] = useSearchParams();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [treeTab, setTreeTab] = useState<"locations" | "categories">("locations");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerRequestedMode, setScannerRequestedMode] = useState<ScanMode | undefined>(undefined);
  const [scannerPurchaseDest, setScannerPurchaseDest] = useState<PurchaseDestination | undefined>(undefined);
  const [scannerDefaultStoreId, setScannerDefaultStoreId] = useState<number | null>(null);
  const [scannerDefaultLocationId, setScannerDefaultLocationId] = useState<number | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileDock, setMobileDock] = useState<React.ReactNode | null>(null);

  const openScanner = useCallback(
    (
      mode?: ScanMode,
      options?: { purchaseDestination?: PurchaseDestination; defaultStoreId?: number | null; defaultLocationId?: number | null }
    ) => {
      setScannerRequestedMode(mode);
      setScannerPurchaseDest(options?.purchaseDestination);
      setScannerDefaultStoreId(options?.defaultStoreId ?? null);
      setScannerDefaultLocationId(options?.defaultLocationId ?? null);
      setScannerOpen(true);
    },
    []
  );

  const scannerControlValue = useMemo(
    () => ({ openScanner }),
    [openScanner]
  );
  const mobileDockValue = useMemo(() => ({ setMobileDock }), []);
  const { resolvedLanguage } = useLanguage();
  const [helpOpen, setHelpOpen] = useState(false);
  const [dismissedUpdateVersion, setDismissedUpdateVersion] = useState<string | null>(() => readDismissedUpdateVersion());
  const [nowMs, setNowMs] = useState(() => Date.now());
  const showSidebarUpdate =
    user.role === "admin" &&
    !demoMode &&
    Boolean(updateAvailable?.latest_version) &&
    dismissedUpdateVersion !== updateAvailable?.latest_version;
  const handleDismissUpdate = (version: string) => {
    writeDismissedUpdateVersion(version);
    setDismissedUpdateVersion(version);
  };
  const refreshedBoundaryRef = useRef<string | null>(null);

  useEffect(() => {
    if (!demoMode || !demoResetAt) return;
    const targetMs = Date.parse(demoResetAt);
    if (Number.isNaN(targetMs)) return;

    const tick = () => {
      const current = Date.now();
      setNowMs(current);
      if (current >= targetMs && refreshedBoundaryRef.current !== demoResetAt) {
        refreshedBoundaryRef.current = demoResetAt;
        void qc.invalidateQueries();
      }
    };

    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [demoMode, demoResetAt, qc]);

  const pendingPrefix = useRef<string | null>(null);
  const prefixTimer = useRef<number | null>(null);

  const { data: catData } = useQuery({
    queryKey: ["categories"],
    queryFn: () => apiFetch<{ categories: Category[] }>("/api/categories"),
  });
  const { data: locData } = useQuery({
    queryKey: ["locations"],
    queryFn: () => apiFetch<{ locations: Location[] }>("/api/locations"),
  });
  const { data: countsData } = useQuery({
    queryKey: ["products", "counts"],
    queryFn: () => apiFetch<{ status_counts: Record<string, number> }>("/api/products?status=in_stock"),
  });
  const { data: shoppingNavData } = useQuery({
    queryKey: ["shopping"],
    queryFn: () => apiFetch<{ shopping: ShoppingState }>("/api/shopping"),
  });

  const categories = catData?.categories || [];
  const locations = locData?.locations || [];
  const counts = countsData?.status_counts || {};
  const shoppingCounts = shoppingNavData?.shopping?.counts;
  const activeShoppingCount =
    (shoppingCounts?.to_buy || 0) + (shoppingCounts?.in_cart || 0);
  const activeStatus = searchParams.get("status") || "in_stock";
  const activeCatId = searchParams.get("category_id");
  const activeLocId = searchParams.get("location_id");

  useEffect(() => {
    if (loc.pathname === "/") {
      setLastInventoryUrl(`${loc.pathname}${loc.search}`);
    }
  }, [loc.pathname, loc.search]);

  // Gmail-style and command-palette keyboard shortcuts (Cmd/Ctrl+K, /, g+i, g+s, g+d, g+o, g+a, n, Esc, ?)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        pendingPrefix.current = null;
        if (prefixTimer.current) clearTimeout(prefixTimer.current);
        setHelpOpen(false);
        setSearchOpen((v) => !v);
        return;
      }

      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (isTyping) return;
      if (e.key !== "Escape" && (e.metaKey || e.ctrlKey || e.altKey)) return;

      if (e.key === "Escape") {
        if (helpOpen) { setHelpOpen(false); return; }
        if (searchOpen) { setSearchOpen(false); return; }
        if (scannerOpen) { setScannerOpen(false); return; }
        if (loc.pathname !== "/") { navigate("/"); }
        return;
      }
      if (e.key === "/" && !scannerOpen) {
        e.preventDefault();
        pendingPrefix.current = null;
        if (prefixTimer.current) clearTimeout(prefixTimer.current);
        setHelpOpen(false);
        setSearchOpen(true);
        return;
      }
      if (pendingPrefix.current === "g") {
        pendingPrefix.current = null;
        if (prefixTimer.current) clearTimeout(prefixTimer.current);
        const match = KEYBOARD_SHORTCUTS.find((s) => s.prefix === "g" && s.key === e.key && s.route);
        if (match?.route) {
          e.preventDefault();
          navigate(match.route);
        }
        return;
      }
      if (e.key === "?") {
        e.preventDefault();
        setHelpOpen((v) => !v);
        return;
      }
      if (e.key === "g" && !pendingPrefix.current) {
        pendingPrefix.current = "g";
        prefixTimer.current = window.setTimeout(() => {
          pendingPrefix.current = null;
        }, 1000);
        return;
      }
      const direct = KEYBOARD_SHORTCUTS.find((s) => !s.prefix && s.key === e.key && s.route);
      if (direct?.route) {
        e.preventDefault();
        navigate(direct.route);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [helpOpen, searchOpen, scannerOpen, loc.pathname, navigate]);

  const buildFilterUrl = (overrides: { status?: string; category_id?: string | null; location_id?: string | null }) => {
    const next = new URLSearchParams();
    next.set("status", overrides.status ?? activeStatus);
    const cid = overrides.category_id === undefined ? activeCatId : overrides.category_id;
    const lid = overrides.location_id === undefined ? activeLocId : overrides.location_id;
    if (cid) next.set("category_id", cid);
    if (lid) next.set("location_id", lid);
    return `/?${next.toString()}`;
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200 dark:bg-slate-900 dark:border-slate-800">
      <div className={demoMode ? "flex h-16 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800" : "flex h-[calc(4rem+env(safe-area-inset-top))] items-center justify-between border-b border-slate-200 px-4 pt-[env(safe-area-inset-top)] dark:border-slate-800"}>
        <Link to="/" className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900 dark:text-white">
          <BrandLogo className="h-8 w-8 shrink-0" />
          <span>itemized</span>
        </Link>
        <button type="button" onClick={() => setMobileMenuOpen(false)} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white nav:hidden">
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto p-3">
        <div className="space-y-1">
          {[
            { id: "in_stock", label: t("nav.inStock"), icon: LayoutGrid },
            { id: "due_soon", label: t("nav.dueSoon"), icon: Clock, badge: counts.due_soon },
            { id: "overdue", label: t("nav.overdue"), icon: AlertTriangle, badge: counts.overdue },
            { id: "all", label: t("nav.allItems"), icon: Box },
          ].map((item) => {
            const Icon = item.icon;
            const active = loc.pathname === "/" && activeStatus === item.id;
            return (
              <Link
                key={item.id}
                to={buildFilterUrl({ status: item.id })}
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition ${
                  active
                    ? "bg-indigo-50 text-indigo-800 dark:bg-indigo-600/20 dark:text-indigo-300"
                    : "text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  {item.label}
                </span>
                {item.badge ? (
                  <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-semibold text-indigo-800 dark:bg-indigo-600/30 dark:text-indigo-200">
                    {item.badge}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>

        <div className="space-y-1 border-t border-slate-200 pt-3 dark:border-slate-800">
          <button
            type="button"
            onClick={() => openScanner()}
            className="hidden w-full items-center gap-2.5 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500 nav:flex"
          >
            <ScanBarcode className="h-4 w-4" /> {t("nav.scan")}
          </button>
          <Link
            to="/shopping"
            onClick={() => setMobileMenuOpen(false)}
            className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition ${
              loc.pathname === "/shopping" || loc.pathname.startsWith("/shopping/")
                ? "bg-indigo-50 text-indigo-800 dark:bg-indigo-600/20 dark:text-indigo-300"
                : "text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Store className="h-4 w-4" />
              {t("nav.shopping")}
            </span>
            {activeShoppingCount > 0 ? (
              <span
                data-testid="active-shopping-badge"
                className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-500/25 dark:text-emerald-200"
              >
                {activeShoppingCount}
              </span>
            ) : null}
          </Link>
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="hidden w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white nav:flex"
          >
            <Search className="h-4 w-4" /> {t("nav.quickSearch")}
          </button>
        </div>

        {/* Tabbed Locations / Categories Tree */}
        <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
          <div className="mb-2 grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-xs font-medium dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setTreeTab("locations")}
              className={`rounded-md py-1.5 ${treeTab === "locations" ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white dark:shadow-none" : "text-slate-600 dark:text-slate-400"}`}
            >
              {t("nav.locations")}
            </button>
            <button
              type="button"
              onClick={() => setTreeTab("categories")}
              className={`rounded-md py-1.5 ${treeTab === "categories" ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white dark:shadow-none" : "text-slate-600 dark:text-slate-400"}`}
            >
              {t("nav.categories")}
            </button>
          </div>

          {treeTab === "locations" ? (
            <div className="space-y-0.5">
              <div className="flex items-center justify-between px-2 py-1 text-xs text-slate-600 dark:text-slate-400">
                <span>{t("nav.filterByLocation")}</span>
                <Link to="/locations" onClick={() => setMobileMenuOpen(false)} className="text-indigo-700 hover:underline dark:text-indigo-300">{t("nav.manage")}</Link>
              </div>
              {flattenHierarchyTree(buildHierarchyTree(locations)).map(({ item: l, depth }) => {
                const isSelected = activeLocId === String(l.id);
                return (
                  <Link
                    key={l.id}
                    to={buildFilterUrl({ location_id: isSelected ? null : String(l.id), category_id: null })}
                    onClick={() => setMobileMenuOpen(false)}
                    style={{ paddingLeft: `${depth * 14 + 10}px` }}
                    title={isSelected ? t("nav.clearFilterHint") : l.hierarchy_name}
                    className={`flex items-center justify-between rounded-lg py-1.5 pr-2.5 text-xs transition ${
                      isSelected ? "bg-indigo-50 font-medium text-indigo-800 dark:bg-indigo-600/20 dark:text-indigo-200" : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                    }`}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <MapPin className={`h-3.5 w-3.5 shrink-0 ${isSelected ? "text-indigo-600 dark:text-indigo-400" : "text-slate-400 dark:text-slate-500"}`} />
                      <span className="truncate">{l.name}</span>
                    </span>
                    {l.is_freezer && (
                      <Snowflake className={`h-3.5 w-3.5 shrink-0 ${isSelected ? "text-indigo-600 dark:text-indigo-400" : "text-slate-400 dark:text-slate-500"}`} />
                    )}
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="space-y-0.5">
              <div className="flex items-center justify-between px-2 py-1 text-xs text-slate-600 dark:text-slate-400">
                <span>{t("nav.filterByCategory")}</span>
                <Link to="/categories" onClick={() => setMobileMenuOpen(false)} className="text-indigo-700 hover:underline dark:text-indigo-300">{t("nav.manage")}</Link>
              </div>
              {flattenHierarchyTree(buildHierarchyTree(categories)).map(({ item: c, depth }) => {
                const isSelected = activeCatId === String(c.id);
                return (
                  <Link
                    key={c.id}
                    to={buildFilterUrl({ category_id: isSelected ? null : String(c.id), location_id: null })}
                    onClick={() => setMobileMenuOpen(false)}
                    style={{ paddingLeft: `${depth * 14 + 10}px` }}
                    title={isSelected ? t("nav.clearFilterHint") : c.hierarchy_name}
                    className={`flex items-center gap-1.5 rounded-lg py-1.5 pr-2.5 text-xs transition ${
                      isSelected ? "bg-indigo-50 font-medium text-indigo-800 dark:bg-indigo-600/20 dark:text-indigo-200" : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                    }`}
                  >
                    <FolderTree className={`h-3.5 w-3.5 shrink-0 ${isSelected ? "text-indigo-600 dark:text-indigo-400" : "text-slate-400 dark:text-slate-500"}`} />
                    <span className="truncate">{c.name}</span>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      </nav>

      <div className="space-y-1 border-t border-slate-200 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] dark:border-slate-800 nav:pb-3">
        {showSidebarUpdate && updateAvailable && (
          <div
            data-testid="sidebar-update-indicator"
            className="mb-1 flex items-center justify-between gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1.5 text-xs font-medium text-indigo-900 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-200"
          >
            <Link
              to="/settings?tab=general"
              onClick={() => setMobileMenuOpen(false)}
              className="flex min-w-0 flex-1 items-center gap-1.5 hover:underline"
            >
              <ArrowUpCircle className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-300" />
              <span className="truncate">{t("nav.updateAvailable", { version: updateAvailable.latest_version })}</span>
            </Link>
            <button
              type="button"
              onClick={() => handleDismissUpdate(updateAvailable.latest_version)}
              aria-label={t("nav.dismissUpdate")}
              className="shrink-0 rounded p-0.5 text-indigo-600 hover:bg-indigo-100 hover:text-indigo-900 dark:text-indigo-300 dark:hover:bg-indigo-500/25 dark:hover:text-white"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}
        <Link
          to="/help"
          onClick={() => setMobileMenuOpen(false)}
          className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-medium transition ${
            loc.pathname.startsWith("/help")
              ? "bg-indigo-50 text-indigo-800 dark:bg-indigo-600/20 dark:text-indigo-300"
              : "text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
          }`}
        >
          <BookOpen className="h-4 w-4 shrink-0" />
          <span>{t("nav.userGuide")}</span>
        </Link>
        <div className="flex items-center justify-between gap-1 text-xs">
          <Link
            to="/settings"
            onClick={() => setMobileMenuOpen(false)}
            className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-medium transition ${
              loc.pathname.startsWith("/settings")
                ? "bg-indigo-50 text-indigo-800 dark:bg-indigo-600/20 dark:text-indigo-300"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            }`}
          >
            <Settings className="h-4 w-4 shrink-0" />
            <span className="truncate">{user.display_name || user.username || user.email}</span>
          </Link>
          {!demoMode && authMode !== "home_assistant" && (
            <button
              type="button"
              onClick={onLogout}
              aria-label={t("nav.logout")}
              className="shrink-0 rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[80] focus:rounded-lg focus:bg-indigo-600 focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        {t("nav.skipToContent")}
      </a>
      {demoMode && (
        <div
          role="status"
          data-testid="demo-banner"
          className="flex shrink-0 items-center justify-center gap-2 border-b border-amber-200 bg-amber-50 px-4 pb-1.5 pt-[calc(0.375rem+env(safe-area-inset-top))] text-xs font-medium text-amber-900 nav:pt-1.5 dark:border-amber-500/30 dark:bg-amber-950 dark:text-amber-200"
        >
          <RefreshCw className="h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-300" />
          <span>
            <strong className="font-semibold text-amber-950 dark:text-amber-100">{t("nav.demoMode")}</strong> — {formatDemoCountdown(demoResetAt, nowMs, resolvedLanguage)}
          </span>
        </div>
      )}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
      {/* Desktop persistent sidebar */}
      <aside className="hidden w-64 shrink-0 nav:block">{sidebarContent}</aside>

      {/* Mobile slide-out drawer */}
      {mobileMenuOpen && (
        <div className={`${demoMode ? "absolute" : "fixed"} inset-0 z-50 flex nav:hidden`}>
          <div className="w-72 max-w-[85vw]">{sidebarContent}</div>
          <div className="flex-1 bg-slate-950/50 dark:bg-black/60" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main column */}
      {(() => {
        const showWorkspaceHeaderTabs = loc.pathname === "/" || loc.pathname === "/shopping";
        const isUserGuideRoute = loc.pathname === "/help" || loc.pathname.startsWith("/help/");
        const hideMobileBottomDock =
          loc.pathname === "/settings" ||
          loc.pathname === "/shopping/stores" ||
          isUserGuideRoute;
        const saveInventoryScrollIfOnList = () => {
          if (loc.pathname === "/") {
            saveMainScrollPosition(`${loc.pathname}${loc.search}`);
          }
        };

        return (
          <>
            <div className={`flex min-w-0 flex-1 flex-col overflow-hidden ${demoMode ? "" : "pt-[calc(4rem+env(safe-area-inset-top))] nav:pt-0"}`}>
              <header className={`flex shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900 ${demoMode ? "static h-16" : "fixed inset-x-0 top-0 z-30 h-[calc(4rem+env(safe-area-inset-top))] pt-[env(safe-area-inset-top)] nav:static"}`}>
                <div className="flex h-full min-w-0 items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(true)}
                    aria-label={t("nav.openNavigation")}
                    className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 nav:hidden"
                  >
                    <Menu className="h-5 w-5" />
                  </button>
                  {showWorkspaceHeaderTabs ? (
                    <>
                      <h1 className="hidden truncate text-lg font-semibold text-slate-900 dark:text-white nav:block">
                        {title}
                      </h1>
                      <nav
                        aria-label={t("nav.workspaceNavigation")}
                        className="flex h-full items-stretch gap-5 nav:hidden"
                      >
                        <Link
                          to={loc.pathname === "/" ? `${loc.pathname}${loc.search}` : getLastInventoryUrl()}
                          aria-current={loc.pathname === "/" ? "page" : undefined}
                          className={`-mb-px inline-flex items-center border-b-2 text-base font-semibold transition ${
                            loc.pathname === "/"
                              ? "border-indigo-600 text-slate-900 dark:border-indigo-400 dark:text-white"
                              : "border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                          }`}
                        >
                          {t("nav.inventory")}
                        </Link>
                        <Link
                          to="/shopping"
                          onClick={saveInventoryScrollIfOnList}
                          aria-current={loc.pathname === "/shopping" ? "page" : undefined}
                          className={`-mb-px inline-flex items-center gap-1.5 border-b-2 text-base font-semibold transition ${
                            loc.pathname === "/shopping"
                              ? "border-emerald-600 text-slate-900 dark:border-emerald-400 dark:text-white"
                              : "border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                          }`}
                        >
                          <span>{t("nav.shopping")}</span>
                          {activeShoppingCount > 0 ? (
                            <span
                              data-testid="mobile-header-shopping-badge"
                              className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-xs font-semibold leading-none text-emerald-800 dark:bg-emerald-500/25 dark:text-emerald-200"
                            >
                              {activeShoppingCount}
                            </span>
                          ) : null}
                        </Link>
                      </nav>
                    </>
                  ) : (
                    <h1 className="truncate text-lg font-semibold text-slate-900 dark:text-white">{title}</h1>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {headerActions}
                  <button
                    type="button"
                    onClick={() => setSearchOpen(true)}
                    aria-label={t("nav.quickSearch")}
                    title={t("nav.quickSearch")}
                    className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white nav:hidden"
                  >
                    <Search className="h-4 w-4 text-slate-600 dark:text-slate-300" />
                  </button>
                  {!isUserGuideRoute && (
                    <button
                      type="button"
                      onClick={() => openHelpForScreen(screenIdForPathname(loc.pathname))}
                      aria-label={t("nav.helpForScreen")}
                      title={t("nav.help")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white"
                    >
                      <HelpCircle className="h-4 w-4 text-indigo-600 dark:text-indigo-300" />
                      <span className="hidden sm:inline">{t("nav.help")}</span>
                    </button>
                  )}
                </div>
              </header>

              <main
                id="main-content"
                tabIndex={-1}
                className={`flex-1 overflow-x-hidden overflow-y-auto p-4 ${
                  hideMobileBottomDock
                    ? "pb-[calc(1rem+env(safe-area-inset-bottom))]"
                    : "pb-[calc(5rem+env(safe-area-inset-bottom))]"
                } nav:pb-6 ${
                  splitPane ? "lg:overflow-hidden lg:p-0 lg:pb-0" : "[scrollbar-gutter:stable]"
                }`}
              >
                <ScannerControlContext.Provider value={scannerControlValue}>
                  <MobileDockContext.Provider value={mobileDockValue}>
                    {children}
                  </MobileDockContext.Provider>
                </ScannerControlContext.Provider>
              </main>
            </div>

            {/* Mobile Bottom Dock (pure actions; omitted on Settings & Help) */}
            {!hideMobileBottomDock && (
              <nav
                aria-label={t("nav.mobileNavigation")}
                className="fixed inset-x-0 bottom-0 z-40 grid h-[calc(4rem+env(safe-area-inset-bottom))] grid-cols-1 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/95 nav:hidden"
              >
                {mobileDock ? (
                  mobileDock
                ) : (
                  <button
                    type="button"
                    onClick={() => setScannerOpen(true)}
                    className="flex flex-col items-center justify-center gap-0.5 bg-indigo-600 px-1 text-xs font-semibold text-white transition active:bg-indigo-700"
                  >
                    <ScanBarcode className="h-5 w-5" />
                    <span>{t("nav.scan")}</span>
                  </button>
                )}
              </nav>
            )}
          </>
        );
      })()}
      </div>

      {/* Unified Scanner Drawer */}
      <ScannerDrawer
        open={scannerOpen}
        requestedMode={scannerRequestedMode}
        defaultPurchaseDestination={
          scannerPurchaseDest ??
          (loc.pathname === "/shopping" || loc.pathname.startsWith("/shopping/")
            ? "cart"
            : "immediate")
        }
        defaultStoreId={scannerDefaultStoreId}
        defaultLocationId={scannerDefaultLocationId}
        onClose={() => {
          setScannerOpen(false);
          setScannerRequestedMode(undefined);
          setScannerPurchaseDest(undefined);
          setScannerDefaultStoreId(null);
          setScannerDefaultLocationId(null);
        }}
        categories={categories}
        locations={locations}
      />

      {/* Quick Search Modal */}
      <QuickSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onSelectProduct={(p) => {
          setSearchOpen(false);
          navigate(`/products/${p.id}`);
        }}
        onNavigate={(path) => {
          setSearchOpen(false);
          navigate(path);
        }}
      />

      {/* Keyboard Shortcuts Help Modal */}
      {helpOpen && (
        <ModalBackdrop
          onClose={() => setHelpOpen(false)}
          ariaLabel={t("shortcuts.title")}
          className="flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold text-slate-900 dark:text-white">{t("shortcuts.title")}</h2>
              <button type="button" onClick={() => setHelpOpen(false)} className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"><X className="h-4 w-4" /></button>
            </div>
            <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
              {KEYBOARD_SHORTCUTS.map((s) => (
                <li key={s.keys} title={shortcutDescription(s.keys, s.description, t)} className="flex justify-between gap-3">
                  <span>{shortcutLabel(s.keys, s.label, t)}</span>
                  <kbd className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-800 dark:bg-slate-800 dark:text-slate-200">{s.keys}</kbd>
                </li>
              ))}
            </ul>
            <div className="mt-4 border-t border-slate-200 pt-3 text-right dark:border-slate-800">
              <Link
                to="/help"
                onClick={() => setHelpOpen(false)}
                className="text-xs font-medium text-indigo-700 hover:text-indigo-800 hover:underline dark:text-indigo-400 dark:hover:text-indigo-300"
              >
                {t("shortcuts.openUserGuideLink")}
              </Link>
            </div>
          </div>
        </ModalBackdrop>
      )}
    </div>
  );
};
