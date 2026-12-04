# Spec Delta

## ADDED Requirements

### Requirement: Responsive Edit Store and New Store bar controls
The `/shopping` top store bar SHALL keep the store selector, **`Edit Store`** (when a store is selected), and **`New Store`** on a single horizontal row without wrapping **`New Store`** onto a second line. **`Edit Store`** SHALL use a pencil icon matching other edit actions in the app, SHALL provide accessible `Edit Store` labeling (`aria-label` and `title`), and SHALL collapse its text label (`hidden sm:inline`) to an icon-only button on smaller viewports while **`New Store`** always remains spelled out.

#### Scenario: Edit Store uses pencil icon and stays labeled on wider screens
- **WHEN** a user selects a saved Store Layout in the `/shopping` store bar
- **THEN** the **`Edit Store`** button renders a `Pencil` icon (not `Settings2`) with accessible label and tooltip `"Edit Store"` and its visible `"Edit Store"` label wrapped in `hidden sm:inline`

#### Scenario: Narrow viewports keep New Store spelled out on one line
- **WHEN** the `/shopping` store bar renders with a selected Store Layout on a smaller-width viewport (`< sm`)
- **THEN** the store bar stays on a single row (`min-w-0 flex-1` truncating the store selector as needed), **`Edit Store`** collapses to an icon-only pencil button, and **`New Store`** stays spelled out (`whitespace-nowrap`) on the same line
