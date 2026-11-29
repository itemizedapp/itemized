# Spec Delta

## MODIFIED Requirements

### Requirement: Single-row responsive product header actions
On `/products/:id`, the header title and category subtitle SHALL wrap cleanly onto additional lines when long instead of truncating with ellipses, and the header subtitle SHALL display only the category (omitting product location). The top action controls (`Add to List` / `On List`, `Print Label` when a printer is configured, `Edit`, `Delete`) SHALL stay right-aligned on a single horizontal row (icon-only on mobile, icon + text on wider viewports), sharing the title line when space permits and wrapping right-aligned onto a second row otherwise. `Print Label` SHALL be omitted when `printers_enabled` is `false`.

#### Scenario: Narrow mobile viewport keeps actions on one row
- **WHEN** a user opens `/products/:id` on a mobile viewport
- **THEN** all visible header actions render as compact, right-aligned icon buttons on one row without wrapping amongst themselves, and each button has an accessible label describing its action

#### Scenario: Narrow mobile viewport with short title fits header actions on the same line
- **WHEN** a user opens `/products/:id` on a mobile viewport and the back button, product title/category subtitle, and compact icon action buttons fit within the available header width
- **THEN** all visible action buttons render on the same horizontal line as the title, aligned to the right edge of the header

#### Scenario: Narrow mobile viewport with long title wraps header actions right-aligned
- **WHEN** a user opens `/products/:id` on a mobile viewport and the product title or category subtitle is too wide to share a line with the header action buttons
- **THEN** the product title and category subtitle wrap cleanly onto additional lines without truncation ellipses, location is omitted from the subtitle, and the visible action buttons wrap together onto a single right-aligned row below the title without horizontal overflow

#### Scenario: Header omits Print Label button when no printers are configured
- **WHEN** `printers_enabled` is `false` and a user opens `/products/:id`
- **THEN** the `Print Product Label` button is not rendered while `Add to List` / `On List`, `Edit`, and `Delete` remain right-aligned on a single row
