---
title: Label printing and visual label designer
summary: Print scannable QR labels to Zebra, Brother QL, TSPL, CUPS/IPP, or local browser printers at any label size with the visual label designer.
audience: user
entry_point: configure
order: 1
capabilities:
  - label-printing
  - subpath-ingress
screens:
  - settings/printers
  - settings/label-templates
---

![Label Printing panel in Settings showing the Visual Label Designer with live preview and 3×3 layout grid](../assets/settings-printers.png)

Itemized renders printer-agnostic QR labels directly on the server and supports network thermal printers, CUPS/AirPrint printers, and local browser PDF printing—no companion print server required.

## Adding a label printer

1. Open **Settings → Label Printing** (Admin only).
2. Under **Label Printers**, enter a **Printer name** and choose a printer type:
   - **Brother QL — QL-720NW / 810W / 820NWB (TCP :9100)**: Direct raster printing over your LAN (`192.168.1.50:9100`).
   - **CUPS / AirPrint / IPP Everywhere (IPP PDF)**: Works with AirPrint printers and USB thermal printers (DYMO, Rollo, Munbyn, Brother QL-800) shared via CUPS (`http://192.168.1.50:631/printers/my-label-printer`).
   - **Zebra / ZPL Compatible (Raw TCP :9100)**: Direct ZPL printing over TCP `:9100` (`192.168.1.50:9100`).
   - **Zebra ZSB Series (IPP ZPL)**: Direct IPP printing (`http://192.168.1.50:631/ipp/print`).
   - **Rollo / Munbyn / TSC / iDPRT (TSPL :9100)**: Direct TSPL2 printing to networked thermal printers (`192.168.1.50:9100`).
   - **Browser Print / PDF (Local Printer)**: No network endpoint needed; opens an exact-size single- or multi-page PDF (one label per page) in your browser for manual prints, bulk reprints, Purchase / Quick Add workflows, and automatic Open or freeze/thaw Transfer due-date reprints.
3. Choose a **Label size** (`Auto-detect...` for IPP printers—which queries the loaded roll size automatically when you save—a preset such as `2.25" × 1.25"` or Brother `DK-1209 62 × 29 mm`, or custom dimensions in `mm` or `in`), along with **DPI**, **Rotation** (`0°`, `90°`, `180°`, or `270°` clockwise—useful for laying out a `62 × 100 mm` continuous roll label in landscape at `90°`), and **Die-Cut / Continuous** media type (for Brother QL and TSPL printers).
4. Select **Add Printer**, then click **Test Print** to verify output.

Make sure your **Base URL** in **Settings → General** is set to your HTTPS address so printed QR codes encode the right URL.

## Choosing a default label mode and printer

Under **Settings → Label Printing → Label Printing Defaults** (Admin only):

- **Default Label Print Mode** controls what **newly created products** start with (`One label per item`, `Single product label`, or `No label`). Existing products keep their saved mode.
- **Household Default Printer** (shown when two or more enabled printers exist) chooses which printer receives print jobs for members who have not set a personal preference.

When two or more printers are available, each user can override the household default under **Settings → Account → Default Printer**.

Every print job routes to **one** printer using this order:

1. Your personal default printer (if set and enabled)
2. The household default printer (if set and enabled)
3. The first enabled printer

Settings **Test Print** always targets the specific printer you click.

## Choosing a product label mode

Each product has a **Label Mode** controlling what prints automatically during **Purchase** (and when opening/freezing/thawing changes an item's due date):

- **No automatic label** (`none`)
- **One label per item** (`per_item`) — unique `/go/i/:id` QR per physical unit
- **Single product label** (`single`) — reusable `/go/p/:id` QR for the product

You can also reprint item, product, or location labels anytime from their detail pages.

## Designing labels with the Visual Label Designer

Under **Settings → Label Printing → Label Designer**, switch between **item**, **product**, and **location** templates:

- Place the optional **QR Code** and each field onto any position of the **3×3 anchor grid** (`Top Left` through `Bottom Right`).
- Set independent **text alignment** (`Left`, `Center`, or `Right`), **font size**, **bold**, and **icons** per field, and toggle or reorder fields within a cell by dragging their grip handles or using the arrow buttons.
- On **item** labels, the default layout places **Item Name** (`item_name`, small non-bold text) between **Product Name** and **Due Date**. When an item has no individual name, `Item Name` is omitted with no blank gap so unnamed product labels stay unchanged.
- Use the **Live Preview** size switcher to see the exact rendered output for any configured printer (including its configured rotation as printed) or label size preset.
- Select **Save Template** to apply changes across all printers, or **Reset to Default** anytime to restore the built-in layout.
