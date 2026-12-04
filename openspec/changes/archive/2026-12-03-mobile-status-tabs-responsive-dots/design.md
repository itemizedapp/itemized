# Design

## Context

See `proposal.md` for motivation. In `web/src/pages/ProductsPage.tsx`, `data-testid="products-mobile-status-tabs"` (`lg:hidden`) currently uses `grid grid-cols-4 gap-1` with `<span className="truncate">{tab.label}</span>` and always-visible numeric count pills (`data-testid="status-pill-count-${tab.value}"`) on `Due Soon` and `Overdue` when `count > 0`.

On a ~390px phone (with ~348px inner tablist width), `grid-cols-4` constrains each tab to ~84px. That leaves generous unused padding around `All` while forcing `Due Soon` and `Overdue` plus their count pills (`6`, `52`, or `100+`) to clip with ellipses.

## Goals / Non-Goals

**Goals:**
- Prevent tab label truncation (`Due So...`, `Overd...`) on portrait mobile screens (down to 320–390px, and resilient to multi-digit counts or moderate text scaling).
- Preserve `h-9` outer/inner height parity with Shopping Mode's `List | In Cart | Put Away` tab bar.
- Retain numeric count pills on wider mobile/tablet containers (`>= 420px`, `< lg`) while keeping exact counts accessible on narrow phones.

**Non-Goals:**
- Changing Shopping Mode's 3-tab strip (`List | In Cart | Put Away`), which already has ~114px per tab.
- Changing desktop sidebar status navigation or badge counts.
- Introducing JavaScript `ResizeObserver` measurements or backend changes.

## Decisions

### 1. Proportional Flex Layout Instead of Equal-Width Grid
- Wrap `products-mobile-status-tabs` in `<div className="@container lg:hidden">` (matching the `@container` pattern already used by `products-toolbar` directly below it in `ProductsPage.tsx`).
- Replace `grid grid-cols-4` on `data-testid="products-mobile-status-tabs"` with `flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900`.
- Style each tab `<button>` with `flex h-9 flex-auto items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-xs font-medium transition @[420px]:px-2.5 sm:text-sm`.
- Remove `truncate` from the label `<span>` so tab labels never clip with an ellipsis or wrap to multiple lines.

*Alternative considered*: Keeping `grid-cols-4` and only swapping count pills for dots. Rejected because `Due Soon` + dot (~80px) still risks clipping on 360–375px phones or larger iOS Dynamic Type sizes, while `All` retains ~45px of wasted space. `flex-auto` distributes remaining space proportionally across all four tabs.

### 2. Container-Responsive Indicator Dots Upgrading to Numeric Pills at `@[420px]`
- When `tab.count != null && tab.count > 0` (for `due_soon` and `overdue`):
  - **Narrow containers (`< 420px`)**: Render a compact dot (`data-testid="status-pill-dot-${tab.value}"`, `aria-hidden="true"`, `h-2 w-2 shrink-0 rounded-full @[420px]:hidden`, using `bg-amber-500 dark:bg-amber-400` for `due_soon` and `bg-rose-500 dark:bg-rose-400` for `overdue`).
  - **Wider mobile/tablet containers (`>= 420px`, `< lg`)**: Hide the dot and show the numeric count pill (`data-testid="status-pill-count-${tab.value}"`, `hidden shrink-0 items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none @[420px]:inline-flex ${tab.badgeColor}`).
- **Accessibility & discoverability**: Add `<span className="sr-only @[420px]:hidden"> ({tab.count})</span>` inside the button and set `title={tab.count != null && tab.count > 0 ? `${tab.label}: ${tab.count}` : undefined}` on the tab `<button>` so screen readers and hover/long-press users still get the exact count without duplicating the visible `@[420px]+` count.
- **Zero counts**: When `count === 0` (or for `In Stock` and `All`), render neither dot nor count pill.

*Alternative considered*: Keeping numeric counts on all phones via proportional flex and only falling back to dots below ~340px. Rejected per user preference for a calmer narrow-phone tab bar whose width never shifts or clips as counts grow from 1 to 3 digits.

## Risks / Trade-offs

- **Exact counts hidden visually on portrait phones** → Users still see the amber/rose attention dot on the tab bar, see exact item/product counts in the slide-out navigation drawer and inside the `Due Soon` / `Overdue` list views, and retain exact counts in `sr-only` text and button `title`.
- **Single-breakpoint threshold (`@[420px]`)** → Standard portrait phones (`360–414px` viewport minus `px-4` page padding -> ~328–382px container width) reliably see dots without crowding, while landscape phones and small tablets (`>= 420px` container width) comfortably fit numeric count pills.
