import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Edit3,
  EyeOff,
  MapPin,
  PackageCheck,
  Plus,
  Printer,
  RotateCcw,
  ScanBarcode,
  ShoppingBag,
  ShoppingCart,
  Snowflake,
  Trash2,
  XCircle,
} from "lucide-react";
import {
  apiFetch,
  Category,
  invalidateInventoryQueries,
  Location,
  openPDFForPrint,
  PrintLabelResponse,
  ScanResolution,
  ShoppingCartItem,
  ShoppingCommitResponse,
  ShoppingSessionDetail,
  ShoppingTransferResponse,
  StoreLayout,
  usePrintersEnabled,
} from "../api";
import { BarcodeScanModal } from "../components/BarcodeScanModal";
import { isMobileDevice } from "../components/BarcodeScanner";
import { HierarchySelect } from "../components/HierarchySelect";
import { useMobileDock } from "../components/Layout";
import {
  ShoppingPurchaseModal,
  ShoppingPurchaseTarget,
  targetFromListItem,
} from "../components/shopping/ShoppingPurchaseModal";
import { StoreLayoutEditorModal } from "../components/shopping/StoreLayoutEditorModal";
import { useShoppingSessionStream } from "../hooks/useShoppingSessionStream";

export const ShoppingPage: React.FC = () => {
  const { id } = useParams<{ id?: string }>();
  const sessionId = id ? Number(id) : null;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const printersEnabled = usePrintersEnabled();
  const { setMobileDock } = useMobileDock();

  const { data: catData } = useQuery({
    queryKey: ["categories"],
    queryFn: () => apiFetch<{ categories: Category[] }>("/api/categories"),
  });
  const { data: locData } = useQuery({
    queryKey: ["locations"],
    queryFn: () => apiFetch<{ locations: Location[] }>("/api/locations"),
  });
  const categories = catData?.categories || [];
  const locations = locData?.locations || [];

  // --- Layout Selector State ---
  const [editorLayout, setEditorLayout] = useState<StoreLayout | null | undefined>(undefined);
  const [startingLayoutId, setStartingLayoutId] = useState<number | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);

  const { data: layoutsData, isLoading: layoutsLoading } = useQuery({
    queryKey: ["store-layouts"],
    queryFn: () => apiFetch<{ store_layouts: StoreLayout[] }>("/api/store-layouts"),
    enabled: sessionId == null,
  });

  // --- Active Session State ---
  const [activeTab, setActiveTab] = useState<"list" | "cart">("list");
  const [dismissedOpen, setDismissedOpen] = useState(false);
  const [purchaseTarget, setPurchaseTarget] = useState<ShoppingPurchaseTarget | null>(null);
  const [barcodeModalMode, setBarcodeModalMode] = useState<"purchase" | "transfer_location" | null>(null);
  const [committing, setCommitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [printWarnings, setPrintWarnings] = useState<string[]>([]);
  const [selectedTransferIds, setSelectedTransferIds] = useState<number[]>([]);
  const [targetLocationId, setTargetLocationId] = useState<number | null>(null);
  const [transferring, setTransferring] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [reprinting, setReprinting] = useState(false);

  const [sseConnected, setSseConnected] = useState(false);

  const { data: sessionData, isLoading: sessionLoading } = useQuery({
    queryKey: ["shopping-session", sessionId],
    queryFn: () => apiFetch<{ session: ShoppingSessionDetail }>(`/api/shopping/sessions/${sessionId}`),
    enabled: sessionId != null && !Number.isNaN(sessionId),
    refetchInterval: sessionId != null && !sseConnected ? 15_000 : false,
  });

  const session = sessionData?.session ?? null;
  const isSessionActive = session != null && (session.phase === "shopping" || session.phase === "transferring");

  const handleStreamEvent = useCallback(() => {
    if (sessionId != null) {
      void qc.invalidateQueries({ queryKey: ["shopping-session", sessionId] });
      void qc.invalidateQueries({ queryKey: ["shopping-active-sessions"] });
      void qc.invalidateQueries({ queryKey: ["store-layouts"] });
    }
  }, [qc, sessionId]);

  const { connected } = useShoppingSessionStream(sessionId, isSessionActive, handleStreamEvent);
  useEffect(() => {
    setSseConnected(connected);
  }, [connected]);

  // Clear stale transfer checkboxes if items were transferred by another device.
  useEffect(() => {
    if (!session || session.phase !== "transferring") {
      setSelectedTransferIds([]);
      return;
    }
    const valid = new Set(session.transfer_items.map((t) => t.item_id));
    setSelectedTransferIds((prev) => prev.filter((x) => valid.has(x)));
  }, [session]);

  const syncSession = (next: ShoppingSessionDetail) => {
    qc.setQueryData(["shopping-session", next.id], { session: next });
    void qc.invalidateQueries({ queryKey: ["shopping-active-sessions"] });
    void qc.invalidateQueries({ queryKey: ["store-layouts"] });
  };

  const handleStartOrJoin = async (layoutId: number) => {
    setStartingLayoutId(layoutId);
    setPageError(null);
    try {
      const res = await apiFetch<{ session: ShoppingSessionDetail; joined: boolean }>("/api/shopping/sessions", {
        method: "POST",
        body: JSON.stringify({ store_layout_id: layoutId }),
      });
      qc.setQueryData(["shopping-session", res.session.id], { session: res.session });
      void qc.invalidateQueries({ queryKey: ["shopping-active-sessions"] });
      void qc.invalidateQueries({ queryKey: ["store-layouts"] });
      navigate(`/shopping/${res.session.id}`);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Unable to start shopping session.");
    } finally {
      setStartingLayoutId(null);
    }
  };

  const handleDismiss = async (productId: number) => {
    if (!session) return;
    setPageError(null);
    try {
      const res = await apiFetch<{ session: ShoppingSessionDetail }>(
        `/api/shopping/sessions/${session.id}/dismiss`,
        { method: "POST", body: JSON.stringify({ product_id: productId }) }
      );
      syncSession(res.session);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Unable to dismiss item.");
    }
  };

  const handleUndismiss = async (productId: number) => {
    if (!session) return;
    setPageError(null);
    try {
      const res = await apiFetch<{ session: ShoppingSessionDetail }>(
        `/api/shopping/sessions/${session.id}/dismiss/${productId}`,
        { method: "DELETE" }
      );
      syncSession(res.session);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Unable to restore item.");
    }
  };

  const handleRemoveCartItem = async (cartItem: ShoppingCartItem) => {
    if (!session) return;
    setPageError(null);
    try {
      const res = await apiFetch<{ session: ShoppingSessionDetail }>(
        `/api/shopping/sessions/${session.id}/cart/${cartItem.id}`,
        { method: "DELETE" }
      );
      syncSession(res.session);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Unable to remove item from cart.");
    }
  };

  const handleCancelTrip = async () => {
    if (!session) return;
    setCancelling(true);
    setPageError(null);
    try {
      await apiFetch(`/api/shopping/sessions/${session.id}/cancel`, { method: "POST" });
      void qc.invalidateQueries({ queryKey: ["shopping-active-sessions"] });
      void qc.invalidateQueries({ queryKey: ["store-layouts"] });
      navigate("/shopping");
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Unable to cancel trip.");
    } finally {
      setCancelling(false);
    }
  };

  const handleCommit = async () => {
    if (!session) return;
    setCommitting(true);
    setPageError(null);
    setPrintWarnings([]);
    try {
      const res = await apiFetch<ShoppingCommitResponse>(`/api/shopping/sessions/${session.id}/commit`, {
        method: "POST",
      });
      syncSession(res.session);
      invalidateInventoryQueries(qc);
      if (res.print_warnings && res.print_warnings.length > 0) {
        setPrintWarnings(res.print_warnings);
      }
      if (res.pdf_urls && res.pdf_urls.length > 0) {
        for (const pdfUrl of res.pdf_urls) {
          void openPDFForPrint(pdfUrl).catch(() => {});
        }
      }
      if (res.session.phase === "completed") {
        navigate("/?status=in_stock");
      }
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Unable to finish shopping.");
    } finally {
      setCommitting(false);
    }
  };

  const handleTransferToLocation = async (locationId: number, itemIds?: number[]) => {
    if (!session) return;
    const ids = itemIds ?? selectedTransferIds;
    if (ids.length === 0) {
      setPageError("Select at least one item to transfer.");
      return;
    }
    setTransferring(true);
    setPageError(null);
    try {
      const res = await apiFetch<ShoppingTransferResponse>(`/api/shopping/sessions/${session.id}/transfer`, {
        method: "POST",
        body: JSON.stringify({ item_ids: ids, location_id: locationId }),
      });
      syncSession(res.session);
      invalidateInventoryQueries(qc);
      setSelectedTransferIds((prev) => prev.filter((x) => !ids.includes(x)));
      if (res.print_warnings && res.print_warnings.length > 0) {
        setPrintWarnings(res.print_warnings);
      }
      if (res.pdf_urls && res.pdf_urls.length > 0) {
        for (const pdfUrl of res.pdf_urls) {
          void openPDFForPrint(pdfUrl).catch(() => {});
        }
      }
      if (res.completed) {
        navigate("/?status=in_stock");
      }
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Unable to transfer items.");
    } finally {
      setTransferring(false);
    }
  };

  const handleCompleteEarly = async () => {
    if (!session) return;
    setCompleting(true);
    setPageError(null);
    try {
      await apiFetch(`/api/shopping/sessions/${session.id}/complete`, { method: "POST" });
      void qc.invalidateQueries({ queryKey: ["shopping-active-sessions"] });
      void qc.invalidateQueries({ queryKey: ["store-layouts"] });
      invalidateInventoryQueries(qc);
      navigate("/?status=in_stock");
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Unable to finish shopping mode.");
    } finally {
      setCompleting(false);
    }
  };

  const handleReprintTransferLabels = async () => {
    if (!session || session.transfer_items.length === 0) return;
    const itemIds =
      selectedTransferIds.length > 0
        ? selectedTransferIds
        : session.transfer_items.map((t) => t.item_id);
    if (itemIds.length === 0) return;
    setReprinting(true);
    setPageError(null);
    setPrintWarnings([]);
    try {
      const res = await apiFetch<PrintLabelResponse>("/api/items/bulk", {
        method: "POST",
        body: JSON.stringify({ action: "print_label", item_ids: itemIds }),
      });
      if (res.print_warnings && res.print_warnings.length > 0) {
        setPrintWarnings(res.print_warnings);
      }
      if (res.pdf_urls && res.pdf_urls.length > 0) {
        for (const pdfUrl of res.pdf_urls) {
          void openPDFForPrint(pdfUrl).catch(() => {});
        }
      }
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Unable to reprint labels.");
    } finally {
      setReprinting(false);
    }
  };

  const handleScanCapture = async (code: string) => {
    const mode = barcodeModalMode;
    setBarcodeModalMode(null);
    setPageError(null);
    try {
      const resolved = await apiFetch<ScanResolution>("/api/scan/resolve", {
        method: "POST",
        body: JSON.stringify({ input: code }),
      });

      if (mode === "transfer_location") {
        if (resolved.kind === "location") {
          await handleTransferToLocation(resolved.location.id);
        } else {
          setPageError("Scanned code is not a recognized location QR code.");
        }
        return;
      }

      // Purchase scan mode
      if (resolved.kind === "barcode") {
        const loc = locations.find((l) => l.id === resolved.product.default_location_id);
        setPurchaseTarget({
          kind: "product",
          productId: resolved.product.id,
          productName: resolved.product.name,
          defaultLocationIsFreezer: Boolean(loc?.is_freezer),
          defaultDueDays: resolved.product.default_due_days,
          calculatedDueDays: resolved.product.calculated_due_days ?? null,
          defaultDueDaysOnFreeze: resolved.product.default_due_days_on_freeze,
          defaultLabelPrintMode: resolved.product.label_print_mode,
          variantId: resolved.variant_id,
          barcode: resolved.barcode.barcode,
          suggestedQuantity: resolved.barcode.default_quantity || 1,
        });
      } else if (resolved.kind === "product" || resolved.kind === "item") {
        const p = resolved.product;
        const loc = locations.find((l) => l.id === p.default_location_id);
        setPurchaseTarget({
          kind: "product",
          productId: p.id,
          productName: p.name,
          defaultLocationIsFreezer: Boolean(loc?.is_freezer),
          defaultDueDays: p.default_due_days,
          calculatedDueDays: p.calculated_due_days ?? null,
          defaultDueDaysOnFreeze: p.default_due_days_on_freeze,
          defaultLabelPrintMode: p.label_print_mode,
        });
      } else if (resolved.kind === "unknown") {
        setPurchaseTarget({
          kind: "unknown_barcode",
          barcode: resolved.barcode || code,
        });
      } else {
        setPageError("Scan a product barcode to add an item to your cart.");
      }
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Unable to resolve scanned barcode.");
    }
  };

  const totalCartUnits = useMemo(
    () => (session?.cart_items || []).reduce((sum, ci) => sum + ci.quantity, 0),
    [session?.cart_items]
  );

  // Take over the mobile bottom nav bar while inside an active Shopping Mode session.
  useEffect(() => {
    if (!session || (session.phase !== "shopping" && session.phase !== "transferring")) {
      setMobileDock(null);
      return;
    }

    if (session.phase === "shopping") {
      setMobileDock(
        <div className="grid h-full w-full grid-cols-2">
          <button
            type="button"
            onClick={() => setPurchaseTarget({ kind: "scan_or_search" })}
            className="flex flex-col items-center justify-center gap-0.5 bg-indigo-600 px-2 text-xs font-semibold text-white active:bg-indigo-700"
          >
            <ScanBarcode className="h-5 w-5" />
            <span>Scan / Add Item</span>
          </button>
          <button
            type="button"
            onClick={() => void handleCommit()}
            disabled={committing}
            className="flex flex-col items-center justify-center gap-0.5 bg-emerald-600 px-2 text-xs font-semibold text-white active:bg-emerald-700 disabled:opacity-50"
          >
            {printersEnabled ? <Printer className="h-5 w-5" /> : <PackageCheck className="h-5 w-5" />}
            <span className="truncate">
              {committing
                ? "Finishing..."
                : printersEnabled
                ? "Finish & Print"
                : "Finish Shopping"}
            </span>
          </button>
        </div>
      );
    } else {
      setMobileDock(
        <div className="grid h-full w-full grid-cols-2">
          <button
            type="button"
            onClick={() => setBarcodeModalMode("transfer_location")}
            disabled={transferring || selectedTransferIds.length === 0}
            className="flex flex-col items-center justify-center gap-0.5 bg-indigo-600 px-2 text-xs font-semibold text-white active:bg-indigo-700 disabled:opacity-40"
          >
            <ScanBarcode className="h-5 w-5" />
            <span>Scan Location</span>
          </button>
          <button
            type="button"
            onClick={() => void handleCompleteEarly()}
            disabled={completing}
            className="flex flex-col items-center justify-center gap-0.5 bg-emerald-600 px-2 text-xs font-semibold text-white active:bg-emerald-700 disabled:opacity-50"
          >
            <CheckCircle2 className="h-5 w-5" />
            <span>{completing ? "Finishing..." : "Done"}</span>
          </button>
        </div>
      );
    }

    return () => setMobileDock(null);
  }, [
    session?.id,
    session?.phase,
    committing,
    completing,
    transferring,
    printersEnabled,
    selectedTransferIds.length,
    setMobileDock,
  ]);

  // --- View 1: Store Layout Selector (/shopping) ---
  if (sessionId == null) {
    const layouts = layoutsData?.store_layouts || [];
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">Shopping Mode</h1>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
              Select a store layout to start a new trip or join an active household trip.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setEditorLayout(null)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" /> New Store Layout
          </button>
        </div>

        {pageError && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200">
            {pageError}
          </div>
        )}

        {layoutsLoading ? (
          <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
            Loading store layouts...
          </div>
        ) : layouts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900/60">
            <ShoppingBag className="mx-auto h-10 w-10 text-slate-400 dark:text-slate-500" />
            <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-white">No store layouts yet</h2>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-600 dark:text-slate-400">
              Create a shared layout for each store you visit to order categories by aisle and hide categories you buy elsewhere.
            </p>
            <button
              type="button"
              onClick={() => setEditorLayout(null)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" /> Create Your First Store Layout
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {layouts.map((layout) => {
              const active = layout.active_session;
              const excludedCount = layout.categories.filter((c) => c.excluded).length;
              return (
                <div
                  key={layout.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-indigo-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-500/50"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="text-base font-semibold text-slate-900 dark:text-white">{layout.name}</h2>
                      <button
                        type="button"
                        onClick={() => setEditorLayout(layout)}
                        aria-label={`Edit ${layout.name}`}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {layout.categories.length} configured categor{layout.categories.length === 1 ? "y" : "ies"}
                      {excludedCount > 0 ? ` · ${excludedCount} excluded` : ""}
                    </p>
                    {active && (
                      <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
                        <span className="h-2 w-2 rounded-full bg-emerald-500" />
                        {active.phase === "transferring"
                          ? `Put-away in progress (${active.untransferred_count} left)`
                          : `Active trip (${active.cart_count} in cart)`}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleStartOrJoin(layout.id)}
                    disabled={startingLayoutId === layout.id}
                    className={`mt-4 flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
                      active
                        ? "bg-emerald-600 text-white hover:bg-emerald-700"
                        : "bg-indigo-600 text-white hover:bg-indigo-700"
                    } disabled:opacity-50`}
                  >
                    <ShoppingCart className="h-4 w-4" />
                    {startingLayoutId === layout.id
                      ? "Opening..."
                      : active
                      ? "Join Active Trip"
                      : "Start Shopping"}
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {editorLayout !== undefined && (
          <StoreLayoutEditorModal
            layout={editorLayout}
            categories={categories}
            onClose={() => setEditorLayout(undefined)}
            onSaved={() => {
              setEditorLayout(undefined);
              void qc.invalidateQueries({ queryKey: ["store-layouts"] });
            }}
            onDeleted={() => {
              setEditorLayout(undefined);
              void qc.invalidateQueries({ queryKey: ["store-layouts"] });
            }}
          />
        )}
      </div>
    );
  }

  // --- View 2: Active or Completed Session (/shopping/:id) ---
  if (sessionLoading || !session) {
    return (
      <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
        {sessionLoading ? "Loading shopping session..." : "Shopping session not found."}
      </div>
    );
  }

  if (session.phase === "completed" || session.phase === "cancelled") {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
        <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600 dark:text-emerald-400" />
        <h1 className="mt-3 text-lg font-semibold text-slate-900 dark:text-white">
          {session.phase === "completed" ? "Shopping trip complete" : "Shopping trip cancelled"}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          {session.store_layout_name}
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <button
            type="button"
            onClick={() => navigate("/shopping")}
            className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Store Layouts
          </button>
          <button
            type="button"
            onClick={() => navigate("/?status=in_stock")}
            className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Back to Inventory
          </button>
        </div>
      </div>
    );
  }

  const allTransferChecked =
    session.transfer_items.length > 0 && selectedTransferIds.length === session.transfer_items.length;

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* Session Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate("/shopping")}
            aria-label="Back to store layouts"
            className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold text-slate-900 dark:text-white">
                {session.store_layout_name}
              </h1>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  session.phase === "transferring"
                    ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200"
                    : "bg-indigo-100 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-200"
                }`}
              >
                {session.phase === "transferring" ? "Transfer Mode" : "Shopping"}
              </span>
            </div>
          </div>
        </div>

        {session.phase === "shopping" ? (
          <div className="hidden flex-wrap items-center gap-2 lg:flex">
            <button
              type="button"
              onClick={() => setPurchaseTarget({ kind: "scan_or_search" })}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              <ScanBarcode className="h-4 w-4" /> Scan / Add Item
            </button>
            <button
              type="button"
              onClick={handleCommit}
              disabled={committing}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {printersEnabled ? <Printer className="h-4 w-4" /> : <PackageCheck className="h-4 w-4" />}
              {committing
                ? "Finishing..."
                : printersEnabled
                ? "Finish Shopping & Print"
                : "Finish Shopping"}
            </button>
          </div>
        ) : (
          <div className="hidden flex-wrap items-center gap-2 lg:flex">
            <button
              type="button"
              onClick={handleCompleteEarly}
              disabled={completing}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {completing ? "Finishing..." : "Done"}
            </button>
          </div>
        )}
      </div>

      {pageError && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200">
          {pageError}
        </div>
      )}

      {printWarnings.length > 0 && (
        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200">
          <div className="font-semibold">Label printer warnings:</div>
          <ul className="mt-1 list-disc pl-5 text-xs">
            {printWarnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* PHASE 1: SHOPPING */}
      {session.phase === "shopping" && (
        <div className="space-y-4">
          {/* Tabs */}
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex rounded-xl bg-slate-100 p-1 text-sm font-medium dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setActiveTab("list")}
                className={`rounded-lg px-3.5 py-1.5 transition ${
                  activeTab === "list"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                Shopping List
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("cart")}
                className={`rounded-lg px-3.5 py-1.5 transition ${
                  activeTab === "cart"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                Cart ({totalCartUnits})
              </button>
            </div>

            <button
              type="button"
              onClick={handleCancelTrip}
              disabled={cancelling}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-rose-700 disabled:opacity-50 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-rose-300"
            >
              <XCircle className="h-3.5 w-3.5" />
              {cancelling ? "Cancelling..." : "Cancel Trip"}
            </button>
          </div>

          {activeTab === "list" ? (
            <div className="space-y-4">
              {session.groups.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400">
                  No remaining shopping list items for this store layout. Scan any item to add it to your cart.
                </div>
              ) : (
                session.groups.map((grp) => (
                  <div
                    key={grp.category_id}
                    className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                      <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                        {grp.category_name}
                      </h2>
                      {grp.unordered && (
                        <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                          Unordered
                        </span>
                      )}
                    </div>
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {grp.items.map((item) => (
                        <div
                          key={item.product_id}
                          className={`flex items-center justify-between gap-3 px-4 py-3 ${
                            item.captured ? "bg-emerald-50/50 dark:bg-emerald-500/5" : ""
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setPurchaseTarget(targetFromListItem(item))}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="flex items-center gap-2">
                              {item.captured && (
                                <CheckCircle2
                                  className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                                  aria-label="Captured"
                                />
                              )}
                              <span
                                className={`truncate text-sm font-medium ${
                                  item.captured
                                    ? "text-slate-500 line-through dark:text-slate-400"
                                    : "text-slate-900 dark:text-white"
                                }`}
                              >
                                {item.name}
                              </span>
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                              <span>
                                {item.in_cart_quantity} / {item.needed_quantity} in cart
                              </span>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1">
                                {item.default_location_is_freezer ? (
                                  <Snowflake className="h-3 w-3" />
                                ) : (
                                  <MapPin className="h-3 w-3" />
                                )}
                                {item.default_location_name}
                              </span>
                            </div>
                          </button>

                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPurchaseTarget(targetFromListItem(item))}
                              className="rounded-lg bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/25"
                            >
                              {item.captured ? "Add more" : "Add"}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDismiss(item.product_id)}
                              aria-label={`Dismiss ${item.name}`}
                              title="Hide for this trip (keeps on shopping list)"
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                            >
                              <EyeOff className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}

              {session.dismissed_items.length > 0 && (
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                  <button
                    type="button"
                    onClick={() => setDismissedOpen((v) => !v)}
                    className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-800/60"
                  >
                    <span>Dismissed for this trip ({session.dismissed_items.length})</span>
                    {dismissedOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                  </button>
                  {dismissedOpen && (
                    <div className="divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                      {session.dismissed_items.map((d) => (
                        <div key={d.product_id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                          <div className="min-w-0">
                            <div className="truncate font-medium text-slate-600 dark:text-slate-300">{d.name}</div>
                            <div className="text-xs text-slate-400">{d.category_name}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleUndismiss(d.product_id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            <RotateCcw className="h-3 w-3" /> Restore
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* Running Cart Tab */
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
              {session.cart_items.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  Your cart is empty. Scan a barcode or tap an item on your shopping list to add it.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {session.cart_items.map((ci) => (
                    <div key={ci.id} className="flex items-center justify-between gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                            {ci.product_name}
                          </span>
                          <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200">
                            ×{ci.quantity}
                          </span>
                          {ci.going_to_freezer && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              <Snowflake className="h-3 w-3" /> Freezer
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          {ci.variant_name && <span>{ci.variant_name}</span>}
                          {ci.effective_due_on_date && <span>Due {ci.effective_due_on_date}</span>}
                          {ci.notes && <span>· {ci.notes}</span>}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setPurchaseTarget({ kind: "edit_cart", cartItem: ci })}
                          aria-label={`Edit ${ci.product_name}`}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveCartItem(ci)}
                          aria-label={`Remove ${ci.product_name}`}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700 dark:text-slate-400 dark:hover:bg-rose-500/15 dark:hover:text-rose-300"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* PHASE 2: TRANSFERRING */}
      {session.phase === "transferring" && (
        <div className="space-y-4">
          {/* Untransferred Items List */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={allTransferChecked}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedTransferIds(session.transfer_items.map((t) => t.item_id));
                    } else {
                      setSelectedTransferIds([]);
                    }
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Items to put away ({session.transfer_items.length})
              </label>
              {printersEnabled && session.transfer_items.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleReprintTransferLabels()}
                  disabled={reprinting}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Printer className="h-3.5 w-3.5" />
                  {reprinting
                    ? "Printing..."
                    : selectedTransferIds.length > 0
                    ? `Reprint Labels (${selectedTransferIds.length})`
                    : "Reprint Labels"}
                </button>
              )}
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {session.transfer_items.map((ti) => {
                const checked = selectedTransferIds.includes(ti.item_id);
                return (
                  <div key={ti.item_id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          setSelectedTransferIds((prev) =>
                            e.target.checked ? [...prev, ti.item_id] : prev.filter((x) => x !== ti.item_id)
                          );
                        }}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium text-slate-900 dark:text-white">
                            {ti.product_name}
                          </span>
                          {ti.going_to_freezer && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              <Snowflake className="h-3 w-3" /> Freezer
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          {ti.variant_name && <span>{ti.variant_name}</span>}
                          {ti.due_on_date && <span>Due {ti.due_on_date}</span>}
                          <span>· Default: {ti.default_location_name}</span>
                        </div>
                      </div>
                    </label>

                    <button
                      type="button"
                      onClick={() => handleTransferToLocation(ti.default_location_id, [ti.item_id])}
                      disabled={transferring}
                      title={`Place in ${ti.default_location_name}`}
                      className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      Confirm Default
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Transfer Action Bar (at bottom below items) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Target Location ({selectedTransferIds.length} selected)
                </label>
                <HierarchySelect
                  items={locations}
                  value={targetLocationId}
                  onChange={setTargetLocationId}
                  placeholder="Select location..."
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (targetLocationId != null) {
                      void handleTransferToLocation(targetLocationId);
                    }
                  }}
                  disabled={transferring || selectedTransferIds.length === 0 || targetLocationId == null}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  <Check className="h-4 w-4" />
                  {transferring ? "Moving..." : "Transfer Selected"}
                </button>
                <button
                  type="button"
                  onClick={() => setBarcodeModalMode("transfer_location")}
                  disabled={transferring || selectedTransferIds.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <ScanBarcode className="h-4 w-4" /> Scan Location
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      {purchaseTarget && (
        <ShoppingPurchaseModal
          sessionId={session.id}
          target={purchaseTarget}
          categories={categories}
          locations={locations}
          onClose={() => setPurchaseTarget(null)}
          onSessionUpdated={(next) => {
            syncSession(next);
            void qc.invalidateQueries({ queryKey: ["products"] });
          }}
        />
      )}

      <BarcodeScanModal
        open={barcodeModalMode != null}
        title={barcodeModalMode === "transfer_location" ? "Scan Location QR Code" : "Scan Item Barcode"}
        subtitle={
          barcodeModalMode === "transfer_location"
            ? "Scan a location QR code to move selected items."
            : undefined
        }
        allowQrCodes
        defaultCameraEnabled={isMobileDevice()}
        onCapture={(code) => void handleScanCapture(code)}
        onClose={() => setBarcodeModalMode(null)}
      />
    </div>
  );
};
