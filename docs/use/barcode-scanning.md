---
title: Barcode scanning and workflows
summary: Use your phone camera, native QR quick actions, or a USB/Bluetooth scanner to Purchase, Consume, Transfer, and Audit stock.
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

Pointing your phone's native camera app at any printed itemized QR code resolves the label (including legacy UUIDs and merged product aliases) and opens the matching **Product** or **Location** page directly:

- **Item QR (`/go/i/:id`)**: Opens the product page with that specific unit highlighted and scrolled into view. If the item was already consumed, **Consumed History** expands automatically with a notice so you can **Restore** it.
- **Product QR (`/go/p/:id`)**: Opens the product detail page directly.
- **Location QR (`/go/l/:id`)**: Opens the location detail page showing its sub-locations, stored items, and **Audit** action.

## Four scanning workflows

Open **Scan** from the sidebar or bottom dock and pick an underline mode tab (**Purchase** in emerald, **Consume** in amber, **Transfer** / **Audit** in indigo). Mode-specific controls (**Put Away Immediately** / **Add to Cart** under **Purchase**; **Used** / **Open** / **Spoiled** under **Consume**) sit right below the divider:

- **Purchase**: Scan a barcode or QR to set quantity, location, due date, and labels, or tap a **Quick Add** shortcut chip for recent barcode-less products (such as **Leftovers** or fresh produce) to open the form pre-selected in one tap. Products with due dates disabled hide the **Due Date** input automatically, and creating a new product inline includes a compact **Track due dates** toggle (`Rolling avg` / `Fixed` / `Manual`) that hides **Due Date** immediately when turned off. Selecting an existing product with **Name individual items** enabled under **Put Away Immediately** prompts for an optional **Item Name** (omitted in **Add to Cart** and inline product creation; tapping a **Name individual items** shortcut chip automatically switches to **Put Away Immediately** and focuses **Item Name**). The camera pauses during lookup/entry and resumes after submit. Unknown retail barcodes query **Open Facts** databases (see [UPC lookup and AI classification](../configure/upc-and-ai.md)), and **Put Away Immediately** / **Add to Cart** switches between immediate stock and cart staging (enriching **Needs details** cart matches).
- **Consume**: Pick **Used**, **Open**, or **Spoiled** below the header (resets to **Used** on reopen). **Used** and **Spoiled** keep continuous zero-tap item QR scanning with **Undo** (and candidate checklists for barcodes/search). **Open** immediately opens unopened item QRs with a clean **Undo** toast; scanning an already-opened tracked item (or a tracked product/location) shows the remaining-percentage slider and `75%` / `50%` / `25%` presets alongside 1-tap **Open** on unopened units, saving immediately with **Undo** while pausing and resuming the camera. Already-opened non-tracked items or products offer a one-tap **Enable partial stock tracking** button.
- **Transfer**: Pick or scan a destination **Location** QR, then scan items (with item names displayed) to move and apply freeze/thaw rules.
- **Audit**: Scan a **Location** QR, then scan physical items to reconcile missing (**Missing**) or unexpected stock and update last-audited freshness. Locations also offer an **Audit** button pre-selecting that location.

## Using a USB or Bluetooth scanner

With **Scan** open, focus the manual barcode field and scan. Most HID scanners type the barcode followed by `Enter`, which resolves immediately without touching the camera.

To streamline bulk scanning on a device paired with a hardware scanner (or to always auto-start a desktop webcam), open **Settings → Account & Preferences → Scanner Camera** and choose **Auto** (on for mobile, off for desktop), **On** (always on), or **Off** (always off). This preference is stored per device/browser only, so a tablet with a handheld scanner can default to **Off** while your phone stays on **Auto**.

When the camera is off, **Scan** automatically focuses the barcode field on open and returns focus after each submission or mode switch (leaving the **Camera** button available whenever you need it). Primary action buttons such as **Confirm & Add**, **Add to Cart**, **Apply**, **Complete Transfer**, and **Apply Reconciliation** stay pinned in a sticky modal footer so simple transactions do not require scrolling.
