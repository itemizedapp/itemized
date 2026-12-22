# Spec Delta

## ADDED Requirements

### Requirement: Device-local scanner camera preference in Account settings
The **Account & Preferences** panel (for all roles, Demo Mode, and `auth_mode: "home_assistant"`) SHALL provide a `Scanner Camera` `radiogroup` (`Auto | On | Off`) noting it applies to **this device only**: `Auto` (on for mobile, off for desktop), `On` (always on), `Off` (always off), with manual `Camera` toggle usable. Changes SHALL persist in `localStorage` (`itemized.scannerCameraDefault`, `"auto" | "on" | "off"`, default `"auto"`) without calling `/api/auth/account`.

#### Scenario: Selecting Off persists locally without an API request
- **WHEN** an authenticated user selects `Off` in the `Scanner Camera` segmented control under **Settings → Account & Preferences**
- **THEN** the preference is saved in browser `localStorage` as `"off"` without calling `PATCH /api/auth/account`, a confirmation notice is shown, and subsequent scanner opens on that browser do not auto-start the camera

#### Scenario: Selecting On persists locally without an API request
- **WHEN** an authenticated user selects `On` in the `Scanner Camera` segmented control under **Settings → Account & Preferences**
- **THEN** the preference is saved in browser `localStorage` as `"on"` without calling `PATCH /api/auth/account`, a confirmation notice is shown, and subsequent scanner opens on that browser auto-start the camera even on desktop

#### Scenario: Preference persists across page reloads and falls back safely when empty or invalid
- **WHEN** a user reloads the browser after selecting `On` or `Off`
- **THEN** `Scanner Camera` remains set to the previously chosen value
- **AND** when `localStorage` is empty, unavailable, or contains an unrecognized value, `Scanner Camera` defaults to `Auto` without errors

#### Scenario: Scanner Camera preference remains editable in Demo Mode and Home Assistant mode
- **WHEN** a user opens **Settings → Account & Preferences** while `demoMode` is active or `auth_mode` is `"home_assistant"`
- **THEN** the `Scanner Camera` segmented control is enabled and updates browser `localStorage` normally

### Requirement: Sticky modal action footer for purchase and item-entry modals
`AddItemModal` and `CartReviewModal` (which share `PurchaseItemForm` with the `Scan` modal) SHALL render their primary submit and queue footer actions (`Add Item` / `Add N Items`, `Save`, or `Skip` + `Save & Next`) in a pinned modal footer outside the scrollable modal body so users can confirm without scrolling on mobile, tablet, and compact desktop viewports.

#### Scenario: AddItemModal pins its submit action outside the scrollable body
- **WHEN** a user opens `AddItemModal` for a product
- **THEN** the `Add Item` / `Add N Items` submit button renders inside a pinned modal footer below the scrollable form body and submits the form when clicked

#### Scenario: CartReviewModal pins single-item and queue actions outside the scrollable body
- **WHEN** a user opens `CartReviewModal` in single-item mode or `Review 1 of N` queue mode
- **THEN** the primary submit button (or `Skip` + `Save & Next` button row in queue mode) renders inside a pinned modal footer below the scrollable form body and submits or advances the queue when clicked
