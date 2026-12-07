---
title: Shopping workspace and stores
summary: Organize your shopping list by store aisles, stage purchases with optional store and price details into In Cart, batch-print labels, and Put Away groceries.
audience: user
entry_point: use
order: 6
capabilities:
  - shopping-mode
  - store-and-price-tracking
  - receipt-price-scanning
screens:
  - shopping
  - shopping-stores
---

![Shopping workspace showing the In Cart tab with Needs details enrichment and ready items](../assets/shopping-mode.png)

Itemized brings your shopping list, barcode purchasing, label printing, and pantry placement into one synced **Shopping** workspace at `/shopping` with three tabs: **List**, **In Cart**, and **Put Away**.

## Shared stores

On the **List** tab (in the toolbar below the tabs), pick a saved store from the **Store** selector (`All Stores` or a saved store), tap the gear button (**Manage Stores**) to open **Stores** (`/shopping/stores`) where you can add, edit, or delete shared stores, and tap **+ Add to List** to add items to your list. Selecting a store is also remembered when staging items into **In Cart** (`Quick +N`, **Add to Cart**, or **Scan to Cart**). Each store can optionally define:

- **Category order** matching the aisles of that store.
- **Excluded categories** you prefer to buy elsewhere (excluding a parent category automatically hides its subcategories).
- **Automatic visibility for new categories**, which appear at the bottom under **Unordered** so nothing is silently hidden.

## Real-time household sync

All household devices share the same live **List**, **In Cart**, and **Put Away** state over Server-Sent Events (`GET /api/shopping/events`), so changes appear immediately.

## Shopping from List to In Cart

On the **List** tab:

- Tap **Add to Cart** to set quantity, store, unit price (accepts math like `9.99 / 3` plus an **Each | Total** toggle that divides total price by quantity), freezer status, variant, and expiration upfront (**Ready**), or **Quick +N** to stage needed quantity with the selected toolbar store (`Needs Details`).
- Tap the eye-off icon (**Hide for now**) in the top-right corner of any card to move it into **Hidden for now** for the current trip without removing it from your Shopping List.
- Every card shows a **Need [- N +]** stepper on the bottom-right, ahead of **Quick +N** and **Add to Cart** (and even after its cart quantity crosses it off). Use **+** to raise the target or **-** to lower it toward the low-stock replenishment floor; the **-** button is disabled at that floor. The bottom-left badge shows an amber **Min need N** (with a tooltip showing minimum and current stock) for low-stock items or **Manually added** for items you pinned. On phone-width screens the badges and **Need** stepper stay together while **Quick +N** / **Add to Cart** wrap onto a right-aligned row below; wider screens collapse them into one row. Stepping a manually added item from `1` to `0` removes it from the list and clears its staged **In Cart** entries, while bumping a crossed-off card above its cart quantity un-crosses it and restores **Quick +N**.
- On mobile, the bottom dock highlights **Scan** (defaulted to **Add to Cart**) and an **In Cart** shortcut with a cart count badge, while the **Inventory** tab in the top header returns to your last inventory list view.

On the **In Cart** tab:

- Unreviewed check-offs float to the top under **Needs Details** with an **Add Details** action.
- Confirmed items appear under **Ready** with their variant, store and unit price (when recorded), effective expiration date, **Freezer** badge (applying `default_due_days_on_freeze` before labels print), and +/- quantity controls.
- When a receipt model is configured, the **Match Receipt** action (marked **Beta**) opens a review sheet to attach 1–4 photos, confirm the store, assign **Unmatched Receipt Lines**, and adjust **Each | Total** prices. A single printed price with no printed quantity defaults to **Total**; explicit quantities can use **Each**.

## Finish & Print and Put Away

![Put Away tab listing newly committed inventory items with Set Location and Done controls](../assets/shopping-mode-transfer.png)

When you tap **Finish & Print** (or **Finish Shopping** when no label printer is enabled), itemized prompts if any items still have **Needs Details**, offering a guided **Review items (N)** step-through queue (`Skip`, `Save & Next`, `Save & Finish & Print`) or **Use defaults & Print anyway**. Committing creates inventory items, clears manual list flags, prints labels in one batch (or opens a consolidated PDF), and moves you to **Put Away**.

On **Put Away**, items stay in their default locations automatically unless you move them: check items you want to place somewhere else and tap **Set Location** to either scan a location QR label or choose a destination from the hierarchy, reprint tags with **Reprint Labels**, or tap **Done** to finish and return to **List**.
