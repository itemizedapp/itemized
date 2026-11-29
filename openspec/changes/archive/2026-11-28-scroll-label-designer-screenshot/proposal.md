# Proposal

## Why

The current `docs/assets/settings-printers.png` screenshot captures `/settings?tab=printing` from the top of the page, which fills the 1280×800 viewport with the demo notice and the Add Printer form while cutting off the **Label Designer** card right below its heading. Scrolling further down during automated screenshot capture showcases the Visual Label Designer—including its live rendered label preview and 3×3 layout grid—in both the Label Printing guide and the `README.md` screenshot gallery.

## What Changes

- Update the automated screenshot capture script (`web/scripts/docs/screenshots.ts`) so that when capturing `docs/assets/settings-printers.png` on `/settings?tab=printing`, it waits for the Label Designer's live preview image to finish rendering and scrolls the Settings content pane down to frame the **Label Designer** section (showing its heading, live rendered preview, and 3×3 layout grid).
- Update the Label Designer live preview sample `ProductName` in `internal/api/workflows.go` from `"Organic Whole Milk"` to `"Milk, Whole"` so the preview matches itemized's LLM-classified comma-inverted Title Case naming format and demo catalog.
- Re-run screenshot capture (`make docs-screenshots`) to refresh `docs/assets/settings-printers.png`.
- Review and, if needed, refine the alt text for `settings-printers.png` in `docs/configure/label-printing.md` and `web/scripts/docs/readme.ts` so it accurately describes the framed view, then rebuild the generated in-app Help bundle and `README.md` via `make docs-build`.

## Capabilities

### New Capabilities

### Modified Capabilities
- `documentation`: Update the automated screenshot capture requirement so `settings-printers.png` scrolls the Label Printing Settings panel down to showcase the Visual Label Designer with its rendered live preview and layout grid.
- `label-printing`: Update the live server-rendered preview requirement so its sample product name uses itemized's standardized LLM-classified comma-inverted Title Case format (`"Milk, Whole"`).

## Impact

- `internal/api/workflows.go`: Change live preview sample `ProductName` from `"Organic Whole Milk"` to `"Milk, Whole"`.
- `web/scripts/docs/screenshots.ts`: Add a setup step for `settings-printers.png` to await preview rendering and scroll the Settings content pane to the Label Designer section.
- `docs/assets/settings-printers.png`: Regenerated screenshot image.
- `docs/configure/label-printing.md`, `web/scripts/docs/readme.ts`, `README.md`, and `web/src/generated/help/`: Updated alt text and regenerated docs/Help artifacts.
