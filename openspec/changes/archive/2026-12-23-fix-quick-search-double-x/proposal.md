# Proposal

## Why

GitHub issue #94 (`bug(ui) quick search bar shows double delete-x`) reports that the Quick Search modal displays two identical `X` buttons side by side when text is entered. In `web/src/components/QuickSearch.tsx`, `QuickSearchContent` in `mode === "modal"` renders an inner inline clear button (`quickSearch.clearSearch`) whenever `query` is truthy alongside an outer modal close button (`quickSearch.closeQuickSearch`) whenever `onClose` is provided, making it ambiguous which `X` clears the query and which closes the dialog.

## What Changes

- Consolidate the Quick Search modal header's clear and close actions into a single trailing `X` button in the fixed header slot:
  - When `query.length > 0` (including whitespace-only input), render a single `X` button (`Clear search`) that clears `query` to `""` and refocuses the search input without closing the modal.
  - When `query.length === 0`, render that same single `X` button (`Close Quick Search`) in the same slot so clicking or tapping it dismisses the modal via `onClose`.
  - Clicking or tapping the `X` button twice when text is entered clears the input first and dismisses the modal on the second click with zero horizontal layout shift.
- Keep `Escape` and backdrop clicks dismissing the modal immediately even when text is entered.
- Leave `/search` (`mode === "page"`) and other search inputs unchanged.

## Capabilities

### New Capabilities

_(None)_

### Modified Capabilities

- `web-ui`: Update `Products list, sorting, and quick search` to specify that the Quick Search modal header displays a single trailing `X` button in a fixed slot that clears non-empty input before dismissing on the next click, while `Escape` and backdrop clicks continue to dismiss immediately.

## Impact

- **Frontend**: `web/src/components/QuickSearch.tsx` and `web/src/components/QuickSearch.test.tsx`.
- **Changelog**: `changelog.d/Fixed/fix-quick-search-double-x.md`.
- **Unchanged**: No backend, API, database, or translation-key changes (existing `quickSearch.clearSearch` and `quickSearch.closeQuickSearch` keys are already defined in all 5 locales: `en`, `de`, `es`, `fr`, `nl`).
