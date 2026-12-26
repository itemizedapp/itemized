---
title: Settings overview
summary: Navigate Personal and Admin Settings panels for Account, Language & Preferences, Notifications, API Tokens, General, Users & SSO, AI, and Label Printing.
audience: user
entry_point: configure
order: 4
capabilities:
  - web-ui
  - ui-internationalization
screens:
  - settings
---

![Itemized Settings screen displaying the left sub-navigation and Account & Preferences panel](../assets/settings.png)

Open **Settings** by clicking your email address in the bottom-left sidebar footer (or visiting `/settings`). Settings is organized into **Personal** and **Admin** panels in the left navigation (or a grouped dropdown selector on mobile). Every card includes a **Learn more** link that opens its matching guide beside the page without discarding unsaved edits.

## Personal panels (all users)

- **Account & Preferences** (`/settings`): Update your email address and password, choose your **Appearance** theme (**System**, **Light**, or **Dark**), select your UI **Language** (or **Default** to inherit the instance or browser setting), toggle one-tap **Quick Actions** (**Open** and **Consume** on inventory lists and **Add to Cart** in **Shopping**), and set the device-local **Scanner Camera** default (**Auto**, **On**, or **Off**). See [Household accounts and OIDC SSO](accounts-and-sso.md).
- **Notifications** (`/settings?tab=notifications`): Enroll browsers and mobile PWAs for Web Push, send test alerts, and schedule daily **Expiring & Overdue** and **Shopping List** digests. See [Push notifications](push-notifications.md).
- **API Tokens** (`/settings?tab=api-tokens`): Create and revoke long-lived Personal API Tokens for Home Assistant, iOS Shortcuts, and scripts. See [API tokens and Home Assistant](api-tokens-and-integrations.md).

## Admin panels (administrators only)

- **General** (`/settings?tab=general`): Set the **Base URL** encoded in printed QR labels, the **Due Date Rolling Average Count**, the household **Currency** (`USD` by default) used to format and parse prices, the **Household Language** (**Auto (Browser language)** by default, locked when `DEFAULT_LANGUAGE` is set including `auto` or in Demo Mode), the **Location Audit Interval (days)** (default `90`; `0` disables overdue audit reminders) that drives audit freshness badges on `/locations`, and the household **Timezone** (IANA name such as `America/New_York`) used to evaluate daily notification digests. See [Inventory and expiration tracking](../use/inventory-and-expiration.md), [Locations and categories](../use/locations-and-categories.md#location-audit-freshness), and [Push notifications](push-notifications.md).
- **Users & SSO** (`/settings?tab=users-sso`): Create, promote/demote, or remove household accounts, and configure optional OIDC single sign-on, auto-provisioning, and forced OIDC login. See [Household accounts and OIDC SSO](accounts-and-sso.md).
- **AI & Classification** (`/settings?tab=ai`): Connect Anthropic, OpenAI, Gemini, or local Ollama for automatic UPC normalization and bulk reclassification, plus an independent vision model for receipt matching. See [UPC lookup and AI classification](upc-and-ai.md).
- **Label Printing** (`/settings?tab=printing`): Configure Zebra, Brother QL, TSPL, CUPS/IPP, or local browser printers and customize layouts with the Visual Label Designer. See [Label printing and visual label designer](label-printing.md).

Settings saved in the UI override environment variable defaults; see the [Configuration reference](../self-hosting/configuration.md) for container-only variables.
