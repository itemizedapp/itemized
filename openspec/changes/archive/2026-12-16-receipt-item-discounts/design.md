# Design

## Context

See `proposal.md` for motivation. Currently:

- `internal/llm/receipt.go` defines `ReceiptLineMatch` (`cart_item_id`, `confidence`, `description`, `quantity`, `total_price_cents`, `item_price_cents`), instructs the multimodal LLM via `buildReceiptPrompt` that `"Prices MUST be non-negative integers"`, and validates each line in `ParseReceipt` by clearing any negative `total_price_cents` or `item_price_cents` to `nil` and collecting unmatched indices.
- `internal/api/receipt.go` passes `ReceiptParseResult` directly to the client from `POST /api/shopping/cart/match-receipt`, and `POST /api/shopping/cart/apply-receipt` updates `shopping_cart_items.store_id` and `item_price_cents`.
- `web/src/components/shopping/ReceiptMatchModal.tsx` computes initial `PriceDraft` values in `draftForLine` (defaulting to `total` mode when printed `quantity` is absent and `each` mode when `quantity > 0` or `item_price_cents` is set) and renders matched cart rows plus an expandable `Unmatched Receipt Lines` list.

## Goals / Non-Goals

**Goals:**
- Support item-level rebates, coupons, and instant savings across receipt formats, with explicit handling for Costco's `<promo_code> /<item_number> <amount>-` convention.
- Eliminate LLM cents-subtraction errors and prevent double-subtraction by keeping subtraction deterministic in Go.
- Provide a deterministic Go fallback when a vision model emits a stray Costco `/<sku>` rebate line instead of folding it via `discount_cents`.
- Preserve existing quantity-aware **Total** vs. **Each** defaulting and negative-price sanitization for ordinary lines.
- Surface an `Includes -$5.00 discount` indicator on matched rows (and `(-$5.00 discount)` on unmatched lines) in `ReceiptMatchModal` so users can reconcile net pre-filled prices against the paper receipt.

**Non-Goals:**
- Distributing basket-level or subtotal-level discounts (e.g., `$10 off $50`, loyalty percentage off entire receipt) across individual line items.
- Modifying `POST /api/shopping/cart/apply-receipt`, `shopping_cart_items`, or SQLite schema.
- Merging separate receipt scans of the same product into a single line.

## Decisions

1. **Structured `discount_cents` + deterministic Go math (over prompt-only netting)**
   - **Choice:** Add nullable/omitempty `discount_cents *int64` (`json:"discount_cents,omitempty"`) to `ReceiptLineMatch` and `rawReceiptLine`. Instruct the LLM to put the printed pre-discount price in `total_price_cents` (and explicit `item_price_cents` if printed) and the positive item-level discount/rebate in `discount_cents`, omitting separate item-level discount/rebate lines from `lines`. Go then computes net prices deterministically.
   - **Rationale:** Smaller or cheaper vision models frequently miscalculate multi-digit cents subtraction or still emit a separate rebate line. Separating gross extraction from Go subtraction prevents arithmetic mistakes and avoids ambiguity about whether a price was already netted.

2. **API response carries post-discount net prices alongside `discount_cents`**
   - **Choice:** `ParseReceipt` writes net minor units back into `total_price_cents` and `item_price_cents` before returning `ReceiptParseResult`, while retaining `discount_cents` (`omitempty` when nil).
   - **Rationale:** Downstream `ReceiptMatchModal` (`draftForLine`) and any API consumer automatically receive the actual paid price in `total_price_cents` / `item_price_cents` without having to re-implement subtraction, while `discount_cents` provides the metadata needed to display the discount callout.

3. **Costco `/<sku>` deterministic fallback before negative-price stripping**
   - **Choice:** Before clearing negative prices in `ParseReceipt`, run a pass (`foldCostcoSKURebates`) over `out.Lines`:
     - Detect stray rebate lines whose `Description` matches Costco's `<promo> /<sku>` pattern (e.g., `^\s*(?:[A-Z]\s+)?\d+\s*/\s*(\d+)\b`, matching `0000406416 /1726089` or `E 0000406416 /1726089`).
     - Extract rebate magnitude from `abs(*line.TotalPriceCents)` (falling back to `abs(*line.ItemPriceCents)` or `abs(*line.DiscountCents)`).
     - Search backwards for the nearest preceding line whose `Description` contains `<sku>` as a standalone numeric token (not preceded by `/`), preferring a preceding matching line whose `DiscountCents` is nil or `<= 0`.
     - If a matching preceding line without an existing discount is found and magnitude > 0: set `parent.DiscountCents = &magnitude` and drop the stray rebate line.
     - If a matching preceding `<sku>` line already has `DiscountCents > 0`: drop the stray duplicate rebate line without double-subtracting.
     - If no preceding line matches `<sku>`: retain the line so normal validation handles it rather than silently deleting an unattributed line.
   - **Rationale:** Running before negative-price stripping captures both `-500` and `+500` stray rebate lines emitted by less-capable models, while checking for an existing `DiscountCents > 0` prevents double-subtraction.

4. **Discount normalization and net price calculation**
   - **Choice:** For each remaining line in `ParseReceipt`:
     - Non-positive `discount_cents` (`<= 0`) are cleared to `nil`.
     - When `discount_cents > 0`, compute gross total from `total_price_cents`, or `round(item_price_cents * quantity)` when `quantity > 0`, or `item_price_cents` when no total or quantity is present. If no non-negative price exists, clear `discount_cents` to `nil`.
     - Clamp `discount = min(discount, gross)` so net never goes negative (`netTotal = gross - discount`) and `discount_cents` reflects the actual applied discount.
     - Set `total_price_cents = &netTotal` when `total_price_cents != nil` or `quantity > 0`.
     - Recompute `item_price_cents = round(netTotal / *quantity)` when `quantity != nil && *quantity > 0`; if `quantity == nil && item_price_cents != nil`, update `item_price_cents = &netTotal`; if both `quantity` and `item_price_cents` are `nil`, keep `item_price_cents = nil` so `ReceiptMatchModal` continues defaulting to **Total** mode.
     - Recompute `unmatched_line_indices` after stray rebate lines are removed so indices match the returned `lines` slice.

5. **Review UI discount callout in `ReceiptMatchModal`**
   - **Choice:** Add `discount_cents?: number | null` to `ReceiptMatchLine` in `web/src/api.ts`. In `ReceiptMatchModal.tsx`, when `line?.discount_cents != null && line.discount_cents > 0`:
     - On matched cart rows, render `Includes -${formatMinorUnits(line.discount_cents, currencyCode)} discount` (e.g., `Includes -$5.00 discount`) alongside the price/mode/`Qty` controls.
     - On unmatched receipt lines, append ` (-${formatMinorUnits(line.discount_cents, currencyCode)} discount)` after the line price summary.
   - **Rationale:** Using `formatMinorUnits` ensures currency formatting (e.g. `$5.00`, `€5.00`, `¥500`) matches the household's configured `currency_code`, and `Includes -$X.XX discount` stays clear even if the user edits the net price field.

## Risks / Trade-offs

- **LLM returns already-netted price alongside `discount_cents`** → Mitigated by including an explicit pre-discount Costco example in `buildReceiptPrompt` and showing `Includes -$X.XX discount` in the Review UI so discrepancies are immediately visible before clicking **Apply Prices**.
- **Multiple identical SKU lines followed by one combined rebate line** → Nearest-preceding SKU match attaches the rebate to the closest preceding item line; users can still adjust prices directly in the Review UI before applying.
- **Rebate appears on a separate receipt photo page from its item** → Multi-photo requests send all images in one prompt so the LLM sees both lines together; if separated into `lines` across pages in order, backward scanning still locates the preceding `<sku>` line.
