import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Loader2, PackageCheck, RotateCcw } from "lucide-react";
import type { ShoppingListItem } from "../../api";
import { NumberInput } from "../NumberInput";

export interface ShoppingListPendingSectionProps {
  items: ShoppingListItem[];
  fromUrl: string;
  onSaveScroll: () => void;
  onUncheck: (item: ShoppingListItem) => void;
  onSaveQuantity: (item: ShoppingListItem, quantity: number) => void;
  onPutAway: (item: ShoppingListItem) => void;
  busyIds: number[];
}

const PendingRow: React.FC<{
  item: ShoppingListItem;
  fromUrl: string;
  onSaveScroll: () => void;
  onUncheck: (item: ShoppingListItem) => void;
  onSaveQuantity: (item: ShoppingListItem, quantity: number) => void;
  onPutAway: (item: ShoppingListItem) => void;
  busy: boolean;
}> = ({ item, fromUrl, onSaveScroll, onUncheck, onSaveQuantity, onPutAway, busy }) => {
  const [quantity, setQuantity] = useState(item.pending_quantity);

  // Keep the editor in sync when a partial put-away or refetch changes the row.
  useEffect(() => {
    setQuantity(item.pending_quantity);
  }, [item.pending_quantity]);

  const quantityChanged = quantity !== item.pending_quantity;

  return (
    <li
      data-testid={`shopping-pending-${item.id}`}
      className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start sm:justify-between"
    >
      <div className="min-w-0 flex-1">
        <Link
          to={`/products/${item.id}`}
          state={{ from: fromUrl }}
          onClick={onSaveScroll}
          className="font-semibold text-slate-900 hover:text-amber-800 dark:text-white dark:hover:text-amber-200"
        >
          {item.name}
        </Link>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
          <span>
            Pending {item.pending_quantity}
            {item.pending_purchased_on_date ? ` · bought ${item.pending_purchased_on_date}` : ""}
          </span>
          {item.needed_quantity > 0 && (
            <span className="inline-flex rounded-md bg-amber-100 px-2 py-0.5 font-medium text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">
              Still need {item.needed_quantity}
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-2 sm:items-end">
        <div className="flex items-end gap-2">
          <label className="text-xs text-slate-600 dark:text-slate-400">
            Qty
            <NumberInput
              min={1}
              max={500}
              value={quantity}
              disabled={busy}
              aria-label={`Pending quantity for ${item.name}`}
              onChange={(value) => setQuantity(Math.max(1, Math.round(value ?? 1)))}
              className="mt-0.5 block h-8 w-20 rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
          <button
            type="button"
            disabled={busy || !quantityChanged}
            onClick={() => onSaveQuantity(item, quantity)}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-500/40 dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-amber-500/20"
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Save
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={() => onUncheck(item)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Undo
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onPutAway(item)}
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <PackageCheck className="h-3.5 w-3.5" />
            Put away
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </li>
  );
};

export const ShoppingListPendingSection: React.FC<ShoppingListPendingSectionProps> = ({
  items,
  fromUrl,
  onSaveScroll,
  onUncheck,
  onSaveQuantity,
  onPutAway,
  busyIds,
}) => {
  if (items.length === 0) return null;

  return (
    <section
      data-testid="shopping-pending-section"
      aria-labelledby="shopping-pending-heading"
      className="overflow-hidden rounded-2xl border border-amber-200 bg-amber-50/70 shadow-xs dark:border-amber-500/30 dark:bg-amber-500/10"
    >
      <div className="flex items-center justify-between border-b border-amber-200 px-4 py-2.5 dark:border-amber-500/30">
        <div>
          <h2
            id="shopping-pending-heading"
            className="text-sm font-semibold text-amber-900 dark:text-amber-100"
          >
            Ready to put away
          </h2>
          <p className="text-xs text-amber-800/80 dark:text-amber-200/80">
            Checked off but not stored yet.
          </p>
        </div>
        <span className="text-xs text-amber-800 dark:text-amber-200">
          {items.length} item{items.length === 1 ? "" : "s"}
        </span>
      </div>
      <ul className="divide-y divide-amber-200/70 dark:divide-amber-500/20">
        {items.map((item) => (
          <PendingRow
            key={item.id}
            item={item}
            fromUrl={fromUrl}
            onSaveScroll={onSaveScroll}
            onUncheck={onUncheck}
            onSaveQuantity={onSaveQuantity}
            onPutAway={onPutAway}
            busy={busyIds.includes(item.id)}
          />
        ))}
      </ul>
    </section>
  );
};
