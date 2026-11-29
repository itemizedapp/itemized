# Design

## Context

See `proposal.md` for motivation. In `internal/printer/drivers.go`, only `EncodeBrotherQL` (`brother_ql_tcp`) and `EncodeTSPL` (`tspl_tcp`) inspect `MediaSpec.MediaType`. In the web UI (`web/src/components/settings/LabelPrintingPanel.tsx`), driver-specific metadata is already centralized in `DRIVER_OPTIONS` (e.g., `defaultDPI` and `kind: "ipp" | "tcp" | "browser"`), which drives conditional rendering of the endpoint input (`kind !== "browser"`) and the `Auto-detect...` label size option (`kind === "ipp"`).

## Goals / Non-Goals

**Goals:**
- Gate the `Media type` form control and the configured-printer list media type badge behind a single driver capability check (`supportsMediaType`) matching the backend drivers that use `media_type`.
- Ensure submitting a printer whose driver does not support `media_type` always sends `"die_cut"` regardless of any prior form state (such as switching away from a Brother QL continuous preset).
- Keep the backend schema, API contract, and validation unchanged.

**Non-Goals:**
- Dropping or making `media_type` nullable in SQLite or the Go `Printer` API.
- Adding `media_type` branching to ZPL, IPP, or Browser PDF drivers.

## Decisions

1. **Extend `DRIVER_OPTIONS` with `supportsMediaType: boolean`**
   - *Choice*: Add `supportsMediaType: true` for `brother_ql_tcp` and `tspl_tcp`, and `false` for `ipp_pdf`, `raw_tcp_zpl`, `ipp_zpl`, and `browser_pdf`, with a small helper `driverSupportsMediaType(driver: PrinterDriver): boolean`.
   - *Rationale*: Mirrors existing `driverKind` and `defaultDPIForDriver` helpers so both the form and the saved printers list share a single source of truth.
   - *Alternative considered*: Inline `driver === "brother_ql_tcp" || driver === "tspl_tcp"` checks in JSX — rejected because it duplicates driver capability knowledge across form render, submit payload, and list display.

2. **Submit `"die_cut"` on save when `!supportsMediaType`**
   - *Choice*: In the form `onSubmit` payload, send `media_type: supportsMediaType ? pMediaType : "die_cut"`.
   - *Rationale*: Prevents stale `"continuous"` state from leaking into a ZPL/IPP/PDF printer record if the user first picked a continuous preset (e.g., Brother DK-2205) and then switched drivers. Keeps backend validation (`die_cut` or `continuous`) satisfied without API changes.

3. **Keep `LABEL_PRESETS` matching safe on edit**
   - *Choice*: In `startEditPrinter(pr)`, when `!driverSupportsMediaType(pr.driver)`, match presets by dimensions alone (without requiring `p.mediaType === mt`) so an existing non-media-type printer still resolves to its preset cleanly.

## Risks / Trade-offs

- [Future driver adds `media_type` support] → Flip `supportsMediaType: true` on that entry in `DRIVER_OPTIONS` in `LabelPrintingPanel.tsx`; the backend column and API already exist for all drivers.
- [Docs drift] → Update `docs/configure/label-printing.md` and run `npm run docs:build` so in-app help (`web/src/generated/help/index.ts`) reflects that Die-Cut / Continuous is only shown for Brother QL and TSPL printers.
