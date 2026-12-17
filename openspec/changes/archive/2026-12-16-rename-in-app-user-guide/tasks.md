# Tasks

## 1. App shell and contextual Help navigation

- [x] 1.1 Update `web/src/components/Layout.tsx` to swap the sidebar footer `/help` link from `HelpCircle` + `"Help"` to `BookOpen` + `"User Guide"`, hide the top-right header `Help` button when `loc.pathname === "/help" || loc.pathname.startsWith("/help/")`, and update the Keyboard Shortcuts modal footer link from `"Open full Help guide →"` to `"Open User Guide →"`; verify in `Layout.test.tsx`.
- [x] 1.2 Update `web/src/App.tsx` so the `/help` and `/help/*` routes pass `title="User Guide"` to `Layout` and render `"Loading User Guide..."` as the `Suspense` fallback; verify `/help` renders with the `"User Guide"` heading.
- [x] 1.3 Update `web/src/components/ContextualHelpDrawer.tsx` footer text from `"Offline Help (...)"` and `"All Help guides"` to `"Offline User Guide (...)"` and `"Open User Guide"`, keeping the `/help` link target intact; verify in component tests.
- [x] 1.4 Update `web/src/pages/HelpPage.tsx` labels to `"User Guide navigation"` (`navAriaLabel`), `"User Guide"` (`mobileSelectLabel`), `"Back to User Guide"`, and `"Search User Guide"` (with `aria-label="Search User Guide"` if distinct from the visible label); verify in `HelpPage.test.tsx`.
- [x] 1.5 Update `web/src/shortcuts.ts` (`g ?` -> `label: "Open User Guide"`, `description: "Open the in-app User Guide"`) and `web/src/screens.ts` (`help` -> `"User Guide"`, `help-article` -> `"User Guide Article"`), preserving screen IDs `help` and `help-article`; verify `web/src/screens.test.ts` passes.

## 2. User documentation and tests

- [x] 2.1 Update `docs/use/search-and-shortcuts.md` and `docs/get-started/install-pwa.md` to refer to the `"in-app User Guide"` instead of `"in-app Help center"` (preserving lowercase `itemized` brand casing); verify `make docs-build` and `make docs-check` pass.
- [x] 2.2 Update `web/src/components/Layout.test.tsx` to assert the sidebar footer `"User Guide"` link (with `BookOpen` icon and active state on `/help`), the shortcuts modal `"Open User Guide"` link, and that the top-right `"Help for this screen"` button renders on `/` and is omitted on `/help` and `/help/*`; verify `cd web && npm test` passes.
- [x] 2.3 Update `web/src/pages/HelpPage.test.tsx` for the updated `"Search User Guide"`, `"User Guide navigation"`, and `"User Guide"` mobile dropdown labels; verify `cd web && npm test` passes.

## 3. Verification

- [x] 3.1 Run `cd web && npm test`, `make docs-build`, `make docs-check`, `go test ./...`, `go vet ./...`, `gopls check` on Go files, and `make build` (rebuilding `web/dist` and `./itemized` without running `make docs-screenshots`), and confirm all checks pass.

## 4. Changelog

- [x] 4.1 Add changelog fragment `changelog.d/Changed/rename-in-app-user-guide.md` following `.agents/rules/changelog.md` describing the rename of the full in-app documentation to **User Guide** and hiding the header `Help` button on `/help` routes, and verify formatting with `make release-check`.
