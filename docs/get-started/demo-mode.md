---
title: Demo mode
summary: Explore itemized with pre-seeded household data that resets automatically every hour.
audience: user
entry_point: get-started
order: 3
capabilities:
  - demo-mode
screens: []
---

![Itemized running with sample household inventory data](../assets/inventory.png)

Demo mode lets anyone explore itemized without creating an account or affecting a production database. The public demo is available at [demo.itemizedapp.com](https://demo.itemizedapp.com).

## What is included

- **No login required**: Visitors are signed in automatically as the demo household administrator.
- **Sample household data**: Pre-seeded locations (*Kitchen*, *Pantry*, *Fridge*, *Freezer*), categories, three sample stores (*Neighborhood Market*, *Valley Bulk Club*, and *Corner Co-op*), products with multi-size variants and barcodes, multi-year price history with normalized unit-price tracking, and in-stock/due-soon/overdue items.
- **Top-of-window reset countdown**: A full-width banner at the very top of the window (above the `itemized` logo and header on desktop and mobile) shows when sample data will reset back to its clean baseline. On mobile it absorbs the device safe-area inset.

## Sandboxed actions in demo mode

To keep public demos safe, outbound integrations and destructive account edits are sandboxed:

- Account email and password changes are disabled.
- OIDC settings cannot be modified, and OIDC sign-in is disabled.
- LLM configuration cannot be modified from the UI or `PATCH /api/settings`. When the operator sets `LLM_PROVIDER` (with `LLM_MODEL` and/or `LLM_RECEIPT_MODEL`) in the environment, those read-only features are available to visitors using the operator's provider; otherwise outbound LLM calls are disabled. `LLM_API_KEY` and `LLM_BASE_URL` are never exposed through the UI or API.
- Outbound Zebra IPP and raw TCP printer connections are simulated instead of reaching LAN hosts.
- Live Open Facts UPC lookups (OpenFoodFacts, OpenProductsFacts, OpenBeautyFacts, and OpenPetFoodFacts) are rate-limited to 5 requests per minute.
- AI UPC classification, bulk reclassification, and receipt matching share an independent rate limit of 5 requests per minute per client IP, returning HTTP `429` when exceeded. Use a low-cost model or provider spend cap when enabling LLM features on a public demo.

## Run demo mode locally

Administrators can enable demo mode on any instance by setting `DEMO_MODE=true` (and optionally `DEMO_RESET_INTERVAL=1h`). See the [Configuration reference](../self-hosting/configuration.md).
