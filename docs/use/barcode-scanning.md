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

Pointing your phone's native camera app at any printed itemized QR code opens **QR Quick Action** at `/go/i/:id`, `/go/p/:id`, or `/go/l/:id` without opening the scanner drawer:

- **Item QR (`/go/i/:id`)**: **Consume** (with **Undo**), **Mark Spoiled**, **Open** (with **Undo**), **Transfer**, **Shopping List** toggle, or **Restore**. Named units display their **Item Name**, and consumed screens show **Spoiled** / **Missing** dispositions.
- **Product QR (`/go/p/:id`)**: **Consume Next** (with **Undo**), per-item **Consume** / **Mark Spoiled** / **Open** / **Transfer** (showing item names when set), **Quick Add (+1)**, and **Shopping List** toggle.
- **Location QR (`/go/l/:id`)**: Lists in-stock items (showing item names, filterable by product or item name) plus clickable **Sub-locations** chips for direct shelf actions.

## Five scanning workflows

Open **Scan** from the sidebar or bottom dock and pick a mode (**Purchase** in emerald, **Consume** / **Open** in amber, **Transfer** / **Audit** in indigo):

- **Purchase**: Scan a barcode or QR to set quantity, location, due date, and labels, or tap a **Quick Add** shortcut chip for recent barcode-less products (such as **Leftovers** or fresh produce) to open the form pre-selected in one tap. Products with due dates disabled hide the **Due Date** input automatically, and creating a new product inline includes a compact **Track due dates** toggle (`Rolling avg` / `Fixed` / `Manual`) that hides **Due Date** immediately when turned off. Selecting an existing product with **Name individual items** enabled under **Put Away Immediately** prompts for an optional **Item Name** (omitted in **Add to Cart** and inline product creation; tapping a **Name individual items** shortcut chip automatically switches to **Put Away Immediately** and focuses **Item Name**). The camera pauses during lookup/entry and resumes after submit. Unknown retail barcodes query **Open Facts** databases (see [UPC lookup and AI classification](../configure/upc-and-ai.md)), and **Put Away Immediately** / **Add to Cart** switches between immediate stock and cart staging (enriching **Needs details** cart matches).
- **Consume**: Scan an item QR or UPC to consume the next-due unit, showing item names in candidates/toasts. Toggle **Used** / **Spoiled** in the header (defaults to **Used**).
- **Open**: Scan an item or product to apply its **Days After Opening** rule.
- **Transfer**: Pick or scan a destination **Location** QR, then scan items (with item names displayed) to move and apply freeze/thaw rules.
- **Audit**: Scan a **Location** QR, then scan physical items to reconcile missing (**Missing**) or unexpected stock and update last-audited freshness. Locations also offer an **Audit** button pre-selecting that location.

## Using a USB or Bluetooth scanner

With **Scan** open, focus the manual barcode field and scan. Most HID scanners type the barcode followed by `Enter`, which resolves immediately without touching the camera.

To streamline bulk scanning on a device paired with a hardware scanner (or to always auto-start a desktop webcam), open **Settings → Account & Preferences → Scanner Camera** and choose **Auto** (on for mobile, off for desktop), **On** (always on), or **Off** (always off). This preference is stored per device/browser only, so a tablet with a handheld scanner can default to **Off** while your phone stays on **Auto**.

When the camera is off, **Scan** automatically focuses the barcode field on open and returns focus after each submission or mode switch (leaving the **Camera** button available whenever you need it). Primary action buttons such as **Confirm & Add**, **Add to Cart**, **Apply**, **Complete Transfer**, and **Apply Reconciliation** stay pinned in a sticky modal footer so simple transactions do not require scrolling.
