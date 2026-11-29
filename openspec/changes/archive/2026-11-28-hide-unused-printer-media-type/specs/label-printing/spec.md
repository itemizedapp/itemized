# Spec Delta

## MODIFIED Requirements

### Requirement: Printer-owned label sizes and media configuration
Each `Printer` record SHALL store `label_width_mm`, `label_height_mm`, `dpi`, `media_type` (`die_cut` or `continuous`), and `auto_detect_media` (for IPP drivers). The Settings printer form SHALL provide label size presets and custom `mm`/`in` inputs across desktop and mobile viewports, and SHALL display the `Die-Cut`/`Continuous` media type control and configured-printer summary only for `brother_ql_tcp` and `tspl_tcp` (submitting `die_cut` otherwise). The server SHALL reject invalid dimensions, DPI, or media types with HTTP 422.

#### Scenario: Configuring a printer with a label size preset
- **WHEN** an administrator creates or updates a printer selecting a preset (e.g., `2.25"×1.25"`, `2"×1"`, Brother `62×29mm` die-cut, Brother `62mm` continuous, `40×30mm`, `40×40mm`, or `4"×2"`)
- **THEN** the printer stores those exact physical dimensions, DPI, and media type (defaulting to `die_cut` for drivers that do not expose the media type selector), and renders all shared templates to fit that media

#### Scenario: Configuring a printer with custom dimensions
- **WHEN** an administrator enters custom dimensions in `mm` (`5`–`300`) or `in` (`0.2`–`12`, e.g., `4 × 2 in`) on a printer
- **THEN** the form enforces unit-appropriate bounds, the server persists `label_width_mm` and `label_height_mm`, and rendered labels scale accordingly

#### Scenario: Auto-detect label size on save for IPP printers
- **WHEN** an administrator selects `Auto-detect...` (the default label size option for IPP drivers `ipp_zpl` and `ipp_pdf`) and saves a printer
- **THEN** the server immediately queries the printer via IPP to detect its physical label dimensions and persists them on the printer record
- **AND** if the printer cannot be queried or does not report a parseable label size, the server rejects the save with an error message displayed in the UI so the user can fix the endpoint or pick a preset/custom size

#### Scenario: Driver-aware media type visibility in Settings
- **WHEN** an administrator selects `brother_ql_tcp` or `tspl_tcp` in the Settings printer form
- **THEN** the `Media type` (`Die-Cut` / `Continuous`) selector is displayed, and saved printers using those drivers display their configured media type (`Die-Cut` or `Continuous`) in the configured printers list
- **AND** when an administrator selects `raw_tcp_zpl`, `ipp_zpl`, `ipp_pdf`, or `browser_pdf` in the Settings printer form, the `Media type` selector is omitted, saving submits `media_type: "die_cut"`, and saved printers using those drivers omit the `Die-Cut` / `Continuous` label in the configured printers list

#### Scenario: Rejecting invalid media dimensions
- **WHEN** an administrator submits `POST /api/printers` or `PATCH /api/printers/{id}` with `label_width_mm <= 0`, `label_height_mm <= 0`, or an invalid `media_type`
- **THEN** the server rejects the request with HTTP 422 Unprocessable Entity
