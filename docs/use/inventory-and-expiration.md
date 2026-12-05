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

On inventory lists, in-stock products display a **Consume** quick-action button on both mobile cards and desktop table rows so household members can log a consumed unit with one tap. Quick consume always marks the soonest-due item consumed (with unset due dates last, breaking ties by oldest item) and shows an **Undo** toast in case of an accidental tap. Power users who prefer scanning printed QR labels to mark exact units can disable **Quick Actions** per account under **Settings → Account & Preferences** (which hides one-tap **Consume** and **Add to Cart** buttons while keeping bulk selection available).

Select checkboxes on one or more products across any desktop or mobile list view to open the bulk action bar (**Consume** and **Add to List**—or **Add to Cart** for out-of-stock selections—plus **More** options including **Add to Cart**, **Remove from List**, **Merge**, **Reclassify**, and **Delete Product**). On mobile and tablet viewports, the bulk action bar replaces the bottom navigation dock with stacked action buttons until you clear the selection, and drilling into a product keeps your checked selections intact when you navigate back.

Open any product to inspect its metadata, optional **Measurement** (volume, weight, or length), variants, barcodes, individual items, and **Price History**. Select checkboxes on multiple items to **Consume**, **Open**, **Transfer**, **Set Due Date**, **Set Variant**, or **Reprint Labels** in one action.

## Price History and unit pricing

When you record a store or price on purchases (**Shopping**, **Scan / Action**, or inline in **Items in Stock**), the product page tracks:

- **Last Price** and **Lowest Price** across all recorded purchases, including consumed items, so using stock never erases price history.
- **Normalized unit prices** (such as cost per `oz`, `100 g`, `fl oz`, or `100 ml`) when a **Measurement** is set on the variant or product, letting you compare package sizes.
- **Inline editing**: Update or clear an item's store and price in **Items in Stock** (price fields evaluate math like `9.99 / 3`); deleting a store preserves historical prices.
