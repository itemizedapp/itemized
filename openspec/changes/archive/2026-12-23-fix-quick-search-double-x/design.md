# Design

## Context

See `proposal.md` - Why. In `web/src/components/QuickSearch.tsx` (lines 163–209), `QuickSearchContent` in `mode === "modal"` currently renders two separate `<X />` buttons when text is entered:

1. An inner `absolute right-1` clear button (`aria-label={t("quickSearch.clearSearch")}`) inside the input wrapper whenever `query` is truthy.
2. An outer trailing close button (`aria-label={t("quickSearch.closeQuickSearch")}`) in the header row whenever `onClose` is provided (always true in `QuickSearchModal`).

Other search inputs in the codebase (`SearchPage` in `mode === "page"`, `HierarchySelect`, `TaxonomyPages`, `ProductsPage`, `HelpPage`, and `QrActionPage`) do not pair a modal close button with an inline clear button, and `QuickSearch` already uses `type="text"` (so there is no native browser cancel button).

## Goals / Non-Goals

**Goals:**
- Eliminate the double `X` in the Quick Search modal with zero horizontal layout shift between non-empty and empty states.
- Preserve existing localized labels, `Escape`/backdrop immediate dismissal, and `/search` page behavior.

**Non-Goals:**
- Changing `/search` (`mode === "page"`) or any other search input.
- Adding or modifying backend endpoints, database schema, or i18n keys.

## Decisions

### 1. Single fixed-slot trailing button in `mode === "modal"`
Remove the inner `absolute right-1` clear button from the modal input container (adjusting the modal input right padding from `pr-8` to `pr-2` so text doesn't crowd the button) and render at most one `<X />` button in the trailing flex slot when `hasRawQuery || Boolean(onClose)` (where `const hasRawQuery = query.length > 0`):

- When `hasRawQuery` is `true`: `aria-label={t("quickSearch.clearSearch")}`, `title={t("quickSearch.clearSearch")}`, and `onClick={() => { onQueryChange(""); inputRef.current?.focus(); }}`.
- Otherwise (when `onClose` is defined): `aria-label={t("quickSearch.closeQuickSearch")}`, `title={t("quickSearch.closeQuickSearch")}`, and `onClick={onClose}`.

Both states share the exact same button container classes (`shrink-0 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white`) so the click/tap target never shifts when clearing text.

*Alternative considered:* Hiding the outer close button when text is entered and leaving the inner clear button. Rejected because the button would shift horizontally when clearing, breaking two-click clear-then-dismiss muscle memory and making the tap target smaller/inconsistent with modal headers.

### 2. Key off raw `query.length > 0` rather than trimmed query
Checking `query.length > 0` ensures whitespace-only input clears on the first click instead of leaving invisible spaces or skipping clear.

*Alternative considered:* Keying off `trimmedQuery.length > 0`. Rejected because users who accidentally typed a space would still have it in the input when reopening or might expect clearing whitespace first.

### 3. Keep `Escape` and backdrop clicks as immediate dismissal
`Escape` (even with focus in the search input) and backdrop clicks continue to dismiss the modal immediately via `handleClose`, preserving standard command-palette expectations, the desktop footer `Esc Close` hint, and the existing `web-ui` spec.

### 4. Reuse existing i18n keys
Both `quickSearch.clearSearch` and `quickSearch.closeQuickSearch` already exist across all 5 locales (`en`, `de`, `es`, `fr`, `nl`), and existing tests (`Layout.test.tsx`) click `"Close Quick Search"` on an empty modal. Adding `title` matching `aria-label` also gives desktop pointer users a clear hover tooltip without introducing new translation keys.

## Risks / Trade-offs

- [Closing with the mouse while text is entered now requires two clicks on `X` instead of one] → Users can still dismiss immediately with `Escape` or a backdrop click, and the single fixed-position button removes the ambiguity and clutter of two identical adjacent `X` buttons.
