---
title: Inventory and expiration tracking
summary: Track stock quantities, Due Soon and Overdue alerts, rolling-average due dates, one-tap quick-consume, and bulk item actions.
audience: user
entry_point: use
order: 1
capabilities:
  - inventory-catalog
  - product-detail-responsive-ui
  - store-and-price-tracking
  - category-custom-fields
screens:
  - inventory
  - product-detail
  - product-edit
  - settings/instance
---

![Due Soon inventory view highlighting upcoming expiration dates](../assets/due-soon.png)

Itemized tracks **Items** under each **Product** so you know what expires and where it sits.

## Views and sorting

Use sidebar filters for **In Stock**, **Shopping List**, **Due Soon**, **Overdue**, and **All Items**; filter by **Location** or **Category**, or sort by **Name**, **Soonest Due**, or **Stock Count**. When a product spans multiple locations, each row lists up to two locations with a leading count badge (plus `+N more` and a full tooltip). Filtering by **Location** scopes stock counts, due dates, sorting, and quick or bulk **Open**/**Consume**/**Mark Spoiled**/**Consume All** actions to that location and its sub-locations, while keeping shopping-list alerts household-wide.

## Due-date rules

Product forms group all due-date controls into a single **Due Date Tracking** card:

- **Track due dates**: Toggle on by default for new products. Turn it off for non-perishables (like paper goods or cleaning supplies) to hide due-date inputs, metadata tiles, table columns, label due dates, and expiration reminders across the app. Disabling is non-destructive—saved rules and existing dates remain preserved if you turn tracking back on later.
- **Default on purchase**: Choose **Rolling average** (`~X` days from recent purchases, configured in **Settings → General**), **Fixed days** (enter a manual `Due Days` value), or **Manual** (no auto-fill; enter package dates yourself).
- **Lifecycle rules (On Open, Freeze, Thaw)**: Expand to set optional day offsets that recalculate due dates on opening or freezer transfers (auto-expanded when any rule is set).

## Managing items

List rows offer one-tap **Open** (when unopened stock exists) and **Consume** with **Undo** (**Settings → Account & Preferences** → **Quick Actions** scans QR labels instead). Bulk-select products for **Consume**, **Add to List**, or **More** (**Open**, **Consume All**, **Mark Spoiled**, **Add to Cart**, **Remove from List**, **Edit**, **Merge**, **Reclassify**, **Delete Product**). Bulk **Edit** updates shared category, default location, due-date, replenishment, and label settings—check fields to apply (differing values show **Varies**).

Open a product for metadata, **Measurement**, variants, barcodes, **Items in Stock**, **Price History**, and collapsible **Consumed History** (**Spoiled** / **Missing** badges and **Restore**). Select items for **Consume**, **Open**, **Transfer**, **Set Due Date**, **Set Variant**, **Reprint Labels**, or **Mark Spoiled**.

## Partial stock tracking

For slow-moving staples (flour, olive oil, detergent), enable **Track partial stock** on the product form (off by default). Itemized forecasts remaining percentage and depletion dates from past `used` open-to-consume history (normalizing compatible sizes; ignoring `spoiled`/`missing`). On **Items in Stock**, use **75%**, **50%**, **25%** presets or the `1–100%` slider to recalibrate mid-unit or cold-start before history exists; setting `%` on an unopened item opens it today with **Undo**.

## Naming items

Enable **Name individual items** to prompt for an optional **Item Name** on **Add Item**, **Edit Item**, and **Scan → Purchase (Put Away Immediately)**. Search matches active names; QR labels print `Item Name` under `Product Name`; push digests use `Product Name (Item Name)`.

## Price History and unit pricing

Recording a store or price tracks **Last Price**, **Lowest Price**, and normalized unit prices (`lb`, `gal`, `oz`, `ct`; `100 g`/`100 ml` metric; **Count** `ct` is a fourth exclusive measurement). Edit store and price inline in **Items in Stock** (math like `9.99 / 3`).

## Variable measurements

For products sold by weight, volume, or count, enable **Variable measurement per item** on product forms or inline **Scan → Purchase**; **Measurement (Optional)** sets a **Default Unit** with no fixed value.

- Purchases, **Scan → Purchase**, **Add Item**, and **Add to Cart** pre-fill the default unit and default to **Unit** pricing (`USD / lb`), computing price from measurement and rate (`1.44 lb @ $1.99/lb = $2.87`); **Unit** needs a positive measurement.
- **Edit Item** and cart edits open priced items in **Each** to stabilize saved prices, offer **Unit** to recalculate, and allow changing or clearing measurements; bulk editing preserves mixed ones.
- **Items in Stock**, **Consumed History**, **In Cart**, and **Put Away** show measurements (`1.44 lb`); price history keeps differently weighed same-day purchases separate. Enabling it on a fixed-measurement product (`1 lb`) reuses that unit and backfills unmeasured items.

## Custom fields

Category fields (including ancestors) appear automatically:

- **Product-scoped fields** appear on Product forms/detail and new Product/Variant sections in **Purchase**, **Add Item**, and **Cart Review**, with variant **Inherit** defaults, **Override** values, and **Inherit** to clear.
- **Item-scoped fields** appear on **Add Item**, **Edit Item**, **Scan → Purchase (Put Away Immediately)**, and **Items in Stock**.
- **Required fields** (`*`) are enforced on new/empty products, variants without a parent value, and new/empty items (undo/restore works on older items).
- **Image fields** use a photo picker downscaling to `1600px`, show thumbnails, and support variant overrides; product detail thumbnails open a zoom lightbox.
- **Sensitive fields** mask as `••••` with **Reveal**/**Hide** (interactive sessions only; images blur until revealed); editing unrelated fields keeps unrevealed values.
