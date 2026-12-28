# Spec Delta

## ADDED Requirements

### Requirement: Dimmed parent prefixes in hierarchical drill-down selectors
The hierarchical drill-down selector (`HierarchySelect`) SHALL render `" > "`-delimited hierarchy paths in its selected trigger value, cross-hierarchy search result rows (both unselected and selected highlighted states), and drilled-in parent breadcrumb header with the leaf segment preserving the control or row's existing text color and the ancestor prefix including the trailing `" > "` separator visually dimmed relative to the leaf (using relative dimming so indigo-highlighted selected rows dim within the same hue). Single-segment names containing no `" > "` separator SHALL render without a dimmed prefix. Indented tree views (navigation sidebar and taxonomy management list item names) SHALL remain unchanged, continuing to display indented short names.

#### Scenario: Selected trigger value dims ancestor prefix while keeping primary leaf color
- **WHEN** a `HierarchySelect` has a nested node selected (such as `Kitchen > Fridge > Top Shelf`)
- **THEN** the trigger button renders `Kitchen > Fridge > ` dimmed relative to `Top Shelf` while keeping `Top Shelf` in the trigger's existing primary text color and preserving full text content

#### Scenario: Cross-hierarchy search results dim parents in both unselected and selected states
- **WHEN** a user searches inside `HierarchySelect` and matching nested nodes appear in the results list (including the currently selected node highlighted in indigo)
- **THEN** every matching row renders its ancestor prefix plus `" > "` dimmed relative to the leaf segment
- **AND** the currently selected indigo-highlighted row dims its ancestor prefix relatively in the same hue without clashing slate text colors

#### Scenario: Drilled-in parent breadcrumb header dims ancestor prefix
- **WHEN** a user drills into a nested node (depth >= 1) inside `HierarchySelect` whose header shows a full path (e.g., `Kitchen > Fridge`)
- **THEN** the header renders `Kitchen > ` dimmed relative to `Fridge` while keeping `Fridge` in the header's existing text color

#### Scenario: Single-segment names and indented trees remain unaffected
- **WHEN** a `HierarchySelect` displays a top-level node without `" > "` (e.g., `Kitchen`) or the user views the sidebar or taxonomy management lists
- **THEN** top-level selector names render with no dimmed prefix and indented tree views continue rendering each node's indented short name unchanged
