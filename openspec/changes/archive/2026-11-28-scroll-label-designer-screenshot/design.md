# Design

## Context

See `proposal.md` for motivation. On the desktop capture viewport (`1280×800`, `deviceScaleFactor: 2`), `/settings?tab=printing` uses `SectionNavLayout`, which renders a fixed left sub-navigation alongside an independently scrollable right content pane (`md:flex-1 md:overflow-y-auto md:p-6`). Inside `LabelPrintingPanel`, the **Label Printers** `<section>` renders first, followed by the **Label Designer** `<section>` (containing its `<h2>Label Designer</h2>` heading, template switcher, async server-rendered **Live Preview** `<img>`, and **3×3 Label Layout Grid**).

`web/scripts/docs/screenshots.ts` currently calls `await snap("/settings?tab=printing", "settings-printers.png")` with no `setup` callback, so the right content pane stays at `scrollTop = 0`.

## Goals / Non-Goals

**Goals:**
- Frame the **Label Designer** section prominently in `docs/assets/settings-printers.png` so its heading, rendered **Live Preview** QR label, and **3×3 Label Layout Grid** are clearly visible within the `1280×800` viewport.
- Ensure the async live label preview image has finished loading before taking the screenshot so it never captures `"Rendering preview..."`.
- Keep the screenshot reproducible with zero changes to app runtime UI or layout.

**Non-Goals:**
- Changing the order of cards in `LabelPrintingPanel` or altering Settings layout/styles.
- Taking a `fullPage: true` screenshot (which would distort the aspect ratio used in the `README.md` 2×2 showcase grid and docs pages).
- Adding a second separate screenshot file (reusing `settings-printers.png` keeps the README showcase and docs guide cohesive).

## Decisions

1. **Scroll the Label Designer `<section>` inside the Settings content pane via `snap()`'s `setup` callback**
   - **Approach**: Locate the `<section>` containing the `Label Designer` heading (`page.locator("section", { has: page.getByRole("heading", { name: "Label Designer" }) })`), wait for its live preview `<img>` (`img[alt*="label preview"]`) to be visible and have `complete && naturalWidth > 0`, and scroll the section to the top of its scrollable ancestor pane with a small top breathing margin (e.g., aligning `section.offsetTop - 24` on the `overflow-y-auto` scroll container, or `scrollIntoView({ block: "start" })`).
   - **Why over `window.scrollTo`**: `SectionNavLayout` locks outer overflow on desktop (`md:overflow-hidden`) and scrolls the right pane (`md:overflow-y-auto`), so `window.scrollTo` would have no effect. Scrolling the `Label Designer` section's scrollable container works reliably without depending on hardcoded pixel offsets that break if the Label Printers card height changes.
   - **Framing choice**: Aligning the top of the **Label Designer** card near the top of the scrollable pane (with ~24px top padding, matching `md:p-6`) leaves the entire **Label Designer** header, **Live Preview**, and **3×3 Label Layout Grid** cleanly inside the ~736px pane height, while the left Settings nav still clearly shows **Label Printing** selected.

2. **Keep alt text aligned with the framed view**
   - Review `docs/configure/label-printing.md` and `web/scripts/docs/readme.ts`: if the Label Printers card is scrolled above the viewport, update the alt text (e.g. `"Label Printing panel in Settings showing the Visual Label Designer with live preview and 3×3 layout grid"`) so it accurately describes the visible screenshot, and regenerate `README.md` and `web/src/generated/help/` via `make docs-build`.

3. **Standardize live preview sample product name to `"Milk, Whole"`**
   - In `internal/api/workflows.go`, the label template preview endpoint constructs a sample `printer.LabelPayload` currently using `ProductName: "Organic Whole Milk"`.
   - Update `ProductName` to `"Milk, Whole"` so the live preview (and thus `docs/assets/settings-printers.png`) follows itemized's LLM classification naming rules (`internal/llm/llm.go`: comma-inverted Title Case `"Item, Variety"`, omitting brand/organic qualifiers) and matches the seeded demo product in `internal/demo/seed.go`.

## Risks / Trade-offs

- **[Preview image fetch slower than default 350ms wait]** → Explicitly await `img[alt*="label preview"]` visibility and `img.complete && img.naturalWidth > 0` before scrolling/capturing, with Playwright's standard timeout.
- **[Alt text or generated Help bundle drifts from docs]** → Run `make docs-build` and `make docs-check` after updating the screenshot and any alt text.
