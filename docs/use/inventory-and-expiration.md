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

Itemized tracks individual **Items** under each **Product** so you always know what expires next and where it sits.

## Inventory views and sorting

Use the sidebar filters to switch between **In Stock**, **Shopping List**, **Due Soon**, **Overdue**, and **All Items**. Filter by **Location** or **Category**, or sort by **Name**, **Soonest Due**, or **Stock Count**.

## Smart expiration and due-date rules

- **Rolling-average due days**: Default on new products (`~X` days), averaged from recent purchases (configure count under **Settings → General**).
- **Fixed due days**: Uncheck rolling average to enter manual **Default Due Days**.
- **Open, freeze, and thaw rules**: Optional day offsets automatically recalculate due dates when opening or transferring to/from a **Freezer**.

## Managing individual and bulk items

List rows offer one-tap **Consume** with **Undo** (toggle **Quick Actions** under **Settings → Account & Preferences** to scan QR labels instead). Select products for bulk **Consume**, **Add to List**, or **More** (**Consume All**, **Mark Spoiled**, **Add to Cart**, **Remove from List**, **Merge**, **Reclassify**, **Delete Product**).

Open a product to view metadata, **Measurement**, variants, barcodes, **Items in Stock**, **Price History**, and collapsible **Consumed History** (**Spoiled** / **Missing** badges and **Restore**). Select items for **Consume**, **Open**, **Transfer**, **Set Due Date**, **Set Variant**, **Reprint Labels**, or bulk **Mark Spoiled**.

## Naming individual items

Enable **Name individual items** on a product (such as `Leftovers`) to prompt for an optional **Item Name** on **Add Item**, **Edit Item**, and **Scan → Purchase (Put Away Immediately)**. Search matches active item names; QR labels print `Item Name` under `Product Name`; push digests format `Product Name (Item Name)`.

## Price History and unit pricing

Recording a store or price tracks **Last Price**, **Lowest Price**, and normalized unit prices (`lb`, `gal`, `oz`, `ct`; `100 g`/`100 ml` for metric). **Count** (`ct`) is a fourth mutually exclusive measurement for pieces. Edit or clear store and price inline in **Items in Stock** (supports math like `9.99 / 3`).

## Variable measurements per item

For products sold by weight, volume, length, or bulk count (such as tomatoes priced per `lb`), enable **Variable measurement per item** on `/products/new`, `/products/:id/edit`, or inline **Scan → Purchase** product creation. Enable **Measurement (Optional)** to pick an optional **Default Unit** without a fixed numeric value. When enabled:

- New purchases, **Scan → Purchase**, **Add Item**, and **Add to Cart** show a per-item measurement input pre-filled with the product's default unit and default price entry to **Unit** (`Unit Price (USD / lb)`), computing the item price from the entered measurement and unit rate (for example `1.44 lb @ $1.99/lb = $2.87`). **Unit** requires a positive measurement value.
- **Edit Item** and cart entry editing open existing priced items in **Each** mode so saved prices do not drift on reopen, offer **Unit** to recalculate, and support updating or clearing the per-item measurement. Bulk item editing preserves mixed measurements until you set or clear one for all selected items.
- **Items in Stock** (mobile cards and desktop table), **Consumed History**, **In Cart**, and **Put Away** display each item's recorded measurement (such as `1.44 lb`), and price history keeps differently weighed purchases on the same day as separate comparable entries.
- Toggling variable measurement on for an existing product with a fixed measurement (such as `1 lb`) keeps its unit as the default and backfills the old measurement onto existing unmeasured items.

## Custom fields

When a product's category (or ancestor) defines fields on `/categories`, inputs appear automatically:

- **Product-scoped fields** appear on Product forms/detail, plus New Product and new-Variant sections in **Purchase**, **Add Item**, and **Cart Review**. Variant inputs show inherited defaults (`Inherit (...)`), save overrides, and offer **Inherit** to clear back.
- **Item-scoped fields** appear on **Add Item**, **Edit Item**, **Scan → Purchase (Put Away Immediately)**, and **Items in Stock**.
- **Required fields** (`*`) are enforced on new/empty Products, on Variants only when the parent Product has no value, and on new/empty Items (undo/restore still works on older items).
- **Image fields** offer a photo picker that downscales photos to `1600px` before upload, shows a thumbnail preview, and supports variant **Override**/**Inherit** controls. Product detail shows thumbnails that open a zoom lightbox.
- **Sensitive fields** render masked as `••••` with a **Reveal**/**Hide** toggle (interactive sessions only); sensitive images show a blurred placeholder until revealed. Editing unrelated fields preserves unrevealed sensitive values.
