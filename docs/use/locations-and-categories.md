---
title: Locations and categories
summary: Organize storage areas and product categories in nested trees, mark freezers, and print location QR labels.
audience: user
entry_point: use
order: 2
capabilities:
  - hierarchy-navigation
screens:
  - locations
  - location-detail
  - categories
---

![Nested Locations management screen with freezer indicators](../assets/locations.png)

Locations and categories let you mirror how your home is actually organized, from broad rooms down to specific shelves or drawers.

## Nesting locations and categories

1. Open **Manage** next to **Locations** or **Categories** in the sidebar (or visit `/locations` or `/categories`).
2. Enter a name and optionally pick a **Parent** using the hierarchical drill-down selector (for example, *Kitchen → Refrigerator → Crisper Drawer*).
3. Select **Add** to create the node.

To reorganize later, click **Edit** on any row to rename it or move it under a different parent (or choose **Top-level** to clear its parent). Itemized prevents moving a node under itself or one of its own descendants.

## Marking freezer locations

Check **Freezer** on any location that stores frozen food (such as a chest freezer or fridge freezer compartment). Freezer locations display a snowflake icon in the sidebar and automatically trigger your products' **Days After Freezing** and **Days After Thawing** rules whenever items are transferred in or out.

## Filtering by location or category

Switch between the **Locations** and **Categories** tabs in the sidebar and click any entry to filter the inventory list. Click the active entry again to clear the filter.

## Printing location QR labels

Open any location's detail page (`/locations/:id`) and select **Print Label** to print a scannable location QR code. Scanning that QR code in **Scan** sets the target location for **Transfer** or **Location Inventory Audit** workflows.

## Location audit freshness

Each location tracks when it was last audited so storage areas do not silently drift out of sync. Locations that have been audited show `Audited today` or `Audited Xd ago` on `/locations` and `/locations/:id`. A location that has never been audited shows `Never audited` only when it currently holds items—empty parent folders such as *Kitchen* stay quiet until they contain stock.

When an administrator sets **Location Audit Interval (days)** under **Settings → General** (default `90`, `0` disables reminders), populated locations audited longer ago than that interval—or never audited—display a subtle **Overdue for audit** badge. When any populated locations are overdue, `/locations` shows a compact summary callout above the list.

Every populated location offers an **Audit** button. Selecting it opens the Scanner in **Inventory Audit** mode with that location already selected, so you can scan the shelf immediately. Finishing an audit—even one with zero discrepancies—resets the location's freshness to **Audited today**. To disable reminders entirely, set the audit interval to `0`; freshness labels still appear, but overdue badges and the callout are hidden.
