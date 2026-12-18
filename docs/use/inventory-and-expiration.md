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
screens:
  - inventory
  - product-detail
  - product-edit
  - settings/instance
---

![Due Soon inventory view highlighting upcoming expiration dates](../assets/due-soon.png)

Itemized tracks individual physical **Items** under each **Product** so you always know what expires next and where it is stored.

## Inventory views and sorting

Use the sidebar filters to switch between:

- **In Stock**: Products with at least one unconsumed item.
- **Shopping List**: Low-stock or manually pinned products.
- **Due Soon**: Items approaching their due date.
- **Overdue**: Items past their due date.
- **All Items**: Every product in your catalog, including out-of-stock products.

Filter any view by **Location** or **Category** from the sidebar tree, or sort by **Name**, **Soonest Due**, or **Stock Count**.

## Smart expiration and due-date rules

Itemized calculates due dates automatically when you add, open, freeze, or thaw items:

- **Rolling-average due days**: Enabled by default on new products (`~X` days on the Product detail page), computed from the average shelf life of your recent purchases. Configure how many recent purchases are averaged under **Settings → General** (**Due Date Rolling Average Count**).
- **Fixed due days**: Uncheck the rolling-average option on a product to enter a manual **Default Due Days** value.
- **Open, freeze, and thaw rules**: Set optional days-after-opening, days-after-freezing, and days-after-thawing on a product. Marking an item **Open** or transferring it into or out of a **Freezer** location recalculates its due date automatically.

## Managing individual and bulk items

On inventory lists, products show a **Consume** quick-action button on mobile cards and desktop rows to log one unit with **Undo**. Disable **Quick Actions** under **Settings → Account & Preferences** to scan printed QR labels.

Select products in any list view to open the bulk action bar (**Consume**, **Add to List**, and **More** for **Consume All**, **Mark Spoiled**, **Add to Cart**, **Remove from List**, **Merge**, **Reclassify**, and **Delete Product**). Checked selections persist when drilling into products.

Open any product to inspect metadata, **Measurement**, variants, barcodes, **Items in Stock**, **Price History**, and collapsible **Consumed History** (with **Spoiled** / **Missing** badges and **Restore**). Select items to **Consume**, **Open**, **Transfer**, **Set Due Date**, **Set Variant**, **Reprint Labels**, or bulk **Mark Spoiled**.

## Naming individual items

For varied leftovers or homemade batches stored under one product (such as `Leftovers`), enable **Name individual items** on **New Product** or **Edit Product**:

- **Optional Item Name**: **Add Item**, **Edit Item**, and **Scan → Purchase (Put Away Immediately)** prompt for an optional **Item Name** (e.g., `Chicken Tortilla Soup`) without cluttering Inventory list rows.
- **Search, labels, & digests**: Inventory search matches active item names; item QR labels print `Item Name` between `Product Name` and `Due Date` (skipped when blank); push digests format named items as `Product Name (Item Name)`.

## Price History and unit pricing

When you record a store or price on purchases (**Shopping**, **Scan / Action**, or inline in **Items in Stock**), the product page tracks:

- **Last Price** and **Lowest Price** across all recorded purchases, including consumed stock.
- **Normalized unit prices** normalized to each product's default measurement unit (preserving human-scale units such as `lb`, `kg`, `gal`, `l`, `oz`, `fl oz`, and `ct`, while scaling tiny units such as `g` to `100 g` and `ml` to `100 ml`, or using the latest purchase's unit when no product default is set).
- **Count packages**: **Count** (`ct`) is a fourth mutually exclusive measurement for pieces (`12 ct` equals a dozen), with unit prices normalized per `ct`.
- **Inline editing**: Update or clear an item's store and price in **Items in Stock** (price fields evaluate math like `9.99 / 3`).
