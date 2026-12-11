---
title: Barcode scanning and workflows
summary: Use your phone camera, native QR quick actions, or a USB/Bluetooth scanner to Purchase, Consume, Open, Transfer, and Audit stock.
audience: user
entry_point: use
order: 3
capabilities:
  - barcode-scanning
  - qr-quick-action
screens:
  - dialog/scanner
  - qr-action
---

![Scan drawer showing camera scanner and workflow mode tabs](../assets/scanner.png)

The **Scan** drawer is the fastest way to update inventory using either your phone's camera or a USB/Bluetooth barcode scanner.

## Supported barcodes

Itemized decodes retail barcodes (UPC-A, UPC-E, EAN-13, EAN-8) as well as itemized's own printed QR codes for items (`/go/i/:id`), products (`/go/p/:id`), and locations (`/go/l/:id`).

## Scanning printed QR codes with your phone camera

Pointing your phone's native camera app at any printed itemized QR code opens a mobile-first **QR Quick Action** screen directly at `/go/i/:id`, `/go/p/:id`, or `/go/l/:id`—no need to open the scanner drawer first:

- **Item QR (`/go/i/:id`)**: One-tap **Consume** (with **Undo**), a secondary **Mark Spoiled** action, **Open** (applying Days After Opening with **Undo**), **Transfer** to another location, **Shopping List** toggle, or **Restore / Unconsume** if already consumed. Already-consumed screens label **Spoiled** or **Missing** dispositions.
- **Product QR (`/go/p/:id`)**: One-tap **Consume Next** (soonest-due unit, with **Undo**), per-item **Consume**, **Mark Spoiled**, **Open**, and **Transfer**, **Quick Add (+1)** restock, and **Shopping List** toggle.
- **Location QR (`/go/l/:id`)**: Lists every in-stock item in that location (with quick filtering and clickable **Sub-locations** chips) so you can **Consume**, **Mark Spoiled**, **Open**, or **Transfer** items directly from the shelf or freezer.

## Five scanning workflows

Open **Scan** from the sidebar or mobile bottom dock and select a mode (color-coded so **Purchase** is emerald, **Consume** / **Open** are amber, and **Transfer** / **Inventory Audit** are indigo):

- **Purchase**: Scan a retail barcode or product QR to buy items, set quantity, freezer or location destination, due date, and optional label printing. The live camera automatically pauses during lookup and data entry to prevent accidental rescans, then turns back on after you submit the purchase (unless the camera was already off). Unknown retail barcodes automatically query the **Open Facts** databases—OpenFoodFacts, OpenProductsFacts, OpenBeautyFacts, and OpenPetFoodFacts—and the match banner names the source (see [UPC lookup and AI classification](../configure/upc-and-ai.md)). Use the **Add to Cart** / **Put Away Immediately** toggle in the header to stage items in your shared cart (the default when opened from **Shopping**) or create in-stock inventory immediately (the default elsewhere). Scanning a product that is already in **In Cart** with **Needs details** shows a match banner and automatically enriches and replaces it on submit.
- **Consume**: Scan an item QR or retail barcode to mark the soonest-due matching item as consumed. Use the **Used** / **Spoiled** disposition toggle in the header to record why it left stock; the toggle defaults to **Used** and resets whenever the scanner closes or reopens.
- **Open**: Scan an item or product to mark it opened and apply its **Days After Opening** rule.
- **Transfer**: Scan a destination **Location** QR (or pick one), then scan items to move them there—automatically applying freeze or thaw due-date rules when moving into or out of a freezer.
- **Inventory Audit**: Scan a **Location** QR, then scan every item physically present in that location. Review the summary to reconcile missing or unexpected items in one step; units consumed by the audit are recorded as **Missing**. Applying the audit—even with zero discrepancies—records the location's last-audited time. Populated locations also offer an **Audit** button on `/locations` and `/locations/:id` that opens this mode with the location pre-selected.

## Using a USB or Bluetooth scanner

With **Scan** open, focus the manual barcode field and scan. Most HID scanners type the barcode followed by `Enter`, which resolves immediately without touching the camera.
