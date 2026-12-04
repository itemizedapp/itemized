---
title: Shopping workspace and store layouts
summary: Organize your shopping list by store aisles, stage purchases into In Cart, batch-print labels, and Put Away groceries.
audience: user
entry_point: use
order: 6
capabilities:
  - shopping-mode
screens:
  - shopping
  - shopping-stores
---

![Shopping workspace showing the In Cart tab with Needs details enrichment and ready items](../assets/shopping-mode.png)

Itemized brings your shopping list, barcode purchasing, label printing, and pantry placement into one synced **Shopping** workspace at `/shopping` with three tabs: **List**, **In Cart**, and **Put Away**.

## Shared store layouts

On the **List** tab (in the single-row toolbar directly below **List**, **In Cart**, and **Put Away**), pick a saved layout from the **Store** selector (`All Stores` or a saved store), tap the gear button (**Manage Store Layouts**) to open **Store Layouts** (`/shopping/stores`) where you can add, edit, or delete shared layouts, and tap **+ Add to List** to add items to your list. Each layout defines:

- **Category order** matching the aisles of that store.
- **Excluded categories** you prefer to buy elsewhere (excluding a parent category automatically hides its subcategories).
- **Automatic visibility for new categories**, which appear at the bottom under **Unordered** so nothing is silently hidden.

## Real-time household sync

All household devices share the same live **List**, **In Cart**, and **Put Away** state over Server-Sent Events (`GET /api/shopping/events`), so multiple people can shop together and see changes immediately.

## Shopping from List to In Cart

On the **List** tab:

- Tap **Add to Cart** to set quantity, freezer status, variant, and expiration upfront (staging directly into **Ready**), or **Quick +N** for instant 1-tap staging of the remaining needed quantity (`Needs Details`).
- Tap the eye-off icon (**Hide for now**) in the top-right corner of any card to tuck it into the collapsible **Hidden for now** section for the current trip without removing it from your underlying Shopping List.
- For manually added items that are not low stock, tap the adjacent trash icon (**Remove from list**) next to the hide icon to unpin the item from your Shopping List (and clear any staged cart entries for it).
- On mobile, the bottom dock highlights **Scan** (defaulted to **Add to Cart**) and an **In Cart** shortcut with a cart count badge, while the **Inventory** tab in the top header returns to your last inventory list view.

On the **In Cart** tab:

- Unreviewed check-offs float to the top under **Needs Details** with an **Add Details** action.
- Confirmed items appear under **Ready** with their variant, effective expiration date, **Freezer** badge (applying `default_due_days_on_freeze` before labels print), and +/- quantity controls.

## Finish & Print and Put Away

![Put Away tab listing newly committed inventory items with Set Location and Done controls](../assets/shopping-mode-transfer.png)

When you tap **Finish & Print** (or **Finish Shopping** when no label printer is enabled), itemized prompts if any items still have **Needs Details**, offering a guided **Review items (N)** step-through queue (`Skip`, `Save & Next`, `Save & Finish & Print`) or **Use defaults & Print anyway**. Committing creates inventory items, clears manual list flags, prints labels in one batch (or opens a consolidated PDF), and moves you to **Put Away**.

On **Put Away**, items stay in their default locations automatically unless you move them: check items you want to place somewhere else and tap **Set Location** to either scan a location QR label or choose a destination from the hierarchy, reprint tags with **Reprint Labels**, or tap **Done** to finish and return to **List**.
