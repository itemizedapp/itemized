# Changelog

All notable changes to itemized are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

## [Unreleased]

Unreleased changes live as fragments in [`changelog.d/`](changelog.d/). Do not add entries here by hand; `make release-prepare` assembles this section on release.

## [1.27.1] - 2026-12-31

1.27.1 fixes default measurement unit handling for products with variable measurements across item entry, variant editing, and shopping workflows. New and unmeasured variants, inline measurement inputs in **Add Item**, **Scan**, and **Shopping**, and multi-item Shopping review queue transitions now pre-fill the product's default unit automatically, while **Product Detail** displays a **Default Unit** tile and toggling variable measurements on clears hidden values without dropping an explicitly chosen unit on save.

### Upgrade notes

- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.
- **No Home Assistant App contract changes.** No changes to `AUTH_MODE`, `HA_APP_SLUG`, `HA_TRUSTED_PROXIES`, `TRUST_INGRESS_HEADER`, `TRUST_PROXY`, `BASE_URL`, `/up`, Ingress behavior, or `/data/itemized.db`; no wrapper action is required.

### Fixed

- **Apply default measurement unit to variants and queued items on variable-measurement products.** New and unmeasured variants, inline variant measurement fields across Add Item / Scan / Shopping, and multi-item Shopping review queue transitions now pre-fill the product's default measurement unit, while Product detail displays a `Default Unit` tile and toggling variable measurements on clears hidden values and preserves an explicitly selected unit on save (#110).

## [1.27.0] - 2026-12-30

1.27.0 streamlines the **Scan** modal by consolidating top-level scanning workflows into four underline tabs (**Purchase**, **Consume**, **Transfer**, and **Audit**) and folding **Open** and partial-stock level updates together under **Consume**. Scanning an unopened item QR code in **Open** continues to open it in one step with **Undo**, while scanning an already-opened tracked item—or a tracked product or location—lets you adjust its remaining percentage right from the scanner or enable partial stock tracking in one tap. Saved legacy `open` scan preferences migrate automatically to **Consume**.

### Upgrade notes

- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.
- **No Home Assistant App contract changes.** No changes to `AUTH_MODE`, `HA_APP_SLUG`, `HA_TRUSTED_PROXIES`, `TRUST_INGRESS_HEADER`, `TRUST_PROXY`, `BASE_URL`, `/up`, Ingress behavior, or `/data/itemized.db`; no wrapper action is required.

### Changed

- **Cleaner Scan tabs and merged Open + level updates.** The **Scan** modal now uses four underline mode tabs (`Purchase`, `Consume`, `Transfer`, `Audit`) matching the mobile header navigation with sub-controls tucked below the divider, consolidating `Consume` into **Used**, **Open**, and **Spoiled** (migrating saved `open` preferences to **Consume**). Scanning an unopened item QR in **Open** still opens it in one step with **Undo**, while scanning an already-opened tracked item (or a tracked product/location) lets you adjust its remaining percentage right there—or enable partial stock tracking in one tap for already-opened non-tracked items.

## [1.26.0] - 2026-12-28

1.26.0 adds defense-in-depth security hardening for Web Push egress, HTTP security headers, and reverse-proxy IP trust. Outbound Web Push requests now enforce strict public HTTPS validation, DNS-rebinding-safe dialing, redirect refusal, and RFC 6598/IANA special-purpose IP blocking while respecting configured `HTTPS_PROXY`/`HTTP_PROXY` proxies, and the server now sends baseline security headers and a SPA Content Security Policy. This release also wraps inventory mutations in atomic SQLite transactions to prevent concurrent double-actions, refines responsive navigation and table breakpoints so tables no longer clip beside the sidebar, and fixes the bulk **Consume All** confirmation dialog staying open after completion.

### Upgrade notes

- **New optional `TRUSTED_PROXIES` environment variable.** Adds optional `TRUSTED_PROXIES` (comma-separated IP/CIDR list) for verifying reverse-proxy peers and peeling multi-hop `X-Forwarded-For` chains. Existing single-proxy `TRUST_PROXY=true` setups continue to work without changes (now trusting forwarding headers only from private/loopback peers using the rightmost valid hop); multi-hop setups (e.g., Cloudflare behind Caddy/nginx) should set `TRUSTED_PROXIES`.
- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.
- **Home Assistant App compatibility preserved.** New baseline security headers (`X-Frame-Options: SAMEORIGIN`, `Content-Security-Policy` with `frame-ancestors 'self'`) and `TRUST_PROXY` hardening preserve Home Assistant Ingress and barcode scanning with no changes to `AUTH_MODE`, `HA_APP_SLUG`, `HA_TRUSTED_PROXIES`, `TRUST_INGRESS_HEADER`, `BASE_URL`, `/up`, or `/data/itemized.db`; no wrapper action is required.

### Security

- **Web Push SSRF hardening, security headers, and rate-limit proxy trust.** Itemized now enforces strict public HTTPS validation, DNS-rebinding-safe dialing, redirect refusal, and sanitized non-2xx errors for Web Push targets; adds baseline security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options: SAMEORIGIN`) plus a SPA Content Security Policy (keeping Home Assistant ingress and barcode scanning working); and hardens `TRUST_PROXY` client IP resolution against LAN `X-Forwarded-For` spoofing.
- **Web Push SSRF and proxy egress hardening.** Outbound Web Push validation now also blocks RFC 6598 shared address space (`100.64.0.0/10`, such as Tailscale/CGNAT) and IANA non-public special-purpose IP ranges, while honoring operator-configured `HTTPS_PROXY`/`HTTP_PROXY` egress proxies without failing private-IP dial checks.

### Changed

- **Responsive navigation and table breakpoints.** Move the mobile navigation switch to `896px`, switch inventory, item, and price-history tables to single-column cards based on available content width (around `1200px` for Inventory) so tables no longer clip beside the sidebar, keep Settings and User Guide split-pane navigation at `1024px+` to prevent dual sidebars, and include `Select all` / `Deselect all` in the desktop bulk `More` menu.

### Fixed

- **Atomic inventory transactions.** Wrapped item consume, open, transfer, bulk action, update, inventory audit apply, and purchase automatic due-date calculations in single SQLite transactions with conditional state guards and `RowsAffected` checks so concurrent taps cannot double-consume, double-open, double-reprint, or lose updates.
- **Bulk Consume All confirmation dialog.** Close the confirmation modal automatically once bulk **Consume All** finishes instead of leaving it open as a duplicate prompt.

## [1.25.0] - 2026-12-27

1.25.0 improves multi-location inventory workflows and visual clarity across the app. Products and Quick Search now show per-location stock breakdowns, and filtering by a location scopes stock counts, due dates, sorting, and quick/bulk stock actions to that location and its sub-locations while keeping shopping-list alerts household-wide. Hierarchy paths also render dimmed parent prefixes consistently across every surface, and the updates worker reports rolling daily active users plus 2-day new/dropped counts.

### Upgrade notes

- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.
- **No Home Assistant App contract changes.** No changes to `AUTH_MODE`, `HA_APP_SLUG`, `HA_TRUSTED_PROXIES`, `TRUST_INGRESS_HEADER`, `TRUST_PROXY`, `BASE_URL`, `/up`, Ingress behavior, or `/data/itemized.db`; no wrapper action is required.

### Changed

- **Consistent hierarchy path dimming across the app.** Dim parent prefixes in nested category and location paths across Quick Search, Product Detail, Shopping Mode, dropdown selectors, Scanner Drawer, Store Layout Editor, and Categories while preserving each surface's existing leaf text color.
- **Updates worker stats metrics.** `GET /stats` now computes `dau` across today and yesterday (UTC, with a day-1 month-boundary safeguard) and adds 2-day `new_2d` and `dropped_2d` aggregate counts (returning `null` on UTC days 1–4 to preserve monthly hash unlinkability).

### Fixed

- **Multi-location stock breakdowns and location-scoped filtering.** Product rows and Quick Search now show per-location counts when stock is split across multiple locations, and filtering by a location scopes stock counts, due dates, sorting, and quick/bulk **Open**, **Consume**, **Mark Spoiled**, and **Consume All** actions to that location and its sub-locations (while keeping shopping-list alerts household-wide).

## [1.24.0] - 2026-12-26

1.24.0 adds bulk product editing, opt-in partial stock tracking with depletion forecasting, and independent per-digest notification schedules. Households can now update shared product settings in one action, forecast when staples will run out and add them to the shopping list automatically, and choose separate send times and weekdays for the Expiring & Overdue Items and Shopping List push digests.

### Upgrade notes

- Adds SQLite migration `029_partial_stock_tracking.sql` with defaulted/nullable partial-stock columns on `products` and `items`; partial stock tracking is opt-in and disabled by default.
- Applies SQLite migration `028_per_digest_schedules.sql`, preserving each user's existing `digest_time` for both digests with all 7 days enabled; `/api/notifications/preferences` replaces `digest_time` with `expiration_digest_time`, `shopping_list_digest_time`, `expiration_days`, and `shopping_list_days`.
- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.
- **No Home Assistant App contract changes.** No changes to `AUTH_MODE`, `HA_APP_SLUG`, `HA_TRUSTED_PROXIES`, `TRUST_INGRESS_HEADER`, `TRUST_PROXY`, `BASE_URL`, `/up`, Ingress behavior, or `/data/itemized.db`; no wrapper action is required.

### Added

- **Bulk product editing.** Select one or more products in Inventory and choose **Edit** from the bulk bar's **More** menu to update shared category, default location, due-date rules, replenishment settings, and label print mode in a single action.
- **Partial stock tracking and depletion forecasting.** Products can now opt in to track remaining percentage (`1–100%`) on opened items, forecast depletion from `used` consumption history (with cross-size normalization, cold-start estimates, and Option A recalibration), and automatically add staples to the shopping list `replenish_lead_days` before running out when `minimum_value` is `1` or higher.
- **Per-digest notification schedules.** Configure independent send times and day-of-week selectors for Expiring & Overdue Items and Shopping List push digests under Settings → Notifications.

## [1.23.0] - 2026-12-25

1.23.0 expands itemized's international support to 18 languages, adds five new household currencies (`PLN`, `CZK`, `CNY`, `TWD`, and `TRY`), and polishes locale-aware number, currency, sorting, and timestamp formatting across the app. It also streamlines daily workflows by automatically hiding fulfilled in-cart items from the Shopping **List** tab and routing printed QR code scans directly to the corresponding Product or Location page.

### Upgrade notes

- `DEFAULT_LANGUAGE` now accepts the 13 newly added locale codes (`it`, `pt-BR`, `pl`, `sv`, `nb`, `da`, `fi`, `cs`, `ja`, `zh-CN`, `zh-TW`, `ko`, `tr`) and common regional/script aliases in addition to `auto`, `en`, `de`, `fr`, `es`, and `nl`; existing configurations require no changes.
- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.
- **No Home Assistant App contract changes.** No changes to `AUTH_MODE`, `HA_APP_SLUG`, `HA_TRUSTED_PROXIES`, `TRUST_INGRESS_HEADER`, `TRUST_PROXY`, `BASE_URL`, `/up`, Ingress behavior, or `/data/itemized.db`; no wrapper action is required.

### Added

- **Expanded UI and household languages.** Added 13 new locales (Italian, Brazilian Portuguese, Polish, Swedish, Norwegian Bokmål, Danish, Finnish, Czech, Japanese, Simplified Chinese, Traditional Chinese, Korean, and Turkish) for 18 languages total, along with canonical BCP-47 regional/script/alias normalization (`pt-BR`, `zh-CN`, `zh-TW`, `nb` from `no`/`nn`), CLDR-aware plural parity checks, OpenFoodFacts primary-subtag lookup, and localized AI product naming rules.
- **Additional currencies and locale formatting polish.** Added `PLN`, `CZK`, `CNY`, `TWD`, and `TRY` household currencies with `Intl.DisplayNames`-localized currency dropdown names, locale-aware decimal formatting for price trends, label dimensions, and file-size limits, active-locale alphabetical sorting, and local calendar dates for API token and notification timestamps.

### Changed

- **Auto-hide in-cart items on Shopping List.** Fulfilled items now leave the Shopping **List** tab (along with empty category sections) once their needed quantity is in **In Cart**, reappearing automatically if removed or reduced in the cart, with a cart-aware **View In Cart** empty state when your list is complete.
- **Direct QR links to Product and Location pages.** Scanning a printed itemized QR code (`/go/i/:id`, `/go/p/:id`, or `/go/l/:id`) now redirects straight to the corresponding Product page (highlighting the scanned item, or expanding **Consumed History** when already consumed) or Location page instead of opening separate Quick Action screens.

## [1.22.0] - 2026-12-24

1.22.0 focuses on label printing controls. Administrators can now choose the default label print mode for new products, and label printers support 0°, 90°, 180°, or 270° rotation with a matching Live Preview. Households with multiple printers can set a household and per-user default printer so each print job goes to a single resolved device instead of broadcasting to every enabled printer.

### Upgrade notes

- Applies SQLite migration `027_user_default_printer.sql` to add nullable `users.default_printer_id`. Households with multiple enabled printers now route each print to one resolved printer (personal default, then household default, then the first enabled printer) instead of printing to every enabled printer.
- Applies automatic SQLite migration `026_printer_rotation.sql`, defaulting all existing printers to `0°`; no manual steps required.
- No Home Assistant App contract or configuration changes; existing ingress, proxy, and `/data/itemized.db` setups continue to work as-is.

### Added

- **Default label print mode and default printer selection.** Added an admin-configured **Default Label Print Mode** for newly created products under **Settings → Label Printing**, plus household and per-user **Default Printer** selection so each print job routes to a single resolved printer instead of broadcasting to all enabled printers.
- **Per-printer label rotation.** Configure `0°`, `90°`, `180°`, or `270°` clockwise rotation on any label printer under Settings → Label Printing (with matching Live Preview) to lay out landscape labels along narrow or continuous rolls across all drivers.

## [1.21.0] - 2026-12-23

1.21.0 upgrades search and inventory workflows. Quick Search now matches product variant names and accepts scanned label QR codes, retail barcodes, and optional camera input, while inventory lists gain a one-tap **Quick Open** action for the next unopened unit. Administrators can configure custom OIDC scopes and map an OIDC group claim to the Admin role, standalone instances check for updates immediately after upgrading, and Quick Search now has a single clear/dismiss button.

### Upgrade notes

- Adds optional `OIDC_SCOPES`, `OIDC_GROUPS_CLAIM`, and `OIDC_ADMIN_GROUP` environment variables (also configurable under Settings → Users & SSO); disabled by default so existing OIDC setups require no changes.
- **No manual migration steps or new database schema changes.** Pull the new image or replace the binary and restart.
- **No Home Assistant App contract changes.** No changes to `AUTH_MODE`, `HA_APP_SLUG`, `HA_TRUSTED_PROXIES`, `TRUST_INGRESS_HEADER`, `TRUST_PROXY`, `BASE_URL`, `/up`, Ingress behavior, or `/data/itemized.db`; OIDC settings (including the new options) remain disabled in Home Assistant mode, and no wrapper action is required.

### Added

- **OIDC scopes and Admin group role mapping.** Configure custom OIDC scopes and optionally assign the Admin role from an OIDC group claim (with UserInfo fallback and last-admin protection) under Settings → Users & SSO.
- **Quick Open action on inventory lists.** Open the next unopened unit of a product in one tap alongside Consume—or across multiple selected products via the bulk More menu—with Undo support and automatic due-date label reprints.
- **QR code and camera scanning in Quick Search.** Scan itemized label QR codes (`/go/{i,p,l}/{id}`), legacy UUIDs, or retail/custom barcodes directly into Quick Search using a hardware scanner or the new optional camera toggle (off by default on all devices) to jump straight to label quick-action pages or browse matching products.
- **Variant-name product search.** Search now matches product variant names—including multi-word product + variant and product + custom item queries—and surfaces matched variant names inline in Quick Search results.

### Changed

- **Immediate post-upgrade update checks and faster stats refresh.** Standalone instances now perform their startup update check after upgrades or rollbacks (respecting the 60-second startup delay) instead of waiting up to 24 hours, align post-restart check schedules to the remaining 24-hour window, and refresh public `/stats` edge caches every 5 minutes.

### Fixed

- **Single clear/dismiss button in Quick Search modal.** Typing in Quick Search now shows a single `X` button that clears the query first and dismisses the modal on a second click, eliminating the duplicate adjacent `X` buttons.
- **Pre-fill variant measurement on variable-measurement products.** Selecting or scanning a measured variant when adding items to stock or the shopping cart now pre-fills the item measurement field (while remaining editable), fixing unit-price entry without re-typing measurements.

## [1.20.2] - 2026-12-22

1.20.2 adds controls for keeping a shared instance's **Household Language** aligned with browser auto-detection. Demo Mode now locks **Household Language** so visitors cannot change the shared language for others while retaining per-browser preview under **Account → Language**, and operators can set `DEFAULT_LANGUAGE=auto` to lock the setting to **Auto (Browser language)**. Existing configurations require no changes and there are no database migrations.

### Upgrade notes

- `DEFAULT_LANGUAGE` now accepts `auto` (case-insensitive) in addition to `en`, `de`, `fr`, `es`, and `nl`; existing configurations require no changes.
- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.
- **No Home Assistant App contract changes.** No changes to `AUTH_MODE`, `HA_APP_SLUG`, `HA_TRUSTED_PROXIES`, `TRUST_INGRESS_HEADER`, `TRUST_PROXY`, `BASE_URL`, `/up`, Ingress behavior, or `/data/itemized.db`; no wrapper action required.

### Changed

- **Locked Household Language in Demo Mode and added `DEFAULT_LANGUAGE=auto`.** Demo Mode now locks **Household Language** to browser auto-detection so visitors cannot change the shared language for others (while keeping per-browser preview under **Account → Language**), and operators can now set `DEFAULT_LANGUAGE=auto` to lock **Household Language** to **Auto (Browser language)** via environment variable.

## [1.20.1] - 2026-12-22

1.20.1 improves non-English and locale-aware shopping workflows. Barcode lookups, LLM product naming, bulk reclassification, and receipt parsing now follow your **Household Language**, including European comma decimals and common German, French, Spanish, and Dutch unit abbreviations. Price, measurement, math expression, and numeric custom field inputs accept both `.` and `,` decimal separators and display values using your active UI language. There are no database migrations or new required configuration.

### Upgrade notes

- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.
- **No Home Assistant App contract changes.** No changes to `AUTH_MODE`, `HA_APP_SLUG`, `HA_TRUSTED_PROXIES`, `TRUST_INGRESS_HEADER`, `TRUST_PROXY`, `BASE_URL`, `/up`, Ingress behavior, or `/data/itemized.db`; no wrapper action required.

### Added

- **Household-language OpenFoodFacts lookup, LLM naming, and receipt parsing.** Relabels the Instance Configuration setting to **Household Language** (keeping `DEFAULT_LANGUAGE` and `default_language`). Barcode lookups now prefer localized OpenFoodFacts product titles (`product_name_<lang>` / `generic_name_<lang>`), LLM classification and bulk reclassification follow **Household Language** (preserving existing catalog or input language when set to **Auto**), and receipt matching supports European comma decimals (such as `10,99` and `1,44 kg`) and common German, French, Spanish, and Dutch unit abbreviations.
- **Locale-aware decimal entry and measurement formatting.** Accept both `.` and `,` decimal separators in price, measurement, math expression, and numeric custom field inputs, and format editable numeric drafts, price placeholders, and measurements using your active UI language's decimal separator.

## [1.20.0] - 2026-12-22

1.20.0 adds UI internationalization for English, German, French, Spanish, and Dutch, with per-user language selection, an instance-wide default language, and locale-aware number, currency, date, and time formatting. It includes an automatic additive SQLite migration and an optional `DEFAULT_LANGUAGE` environment variable; existing deployments require no manual changes. If you'd like to see it in another language, please open a GitHub issue to request the language and I'll get it implemented in one of our next releases.

### Upgrade notes

- Runs automatic additive SQLite migration `024_user_language.sql` (`users.language TEXT NOT NULL DEFAULT ''`); existing users default to inheriting the instance or browser language, so no manual migration steps are required.
- Adds optional authoritative `DEFAULT_LANGUAGE` environment variable (supported values: `en`, `de`, `fr`, `es`, `nl`); when set, it overrides the Default Language setting saved in the Admin UI.
- **No Home Assistant App contract changes.** No changes to `AUTH_MODE`, `HA_APP_SLUG`, `HA_TRUSTED_PROXIES`, `TRUST_INGRESS_HEADER`, `TRUST_PROXY`, `BASE_URL`, `/up`, Ingress behavior, or `/data/itemized.db`; no wrapper action required.

### Added

- **UI internationalization (Tier 1 languages).** Choose English (`en`), German (`de`), French (`fr`), Spanish (`es`), or Dutch (`nl`) per user under **Settings → Account & Preferences** with locale-aware number, currency, date, and time formatting; administrators can configure the instance default under **Settings → General**, falling back to browser language and then English. Native-speaker wording fixes and new-language requests are welcome via GitHub Issues.

## [1.19.1] - 2026-12-22

1.19.1 is a mobile UI patch that keeps modal bottom-sheet footers and controls clear of the iOS home indicator across the app's shared sheets and the Contextual Help drawer. There are no database migrations or new required configuration.

### Upgrade notes

- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.
- **No Home Assistant App contract changes.** No changes to `AUTH_MODE`, `HA_APP_SLUG`, `HA_TRUSTED_PROXIES`, `TRUST_INGRESS_HEADER`, `TRUST_PROXY`, `BASE_URL`, `/up`, Ingress behavior, or `/data/itemized.db`; no wrapper action required.

### Fixed

- **iOS safe-area bottom insets for mobile bottom sheets.** Add `env(safe-area-inset-bottom)` clearance via a shared `ModalSheet` container across mobile bottom-sheet modals (including Scan, Add Item, Cart Review, Item Edit, Variant, Receipt Match, Store Editor, Barcode Scan, Shopping modals, and Taxonomy modals) and the mobile Contextual Help drawer so sticky footer actions and bottom controls stay clear of the iOS home indicator.

## [1.19.0] - 2026-12-22

1.19.0 makes inventory organization more flexible: categories can now define default storage locations that inherit down subcategories and auto-fill new products across the app, and any product can opt out of due-date tracking without losing its saved rules. It also adds a hardware barcode scanner workflow with a device-local scanner camera preference, focus handling for USB/Bluetooth scanners, and sticky confirmation footers across scan and cart flows. Two additive SQLite migrations run automatically on upgrade.

### Upgrade notes

- Runs automatic SQLite migration `024_category_default_location.sql` to add nullable `default_location_id` to `categories`; existing categories and products require no manual changes.
- Adds SQLite migration `025_disable_due_date.sql` (`products.disable_due_date INTEGER NOT NULL DEFAULT 0`); existing products keep due-date tracking enabled with no manual steps required.
- **No new or changed environment variables.** **No Home Assistant App impact.** No changes to `AUTH_MODE`, `HA_APP_SLUG`, `HA_TRUSTED_PROXIES`, `TRUST_INGRESS_HEADER`, `TRUST_PROXY`, `BASE_URL`, `/up`, Ingress behavior, or `/data/itemized.db`; no wrapper action required.

### Added

- **Category default locations with inheritance.** Set an optional default storage location on any category (inherited down child categories, with live inheritance preview in the Category modal and subtle direct-only labels on `/categories`). New product creation auto-fills the location in the Product form, Scanner Purchase workflow (including after AI classification and syncing the freezer toggle), and Shopping List quick-add without overwriting manual choices, and API product creation falls back to the category's effective default when `default_location_id` is omitted. Starter taxonomy and demo mode now seed sensible category defaults out of the box.
- **Disable due dates per product and reorganized Due Date Tracking.** Turn off **Track due dates** for non-perishable products (like paper goods or cleaning supplies) using the new grouped **Due Date Tracking** card (`Rolling average` / `Fixed days` / `Manual` plus collapsible lifecycle overrides) to hide due-date inputs, table columns, label dates, and expiration digests non-destructively while keeping saved rules intact.
- **Hardware barcode scanner workflow.** Add a device-local **Scanner Camera** preference (**Auto**, **On**, or **Off**) in **Settings → Account & Preferences**, automatically return focus to the scanner input after submitting or switching modes when the camera is off, and pin confirmation actions in a sticky modal footer across **Scan**, **Add Item**, and **Cart Review**.

## [1.18.0] - 2026-12-21

1.18.0 is a UI polish release focused on faster editing and a more consistent experience across desktop and mobile. You can now drag-and-drop to reorder category custom fields, Store Layout categories, and Label Designer cells, Categories and Locations pages share the app's toolbar filters, modal dialogs, and action menus, and all custom confirmation prompts now use a unified dark-mode-friendly modal. Mobile item cards on product detail also match inventory lists. There are no database migrations or new required configuration.

### Upgrade notes

- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.
- **No Home Assistant App contract changes.** No changes to `AUTH_MODE`, `HA_APP_SLUG`, `HA_TRUSTED_PROXIES`, `TRUST_INGRESS_HEADER`, `TRUST_PROXY`, `BASE_URL`, `/up`, Ingress behavior, or `/data/itemized.db`; no wrapper action required.

### Added

- **Drag-and-drop sorting.** Reorder Store Layout categories, Category Custom Fields, and Label Designer cell elements by dragging their grip handles on desktop or mobile alongside the existing up/down buttons, backed by an atomic `PUT /api/categories/{id}/fields/reorder` endpoint.

### Changed

- **Consistent mobile item cards on product detail.** Moved mobile `Items in Stock` selection checkboxes to the top-right to match inventory lists and Put Away cards, expanded purchase and note sections to full card width, and moved labeled `Due` / `Overdue` and `Opened` badges into the card footer (omitting the due badge when unset).
- **Aligned Categories and Locations pages with the rest of the app.** Categories, Locations, and Location Detail now use toolbar filtering (preserving parent rows for hierarchy context), modal dialogs for creating, editing, and managing category custom fields, confirmation dialogs that surface in-use delete errors, and 1-tap `+` add-child buttons with a **Save & Add Another** flow; Location Detail also adds back navigation, a **Sub-locations** card, and a shared actions menu.
- **Unified custom confirmation modals.** Replaced remaining native browser confirmation dialogs across inventory, product detail, and category custom fields—and aligned Store Layouts—onto a single shared `ConfirmModal` with dark mode, mobile bottom-sheet layout, `Escape` dismissal, busy states, and inline error feedback (with indigo primary styling for bulk Consume All).

## [1.17.1] - 2026-12-19

1.17.1 adds privacy-respecting update checks for standalone instances, showing an admin-only update indicator in the sidebar and an **Updates & Version** card in **Settings → Admin → General** backed by an open-source Cloudflare Worker (`workers/updates/`). Update checks are optional and can be disabled with the new `DISABLE_UPDATE_CHECK=true` environment variable; existing setups require no migration or manual changes.

### Upgrade notes

- Adds optional `DISABLE_UPDATE_CHECK=true` environment variable to disable update checks and lock the Admin UI toggle; existing setups require no migration or manual changes.
- **Home Assistant App impact.** No changes to `AUTH_MODE`, `HA_APP_SLUG`, `HA_TRUSTED_PROXIES`, `TRUST_INGRESS_HEADER`, `TRUST_PROXY`, `BASE_URL`, `/up`, Ingress behavior, or `/data/itemized.db`; the container image adds a marker file used to detect Docker installs automatically, and no wrapper action is required.

### Added

- **Privacy-respecting update checks.** Standalone instances check once every 24 hours for new stable releases and show an admin-only update indicator (dismissible per version in the sidebar) alongside an **Updates & Version** card in **Settings → Admin → General** backed by an open-source Cloudflare Worker (`workers/updates/`). See `PRIVACY.md` for exact headers, monthly salted hashing, and source links.

## [1.17.0] - 2026-12-19

1.17.0 adds single-photo **Image** custom fields with client-side downscaling, variant overrides, thumbnails with a zoom lightbox, and masked click-to-reveal display, and introduces per-item measurements so weighed or measured purchases (such as `1.44 lb` at `$1.99/lb`) can be recorded and tracked across Inventory, Shopping Mode, and receipt matching. Product Detail and the Locations, Categories, and Stores screens now use calmer responsive layouts built on a shared action menu. Two additive SQLite migrations run automatically, and uploaded images are stored beside `itemized.db` (or at `MEDIA_PATH`), with new optional `MEDIA_PATH` and `MEDIA_MAX_FILE_SIZE` environment variables.

### Upgrade notes

- Runs a non-destructive SQLite schema migration adding image metadata and references; adds optional `MEDIA_PATH` and `MEDIA_MAX_FILE_SIZE` environment variables (defaults keep image storage beside `itemized.db`); operators who back up raw `itemized.db` files must also back up `MEDIA_PATH`.
- Adds an automatic additive SQLite migration for `use_item_measurements` on products and nullable per-item measurement columns on items and shopping cart entries; existing data requires no manual changes.
- **Home Assistant App impact.** The container image now sets `MEDIA_PATH=/data/media` and the entrypoint creates and chowns that directory inside the existing `/data` volume, so custom field images work in Home Assistant with no wrapper action required and are included in `/data` backups. No changes to `AUTH_MODE`, `HA_APP_SLUG`, `HA_TRUSTED_PROXIES`, `TRUST_INGRESS_HEADER`, `TRUST_PROXY`, `BASE_URL`, `/up`, Ingress behavior, or `/data/itemized.db`.

### Added

- **Image custom fields.** Add single-photo `Image` fields to product or item custom fields with client-side downscaling, variant overrides, thumbnails with a zoom lightbox, and masked click-to-reveal display for sensitive images.
- **Variable item measurements and Unit price entry.** Products can opt into per-item measurements with an optional default unit, letting you record weighed or measured purchases (such as `1.44 lb` at `$1.99/lb`), keep differently measured purchases distinct in price history, extract weighed receipt lines, and view or edit item measurements across Inventory and Shopping Mode.

### Changed

- **Calmer product detail and action menus.** Product Detail now uses a scannable 5-column desktop table and compact mobile cards with a quiet Consume button plus grouped `...` action menus, collapsible barcode forms, and a 5-row Price History cap with a show-all toggle. Locations, Categories, and Stores use the same shared action menu so each screen keeps a single primary CTA with occasional and destructive actions neatly tucked away.

## [1.16.0] - 2026-12-18

1.16.0 introduces category-scoped custom fields for products, variants, and items, with required-field enforcement, masked sensitive values, and enriched `/api/items` responses that now include variant details, notes, resolved custom fields, and consumption-date filters. Product-scoped custom fields are available while creating products, adding items, and reviewing carts, and populated values now appear inside the Product detail Metadata Summary card. Personal API Tokens can list custom-field definitions but cannot modify them or reveal sensitive values. Two additive SQLite migrations run automatically on upgrade, and this release has no new required configuration.

### Upgrade notes

- Adds additive SQLite migrations `020_category_custom_fields.sql` (creating `category_custom_fields`, `product_custom_field_values`, `variant_custom_field_values`, and `item_custom_field_values`) and `021_category_custom_field_required.sql` (adding `required` default `0`); existing databases upgrade automatically with no backfill required.
- **No new required environment variables.** Pull the new image or replace the binary and restart.
- **No Home Assistant App contract changes.** No changes to `AUTH_MODE`, `HA_APP_SLUG`, `HA_TRUSTED_PROXIES`, `TRUST_INGRESS_HEADER`, `TRUST_PROXY`, `BASE_URL`, `/up`, Ingress behavior, or `/data/itemized.db`; no wrapper action required.

### Added

- **Category custom fields and enriched item API.** Define optional or required `product`-scoped (with variant overrides) and `item`-scoped custom fields (`text`, `number`, `boolean` — labeled **Yes/No** in the UI) inherited down categories on `/categories`, with masked `••••` Reveal/Hide controls for `sensitive` fields that stay omitted from list endpoints and Personal API Token reveals. Category custom-field definition management is limited to interactive sessions, while Personal API Tokens can list definitions. Purchase, Add Item, and Cart Review workflows also expose `product`-scoped fields when creating a new product or attaching a new variant. Required fields are enforced on new or empty Products, on Variants when the parent Product has no value, and on new or empty Items (while keeping undo/restore patches working on older items). `GET /api/items` now includes `variant_id`, `variant_name`, `notes`, resolved non-sensitive `custom_fields`, and inclusive `consumed_after` / `consumed_before` filters, advertised via `GET /api/integrations`.

### Changed

- **Product custom fields layout.** Moved populated `product`-scoped custom fields inside the Product detail **Metadata Summary** card below a hairline divider, using the same responsive column grid and label-over-value typography as **Label Mode** and **Measurement** (with masked `••••` Reveal/Hide controls for sensitive fields and the divider row omitted when empty).

## [1.15.0] - 2026-12-17

1.15.0 brings rich price tracking to product detail pages: interactive `3M | 1Y | All` price history charts, unit-anchored shrinkflation trends and deal badges, cross-system unit conversion, and per-store price comparisons. Unit prices now normalize to each product's default measurement unit, and Demo Mode seeds three sample stores with over a year of realistic multi-size purchase history. This release has no database migrations or new required configuration.

### Upgrade notes

- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.
- **No Home Assistant App contract changes.** No changes to `AUTH_MODE`, `HA_APP_SLUG`, `HA_TRUSTED_PROXIES`, `TRUST_INGRESS_HEADER`, `TRUST_PROXY`, `BASE_URL`, `/up`, Ingress behavior, or `/data/itemized.db`; no wrapper action required.

### Added

- **Product price history chart and store comparisons.** Added interactive `3M | 1Y | All` price history charts (`Unit Price` and `Item Price` modes), unit-anchored shrinkflation trend and deal badges, cross-system metric/imperial unit conversion, and per-store price comparison summaries on product detail pages.

### Changed

- **Richer demo price history and unit-price variants.** Demo mode now seeds three sample stores (`Neighborhood Market`, `Valley Bulk Club`, and `Corner Co-op`), multi-size variants across weight, volume, and count units, over a year of realistic purchase history on every store-bought product, and cross-store Shopping List deal hints.
- **Product-default normalized unit prices.** Price History and shopping deal comparisons now normalize unit prices to each product's default measurement unit (such as `/ lb` or `/ gal` for human-scale units while still scaling tiny units like `g` to `/ 100 g` and `ml` to `/ 100 ml`, falling back to the most recent purchase's unit when no default measurement is set).

## [1.14.1] - 2026-12-16

This patch release improves receipt matching for item-level discounts and Costco `/<sku>` instant savings, renames the in-app documentation view to **User Guide** while keeping contextual **Help** one tap away, and puts **Put Away Immediately** first in the **Scan → Purchase** destination toggle. No database migrations or new required configuration are included.

### Upgrade notes

- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.
- **No Home Assistant App contract changes.** No changes to `AUTH_MODE`, `HA_APP_SLUG`, `HA_TRUSTED_PROXIES`, `TRUST_INGRESS_HEADER`, `TRUST_PROXY`, `BASE_URL`, `/up`, Ingress behavior, or `/data/itemized.db`; no wrapper action required.

### Changed

- **User Guide navigation clarity.** Renamed the full in-app documentation view and sidebar link to **User Guide** (with a book icon, keeping `/help` URLs unchanged) while keeping the top-right **Help** button for contextual screen help and hiding it on `/help` pages.
- **Scan Purchase destination toggle order.** Flipped the **Put Away Immediately** and **Add to Cart** buttons in **Scan → Purchase** so **Put Away Immediately** is on the left and **Add to Cart** is on the right, matching the **Inventory** / **Shopping** workspace layout.

### Fixed

- **Item-level receipt rebates and discounts.** Receipt matching now folds item-level discounts and Costco `/<sku>` instant savings into the parent item's net price and displays an `Includes -$X.XX discount` indicator during review instead of leaving rebate lines unmatched.

## [1.14.0] - 2026-12-15

1.14.0 unifies Quick Search so it opens in one tap from the mobile header or via `Cmd+K` / `Ctrl+K` / `/` on desktop, adds an opt-in **Also set as default location** toggle to Put Away and immediate Purchase, and clarifies **Item Price** vs. **Unit Price** terminology across purchase, cart, and item edit forms. The included migration renames the cart's item price column automatically, and REST API consumers should note the field renames described below.

### Upgrade notes

- SQLite migration `019_rename_item_price_cents.sql` automatically renames `shopping_cart_items.unit_price_cents` to `item_price_cents` with no data loss. REST API breaking changes: shopping cart and receipt matching/apply payloads rename `unit_price_cents` to `item_price_cents`, and `ShoppingCheaperStore.compared_by` renames `"package_price"` to `"item_price"`.
- **No Home Assistant App contract changes.** No changes to `AUTH_MODE`, `HA_APP_SLUG`, `HA_TRUSTED_PROXIES`, `TRUST_INGRESS_HEADER`, `TRUST_PROXY`, `BASE_URL`, `/up`, Ingress behavior, or `/data/itemized.db`; no wrapper action required.
- **No new required environment variables.** Pull the new image or replace the binary and restart.

### Added

- **Opt-in default storage location update on Put Away and immediate Purchase.** Added an unchecked **Also set as default location** toggle when placing items into a non-default location in Shopping Mode's **Put Away** (`Set Location`) or during immediate **Purchase**, atomically updating the product's default storage location alongside moving or creating the items.

### Changed

- **Clearer Item Price vs. Unit Price terminology.** Purchase, cart, and item edit forms now label per-item entry as **Item Price** (and multi-quantity totals as **Total Price**), reserving **Unit Price** strictly for normalized per-measurement prices in Product Price History.
- **Unified Quick Search & Mobile Access.** Global Quick Search now opens in one tap from the mobile top header or via `Cmd+K` / `Ctrl+K` and `/` on desktop, shares a unified modal and `/search` layout with arrow-key navigation, and surfaces category, location, status badges, and matching custom item names (such as `Leftovers · Chicken Tortilla Soup`).

## [1.13.0] - 2026-12-13

1.13.0 adds count-based package measurements so you can record piece-count sizes such as `12 ct` eggs or `36 ct` pods, then compare normalized per-count unit prices and cross-store deal hints. `Scan → Purchase` now offers one-tap shortcuts for recent barcode-less products like leftovers and produce, and Demo Mode includes a new `Leftovers` product that shows custom per-item names. Product data upgrades automatically through the additive `018_count_measurement` migration; no manual steps are required.

### Upgrade notes

- Adds the additive SQLite migration `018_count_measurement.sql`, which adds nullable `count_value` and `count_unit` columns to `products` and `variants`; existing data and measurements are unaffected.
- **No Home Assistant App contract changes.** No changes to `AUTH_MODE`, `HA_APP_SLUG`, `HA_TRUSTED_PROXIES`, `TRUST_INGRESS_HEADER`, `TRUST_PROXY`, `BASE_URL`, `/up`, Ingress behavior, or `/data/itemized.db`; no wrapper action required.
- **No new required environment variables.** Pull the new image or replace the binary and restart.

### Added

- **Count-based package measurements.** Record piece-count package sizes such as `12 ct` eggs or `36 ct` pods on products and variants, and compare normalized per-count unit prices and cross-store deal hints.
- **Leftovers in Demo Mode.** Demo Mode now includes a `Leftovers` product with custom per-item names, showing named dishes across the refrigerator, freezer, and recent consumption history.
- **Quick Add shortcuts for barcode-less products.** `Scan → Purchase` now displays one-tap shortcut chips for recent barcode-less products such as leftovers and produce, jumping straight to **Put Away Immediately** with **Item Name** focused for individually named products.

## [1.12.0] - 2026-12-13

1.12.0 streamlines shopping-mode Put Away and hardens Consume All. Put Away now lists committed items in first-printed barcode order, adds a **Default Location** action so you can clear default-location items individually, and keeps freezer expiration dates consistent when you set or change locations. Consume All now performs its updates, counts, and undo snapshot inside a single transaction so results stay correct under concurrent edits. This release has no database migrations or new required configuration.

### Upgrade notes

- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.
- **No Home Assistant App contract changes.** No changes to `AUTH_MODE`, `HA_APP_SLUG`, `HA_TRUSTED_PROXIES`, `TRUST_INGRESS_HEADER`, `TRUST_PROXY`, `BASE_URL`, `/up`, Ingress behavior, or `/data/itemized.db`; no wrapper action required.

### Changed

- **Put Away print-order sorting and Default Location action.** Put Away now lists committed items in first-printed-first barcode order, switches **Done** to **Default Location** whenever items are checked so you can clear default-location items individually, and reconciles freezer expiration dates (reprinting per-item labels when needed) across **Set Location**, **Default Location**, and **Done**.

### Fixed

- **Consume All transaction consistency.** Complete Consume All updates, counts, and undo snapshots inside a single transaction so committed consumptions cannot return an error or drift under concurrent edits.

## [1.11.1] - 2026-12-12

1.11.1 adds a **Consume All** bulk action so you can clear out every unconsumed unit of the selected products in one step, complete with a confirmation summary and full batch **Undo**. The bulk action bars on product list and product detail views are now unified with consistent menus, icons, mobile sheets, and floating error toasts. This release has no database migrations or new required configuration.

### Upgrade notes

- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.

### Added

- **Consume All bulk action.** Select one or more in-stock products on any product list view and choose **Consume All** from the **More** overflow menu to mark every unconsumed item for those products as consumed (with confirmation summarizing product and unit counts and full batch **Undo** support).

### Changed

- **Consistent bulk action bars.** Unified product list and product detail **More** overflow menus with plain domain dividers, muted neutral icons (reserving rose for Delete), `PackageMinus` for **Consume All** (hidden when no selected product has more than 1 unit in stock), consistent **Add to List** and entity-specific mobile sheet headers, and floating bottom error toasts on inventory lists.

## [1.11.0] - 2026-12-12

1.11.0 makes first-run setup and AI configuration much faster for new households. The empty-catalog welcome card now walks administrators through starter locations, one-click timezone and currency confirmation, and an optional AI setup link, while **Settings → AI & Classification** gains Google Gemini, Groq, and Ollama quick-setup presets with connection testing. Product detail also adds bulk **Delete Item** for removing several in-stock items at once, and LLM calls now retry briefly on transient HTTP 429 and 503 responses. This release has no database migrations or new required configuration.

### Upgrade notes

- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.

### Added

- **Guided onboarding and turnkey AI setup.** Added 1-click timezone and currency confirmation plus an optional AI setup link to the empty-catalog onboarding card, added Google Gemini, Groq, and Ollama quick-setup presets with connection testing in Settings → AI & Classification, and added bounded transient retries on HTTP 429 and 503 LLM responses.
- **Bulk delete items on product detail.** Select one or more in-stock items on a product detail page and choose **Delete Item** from the bulk **More** overflow menu on desktop or mobile to permanently remove them after confirmation.

## [1.10.0] - 2026-12-11

1.10.0 adds **named individual items**, so households can tell leftover containers and homemade batches apart instead of tracking them as anonymous units. Turn on **Name individual items** for any product, then attach an optional name when adding or editing stock, print it on item labels, search active item names from Inventory, and see named items in daily expiration digests and scanner/QR views. The additive SQLite migration applies automatically and existing products and items need no manual changes.

### Upgrade notes

- Applies additive SQLite migration `017_named_items.sql` (`products.use_item_names`, `items.name`) automatically on startup; existing products and items require no manual changes.
- **No new required environment variables.** Pull the new image or replace the binary and restart.

### Added

- **Named items for leftovers and homemade batches.** Enable **Name individual items** on any product to attach an optional per-item name when adding or editing stock, print it between the product name and due date on item labels, search active item names from Inventory, and see named items in daily expiration push digests and scanner/QR views.

## [1.9.0] - 2026-12-10

1.9.0 makes it easier to keep a household's inventory honest and affordable. Items can now be marked **Used**, **Spoiled**, or **Missing** with a restorable **Consumed History**, locations show when they were last audited with overdue prompts and a one-click **Audit** action, and Shopping List cards surface the last paid price plus a "Cheaper at" nudge. The Scan screen's fifth tab is now **Audit**, and both new stored fields apply automatically through additive SQLite migrations.

### Upgrade notes

- Adds an additive SQLite migration (`015_consumed_reason.sql`) that stores an optional `consumed_reason` on items; existing consumed rows continue to read as **Used** with no manual step.
- Adds an additive SQLite migration (`016_location_last_audited.sql`) that stores `locations.last_audited_at`, plus a new `audit_interval_days` instance setting under **Settings → General** (default `90`, or `0` to disable reminders); existing locations start as never audited and require no manual step.
- **No new required environment variables.** Pull the new image or replace the binary and restart; migrations apply automatically.

### Added

- **Consumed dispositions and history.** Mark items as **Used**, **Spoiled**, or **Missing**, scan spoiled items with a Consume-mode toggle, and review or restore recent consumption from a product's collapsible **Consumed History**.
- **Location audit freshness.** Locations now show when they were last audited, flag overdue audits on populated locations, summarize overdue storage areas on `/locations`, and offer a one-click **Audit** button that opens the Scanner with that location selected. Configure the household audit cadence—default `90` days, or `0` to disable reminders—under **Settings → General**.
- **Shopping price hints.** Shopping List cards now show the last paid price and store, plus a quiet "Cheaper at" nudge when another store's recent price is at least 10% lower. Add to Cart and Add Details also show Last and Lowest price references beneath the price field.

### Changed

- **Rename Scanner `Inventory` tab to `Audit`.** Renamed the fifth mode tab in **Scan** from **Inventory** to **Audit** to match **Location to Audit** and the **Audit** actions across Locations views without affecting saved scanner preferences.

## [1.8.0] - 2026-12-08

1.8.0 focuses on making everyday inventory edits feel consistent and fast. Product detail now uses one Add Item modal and a unified editor for every field, with variant creation and editing in a dedicated modal that supports mobile barcode scanning, UPC lookup, and multi-barcode pack quantities. Scanner feedback is also reworked: decoded barcodes get corner-bracket lock-on highlights, a softer chime with haptic tap, and a brief hold before the camera closes. Existing self-hosted deployments require no migration; pull the new image or replace the binary and restart.

### Upgrade notes

- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.

### Changed

- **Consistent product detail workflows.** Replaced Quick Add Item with a product-scoped Add Item modal, unified single- and multi-item editing across all fields (variant, location, dates, store, price, and notes), standardized variant creation/editing into a modal with mobile 1D barcode scanning, UPC lookup, and multi-barcode pack quantities, and aligned bulk actions, selection highlights, and Consume Undo toasts with the rest of the app.
- **Crisp spatial barcode scan feedback.** Replaced the full-frame green scanner flash with corner-bracket lock-on highlights directly over decoded barcodes (with a center-reticle fallback), cleaner input-bar check confirmation, a soft two-note chime with haptic tap, and a brief 220ms visual hold before Purchase or barcode modal capture collapses the camera.

## [1.7.1] - 2026-12-07

1.7.1 lets households choose an IANA timezone under **Settings → General** so daily notification digests are evaluated in local time instead of the server container's timezone. It also introduces the public `itemized/app` Go package for embedding isolated instances in other applications, with operator-managed LLM configuration, injectable HTTP clients, and browser-PDF-only printing for embedders. Existing self-hosted deployments require no migration; pull the new image or replace the binary and restart.

### Upgrade notes

- Adds an optional `timezone` Instance Configuration setting under **Settings → General**; leaving it blank keeps the existing container `TZ` behavior.
- **No manual migration steps or new required environment variables.** The public `itemized/app` package is additive and does not affect existing deployments. Pull the new image or replace the binary and restart.

### Added

- **Household notification timezone.** Set an IANA timezone under Settings → General so daily digests are evaluated in your local zone instead of the server's container timezone.
- **Operator-managed deployments.** The new public `itemized/app` Go package lets external applications embed isolated Itemized instances with programmatic Base URL, HTTP clients, operator-managed LLM configuration, and on-demand notification scheduling.
- **Browser-PDF-only printing.** Embedders can disable network printers entirely, restricting label printing to `browser_pdf` and blocking outbound printer connections even for legacy printer records.

## [1.7.0] - 2026-12-06

1.7.0 adds adjustable shopping-list quantities, so household members can request more units than the low-stock minimum and see those needs sync across devices. It also broadens unknown-barcode lookup to all Open Facts databases (food, products, beauty, and pet food), pauses the Scan camera automatically during Purchase lookup and entry, and lets operators enable AI classification and receipt matching in demo mode through `LLM_*` variables. The additive SQLite migration `014_shopping_list_quantity.sql` applies automatically; no manual steps or new required environment variables are needed.

### Upgrade notes

- Adds an additive SQLite migration (`014_shopping_list_quantity.sql`); existing products default to no custom quantity and no manual steps are required.
- Setting `LLM_PROVIDER` with `LLM_MODEL` and/or `LLM_RECEIPT_MODEL` alongside `DEMO_MODE=true` enables read-only LLM features with a 5-requests-per-minute per-IP rate limit; unconfigured demo instances remain unchanged.

### Added

- **Adjustable shopping-list quantities.** Use the new **Need [- N +]** stepper on Shopping List cards to request more units than the low-stock minimum, or step a manually added item down to `0` to remove it, with changes synced across household devices and cleared automatically on purchase.

### Changed

- **Demo mode banner and optional AI features.** The demo reset countdown now spans the very top of the window above the logo and header on desktop and mobile, and operators can enable AI UPC classification, bulk reclassification, and receipt matching in demo mode by setting `LLM_*` environment variables while API keys and base URLs stay hidden.
- **Broader retail barcode lookup.** Unknown barcodes now query all Open Facts databases—OpenFoodFacts, OpenProductsFacts, OpenBeautyFacts, and OpenPetFoodFacts—and the scanner banner names the source database.
- **Purchase camera auto-pause.** The Scan drawer's live camera now pauses automatically during Purchase lookup and data entry, then resumes after you submit so the next item is ready to scan.

## [1.6.3] - 2026-12-05

1.6.3 is a Home Assistant documentation and polish release. It adds a dedicated Home Assistant App self-hosting guide and an `itemized-hass` integration guide, surfaces Home Assistant in the README deployment options, and reframes the REST sensor and blueprint guides as zero-HACS alternatives. It also fixes manual pairing-code entry in the Home Assistant panel so submitting a code at `/pair` no longer resets the page or ignores invalid codes during in-app navigation. No migration or configuration changes are required; pull the new image or replace the binary and restart.

### Upgrade notes

- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.

### Added

- **Home Assistant App and integration documentation.** Added the [Home Assistant App self-hosting guide](docs/self-hosting/home-assistant.md) and [Home Assistant integration guide](docs/configure/home-assistant.md) for `itemized-hass`, added Home Assistant to the deployment options table in `README.md`, and reframed the REST sensor and blueprint guides as zero-HACS alternatives.

### Fixed

- **Home Assistant panel manual pairing code entry.** Kept the parent properties subscription stable across in-app navigations and reset pairing page state across code changes so submitting a code at `/pair` no longer snaps back to code entry or ignores invalid codes.

## [1.6.2] - 2026-12-05

1.6.2 adds browser-mediated pairing for Home Assistant and other integrations, letting a client request a one-time code that you approve at `/pair/<code>` to mint a standard revocable `itm_...` Personal API Token without manual copy-paste. It also adds an authenticated `GET /api/events` SSE stream for real-time inventory and shopping-list invalidation, and polishes the Home Assistant Ingress experience with internal App URL and HACS helpers, notification guidance, and panel dark-mode sync. No database migration or configuration changes are required; pull the new image or replace the binary and restart.

### Upgrade notes

- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.

### Added

- **Home Assistant pairing, live event stream, and UI polish.** Add browser-mediated pairing (`/pair/:code` and `/api/auth/pairing`) for one-click Personal API Token approval, an authenticated `GET /api/events` SSE invalidation stream (`events.stream`), internal App URL and HACS helpers in Settings, Home Assistant notifications guidance, and panel dark-mode theme sync.

## [1.6.1] - 2026-12-05

1.6.1 sets up the prerequisites for the upcoming Home Assistant app, adding Home Assistant-aware authentication and deployment settings plus more predictable `BASE_URL` handling. Existing Docker, Compose, and single-binary deployments require no configuration changes; pull the new image or replace the binary and restart.

### Upgrade notes

- Adds optional `AUTH_MODE` (default `local`), `HA_TRUSTED_PROXIES` (default `172.30.32.2/32`), and `HA_APP_SLUG` environment variables, plus migration `013_home_assistant_identities.sql` (`user_identities`, `users.display_name`, `users.username`). The `itemized-ha-app` wrapper must export `AUTH_MODE=home_assistant`, `TRUST_INGRESS_HEADER=true`, `TRUST_PROXY=true`, and `HA_APP_SLUG`; non-HA deployments require no changes.
- If you set `BASE_URL` in Docker Compose or your container environment, it now overrides a Base URL previously saved in Settings; review the startup log notice and remove the stored override if it is no longer needed. Migration `012` deletes stored `settings.base_url` values containing `/api/hassio_ingress/`.
- In `AUTH_MODE=home_assistant`, any client using a legacy local session Bearer token must switch to an `itm_...` Personal API Token. Forwarded `X-Forwarded-Proto`/`X-Forwarded-Host` values are now ignored from direct peers outside `HA_TRUSTED_PROXIES`; if another proxy is listed there, it must strip client-supplied `X-Remote-User-*` and `X-Forwarded-*` headers.
- Personal API Token revocation is manual. Removing a user from Home Assistant's `system-admin` group does not revoke that user's existing itemized `itm_...` token, and tokens created before switching from `local` to `home_assistant` continue to work. Revoke tokens under **Settings → API Tokens** when removing an HA administrator or migrating an existing local install.

### Security

- **Harden Home Assistant mode authentication.** Home Assistant mode now accepts only `itm_...` Personal API Tokens as Bearer credentials, rejecting legacy local session tokens with HTTP 401, and honors forwarded host/proto headers for QR/base URLs only from peers in `HA_TRUSTED_PROXIES`.

### Added

- **Home Assistant mode.** Opt into `AUTH_MODE=home_assistant` to sign in automatically from Home Assistant Supervisor headers, sync household roles and display names from Home Assistant, and print QR labels that open inside the HA app panel.

### Fixed

- **`BASE_URL` is now authoritative over the Settings Base URL.** The `BASE_URL` environment variable overrides any Base URL saved in Settings, and the Settings field becomes read-only when it is set. Previously saved `/api/hassio_ingress/` URLs are cleaned up automatically, and new ingress URLs are rejected.

## [1.6.0] - 2026-12-04

1.6.0 adds store and price tracking across Shopping and inventory, with per-product **Price History**, normalized unit pricing, and a household currency setting. It also introduces **Match Receipt**, which uses AI to fill store and unit prices from 1–4 receipt photos before you apply them. The release applies SQLite migration `011_store_and_price_tracking.sql` automatically and adds a household `currency_code` setting (default `USD`); receipt matching is opt-in via `LLM_RECEIPT_MODEL`. It also includes defense-in-depth hardening for base path handling, relevant only to trusted reverse-proxy/ingress setups; standard deployments require no action.

### Upgrade notes

- Applies SQLite migration `011_store_and_price_tracking.sql` automatically on startup and adds the `currency_code` Instance Configuration setting (defaulting to `USD`). The migration is additive but still worth a database backup before upgrading.
- Adds an optional `LLM_RECEIPT_MODEL` environment variable / **Settings → AI & Classification → Receipt Matching Model**; existing classification-only setups require no changes.

### Security

- **Base path hardening.** Hardened validation of `BASE_URL` and trusted `X-Ingress-Path` values so protocol-relative inputs such as `//evil.com` and `/\evil.com` are rejected or normalized. This is defense-in-depth: the header is only consumed in trusted ingress/proxy configurations, and a correctly configured reverse proxy does not forward attacker-controlled values. Standard deployments require no action.

### Added

- **Match Receipt.** Attach 1–4 receipt photos from the Shopping **In Cart** toolbar to match the store and unit prices onto staged items, review or reassign unmatched receipt lines, and apply the edits in one step.
- **Store and price tracking.** Track purchase stores and minor-unit prices across Shopping and inventory, rename Store Layouts to **Stores** with quick inline creation, configure household currency under Settings → General, and view per-product **Price History** with normalized unit pricing.

## [1.5.1] - 2026-12-03

1.5.1 is a small mobile polish release that fixes truncation in the Inventory status tabs on narrow phones. The `In Stock | Due Soon | Overdue | All` strip now uses proportional sizing with compact indicator dots, upgrading to numeric count pills on wider screens. No migration or configuration changes are required.

### Upgrade notes

- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.

### Fixed

- **Mobile inventory status tab truncation.** Replaced equal-width columns on the mobile `In Stock | Due Soon | Overdue | All` tab strip with proportional flex sizing and compact amber/rose indicator dots on narrow phones (upgrading to numeric count pills on wider screens) so labels no longer truncate.

## [1.5.0] - 2026-12-03

1.5.0 focuses on navigation and shopping clarity: mobile Inventory and Shopping switches now live in the top header, contextual actions move to a dedicated bottom dock, and Inventory status filters gain removable chips. The Shopping **List** tab gains a unified toolbar with Store Layouts management, while **Add to Cart**, **Quick +N**, **Needs Details**, and **New/Edit Store** controls are clearer and more responsive. Self-hosters can upgrade in place; no migration or new environment variables are required.

### Upgrade notes

- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.

### Changed

- **Grounded mobile navigation, List-focused docks, Store Layouts management, Scan naming, and semantic action colors.** Replaced the mobile bottom-left navigation toggle with text-only `Inventory` (indigo underline) and `Shopping` (emerald underline with active count pill) tabs inside the mobile top header on Inventory and Shopping Mode, added mobile status pills (`In Stock`, `Due Soon`, `Overdue`, `All`) matched in height to Shopping Mode's tabs plus removable filter chips on Inventory lists, unified Shopping Mode's `List` tab into one filter + gear (`/shopping/stores` Store Layouts management screen) + solid indigo `+ Add to List` toolbar alongside cohesive `In Cart` and `Put Away` toolbars, dedicated the mobile bottom dock purely to contextual actions (full-width `Scan` on Inventory/subpages, 50/50 `Scan` + `In Cart`/`Finish`/`Done` on Shopping Mode, stacked 2-action tiles on bulk selection, and hidden on Settings, Store Layouts, and Help), preserved last inventory views, scroll offsets, and list checkboxes across product drill-ins, renamed `Scan / Action` to **Scan**, and unified emerald, amber, indigo, and rose action colors app-wide.
- **Clearer Shopping List and In Cart actions.** On `/shopping`, **Add to Cart** is now the primary action opening the upfront details modal, **Quick +N** stages the remaining needed quantity with defaults (hidden once captured), **Needs Details** cards use a single **Add Details** button, and **New Store** uses a solid secondary border matching **Edit Store**.
- **Responsive Shopping store bar and Edit Store icon.** **Edit Store** now uses a pencil icon matching other edit buttons and collapses to an icon-only button on smaller screens so **New Store** stays spelled out on a single row.

## [1.4.0] - 2026-12-02

1.4.0 brings the Shopping List and Shopping Mode views together into one synced `/shopping` workspace with **List**, **In Cart**, and **Put Away** stages, one-tap **Add to Cart** check-offs, and automatic scan-to-enrich merging. It also adds direct removal of manually added list items, makes In Cart counts consistent across the tab header, mobile dock, and sidebar, and hardens cart writes against mismatched product variants. Self-hosters should note that startup runs an automatic SQLite migration and that the legacy `/api/shopping/sessions/*` endpoints are removed.

### Upgrade notes

- Runs SQLite migration `010_unify_shopping.sql` to migrate active session carts, `shopping_list_pending` rows, dismissals, and untransferred committed items into unified household tables, and removes the legacy `/api/shopping/sessions/*` endpoints (`/api/shopping-list*` remains compatible for Home Assistant and shortcuts). This migration is irreversible, so back up your SQLite database file before upgrading.

### Added

- **Remove manual items from Shopping List.** Manually added items on the Shopping **List** tab now display a delete icon right next to the compact hide icon in the top-right corner of the card, matching **In Cart** card controls so you can unpin them directly without leaving Shopping.

### Changed

- **Unified `/shopping` workflow, `Add to Cart` staging, and cart enrichment.** Combined the Shopping List and Shopping Mode views into one synced `/shopping` workspace (`List`, `In Cart`, `Put Away`) with store layout sorting, one-tap **Add to Cart** check-offs flagged as **Needs details**, automatic scan-to-enrich merging, and a context-aware **Scan / Action** purchase destination toggle.

### Fixed

- **Consistent In Cart navigation counts.** Count staged cart entries rather than summed unit quantities in `/api/shopping` `counts.in_cart`, the Shopping mobile bottom dock (`In Cart (N)`), and the sidebar `Shopping` badge so they match the top `In Cart` tab header for multi-unit items.
- **Reject mismatched cart variants.** Staging or editing an In Cart item now rejects a `variant_id` that belongs to a different product, preventing items from being linked to another product's variant before they are committed to inventory.

## [1.3.0] - 2026-12-02

This release unifies list actions across desktop and mobile with consistent multi-select checkboxes, context-aware inline Quick Actions (`Consume` and `Mark Bought`), a `More`-grouped bulk action bar, and a mobile bottom dock takeover. It also introduces layout-less Shopping List check-off and `"Ready to put away"` staging, alongside reverse-proxy subpath and Home Assistant Ingress deployment support. For automations and integrations, 1.3.0 adds Home Assistant blueprints plus new shopping-list, item-listing, product-name resolution, and integration-discovery API endpoints.

### Upgrade notes

- **Automatic SQLite Migration 009.** Adds the `shopping_list_pending` table automatically on startup; existing shopping-list and summary behavior is unchanged until check-off is used.
- **Optional `BASE_PATH` and `TRUST_INGRESS_HEADER` environment variables.** Defaults are `/` and `false`, so existing root-path (`/`) installations need no changes. Static-subpath operators should set `BASE_URL` to the public URL including the subpath and may configure their proxy to preserve or strip the prefix; Home Assistant Ingress operators should enable `TRUST_INGRESS_HEADER` only behind a trusted proxy and keep a stable direct `BASE_URL` for printed labels.
- **Optional Home Assistant blueprints.** To use the new automation blueprints, copy `integrations/home-assistant/packages/itemized_rest_commands.yaml` into your Home Assistant packages directory, add `itemized_auth_header` to `secrets.yaml`, and import the blueprints through My Home Assistant.

### Added

- **Shopping List check-off and put-away.** Check items off directly on the Shopping List, review a "Ready to put away" queue, and put purchases away with a chosen location, due date, notes, and label mode — no store layout required.
- **Subpath and Home Assistant Ingress deployments.** Run the same image at `/`, beneath a static public subpath such as `/itemized`, or behind Home Assistant Ingress with a dynamic prefix — assets, routing, cookies, redirects, the PWA, and printed labels stay correct without a rebuild.
- **Home Assistant blueprints.** Import automation blueprints for actionable expiration alerts with Consumed and Snooze buttons, plus a grocery-trip reminder that lists your shopping list when you enter a store zone.
- **Shopping-list check-off and put-away API.** Check products off or back on from Home Assistant or other API clients, then put purchased units away later into real inventory with explicit location, dates, notes, and labels.
- **Read-only product-name resolution.** Resolve spoken or typed product names into ranked candidates with ambiguity metadata for Home Assistant Assist and iOS Shortcuts via `GET /api/resolve?q=...`.
- **API item reads and integration discovery.** Filter individual inventory units with `GET /api/items`, target the next-due unit through `next_item_id` in `GET /api/summary`, and let integrations detect supported features with `GET /api/integrations`.

### Changed

- **Unified list actions and mobile bulk bar.** Checkboxes across every inventory list and the Shopping List now consistently select items for bulk actions (`Mark Bought`, `Consume`, `Add to Shopping List`, `Remove from List`, `Merge`, `Reclassify`, and `Delete Product`), with one-tap `Consume` and `Mark Bought` inline Quick Actions, a `More` overflow menu, and a mobile bottom navigation dock takeover during selection.

## [1.2.5] - 2026-11-30

This is a maintenance release to update our release process.

### Upgrade notes

- **No manual migration steps or new required environment variables.** Pull the new image or replace the binary and restart.

### Changed

- **Streamlined release packaging.** Switched release notes and container tagging to curated changelogs with automated pre-release verification.

## [1.2.4](https://github.com/itemizedapp/itemized/compare/v1.2.3...v1.2.4) (2026-11-29)


### Code Refactoring

* support resilient batch label printing and shopping mode cancellation protection ([3e098c7](https://github.com/itemizedapp/itemized/commit/3e098c7011c77db488548fb368a446274b213214))

## [1.2.3](https://github.com/itemizedapp/itemized/compare/v1.2.2...v1.2.3) (2026-11-29)


### Bug Fixes

* add timeout resilience and split recovery for LLM reclassification batches ([80ba25f](https://github.com/itemizedapp/itemized/commit/80ba25fcaa1ce09d5e40efbeeda51263f1a43313))

## [1.2.2](https://github.com/itemizedapp/itemized/compare/v1.2.1...v1.2.2) (2026-11-29)


### Code Refactoring

* align shopping purchase modal scan flow with scanner drawer purchase mode ([7569638](https://github.com/itemizedapp/itemized/commit/7569638305d24e68fc85bd248de4e64f0515a739))

## [1.2.1](https://github.com/itemizedapp/itemized/compare/v1.2.0...v1.2.1) (2026-11-29)


### Bug Fixes

* auto-start camera for shopping mode scanners on mobile devices ([9ee4537](https://github.com/itemizedapp/itemized/commit/9ee45373f7d9c0b46d16f786707af1bfc8b61db0))

## [1.2.0](https://github.com/itemizedapp/itemized/compare/v1.1.0...v1.2.0) (2026-11-29)


### Features

* add shopping mode with store layouts and real-time session streaming ([c1ed7f3](https://github.com/itemizedapp/itemized/commit/c1ed7f38f1b7af728d92f34fc5911e22d905a19b))


### Bug Fixes

* prevent iOS settings horizontal scroll overflow caused by native select controls ([0a8d8c1](https://github.com/itemizedapp/itemized/commit/0a8d8c1a59a3ac68dceb335b4fdb3be51237576a))

## [1.1.0](https://github.com/itemizedapp/itemized/compare/v1.0.1...v1.1.0) (2026-11-29)


### Features

* hide unused printer media type for non-brother and non-tspl drivers ([2d7d7d3](https://github.com/itemizedapp/itemized/commit/2d7d7d3559d32a43f90fe12ec7f029135f4fe9c4))


### Bug Fixes

* prevent horizontal overflow and clipping in label settings on mobile and desktop ([b1421aa](https://github.com/itemizedapp/itemized/commit/b1421aa6c7c65ee7b95539ad5b86b33d52401526))


### Code Refactoring

* intercept API requests in Playwright to remove demo banners from documentation screenshots ([c0363b0](https://github.com/itemizedapp/itemized/commit/c0363b0300f531be571f392411578543e8fdd890))

## [1.0.1](https://github.com/itemizedapp/itemized/compare/v1.0.0...v1.0.1) (2026-11-29)


### Documentation

* update documentation and README with push notifications and universal label printing details ([c177b44](https://github.com/itemizedapp/itemized/commit/c177b4478210172022c4c02a3e2e7e098fa7d31f))


### Code Refactoring

* improve push notification target matching, mobile layout, and scroll restoration ([334e888](https://github.com/itemizedapp/itemized/commit/334e8889ef5cfcb5120045d930596bc484452f58))

## [1.0.0](https://github.com/itemizedapp/itemized/compare/v0.15.1...v1.0.0) (2026-11-28)


### Features

* add dedicated detect-media endpoint for IPP printers ([c57fafd](https://github.com/itemizedapp/itemized/commit/c57fafd9f27a773e6804f90eea4f1e6709fc01f6))
* implement universal label printing with multi-vendor printer drivers and visual label designer ([291d848](https://github.com/itemizedapp/itemized/commit/291d848bd2bd1f68144dd38eea0a3d7114fb3d75))
* support batch PDF generation and URLs for browser label printing workflows ([e2e8b63](https://github.com/itemizedapp/itemized/commit/e2e8b6316ef0855614673fef35a064c0c9aa512b))


### Miscellaneous Chores

* release 1.0.0 ([08e1333](https://github.com/itemizedapp/itemized/commit/08e13330e0a876107d25f821798190e7b9a52c3f))

## [0.15.1](https://github.com/itemizedapp/itemized/compare/v0.15.0...v0.15.1) (2026-11-28)


### Miscellaneous Chores

* trigger release ([d79378a](https://github.com/itemizedapp/itemized/commit/d79378ad7d395ab5f34358bbb5eae630e8bea4e4))

## [0.15.0](https://github.com/itemizedapp/itemized/compare/v0.14.2...v0.15.0) (2026-11-28)


### Features

* add personal API tokens and Home Assistant summary endpoint ([73ca975](https://github.com/itemizedapp/itemized/commit/73ca975384613b92ef9e54eec056decf39c23883))
* add PWA web push notifications and daily digest scheduler ([40c9c1a](https://github.com/itemizedapp/itemized/commit/40c9c1a75189645ac913e967f5e1c6863e9b06ca))
* add quick-consume endpoint and frontend action for products ([9351608](https://github.com/itemizedapp/itemized/commit/935160808526614686410fe5f97f9c9f5d375f5a))


### Bug Fixes

* improve mobile section navigation accessibility label and update tests and a11y script ([1829807](https://github.com/itemizedapp/itemized/commit/1829807115d329f32409eb7a50b7583d3f2ec815))
* type fetchMock parameter in SettingsPage test ([4bb4be7](https://github.com/itemizedapp/itemized/commit/4bb4be71e0176eb48e15dc1e043d7afd377c2e3c))
* update desktop table column header hover contrast for light mode ([820cef1](https://github.com/itemizedapp/itemized/commit/820cef169468779d298773d8468b9a005c7f1a56))


### Code Refactoring

* organize settings panels into modular subcomponents and update documentation ([8358adc](https://github.com/itemizedapp/itemized/commit/8358adc3fb12a1bcf17bfef0ff88a380fa9ecf6b))

## [0.14.2](https://github.com/itemizedapp/itemized/compare/v0.14.1...v0.14.2) (2026-11-28)


### Bug Fixes

* match document root background to header for seamless iOS PWA status bar ([0d6988b](https://github.com/itemizedapp/itemized/commit/0d6988bbea5a120a22841ccf4df735c784d46154))

## [0.14.1](https://github.com/itemizedapp/itemized/compare/v0.14.0...v0.14.1) (2026-11-28)


### Bug Fixes

* set ios pwa status bar style to default in index.html ([7b9fc68](https://github.com/itemizedapp/itemized/commit/7b9fc68ea63a095d3c0f72656f9d7d3470e70b67))

## [0.14.0](https://github.com/itemizedapp/itemized/compare/v0.13.0...v0.14.0) (2026-11-28)


### Features

* add server-side sorting for all inventory table columns and update UI controls ([7ac185c](https://github.com/itemizedapp/itemized/commit/7ac185ce47359d550707dadd1776446109becea3))
* add support for light, dark, and system user theme preferences ([c70e9b5](https://github.com/itemizedapp/itemized/commit/c70e9b5657553493062e94ad9ab2ae54c2407680))
* ignore QR codes during live camera scanning in purchase mode and variant scan (manufacturers like to put these next to the UPC barcode) ([7ed408a](https://github.com/itemizedapp/itemized/commit/7ed408a45f9428ea4c3258a1aa17e1d22ea74c9e))
* improve number input editing with expression support (e.g. "500/4" resolves to "125") and fixed empty-to-zero snap ([53ad2b0](https://github.com/itemizedapp/itemized/commit/53ad2b02c815b529b1241f2b0e60f3b3ed641db8))
* prevent reopening already opened items across api and ui ([214b253](https://github.com/itemizedapp/itemized/commit/214b25349eab6587a217997e8a294a770d9a5689))
* simplify default scanner input placeholder ([1bcf184](https://github.com/itemizedapp/itemized/commit/1bcf184b000609a7d0a1c8ecedbd878a5bd41149))


### Bug Fixes

* correct display issue for variants with no barcodes and handle item notes ([8474e07](https://github.com/itemizedapp/itemized/commit/8474e074ca686e7d1d5b2dc889ca9e191e7a1817))
* reset purchase quantity and transient form fields on new purchase or scan mode switch ([174f1cb](https://github.com/itemizedapp/itemized/commit/174f1cb68d1527ee4f98e525444212d41abeb14d))

## [0.13.0](https://github.com/itemizedapp/itemized/compare/v0.12.0...v0.13.0) (2026-11-27)


### Features

* add QR quick action screen and update SPA routing for QR links ([38bd216](https://github.com/itemizedapp/itemized/commit/38bd216101332f06d21efc7dbc4812283085478a))


### Bug Fixes

* added guard to a11y targetPath ([a6bdceb](https://github.com/itemizedapp/itemized/commit/a6bdcebbb0bdfc65fad4cfe79d35c6733238f23c))
* align inline freezer create icon and label in HierarchySelect ([7c46d84](https://github.com/itemizedapp/itemized/commit/7c46d84e4ba9a868b3c44debea3c1ee5ed220ab8))
* implement shared inventory cache invalidation to fix stale product data on update ([19d1a87](https://github.com/itemizedapp/itemized/commit/19d1a87e9b8446cb2e88715b91eafd962475ca9b))


### Code Refactoring

* use jsdom for html parsing in doc utilities and add security checks to static server ([fdbd319](https://github.com/itemizedapp/itemized/commit/fdbd3197705f9cdf3014b66cc9dd4d35a7910dc7))

## [0.12.0](https://github.com/itemizedapp/itemized/compare/v0.11.0...v0.12.0) (2026-11-27)


### Features

* add onboarding starter taxonomy endpoint and reduce new user friction ([30eeb93](https://github.com/itemizedapp/itemized/commit/30eeb937fe6780f6240d29b2a755c10ce1576678))

## [0.11.0](https://github.com/itemizedapp/itemized/compare/v0.10.1...v0.11.0) (2026-11-27)


### Features

* omit label printing UI elements when no enabled printers exist ([4f8ddca](https://github.com/itemizedapp/itemized/commit/4f8ddca39ae301c623a62d52eb72a35a32c15f80))

## [0.10.1](https://github.com/itemizedapp/itemized/compare/v0.10.0...v0.10.1) (2026-11-27)


### Bug Fixes

* handle logout redirect and state cleanup without requiring page reload ([a4dfe5f](https://github.com/itemizedapp/itemized/commit/a4dfe5f41b9b4ae0bbbbc8c63c20a7f335b8d17e))


### Code Refactoring

* rebalance documentation categories and paths ([58a02b1](https://github.com/itemizedapp/itemized/commit/58a02b1359f5f3540b697690b5e1f237356484c2))
* reorganize documentation into get-started, configure, use, and self-hosting categories ([477ac16](https://github.com/itemizedapp/itemized/commit/477ac16e736cfeff34bea925f1962776823cf428))

## [0.10.0](https://github.com/itemizedapp/itemized/compare/v0.9.1...v0.10.0) (2026-11-27)


### Features

* trigger Cloudflare Pages rebuild on release and pass secrets to workflow ([f4bd8a6](https://github.com/itemizedapp/itemized/commit/f4bd8a63fe16019ecdfb965b5bf7b31c31c2ec13))

[Unreleased]: https://github.com/itemizedapp/itemized/compare/v1.27.1...HEAD
[1.27.1]: https://github.com/itemizedapp/itemized/compare/v1.27.0...v1.27.1
[1.27.0]: https://github.com/itemizedapp/itemized/compare/v1.26.0...v1.27.0
[1.26.0]: https://github.com/itemizedapp/itemized/compare/v1.25.0...v1.26.0
[1.25.0]: https://github.com/itemizedapp/itemized/compare/v1.24.0...v1.25.0
[1.24.0]: https://github.com/itemizedapp/itemized/compare/v1.23.0...v1.24.0
[1.23.0]: https://github.com/itemizedapp/itemized/compare/v1.22.0...v1.23.0
[1.22.0]: https://github.com/itemizedapp/itemized/compare/v1.21.0...v1.22.0
[1.21.0]: https://github.com/itemizedapp/itemized/compare/v1.20.2...v1.21.0
[1.20.2]: https://github.com/itemizedapp/itemized/compare/v1.20.1...v1.20.2
[1.20.1]: https://github.com/itemizedapp/itemized/compare/v1.20.0...v1.20.1
[1.20.0]: https://github.com/itemizedapp/itemized/compare/v1.19.1...v1.20.0
[1.19.1]: https://github.com/itemizedapp/itemized/compare/v1.19.0...v1.19.1
[1.19.0]: https://github.com/itemizedapp/itemized/compare/v1.18.0...v1.19.0
[1.18.0]: https://github.com/itemizedapp/itemized/compare/v1.17.1...v1.18.0
[1.17.1]: https://github.com/itemizedapp/itemized/compare/v1.17.0...v1.17.1
[1.17.0]: https://github.com/itemizedapp/itemized/compare/v1.16.0...v1.17.0
[1.16.0]: https://github.com/itemizedapp/itemized/compare/v1.15.0...v1.16.0
[1.15.0]: https://github.com/itemizedapp/itemized/compare/v1.14.1...v1.15.0
[1.14.1]: https://github.com/itemizedapp/itemized/compare/v1.14.0...v1.14.1
[1.14.0]: https://github.com/itemizedapp/itemized/compare/v1.13.0...v1.14.0
[1.13.0]: https://github.com/itemizedapp/itemized/compare/v1.12.0...v1.13.0
[1.12.0]: https://github.com/itemizedapp/itemized/compare/v1.11.1...v1.12.0
[1.11.1]: https://github.com/itemizedapp/itemized/compare/v1.11.0...v1.11.1
[1.11.0]: https://github.com/itemizedapp/itemized/compare/v1.10.0...v1.11.0
[1.10.0]: https://github.com/itemizedapp/itemized/compare/v1.9.0...v1.10.0
[1.9.0]: https://github.com/itemizedapp/itemized/compare/v1.8.0...v1.9.0
[1.8.0]: https://github.com/itemizedapp/itemized/compare/v1.7.1...v1.8.0
[1.7.1]: https://github.com/itemizedapp/itemized/compare/v1.7.0...v1.7.1
[1.7.0]: https://github.com/itemizedapp/itemized/compare/v1.6.3...v1.7.0
[1.6.3]: https://github.com/itemizedapp/itemized/compare/v1.6.2...v1.6.3
[1.6.2]: https://github.com/itemizedapp/itemized/compare/v1.6.1...v1.6.2
[1.6.1]: https://github.com/itemizedapp/itemized/compare/v1.6.0...v1.6.1
[1.6.0]: https://github.com/itemizedapp/itemized/compare/v1.5.1...v1.6.0
[1.5.1]: https://github.com/itemizedapp/itemized/compare/v1.5.0...v1.5.1
[1.5.0]: https://github.com/itemizedapp/itemized/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/itemizedapp/itemized/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/itemizedapp/itemized/compare/v1.2.5...v1.3.0
[1.2.5]: https://github.com/itemizedapp/itemized/compare/v1.2.4...v1.2.5
