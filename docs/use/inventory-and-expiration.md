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

On inventory lists, in-stock products show a **Consume** quick-action button on mobile cards and desktop rows so you can log a consumed unit with one tap. Quick consume marks the soonest-due item as **used** (undated units last, ties by oldest item) and shows an **Undo** toast for accidental taps. To mark exact units by scanning printed QR labels instead, disable **Quick Actions** under **Settings → Account & Preferences** (hides one-tap **Consume** and **Add to Cart** while keeping bulk selection).

Select products in any list view to open the bulk action bar (**Consume**, **Add to List**—or **Add to Cart** for out-of-stock selections—and **More** with **Mark Spoiled**, **Add to Cart**, **Remove from List**, **Merge**, **Reclassify**, and **Delete Product**). **Mark Spoiled** consumes each selected product's next-due unit as **spoiled**; row **Consume** and its **Undo** toast stay unchanged. On mobile and tablet, the bulk bar replaces the bottom dock until you clear the selection, and drilling into a product keeps checked selections intact.

Open any product to inspect metadata, **Measurement** (volume, weight, or length), variants, barcodes, items, **Price History**, and a collapsible **Consumed History**. Select item(s), then use bulk **More** to **Mark Spoiled**. Select multiple items to **Consume**, **Open**, **Transfer**, **Set Due Date**, **Set Variant**, or **Reprint Labels**. Expand **Consumed History** to review up to 20 recent units with **Spoiled** / **Missing** badges and **Restore** a mistaken unit to stock.

## Price History and unit pricing

When you record a store or price on purchases (**Shopping**, **Scan / Action**, or inline in **Items in Stock**), the product page tracks:

- **Last Price** and **Lowest Price** across all recorded purchases, including consumed items, so using stock never erases price history.
- **Normalized unit prices** (such as cost per `oz`, `100 g`, `fl oz`, or `100 ml`) when a **Measurement** is set on the variant or product, letting you compare package sizes.
- **Inline editing**: Update or clear an item's store and price in **Items in Stock** (price fields evaluate math like `9.99 / 3`); deleting a store preserves historical prices.
