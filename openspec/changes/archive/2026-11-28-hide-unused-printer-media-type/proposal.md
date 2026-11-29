# Proposal

## Why

The Settings → Label Printing printer form currently displays a **Die-Cut / Continuous** media type selector—and renders that media type in the configured printers list—for every printer driver. However, only the direct thermal `brother_ql_tcp` and `tspl_tcp` drivers branch on `media_type` (`EncodeBrotherQL` and `EncodeTSPL` in `internal/printer/drivers.go`), while `raw_tcp_zpl`, `ipp_zpl`, `ipp_pdf`, and `browser_pdf` ignore it. Showing a no-op media type control for those drivers adds unnecessary clutter and confuses users who wonder which option to pick.

## What Changes

- Show the **Media type** (`Die-Cut` / `Continuous`) dropdown in the Settings → Label Printing add/edit printer form only when the selected driver uses `media_type` (`brother_ql_tcp` or `tspl_tcp`); omit it for `raw_tcp_zpl`, `ipp_zpl`, `ipp_pdf`, and `browser_pdf`.
- Display the `Die-Cut` / `Continuous` badge in the configured printers list only for printers using `brother_ql_tcp` or `tspl_tcp`.
- When saving a printer whose driver does not use `media_type`, submit `"die_cut"` (the backend default) without exposing the field in the UI, preserving full backend/API compatibility.
- Update the label printing help documentation (`docs/configure/label-printing.md` and generated help bundle) to note that Die-Cut / Continuous applies to Brother QL and TSPL printers.

## Capabilities

### New Capabilities

### Modified Capabilities
- `label-printing`: Restrict the Settings printer setup UI's Die-Cut / Continuous media type selector and configured-printer media type summary to drivers that use `media_type` (`brother_ql_tcp` and `tspl_tcp`), omitting it for `raw_tcp_zpl`, `ipp_zpl`, `ipp_pdf`, and `browser_pdf`.

## Impact

- **Web UI**: `web/src/components/settings/LabelPrintingPanel.tsx` (driver capability flag, conditional form field, conditional list badge, submit payload default).
- **Web Tests**: `web/src/pages/SettingsPage.test.tsx` (assertions verifying visibility/omission of the Media type selector and printer list badge across drivers).
- **Documentation**: `docs/configure/label-printing.md` and regenerated `web/src/generated/help/index.ts`.
- **Backend / API / DB**: No schema or API breaking changes; `media_type` remains stored and validated on `Printer` records (defaulting to `die_cut`).
