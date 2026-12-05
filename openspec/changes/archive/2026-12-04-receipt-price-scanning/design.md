# Design

## Context

See [proposal.md](proposal.md) for motivation. Itemized already stores household `currency_code`, first-class `store_layouts` (**Stores**), and optional `store_id` / `unit_price_cents` on `shopping_cart_items`, alongside an HTTP LLM client (`internal/llm/llm.go`) supporting `anthropic`, `openai`, `gemini`, and `openai-compatible` providers via key-value rows in SQLite `settings`. Previously, `llm_model` gated all LLM behavior via `Config.Enabled()`, and `invokeProvider` accepted only text prompts.

## Goals / Non-Goals

**Goals:**
- Allow administrators to assign distinct models to Product Classification (`llm_model` / `LLM_MODEL`) and Receipt Scanning (`llm_receipt_model` / `LLM_RECEIPT_MODEL`) under one shared provider, disabling either feature independently by clearing its model field.
- Parse 1–4 receipt photos alongside active cart context in a single multimodal LLM request per scan across all four supported providers with zero local OCR runtime dependencies.
- Keep receipt photos strictly ephemeral in memory and discard image bytes after parsing.
- Enforce strict server-side validation on returned store IDs, cart item IDs, dates, and non-negative minor-unit prices, applying confirmed edits atomically on `shopping_cart_items`.

**Non-Goals:**
- Persisting receipt images, full receipt archival, or storing card/payment metadata.
- Auto-creating products, variants, or inventory items directly from receipt text.
- Pre-cart receipt scanning or splitting taxes/coupons as separate accounting ledger entries.

## Decisions

### 1. Independent per-feature models under the shared LLM provider
- **Decision**: Extend `llm.Config` with `ReceiptModel string` (`json:"receipt_model"`). Keep `Config.Enabled()` checking `Provider != "" && Model != ""` (driving `llm_enabled` on `/api/auth/status`), and add `Config.ReceiptEnabled()` checking `Provider != "" && ReceiptModel != ""` (driving `receipt_scan_enabled` on `/api/auth/status`). Settings keys are `llm_model` (`LLM_MODEL`) and `llm_receipt_model` (`LLM_RECEIPT_MODEL`), both sharing `llm_provider`, `llm_base_url`, and `llm_api_key`. Clearing `llm_provider` or enabling Demo Mode disables both.
- **Alternatives considered**: Separate provider/base URL/API key per feature (more settings duplication and credential management for the common single-provider case; can be revisited later if users request mixed local+cloud setups).
- **Rationale**: Users frequently want a cheap fast text model for barcode normalization/reclassify and a stronger vision model for receipt parsing under one OpenAI/Gemini/Anthropic/OpenRouter/Ollama account. Leaving either field empty acts as an explicit per-feature off switch.

### 2. Native multimodal vision adapters across all four providers
- **Decision**: Add `ReceiptImage{MIMEType string, Data []byte}` and `ParseReceipt(ctx, cfg, images, input)` in `internal/llm/receipt.go` using a multimodal `invokeProviderWithImages` helper (reusing existing base URLs, headers such as Gemini's `x-goog-api-key`, timeout settings, and sanitized error formatting):
  - `openai` & `openai-compatible`: `messages[].content` array with text part + `image_url` data URL parts (`data:<mime>;base64,...`).
  - `anthropic`: `messages[0].content` array with `type: "image"` (`source.type = "base64"`) parts + text part.
  - `gemini`: `contents[0].parts` with `inlineData` (`mimeType`, `data`) parts + `text` part and `generationConfig.responseMimeType = "application/json"`.
- **Alternatives considered**: Bundling Tesseract OCR + text LLM (adds heavy native binary dependencies to Docker/Go builds and struggles with multi-column receipt alignments and discount lines).
- **Rationale**: Modern multimodal models read distorted thermal receipts directly without extra container binaries, keeping the Docker image slim.

### 3. Ephemeral multipart upload & client-side image compression
- **Decision**: `POST /api/shopping/cart/match-receipt` accepts `multipart/form-data` (`files` field, 1–4 files, max 5 MiB/file, max 12 MiB total body via `http.MaxBytesReader` + `r.ParseMultipartForm`). Validate actual content via `http.DetectContentType` (and WebP RIFF/WEBP header check) restricting to `image/jpeg`, `image/png`, and `image/webp`. Read into `[]ReceiptImage` in RAM only (never `os.CreateTemp` or SQLite). On the frontend, `web/src/utils/imageResize.ts` downscales selected photos via Canvas (`maxEdge = 1600px`, JPEG quality `0.82`) when larger, falling back gracefully to original blobs if Canvas isn't available.
- **Rationale**: Mobile phone photos can exceed 8–12 MB each; resizing on-device cuts upload latency and API token cost while keeping server memory bounded and zero PII on disk.

### 4. Structured receipt prompt, strict validation, and unmatched line tracking
- **Decision**: Send the LLM the configured `currency_code` (and its minor-unit exponent), household `Stores` (`{id, name}`), and active `In Cart` items (`{cart_item_id, product_name, variant_name, quantity}`), instructing it to return minor-unit integers (`total_price_cents`, `unit_price_cents`), `matched_store_id` / `store_name`, `receipt_date` (`YYYY-MM-DD`), and `lines[]` (`cart_item_id`, `confidence`, `description`, `quantity`). The prompt MUST copy `quantity` only when a quantity is printed on the receipt (never from the In Cart context) and MUST leave `unit_price_cents` null unless the receipt explicitly shows a per-unit price; when no quantity is printed, the single printed price is the line total. Server-side post-processing validates every returned ID against live DB records (`null`ing unknown IDs), drops negative prices, validates `receipt_date`, computes per-unit fallback (`round(total_price_cents / quantity)`) only when a printed quantity is present, and builds deterministic `unmatched_line_indices` for any line with `cart_item_id == nil`.
- **Rationale**: Never trusting raw LLM IDs prevents foreign-key errors and hallucinated store links, while surfacing unmatched lines gives users one-click recovery when receipt abbreviations (`GV 2% MLK`) fail auto-match.

### 5. Atomic review application & single SSE broadcast
- **Decision**: Add `POST /api/shopping/cart/apply-receipt` accepting `{store_id, clear_store?, updates: [{cart_item_id, unit_price_cents}]}`. Inside one SQLite transaction, validate `store_id` (if non-null) and every `unit_price_cents` (>= 0 or `null`, returning HTTP 422 otherwise), update `store_id` (when supplied or `clear_store: true`) and `unit_price_cents` on matching `shopping_cart_items` rows without changing `details_confirmed`, then broadcast one `/api/shopping/events` update and return refreshed `ShoppingState`.
- **Rationale**: Updating 10–30 cart items in one transaction prevents N sequential network calls and N duplicate SSE broadcasts on connected devices.

### 6. Cohesive `ReceiptMatchModal` & `In Cart` toolbar entry point
- **Decision**: Show **`Match Receipt`** in the `/shopping` `In Cart` toolbar (visible on mobile and desktop when `receipt_scan_enabled && cartItems.length > 0`), leaving the 2-column mobile bottom dock (`Scan to Cart` | `Finish & Print`) untouched. Both the toolbar action and the `ReceiptMatchModal` title display a visible **Beta** badge while the feature is being refined, and the toolbar action uses the `ReceiptText` icon. `ReceiptMatchModal` follows the existing `max-w-2xl` sheet pattern (`ModalBackdrop`), offering Stage 1 (Add 1–4 photos with thumbnails/remove + Analyze Receipt) and Stage 2 (Detected/selectable Store via `StoreSelect`, per-cart-item match rows with include checkbox, confidence badge, reassignment selector from extracted lines, editable price reusing `parsePriceInputToMinorUnits` / `resolvePriceDraftOnBlur` + `Each` | `Total`, and a collapsible **Unmatched Receipt Lines** section). Price rows default to **Total** when the parsed line has no printed quantity (using `total_price_cents` and dividing by the cart row quantity when applying) and to **Each** when a printed quantity or explicit unit price is present.

## Risks / Trade-offs

- **Selected model lacks vision support**: If an admin enters a text-only model in `llm_receipt_model`, the upstream provider returns a 4xx error → Mitigated by sanitized upstream error surfacing in `ReceiptMatchModal` and clear helper text in Settings recommending a vision-capable model.
- **Multi-item or weighted line items (e.g., 2x yogurt at $3.33 total, or $4.99/lb)**: LLM might extract total instead of unit price → Mitigated by prompting with `quantity`, preferring `unit_price_cents` when divisible, and exposing the `Each` | `Total` toggle per row in `ReceiptMatchModal`.
- **Duplicate/ambiguous matches across multiple photos of an overlapping receipt**: Two pages may include one overlapping line → Mitigated by deduplicating instruction in prompt + showing matched `description` alongside confidence badge so the user picks or adjusts the right line.

## Migration Plan

No SQLite schema migration is required. Existing installations keep `llm_enabled` driven by `llm_model` and default `llm_receipt_model` to empty (`receipt_scan_enabled: false`) until an administrator sets `llm_receipt_model` in Settings or via `LLM_RECEIPT_MODEL`.
