---
title: Locations and categories
summary: Organize storage areas and product categories in nested trees, mark freezers, and print location QR labels.
audience: user
entry_point: use
order: 2
capabilities:
  - hierarchy-navigation
  - category-custom-fields
screens:
  - locations
  - location-detail
  - categories
---

![Nested Locations management screen with freezer indicators](../assets/locations.png)

Locations and categories mirror your home, from rooms down to shelves or drawers.

## Nesting locations and categories

1. Open **Manage** next to **Locations** or **Categories** (or visit `/locations` or `/categories`).
2. Enter a name and optional **Parent** (for example, *Kitchen → Refrigerator → Crisper Drawer*).
3. Select **Add**.

Click **Edit** on any row to rename or move it under another parent (or **Top-level**). Nodes cannot move under themselves or their descendants.

## Marking freezer locations

Check **Freezer** on frozen-storage locations. Freezer nodes show a snowflake icon and trigger products' **Days After Freezing** and **Days After Thawing** rules on transfer.

## Category default locations

Each category can store an optional **Default Location** to speed up adding new products:

1. Open `/categories`, click **... → Edit** on a category (or **+ New Category**).
2. Choose a **Default Location**, or leave it blank to inherit from the nearest ancestor (shown live in the empty option, such as *Inherit from Groceries (Kitchen > Pantry)*).
3. Save. Direct defaults appear subtly on `/categories` rows; inheriting subcategories stay uncluttered.

When you create a new product—on **New Product**, in the **Scanner** (including after AI classification picks a category, updating the **Going to freezer** toggle automatically), or from the **Shopping List** quick-add bar—Itemized pre-fills the location from the category's effective default until you manually choose a different one. Editing an existing product or changing a category's default location never modifies existing products. Loading starter categories and locations together automatically wires sensible defaults on newly created categories without overwriting existing ones.

## Filtering by location or category

Switch between **Locations** and **Categories** in the sidebar and click an entry to filter inventory. Click it again to clear.

## Printing location QR labels

Open `/locations/:id` and click **Print Label** for a scannable QR code that selects the location for **Transfer** or **Audit**.

## Location audit freshness

Locations show `Audited today` or `Audited Xd ago` on `/locations` and `/locations/:id`; `Never audited` appears only on populated locations. When **Location Audit Interval (days)** under **Settings → General** (default `90`, `0` disables reminders) is exceeded, populated locations show **Overdue for audit** with a summary callout on `/locations`. Click **Audit** on a populated location to launch the Scanner there; finishing resets freshness to **Audited today**.

## Category custom fields

Categories define metadata (nutrition under *Food*, card numbers/PINs under *Gift Cards*, MERV ratings under *Filters*) inherited down child categories:

1. On `/categories`, click **Fields** on any row.
2. View **Inherited (read-only)** parent fields, then add direct fields with **Name**, optional snake_case **Key** (auto-derived if blank), **Scope** (`Product` with variant overrides, or `Item`), **Type** (`Text`, `Number`, `Yes/No`, or `Image` for a single photo such as cooking instructions or a serial plate), and optional **Required** / **Sensitive**.
3. Reorder by dragging the grip handle or using the arrow buttons, **Edit** to rename or toggle **Required**/**Sensitive**, or **Delete** (cascades stored values).

Duplicate keys along a parent-child branch are blocked; **Scope**, **Type**, and **Key** lock after creation. **Sensitive** masks values as `••••` (or a blurred placeholder for images) with a **Reveal**/**Hide** toggle, omits them from `GET /api/items` and `GET /api/products`, and blocks Personal API Tokens—it is display/API hygiene, not encrypted-at-rest storage. Image uploads are disabled in Demo Mode.
