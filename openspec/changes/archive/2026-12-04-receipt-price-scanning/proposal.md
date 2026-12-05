# Proposal

## Why

Manually typing unit prices for every item after a large grocery trip is tedious, whereas scanning a receipt *before* items are in the cart risks creating bad generic names, missing UPC barcodes, wrong variants, and guessed due dates. Adding multimodal LLM receipt scanning directly from `/shopping` **In Cart**—between staging items and putting them away—lets users capture 1–4 receipt photos to auto-match store headers and prices onto existing cart entries with full review before committing, using an independently configured vision-capable model.

## What Changes

- **Independent LLM model selection per feature**:
  - Extend settings and environment configuration under the shared LLM provider (`llm_provider`, `llm_base_url`, `llm_api_key`) with an independent receipt-scanning model (`llm_receipt_model` / `LLM_RECEIPT_MODEL`) alongside the existing product classification model (`llm_model` / `LLM_MODEL`).
  - Leaving `llm_model` blank disables product classification/reclassification (`llm_enabled: false`) while keeping receipt scanning active when `llm_receipt_model` is set (`receipt_scan_enabled: true`), and leaving `llm_receipt_model` blank disables receipt scanning without affecting product classification. Setting `llm_provider` to disabled (or running in Demo Mode) disables both.
  - Update **Settings → AI & Classification** (`AiClassificationPanel.tsx`) so admins can configure or clear both model fields independently.
- **Multimodal receipt parsing in `internal/llm`**:
  - Add vision-capable receipt parsing across all four supported providers (`anthropic`, `openai`, `gemini` using `x-goog-api-key`, and `openai-compatible` for Ollama/OpenRouter), sending receipt images alongside current `In Cart` items, household Stores, and `currency_code`.
  - Parse detected store name (`matched_store_id`), optional `receipt_date`, extracted line items (`description`, `quantity`, `total_price_cents`, `unit_price_cents`, `cart_item_id`, `confidence`), and surface any unmatched lines for manual assignment. Copy `quantity` only when printed on the receipt (never from cart context); when no quantity is printed, treat the single printed price as the line total and leave `unit_price_cents` null.
- **Ephemeral receipt scan & atomic cart apply endpoints (`internal/api`)**:
  - Add `POST /api/shopping/cart/match-receipt` accepting `multipart/form-data` with 1–4 images (`image/jpeg`, `image/png`, `image/webp` validated by magic bytes; 5 MiB per file, 12 MiB total). Images stay strictly in memory and are discarded immediately after parsing—never written to disk.
  - Add `POST /api/shopping/cart/apply-receipt` to atomically update `store_id` and `unit_price_cents` on reviewed `shopping_cart_items` rows in a single transaction and broadcast one SSE refresh on `/api/shopping/events`, without altering `details_confirmed` or auto-creating products/items.
- **Receipt Match & Review UI on `/shopping` `In Cart`**:
  - Add a **`Match Receipt`** action in the `In Cart` toolbar (visible on desktop and mobile when `receipt_scan_enabled` is `true` and the cart is non-empty, leaving the 2-column mobile bottom dock intact) with a visible **Beta** badge while the feature is being refined.
  - Add `ReceiptMatchModal.tsx`: capture/select 1–4 receipt photos (client-side downscaled before upload), then review detected store (pre-matched `StoreSelect` with inline quick-create), per-cart-item match rows (checkbox, confidence badge, line reassignment dropdown, editable price supporting arithmetic expressions and `Each` | `Total`), and a collapsible **Unmatched Receipt Lines** list. Default rows to **Total** when the parsed receipt line has no printed quantity (a single printed price is a line total), and to **Each** when a printed quantity or explicit unit price is present. The modal title also carries a visible **Beta** badge.
- **Documentation & Changelog**:
  - Update user, AI configuration, self-hosting, and API docs and add a `changelog.d/Added/receipt-price-scanning.md` fragment with an upgrade note for `LLM_RECEIPT_MODEL`.

## Capabilities

### New Capabilities
- `receipt-price-scanning`: Ephemeral multi-photo receipt upload, multimodal LLM extraction across providers, strict server-side validation with unmatched line preservation, atomic batch price/store assignment to cart items, and review UI.

### Modified Capabilities
- `upc-and-classification`: Clarify that product classification enables independently via `llm_model` and add independent `llm_receipt_model` / `receipt_scan_enabled` configuration under the shared LLM provider.
- `shopping-mode`: Add the conditional **`Match Receipt`** entry point in the `/shopping` `In Cart` toolbar when `receipt_scan_enabled` is `true` and cart items exist.

## Impact

- **Backend (`internal/llm/`, `internal/api/`)**: New multimodal receipt client methods, settings/auth-status `llm_receipt_model` & `receipt_scan_enabled` fields, `POST /api/shopping/cart/match-receipt` and `POST /api/shopping/cart/apply-receipt` handlers and tests. Zero SQLite migrations needed (`settings` is key-value and `shopping_cart_items` already stores `store_id` and `unit_price_cents`).
- **Frontend (`web/src/`)**: Updated `api.ts`, `AiClassificationPanel.tsx`, client-side image resize helper, `ReceiptMatchModal.tsx`, `ShoppingPage.tsx`, and Vitest coverage.
- **Docs & Release (`docs/`, `changelog.d/`)**: AI/Settings, Shopping Mode, configuration reference, API docs, and changelog fragment.
