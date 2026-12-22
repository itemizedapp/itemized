# Spec Delta

## ADDED Requirements

### Requirement: Mobile bottom-sheet modals respect safe-area bottom insets
All responsive mobile bottom-sheet modals rendered inside `ModalBackdrop` SHALL use a shared `ModalSheet` shell that reserves `env(safe-area-inset-bottom)` padding on `< sm` viewports and resets extra safe-area padding on `sm+` centered dialogs. `ContextualHelpDrawer` SHALL reserve `env(safe-area-inset-bottom)` padding when docked at the bottom on `< lg` viewports and reset it on `lg+`.

#### Scenario: Sticky-footer purchase and scan modals clear the bottom safe area on mobile
- **WHEN** a user opens `ScannerDrawer` (either with an active sticky action footer such as `Confirm & Add` or in an idle footer-less state), `AddItemModal`, or `CartReviewModal`
- **THEN** the sheet shell applies `pb-[env(safe-area-inset-bottom)] sm:pb-0` so footer controls and idle body content clear the iOS home indicator on `< sm` viewports while keeping standard bottom padding on `sm+` centered dialogs

#### Scenario: Remaining bottom-sheet modals share consistent safe-area clearance and dialog semantics
- **WHEN** a user opens `ItemEditModal`, `VariantModal`, `ReceiptMatchModal`, `StoreLayoutEditorModal`, `BarcodeScanModal`, `CategoryModal`, `LocationModal`, `CategoryCustomFieldsModal`, or the `ShoppingPage` "Review items before finishing" / "Set Location" modals
- **THEN** each sheet shell applies mobile bottom safe-area inset padding (`pb-[env(safe-area-inset-bottom)] sm:pb-0`, or `pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5` on compact `p-5` sheets) and resets cleanly on `sm+`
- **AND** `StoreLayoutEditorModal` uses `rounded-t-2xl sm:rounded-2xl`, `max-h-[92dvh]`, and exposes only a single `role="dialog"` element

#### Scenario: Contextual help drawer clears the bottom safe area while docked on narrow viewports
- **WHEN** a user opens `ContextualHelpDrawer`
- **THEN** the drawer applies `pb-[env(safe-area-inset-bottom)] lg:pb-0` so its bottom footer clears the iOS home indicator on `< lg` viewports without adding bottom padding on `lg+` right-rail viewports
