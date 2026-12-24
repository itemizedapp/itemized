import React, { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Trans, useTranslation } from "react-i18next";
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Check,
  CheckCircle2,
  ExternalLink,
  FolderOpen,
  MapPin,
  Package,
  PackageCheck,
  PackageOpen,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShoppingCart,
  Snowflake,
  Undo2,
} from "lucide-react";
import { apiFetch, invalidateInventoryQueries, Item, Location, openPDFForPrint, Product, ScanResolution } from "../api";
import { HierarchySelect } from "../components/HierarchySelect";
import i18n from "../i18n";

interface UndoAction {
  message: string;
  itemId: number;
  patch: Record<string, string | null>;
}

function addDaysISO(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatItemLabel(productName: string, itemName?: string | null): string {
  const trimmed = itemName?.trim();
  return trimmed ? `${productName} — ${trimmed}` : productName;
}

function dueBadge(dueDate: string | null): { label: string; className: string } {
  if (!dueDate) {
    return { label: i18n.t("qr.dueBadge.none"), className: "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400" };
  }
  const today = todayISO();
  if (dueDate < today) {
    return { label: i18n.t("qr.dueBadge.overdue", { date: dueDate }), className: "bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/40" };
  }
  const soonCutoff = addDaysISO(7);
  if (dueDate <= soonCutoff) {
    return { label: i18n.t("qr.dueBadge.due", { date: dueDate }), className: "bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-500/40" };
  }
  return { label: i18n.t("qr.dueBadge.due", { date: dueDate }), className: "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300" };
}

export const QrActionPage: React.FC = () => {
  const { t } = useTranslation();
  const { kind, id } = useParams<{ kind: string; id: string }>();
  const qc = useQueryClient();

  const normalizedKind = (kind || "").toLowerCase();
  const validKind = normalizedKind === "i" || normalizedKind === "p" || normalizedKind === "l";
  const token = (id || "").trim();

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [undo, setUndo] = useState<UndoAction | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [transferItemId, setTransferItemId] = useState<number | null>(null);
  const [transferDestId, setTransferDestId] = useState<number | null>(null);
  const [locationFilter, setLocationFilter] = useState("");
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");

  const {
    data: resolved,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["qr-resolve", normalizedKind, token],
    enabled: validKind && token.length > 0,
    queryFn: () =>
      apiFetch<ScanResolution>("/api/scan/resolve", {
        method: "POST",
        body: JSON.stringify({ input: `/go/${normalizedKind}/${token}` }),
      }),
  });

  const { data: locationsData } = useQuery({
    queryKey: ["locations"],
    queryFn: () => apiFetch<{ locations: Location[] }>("/api/locations"),
  });
  const allLocations = locationsData?.locations || [];

  const invalidateAll = async () => {
    await refetch();
    invalidateInventoryQueries(qc);
  };

  const handleConsume = async (item: Item) => {
    setBusyKey(`consume-${item.id}`);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ item: Item; already_consumed?: boolean }>(`/api/items/${item.id}/consume`, {
        method: "POST",
      });
      const label = formatItemLabel(item.product_name, item.name);
      if (res.already_consumed) {
        setNotice(t("qr.alreadyConsumedNotice", { label }));
      } else {
        setUndo({
          message: t("qr.consumedUndo", { label }),
          itemId: item.id,
          patch: { consumed_on_date: null },
        });
      }
      if (transferItemId === item.id) {
        setTransferItemId(null);
        setTransferDestId(null);
      }
      await invalidateAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("qr.consumeError"));
    } finally {
      setBusyKey(null);
    }
  };

  const handleMarkSpoiled = async (item: Item) => {
    setBusyKey(`spoil-${item.id}`);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ item: Item; already_consumed?: boolean }>(`/api/items/${item.id}/consume`, {
        method: "POST",
        body: JSON.stringify({ reason: "spoiled" }),
      });
      const label = formatItemLabel(item.product_name, item.name);
      if (res.already_consumed) {
        setNotice(t("qr.alreadyConsumedNotice", { label }));
      } else {
        setUndo({
          message: t("qr.markedSpoiledUndo", { label }),
          itemId: item.id,
          patch: { consumed_on_date: null },
        });
      }
      if (transferItemId === item.id) {
        setTransferItemId(null);
        setTransferDestId(null);
      }
      await invalidateAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("qr.markSpoiledError"));
    } finally {
      setBusyKey(null);
    }
  };

  const handleOpen = async (item: Item) => {
    setBusyKey(`open-${item.id}`);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ item: Item; previous: Item; print_warnings?: string[]; pdf_urls?: string[] }>(
        `/api/items/${item.id}/open`,
        { method: "POST" }
      );
      for (const pdfUrl of res.pdf_urls || []) {
        await openPDFForPrint(pdfUrl);
      }
      setUndo({
        message: t("qr.openedUndo", { label: formatItemLabel(item.product_name, item.name) }),
        itemId: item.id,
        patch: {
          opened_on_date: res.previous?.opened_on_date ?? null,
          due_on_date: res.previous?.due_on_date ?? null,
        },
      });
      if (res.print_warnings?.length) {
        setNotice(t("qr.printWarning", { warnings: res.print_warnings.join("; ") }));
      }
      await invalidateAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("qr.openError"));
    } finally {
      setBusyKey(null);
    }
  };

  const handleRestore = async (item: Item) => {
    setBusyKey(`restore-${item.id}`);
    setErrorMsg(null);
    setNotice(null);
    try {
      await apiFetch(`/api/items/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ consumed_on_date: null }),
      });
      setUndo(null);
      setNotice(t("qr.restoredNotice", { label: formatItemLabel(item.product_name, item.name) }));
      await invalidateAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("qr.restoreError"));
    } finally {
      setBusyKey(null);
    }
  };

  const handleUndo = async () => {
    if (!undo) return;
    setBusyKey("undo");
    setErrorMsg(null);
    try {
      await apiFetch(`/api/items/${undo.itemId}`, {
        method: "PATCH",
        body: JSON.stringify(undo.patch),
      });
      setUndo(null);
      setNotice(t("qr.undoneNotice"));
      await invalidateAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("qr.undoError"));
    } finally {
      setBusyKey(null);
    }
  };

  const startTransfer = (item: Item) => {
    setTransferItemId(item.id);
    setTransferDestId(item.location_id);
    setErrorMsg(null);
  };

  const startEditNote = (item: Item) => {
    setEditingNote(true);
    setNoteDraft(item.notes ?? "");
    setErrorMsg(null);
  };

  const handleSaveNote = async (item: Item) => {
    setBusyKey(`note-${item.id}`);
    setErrorMsg(null);
    setNotice(null);
    try {
      const trimmed = noteDraft.trim();
      await apiFetch(`/api/items/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ notes: trimmed || null }),
      });
      setEditingNote(false);
      setNoteDraft("");
      setNotice(trimmed ? t("qr.noteSavedNotice") : t("qr.noteClearedNotice"));
      await invalidateAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("qr.saveNoteError"));
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmTransfer = async (item: Item) => {
    if (!transferDestId) return;
    setBusyKey(`transfer-${item.id}`);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ item: Item; print_warnings?: string[]; pdf_urls?: string[] }>(`/api/items/${item.id}/transfer`, {
        method: "POST",
        body: JSON.stringify({ location_id: transferDestId }),
      });
      for (const pdfUrl of res.pdf_urls || []) {
        await openPDFForPrint(pdfUrl);
      }
      const destName = res.item?.location_name || t("qr.newLocation");
      const warnSuffix = res.print_warnings?.length ? t("qr.printWarningSuffix", { warnings: res.print_warnings.join("; ") }) : "";
      setNotice(t("qr.movedNotice", { label: formatItemLabel(item.product_name, item.name), destination: destName, warnSuffix }));
      setTransferItemId(null);
      setTransferDestId(null);
      await invalidateAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("qr.transferError"));
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleShoppingList = async (product: Product) => {
    setBusyKey(`shop-${product.id}`);
    setErrorMsg(null);
    setNotice(null);
    try {
      await apiFetch(`/api/products/${product.id}/toggle-shopping-list`, { method: "POST" });
      await invalidateAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("qr.shoppingListError"));
    } finally {
      setBusyKey(null);
    }
  };

  const handleQuickAdd = async (product: Product) => {
    setBusyKey(`restock-${product.id}`);
    setErrorMsg(null);
    setNotice(null);
    try {
      const dueDays = product.disable_due_date
        ? null
        : (product.calculated_due_days ?? product.default_due_days);
      const payload: Record<string, unknown> = {
        product_id: product.id,
        location_id: product.default_location_id,
        quantity: 1,
      };
      if (!product.disable_due_date && dueDays != null && dueDays > 0) {
        payload.due_on_date = addDaysISO(dueDays);
      }
      const res = await apiFetch<{ items: Item[]; print_warnings?: string[]; pdf_urls?: string[] }>("/api/items", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      for (const pdfUrl of res.pdf_urls || []) {
        await openPDFForPrint(pdfUrl);
      }
      const warnSuffix = res.print_warnings?.length ? t("qr.printWarningSuffix", { warnings: res.print_warnings.join("; ") }) : "";
      setNotice(t("qr.quickAddNotice", { name: product.name, warnSuffix }));
      await invalidateAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("qr.addItemError"));
    } finally {
      setBusyKey(null);
    }
  };

  const childLocations = useMemo(() => {
    if (!resolved || resolved.kind !== "location") return [];
    return allLocations
      .filter((loc) => loc.parent_id === resolved.location.id)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  }, [allLocations, resolved]);

  const filteredLocationItems = useMemo(() => {
    if (!resolved || resolved.kind !== "location") return [];
    const q = locationFilter.trim().toLowerCase();
    if (!q) return resolved.items;
    return resolved.items.filter(
      (it) =>
        it.product_name.toLowerCase().includes(q) ||
        (it.name && it.name.toLowerCase().includes(q)) ||
        (it.variant_name && it.variant_name.toLowerCase().includes(q))
    );
  }, [resolved, locationFilter]);

  if (!validKind || !token) {
    return (
      <div className="mx-auto max-w-xl py-8">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-6 text-center">
          <AlertTriangle className="mx-auto mb-3 h-10 w-10 text-amber-700 dark:text-amber-400" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">{t("qr.invalidLinkTitle")}</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {t("qr.invalidLinkDescription")}
          </p>
          <Link
            to="/"
            className="mt-5 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
          >
            {t("common.backToInventory")}
          </Link>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="mx-auto max-w-xl py-12 text-center text-sm text-slate-600 dark:text-slate-400">
        {t("qr.loading")}
      </div>
    );
  }

  if (isError || !resolved || resolved.kind === "unknown") {
    const notFoundTitle =
      normalizedKind === "i"
        ? t("qr.notFound.itemTitle")
        : normalizedKind === "p"
          ? t("qr.notFound.productTitle")
          : t("qr.notFound.locationTitle");
    const notFoundDescription =
      normalizedKind === "i"
        ? t("qr.notFound.itemDescription")
        : normalizedKind === "p"
          ? t("qr.notFound.productDescription")
          : t("qr.notFound.locationDescription");
    return (
      <div className="mx-auto max-w-xl py-8">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-6 text-center">
          <AlertTriangle className="mx-auto mb-3 h-10 w-10 text-amber-700 dark:text-amber-400" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">{notFoundTitle}</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {isError && error instanceof Error ? error.message : notFoundDescription}
          </p>
          <Link
            to="/"
            className="mt-5 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
          >
            {t("common.backToInventory")}
          </Link>
        </div>
      </div>
    );
  }

  const renderTransferPanel = (item: Item) => (
    <div className="mt-3 space-y-2.5 rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-slate-50/90 dark:bg-slate-950/80 p-3">
      <div className="text-xs font-medium text-slate-700 dark:text-slate-300">{t("qr.moveToLocation")}</div>
      <HierarchySelect
        items={allLocations}
        value={transferDestId}
        onChange={setTransferDestId}
        placeholder={t("qr.selectDestinationPlaceholder")}
        ariaLabel={t("qr.destinationAriaLabel", { name: item.product_name })}
      />
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={!transferDestId || busyKey === `transfer-${item.id}`}
          onClick={() => void handleConfirmTransfer(item)}
          className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500 disabled:opacity-50"
        >
          <ArrowLeftRight className="h-3.5 w-3.5" />
          {busyKey === `transfer-${item.id}` ? t("qr.moving") : t("qr.confirmTransfer")}
        </button>
        <button
          type="button"
          onClick={() => {
            setTransferItemId(null);
            setTransferDestId(null);
          }}
          className="min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          {t("common.cancel")}
        </button>
      </div>
    </div>
  );

  const renderBanners = () => (
    <>
      {undo && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-100"
        >
          <span className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
            {undo.message}
          </span>
          <button
            type="button"
            disabled={busyKey === "undo"}
            onClick={() => void handleUndo()}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <Undo2 className="h-3.5 w-3.5" /> {t("common.undo")}
          </button>
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50 dark:bg-indigo-500/15 px-4 py-3 text-sm text-indigo-900 dark:text-indigo-100">
          {notice}
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="rounded-xl border border-rose-200 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/15 px-4 py-3 text-sm text-rose-800 dark:text-rose-200">
          {errorMsg}
        </div>
      )}
    </>
  );

  // --- ITEM QR VIEW (/go/i/:id) ---
  if (resolved.kind === "item") {
    const { item, product } = resolved;
    const badge = dueBadge(item.due_on_date);
    const isConsumed = Boolean(item.consumed_on_date);
    const isOpened = Boolean(item.opened_on_date);

    return (
      <div className="mx-auto max-w-xl space-y-4">
        {renderBanners()}

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-5 shadow-lg">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
                <Package className="h-3.5 w-3.5" /> {t("qr.itemQuickAction")}
              </div>
              <h2 className="mt-1 text-xl font-bold text-slate-900 dark:text-white">{item.product_name}</h2>
              {item.name && (
                <p className="mt-0.5 text-base font-medium text-indigo-700 dark:text-indigo-300">{item.name}</p>
              )}
              {item.variant_name && <p className="text-sm text-slate-600 dark:text-slate-400">{item.variant_name}</p>}
            </div>
            {!product?.disable_due_date && (
              <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${badge.className}`}>
                {badge.label}
              </span>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
            <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 px-2.5 py-1">
              <MapPin className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" />
              {item.location_name || t("qr.noLocation")}
            </span>
            {isOpened && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-sky-50 dark:bg-sky-500/15 px-2.5 py-1 text-sky-700 dark:text-sky-300">
                <PackageOpen className="h-3.5 w-3.5" />
                {t("qr.openedOn", { date: item.opened_on_date })}
              </span>
            )}
          </div>

          {editingNote ? (
            <div className="mt-3 space-y-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50/90 dark:bg-slate-950/80 p-3">
              <textarea
                rows={2}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder={t("qr.notePlaceholder")}
                aria-label={t("qr.itemNotesAriaLabel")}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={busyKey === `note-${item.id}`}
                  onClick={() => {
                    setEditingNote(false);
                    setNoteDraft("");
                  }}
                  className="rounded px-2.5 py-1 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white disabled:opacity-50"
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="button"
                  disabled={busyKey === `note-${item.id}`}
                  onClick={() => void handleSaveNote(item)}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500 disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  {busyKey === `note-${item.id}` ? t("common.saving") : t("qr.saveNote")}
                </button>
              </div>
            </div>
          ) : item.notes ? (
            <div className="mt-3 flex items-start justify-between gap-2 rounded-lg bg-slate-50 dark:bg-slate-950/60 px-3 py-2 text-xs text-slate-700 dark:text-slate-300">
              <p className="min-w-0 flex-1 whitespace-pre-wrap break-words">{item.notes}</p>
              <button
                type="button"
                aria-label={t("qr.editNote")}
                title={t("qr.editNote")}
                onClick={() => startEditNote(item)}
                className="shrink-0 rounded p-1 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => startEditNote(item)}
              className="mt-3 inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-400 hover:text-indigo-800 dark:hover:text-indigo-300"
            >
              <Plus className="h-3.5 w-3.5" /> {t("qr.addNote")}
            </button>
          )}

          {isConsumed ? (
            <div className="mt-5 space-y-3">
              <div className="rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
                <Trans
                  i18nKey="qr.alreadyConsumedOn"
                  values={{ date: item.consumed_on_date }}
                  components={{ date: <span className="font-semibold" /> }}
                />
                {item.consumed_reason === "spoiled" && (
                  <span className="ml-2 rounded-full bg-rose-100 dark:bg-rose-500/20 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                    {t("qr.reasonSpoiled")}
                  </span>
                )}
                {item.consumed_reason === "missing" && (
                  <span className="ml-2 rounded-full bg-slate-200 dark:bg-slate-700 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    {t("qr.reasonMissing")}
                  </span>
                )}
                .
              </div>
              <button
                type="button"
                disabled={busyKey === `restore-${item.id}`}
                onClick={() => void handleRestore(item)}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500 disabled:opacity-50"
              >
                <RotateCcw className="h-4 w-4" />
                {busyKey === `restore-${item.id}` ? t("qr.restoring") : t("qr.restore")}
              </button>
            </div>
          ) : (
            <div className="mt-5 space-y-2.5">
              <button
                type="button"
                disabled={busyKey === `consume-${item.id}`}
                onClick={() => void handleConsume(item)}
                className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 py-3 text-base font-semibold text-white shadow-sm hover:bg-amber-500 disabled:opacity-50"
              >
                <PackageCheck className="h-5 w-5" />
                {busyKey === `consume-${item.id}` ? t("qr.consuming") : t("qr.consume")}
              </button>

              <button
                type="button"
                disabled={busyKey === `spoil-${item.id}`}
                onClick={() => void handleMarkSpoiled(item)}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/15 px-4 py-2.5 text-sm font-semibold text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-500/25 disabled:opacity-50"
              >
                <AlertTriangle className="h-4 w-4" />
                {busyKey === `spoil-${item.id}` ? t("qr.marking") : t("qr.markSpoiled")}
              </button>

              <div className={`grid gap-2.5 ${isOpened ? "grid-cols-1" : "grid-cols-2"}`}>
                {!isOpened && (
                  <button
                    type="button"
                    disabled={busyKey === `open-${item.id}`}
                    onClick={() => void handleOpen(item)}
                    className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/15 px-4 py-2.5 text-sm font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-500/25 disabled:opacity-50"
                  >
                    <PackageOpen className="h-4 w-4" />
                    {busyKey === `open-${item.id}` ? t("qr.opening") : t("qr.open")}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    transferItemId === item.id ? setTransferItemId(null) : startTransfer(item)
                  }
                  className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700"
                >
                  <ArrowLeftRight className="h-4 w-4" /> {t("qr.transfer")}
                </button>
              </div>

              {transferItemId === item.id && renderTransferPanel(item)}
            </div>
          )}

          {product && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 pt-4">
              <button
                type="button"
                disabled={busyKey === `shop-${product.id}`}
                onClick={() => void handleToggleShoppingList(product)}
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold ${
                  product.on_shopping_list
                    ? "border border-amber-200 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/15 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-500/25"
                    : "border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/80 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                <ShoppingCart className="h-3.5 w-3.5" />
                {product.on_shopping_list ? t("qr.onShoppingList") : t("qr.addToShoppingList")}
              </button>

              <Link
                to={`/products/${product.id}`}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-indigo-800 dark:hover:text-indigo-200"
              >
                {t("qr.viewFullProduct")} <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </div>
          )}
        </div>
      </div>
    );
  }

  // --- PRODUCT QR VIEW (/go/p/:id) ---
  if (resolved.kind === "product") {
    const { product, items } = resolved;
    const nextItem = items[0] || null;

    return (
      <div className="mx-auto max-w-xl space-y-4">
        {renderBanners()}

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-5 shadow-lg">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
                <Package className="h-3.5 w-3.5" /> {t("qr.productQuickAction")}
              </div>
              <h2 className="mt-1 text-xl font-bold text-slate-900 dark:text-white">{product.name}</h2>
              {product.category_name && <p className="text-xs text-slate-600 dark:text-slate-400">{product.category_name}</p>}
            </div>
            <span className="shrink-0 rounded-full bg-slate-100 dark:bg-slate-800 px-3 py-1 text-xs font-semibold text-slate-800 dark:text-slate-200">
              {t("qr.inStockCount", { count: items.length })}
            </span>
          </div>

          {nextItem ? (
            <div className="mt-4">
              <button
                type="button"
                disabled={busyKey === `consume-${nextItem.id}`}
                onClick={() => void handleConsume(nextItem)}
                className="flex min-h-[52px] w-full flex-col items-center justify-center rounded-xl bg-amber-600 px-4 py-3 text-white shadow-sm hover:bg-amber-500 disabled:opacity-50"
              >
                <span className="flex items-center gap-2 text-base font-semibold">
                  <PackageCheck className="h-5 w-5" />
                  {busyKey === `consume-${nextItem.id}` ? t("qr.consuming") : t("qr.consumeNext")}
                </span>
                <span className="text-xs text-amber-50 dark:text-amber-100">
                  {nextItem.name ? `${nextItem.name} · ` : ""}
                  {nextItem.location_name || t("qr.noLocation")}
                  {!product.disable_due_date && nextItem.due_on_date ? t("qr.dueInline", { date: nextItem.due_on_date }) : ""}
                </span>
              </button>
            </div>
          ) : (
            <div className="mt-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 text-center text-sm text-slate-600 dark:text-slate-400">
              {t("qr.outOfStock")}
            </div>
          )}

          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={busyKey === `restock-${product.id}`}
              onClick={() => void handleQuickAdd(product)}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-indigo-200 dark:border-indigo-500/40 bg-indigo-50 dark:bg-indigo-500/15 px-3 py-2 text-sm font-semibold text-indigo-800 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {busyKey === `restock-${product.id}` ? t("qr.adding") : t("qr.quickAdd")}
            </button>
            <button
              type="button"
              disabled={busyKey === `shop-${product.id}`}
              onClick={() => void handleToggleShoppingList(product)}
              className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold ${
                product.on_shopping_list
                  ? "border border-amber-200 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/15 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-500/25"
                  : "border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700"
              }`}
            >
              <ShoppingCart className="h-4 w-4" />
              {product.on_shopping_list ? t("qr.onShoppingList") : t("qr.addToShoppingList")}
            </button>
          </div>

          {items.length > 0 && (
            <div className="mt-5 space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                {product.disable_due_date ? t("qr.inStockItems") : t("qr.inStockItemsSoonest")}
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40">
                {items.map((it) => {
                  const badge = dueBadge(it.due_on_date);
                  return (
                    <div key={it.id} className="p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-900 dark:text-white">
                            {it.name && (
                              <span className="font-semibold text-indigo-700 dark:text-indigo-300">{it.name} ·</span>
                            )}
                            <span>{it.location_name || t("qr.noLocation")}</span>
                            {it.variant_name && (
                              <span className="text-xs text-slate-600 dark:text-slate-400">· {it.variant_name}</span>
                            )}
                          </div>
                          {(!product.disable_due_date || it.opened_on_date) && (
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                              {!product.disable_due_date && (
                                <span className={`rounded-full px-2 py-0.5 ${badge.className}`}>{badge.label}</span>
                              )}
                              {it.opened_on_date && (
                                <span className="rounded-full bg-sky-50 dark:bg-sky-500/15 px-2 py-0.5 text-sky-700 dark:text-sky-300">
                                  {t("qr.openedOn", { date: it.opened_on_date })}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyKey === `consume-${it.id}`}
                            onClick={() => void handleConsume(it)}
                            className="min-h-[38px] rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
                          >
                            {t("qr.consume")}
                          </button>
                          <button
                            type="button"
                            disabled={busyKey === `spoil-${it.id}`}
                            onClick={() => void handleMarkSpoiled(it)}
                            className="min-h-[38px] rounded-lg border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/15 px-2.5 py-1.5 text-xs font-semibold text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-500/25 disabled:opacity-50"
                          >
                            {t("qr.markSpoiled")}
                          </button>
                          {!it.opened_on_date && (
                            <button
                              type="button"
                              disabled={busyKey === `open-${it.id}`}
                              onClick={() => void handleOpen(it)}
                              className="min-h-[38px] rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/15 px-2.5 py-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-500/25 disabled:opacity-50"
                            >
                              {t("qr.open")}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              transferItemId === it.id ? setTransferItemId(null) : startTransfer(it)
                            }
                            className="min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
                          >
                            {t("qr.transfer")}
                          </button>
                        </div>
                      </div>
                      {transferItemId === it.id && renderTransferPanel(it)}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mt-5 flex justify-end border-t border-slate-200 dark:border-slate-800 pt-4">
            <Link
              to={`/products/${product.id}`}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-indigo-800 dark:hover:text-indigo-200"
            >
              {t("qr.viewFullProduct")} <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // --- LOCATION QR VIEW (/go/l/:id) ---
  if (resolved.kind === "location") {
    const { location, items } = resolved;

    return (
      <div className="mx-auto max-w-xl space-y-4">
        {renderBanners()}

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-5 shadow-lg">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
                <MapPin className="h-3.5 w-3.5" /> {t("qr.locationQuickAction")}
              </div>
              <h2 className="mt-1 text-xl font-bold text-slate-900 dark:text-white">{location.hierarchy_name}</h2>
              {location.is_freezer && (
                <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-indigo-50 dark:bg-indigo-500/15 px-2.5 py-0.5 text-xs font-medium text-indigo-800 dark:text-indigo-300">
                  <Snowflake className="h-3 w-3" /> {t("qr.freezer")}
                </span>
              )}
            </div>
            <span className="shrink-0 rounded-full bg-slate-100 dark:bg-slate-800 px-3 py-1 text-xs font-semibold text-slate-800 dark:text-slate-200">
              {t("qr.itemCount", { count: items.length })}
            </span>
          </div>

          {childLocations.length > 0 && (
            <div className="mt-4">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                <FolderOpen className="h-3.5 w-3.5" /> {t("qr.subLocations")}
              </div>
              <div className="flex flex-wrap gap-2">
                {childLocations.map((child) => (
                  <Link
                    key={child.id}
                    to={`/go/l/${child.id}`}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100 hover:border-indigo-500/50 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {child.is_freezer && <Snowflake className="h-3 w-3 text-slate-400 dark:text-slate-500" />}
                    {child.name}
                    <ArrowRight className="h-3 w-3 text-slate-600 dark:text-slate-400" />
                  </Link>
                ))}
              </div>
            </div>
          )}

          {items.length > 5 && (
            <div className="relative mt-4">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={locationFilter}
                onChange={(e) => setLocationFilter(e.target.value)}
                placeholder={t("qr.filterItemsPlaceholder")}
                aria-label={t("qr.filterItemsAriaLabel")}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 py-2.5 pl-9 pr-3 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}

          <div className="mt-4 divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40">
            {filteredLocationItems.map((it) => {
              const badge = dueBadge(it.due_on_date);
              return (
                <div key={it.id} className="p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <Link
                        to={`/go/i/${it.id}`}
                        className="block truncate text-sm font-semibold text-slate-900 dark:text-white hover:text-indigo-800 dark:hover:text-indigo-300"
                      >
                        {it.product_name}
                        {it.name && (
                          <span className="ml-1.5 font-normal text-indigo-700 dark:text-indigo-300">— {it.name}</span>
                        )}
                      </Link>
                      {it.variant_name && (
                        <div className="truncate text-xs text-slate-600 dark:text-slate-400">{it.variant_name}</div>
                      )}
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                        <span className={`rounded-full px-2 py-0.5 ${badge.className}`}>{badge.label}</span>
                        {it.opened_on_date && (
                          <span className="rounded-full bg-sky-50 dark:bg-sky-500/15 px-2 py-0.5 text-sky-700 dark:text-sky-300">
                            {t("qr.openedOn", { date: it.opened_on_date })}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyKey === `consume-${it.id}`}
                        onClick={() => void handleConsume(it)}
                        className="min-h-[38px] rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
                      >
                        {t("qr.consume")}
                      </button>
                      <button
                        type="button"
                        disabled={busyKey === `spoil-${it.id}`}
                        onClick={() => void handleMarkSpoiled(it)}
                        className="min-h-[38px] rounded-lg border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/15 px-2.5 py-1.5 text-xs font-semibold text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-500/25 disabled:opacity-50"
                      >
                        {t("qr.markSpoiled")}
                      </button>
                      {!it.opened_on_date && (
                        <button
                          type="button"
                          disabled={busyKey === `open-${it.id}`}
                          onClick={() => void handleOpen(it)}
                          className="min-h-[38px] rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/15 px-2.5 py-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-500/25 disabled:opacity-50"
                        >
                          {t("qr.open")}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          transferItemId === it.id ? setTransferItemId(null) : startTransfer(it)
                        }
                        className="min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
                      >
                        {t("qr.transfer")}
                      </button>
                    </div>
                  </div>
                  {transferItemId === it.id && renderTransferPanel(it)}
                </div>
              );
            })}
            {filteredLocationItems.length === 0 && (
              <div className="p-6 text-center text-xs text-slate-600 dark:text-slate-400">
                {items.length === 0 ? t("qr.noItemsStored") : t("qr.noItemsMatchFilter")}
              </div>
            )}
          </div>

          <div className="mt-5 flex justify-end border-t border-slate-200 dark:border-slate-800 pt-4">
            <Link
              to={`/locations/${location.id}`}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-indigo-800 dark:hover:text-indigo-200"
            >
              {t("qr.viewFullLocation")} <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return null;
};
