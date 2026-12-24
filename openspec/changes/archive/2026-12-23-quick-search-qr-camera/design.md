# Design

## Context

See [proposal.md](./proposal.md) for motivation and user-facing scope.

Today:
- `QuickSearchContent` (`web/src/components/QuickSearch.tsx`), shared by `QuickSearchModal` (`web/src/components/Layout.tsx`) and `SearchPage` (`web/src/pages/SearchPage.tsx`), only queries `GET /api/products?status=all&q=...`. It ignores itemized QR URLs (`/go/{i,p,l}/{token}`), bare legacy UUIDs, and has no camera input. Pressing `Enter` is also a no-op when `products.length === 0` (which happens if an HID scanner sends `Enter` before the async search resolves).
- `BarcodeScanner` (`web/src/components/BarcodeScanner.tsx`) already owns the full live decoding stack (`BarcodeDetector` + self-hosted ZXing-WASM fallback, rear camera preference, torch toggle, lens selector, reticle/spatial lock-on overlay, audio/haptic feedback, HTTPS guidance, and leading-zero barcode debounce), but wraps it with its own `<form>`, input, and `Go` button.
- `GET /api/products?q=...` (`internal/api/catalog.go`) only runs barcode lookup when `domain.IsBarcodeQuery(q)` is true (8–14 ASCII digits). Non-8–14-digit barcodes (e.g., Code128/Code39 or 6–7 digit codes) fall through to fuzzy text search, unlike `POST /api/scan/resolve` (`internal/api/workflows.go`).
- `qrPathRegex` and `uuidRegex` in `internal/api/workflows.go` define the canonical QR URL and bare UUID formats accepted by the backend.

## Goals / Non-Goals

**Goals:**
- Unify QR URL, bare legacy UUID, and custom barcode lookup behavior between Quick Search (modal & `/search`) and `Scan`.
- Reuse the existing live camera/decoding engine from `BarcodeScanner` without duplicating decode logic or regressing existing `Scan`, `BarcodeScanModal`, or `ShoppingPage` behavior.
- Guarantee zero redirect loops on `/search?q=...` and clean camera stream teardown on toggle-off, close, `Escape`, and unmount.
- Keep routing subpath-safe via React Router navigation callbacks (`appBasePath` handled automatically).

**Non-Goals:**
- Modifying the inline `Filter products...` input on Inventory list views (`web/src/pages/ProductsPage.tsx`).
- Auto-starting the camera in Quick Search or introducing a new camera-preference setting for Quick Search (it is always OFF by default).
- Auto-navigating straight to `/products/:id` when a retail/custom barcode is scanned in Quick Search (results are displayed so the user picks the product).
- Changing `POST /api/scan/resolve`, database schema, or `ScannerDrawer` / `BarcodeScanModal` defaults.

## Decisions

### 1. Shared client-side QR URL and UUID parsing helper (`web/src/utils/qrNavigation.ts`)
- Mirror `qrPathRegex` (`/(?:^|\/)go\/([ipl])\/([0-9a-f-]+)(?:[/?#]|$)/i` — specifically `/\/go\/([ipl])\/([0-9a-f-]+)(?:[/?#]|$)/i` matching `internal/api/workflows.go`) and `uuidRegex` (`/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`).
- Export pure helpers:
  - `parseItemizedQrTarget(raw: string): { kind: "i" | "p" | "l"; token: string; path: string } | null`
  - `isBareUuid(raw: string): boolean`
  - `qrPathFromScanResolution(resolved: ScanResolution): string | null` (mapping `item` → `/go/i/${item.id}`, `product` → `/go/p/${product.id}`, `location` → `/go/l/${location.id}`).
- **Why**: Keeps Quick Search client-side matching identical to backend scan resolution so QR URLs on any hostname or subpath prefix (e.g., `https://my.itemizedapp.com/go/i/<legacy-uuid>` or `/itemized/go/l/3`) resolve instantly without waiting on a network round-trip.
- **Alternative considered**: Sending every typed query through `POST /api/scan/resolve`. Rejected because it adds unnecessary API calls on every keystroke and introduces latency before `Enter` from an HID scanner can navigate.

### 2. Extract reusable live camera viewfinder from `BarcodeScanner.tsx`
- Split the camera stream lifecycle, `BarcodeDetector` / ZXing-WASM decoding loop, torch/lens controls, reticle/spatial lock-on overlay, audio/haptic feedback, debounce, and error banners into a reusable `BarcodeCameraViewfinder` component (exported from `BarcodeScanner.tsx` or a sibling file so imports stay clean).
- Keep `BarcodeScanner` as a thin wrapper rendering its existing `<form>` + `BarcodeCameraViewfinder` with identical props, refs (`focusInput`), test IDs, and default behavior.
- **Why**: Shares 100% of the hardened camera decoding stack while keeping Quick Search's combobox header, keyboard navigation, and single-`X` semantics intact.
- **Alternative considered**: Embedding `BarcodeScanner` directly inside Quick Search. Rejected because `BarcodeScanner` renders a duplicate input field, `Go` button, and form wrapper that conflict with Quick Search's combobox and modal header layout.

### 3. Quick Search state machine and navigation behavior
- Add `onNavigate?: (path: string) => void` to `QuickSearchContentProps` and `QuickSearchModalProps`:
  - `Layout.tsx` closes the modal (clearing `query` and turning camera off) and calls `navigate(path)`.
  - `SearchPage.tsx` calls `navigate(path)`.
- Camera toggle state lives inside `QuickSearchContent` initialized to `false` (never reading `shouldAutoStartCamera()`). In `QuickSearchModal`, unmount / close resets `cameraEnabled` to `false` and `query` to `""`.
- **When `trimmedQuery` matches an itemized QR URL**:
  - Disable the `useQuery(["quick-search", ...])` request (`enabled: hasQuery && !qrTarget`).
  - Render a single highlighted, keyboard-selectable top `role="option"` row showing the localized action label for `i` / `p` / `l` and the extracted `/go/{i,p,l}/{token}` path.
  - Pressing `Enter` or clicking that option calls `onNavigate(qrTarget.path)` directly with zero network wait.
  - Do NOT auto-navigate inside `useEffect` / `onChange`, preventing manual edit hijacking and `/search?q=<qr-url>` Back-button redirect loops.
- **When `trimmedQuery` is a bare UUID and the user presses `Enter` (or camera scans a bare UUID)**:
  - Call `POST /api/scan/resolve` with `{ input: raw }`.
  - Use a request sequence ref to ignore stale responses if the user changes the query or closes the modal while resolving.
  - If `qrPathFromScanResolution(resolved)` returns a path, call `onNavigate(path)`.
  - If `kind === "unknown"` (or error), set a local `uuidUnmatched` state tied to that query string so Quick Search shows `"No products match this search."`.
  - While the UUID query is merely typed/displayed without submitting, existing `GET /api/products` behavior still stays quiet (or is skipped on bare UUID so it does not falsely flash `"No products match this search."` before `Enter`; pressing `Enter` or clicking a resolve option triggers resolution).
- **When the camera decodes a value**:
  - Ignore if a lock-on navigation hold is already pending (`decodeLocked = true`).
  - If `parseItemizedQrTarget(code)` matches: hold briefly (~220ms matching `BarcodeScanModal`'s `MODAL_CAPTURE_HOLD_MS` so the spatial lock-on badge is visible), stop the camera, and invoke `onNavigate(target.path)`. Clear any pending timer on unmount, modal close, or manual camera toggle.
  - Else if `isBareUuid(code)`: hold briefly, stop the camera, and run the same `POST /api/scan/resolve` flow above.
  - Else (retail or custom barcode): hold briefly, stop the camera, set `query` to the trimmed scanned code via `onQueryChange(code)`, and let the normal `GET /api/products?status=all&q=...` query display matching product(s) (or `"No products match this search."` with the scanned digits still visible in the input).
- **Header layout**:
  - Modal mode: keep the input (`min-w-0 flex-1`), add the compact camera toggle button (`aria-pressed={cameraEnabled}`), and keep the existing single trailing `X` button in the fixed rightmost slot (`Clear search` when `query.length > 0`, `Close Quick Search` when empty).
  - Page mode (`/search`): keep the input, render the camera toggle button on the right, and render the clear `X` button next to it when `query` is non-empty.

### 4. Exact `barcodes.barcode` matching in `GET /api/products` (`internal/api/catalog.go`)
- Keep the existing `domain.IsBarcodeQuery(q)` branch (8–14 digit leading-zero-normalized retail barcode lookup) unchanged.
- In the `else` branch (non-8–14-digit queries), before running `domain.NormalizeSearchQuery` + fuzzy matching, query `SELECT DISTINCT v.product_id FROM barcodes b JOIN variants v ON v.id = b.variant_id WHERE b.barcode = ?` with the trimmed `q`.
- If one or more product IDs match, return those products sorted by `p.name COLLATE NOCASE ASC` without populating `matched_variant_names` or `matched_item_names` (matching the existing barcode-query contract).
- If zero rows match, fall through cleanly to the existing fuzzy product/variant/active-item search.
- **Why**: Avoids widening `domain.IsBarcodeQuery` (which would also alter `GET /api/resolve` assumptions or break leading-zero rules) and handles arbitrary custom barcodes (Code128/Code39, alphanumeric SKUs, 6–7 digit codes) with a single indexed lookup (`barcodes.barcode` is `UNIQUE`).

## Risks / Trade-offs

- **Existing unit test assumption in `QuickSearch.test.tsx`** → The single-`X` test currently asserts `screen.getAllByRole("button")` has length `1` in an empty modal. Adding the camera toggle changes total button count to `2`, so the test should be updated to assert both buttons explicitly (camera toggle + exactly one `X` button) while keeping all clear-then-close assertions intact.
- **Pending lock-on timer after close/Escape** → If the user closes the modal or presses `Escape` during the 220ms camera lock-on hold after scanning a QR code, a stray timer could navigate after dismissal. Mitigation: store the timer in a ref and clear it in cleanup, `onClose`, and manual camera toggle off.
- **Unmatched bare UUID vs product search** → If a user types a UUID without pressing `Enter`, skipping `GET /api/products` avoids pointless fuzzy search; offering a clickable `"Look up scanned ID"` row (mirroring the QR option) ensures mouse/touch users can also resolve a pasted UUID without pressing `Enter`.
- **Subpath deployments & external hostnames** → QR labels printed with `https://old.host/go/i/42` or `/api/hassio_ingress/token/go/i/42` must navigate within the current app origin/base path. Extracting only `/go/{i,p,l}/{token}` and passing it to React Router `navigate()` guarantees safe same-origin, subpath-aware navigation without open-redirect risk.
- **Camera permission errors on HTTP** → Reusing `BarcodeCameraViewfinder` automatically inherits the existing HTTPS-required guidance and browser-unavailable error messages, while leaving manual/HID input fully usable.
