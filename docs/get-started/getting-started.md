---
title: Getting started
summary: Complete first-run setup, add your first product, record stock, and check Due Soon and Shopping List.
audience: user
entry_point: get-started
order: 1
capabilities:
  - web-ui
screens:
  - product-new
---

![Itemized inventory dashboard showing In Stock products, sidebar counts, and location tree](../assets/inventory.png)

Get from a fresh itemized instance to tracking your pantry, fridge, and freezer in a few minutes.

## Create your administrator account

When you open itemized for the first time, the setup screen prompts you to create the initial **Admin** account with an email address and password (at least 8 characters). You can add other household members or configure OIDC later in [Accounts and SSO](../configure/accounts-and-sso.md).

## Finish first-run household setup

On a fresh instance, the home page displays a **Welcome to itemized** card to walk administrators through setup before adding items:

1. **Set up locations & categories:** Select **Load Starter Setup** to add a ready-to-use grocery-store category list and common household locations (with freezers pre-flagged), or customize your tree in **Locations** and **Categories**. You can also type a new name directly inside the Category or Location dropdowns while adding or scanning a product to create it on the spot.
2. **Confirm timezone & currency:** Confirm your browser-detected timezone in one click so expiration dates and reminder digests align with your household, or open **General Settings** to pick a different timezone or currency.
3. **Enable AI naming & receipt matching (Optional):** Follow **Set up AI** to turn on free-tier AI product naming and receipt photo matching in **Settings → AI & Classification** before scanning your first barcode. See [UPC lookup and AI classification](../configure/upc-and-ai.md).

## Add your first product

1. Press `n` (or select **+ New Product**) to open the New Product form.
2. Enter a clear name following the `Item, Variety, Detail` style (such as *Milk, Whole, Organic*). Itemized checks for similar existing products as you type to prevent duplicates.
3. Choose a **Category**, **Default Location**, and optional **Minimum Stock** level.
4. Leave **Calculate due date from rolling average of recent purchases** checked, or uncheck it to set a fixed number of days.
5. Select **Save Product**.

## Record stock with Scan

Select **Scan** from the sidebar (or the bottom dock on mobile), stay in **Purchase** mode, and scan a retail barcode or pick your product. Enter the quantity, confirm the location and due date, and submit.

## Review your dashboard

Use the sidebar filters to see what is **In Stock**, what is **Due Soon** or **Overdue**, and what needs restocking on your **Shopping List**.
