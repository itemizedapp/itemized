# Proposal

## Why

Both the top-right contextual help trigger and the sidebar footer link to full documentation currently use the identical `HelpCircle` icon and `"Help"` label, creating ambiguity between screen-scoped inline help and the full offline documentation library. Additionally, the top-right `Help` button currently renders on `/help` itself, opening a redundant contextual drawer over the documentation view.

## What Changes

- Rename the full in-app documentation experience from **Help** to **User Guide** while preserving the existing `/help` and `/help/*` URL paths (no breaking route changes).
- Update the sidebar footer link in `Layout.tsx` to use the `BookOpen` icon and `"User Guide"` label (still linking to `/help`).
- Keep the top-right header button as `(?) Help` (`HelpCircle`) for contextual screen help, and hide it when viewing `/help` or `/help/*`.
- Update full-page User Guide labels and links pointing to `/help`:
  - `App.tsx` route titles (`"User Guide"`, fallback `"Loading User Guide..."`)
  - `HelpPage.tsx` (`"Search User Guide"`, `"Back to User Guide"`, `"User Guide navigation"`, `"User Guide"` mobile selector)
  - `ContextualHelpDrawer.tsx` footer (`"Offline User Guide (<version>)"`, `"Open User Guide"`)
  - Keyboard Shortcuts modal (`"Open User Guide →"`)
  - `shortcuts.ts` (`g ?` -> `"Open User Guide"` / `"Open the in-app User Guide"`)
  - `screens.ts` route labels (`"User Guide"`, `"User Guide Article"`)
  - Matching user docs prose (`docs/use/search-and-shortcuts.md`, `docs/get-started/install-pwa.md`).

## Capabilities

### New Capabilities
<!-- None -->

### Modified Capabilities
- `documentation`: Rename the in-app `/help` documentation view, navigation controls, and drawer footer references to **User Guide** while preserving `/help` routes and offline search, and hide the top-right contextual `Help` header button on `/help` and `/help/*`.
- `web-ui`: Update the sidebar footer navigation link label/icon (`BookOpen` + `User Guide`) and the `g ?` keyboard shortcut label (`Open User Guide`).

## Impact

- Frontend UI: `web/src/components/Layout.tsx`, `web/src/App.tsx`, `web/src/pages/HelpPage.tsx`, `web/src/components/ContextualHelpDrawer.tsx`, `web/src/shortcuts.ts`, `web/src/screens.ts`
- Frontend unit tests: `web/src/components/Layout.test.tsx`, `web/src/pages/HelpPage.test.tsx`
- User docs & generated assets: `docs/use/search-and-shortcuts.md`, `docs/get-started/install-pwa.md`, generated in-app help bundle and static docs (`make docs-build`)
- Changelog: `changelog.d/Changed/rename-in-app-user-guide.md`
