# Spec Delta

## MODIFIED Requirements

### Requirement: iOS and mobile form control layout and dark-mode styling
Form controls in multi-column responsive grids—including native `<input type="date">` and `<select>` controls—SHALL stay within their assigned column bounds on iOS, clip long `<select>` option text inside control bounds without leaking horizontal scroll width, maintain consistent heights across adjacent fields, and declare `color-scheme` matching the active theme (`light` in light mode, `dark` in dark mode). The main vertical scroll containers (`<main id="main-content">` and split-pane content panes) SHALL explicitly set `overflow-x-hidden` alongside `overflow-y-auto` so iOS WebKit shadow-DOM overflow cannot trigger spurious horizontal scrolling. In the Purchase form, `Label Mode` SHALL be shown only when `printers_enabled` is `true` and omitted otherwise without empty trailing columns.

#### Scenario: Due Date does not overlap Label Mode in the Purchase form on iOS
- **WHEN** `printers_enabled` is `true` and a user opens the `Scan & Action` Purchase form on an iOS mobile viewport (whether `Due Date` is empty or populated)
- **THEN** the `Due Date` input stays strictly within its left grid column (`min-width: 0`, `max-width: 100%`) without extending behind the adjacent `Label Mode` selector

#### Scenario: Adjacent Purchase form controls align vertically with consistent height
- **WHEN** a user views the `Quantity`, `Location`, `Due Date`, and (when `printers_enabled` is `true`) `Label Mode` grid in the `Scan & Action` Purchase form on iOS or desktop
- **THEN** all visible controls render with uniform height and aligned baselines without vertical collapse when `Due Date` is empty

#### Scenario: Purchase form omits Label Mode when no printers are configured
- **WHEN** `printers_enabled` is `false` and a user opens the `Scan & Action` Purchase form
- **THEN** the `Label Mode` selector is not rendered and the remaining `Quantity`, `Location`, and `Due Date` controls render cleanly without an empty trailing column on desktop

#### Scenario: Native form chrome respects dark theme contrast
- **WHEN** a user views native `<select>` or `<input type="date">` controls across the web application on iOS or desktop while dark mode is active
- **THEN** the root document declares `color-scheme: dark` so native select chevrons, calendar icons, and picker sheets render with dark-theme contrast

#### Scenario: Native form chrome respects light theme contrast
- **WHEN** a user views native `<select>` or `<input type="date">` controls across the web application on iOS or desktop while light mode is active
- **THEN** the root document declares `color-scheme: light` so native select chevrons, calendar icons, and picker sheets render with light-theme contrast

#### Scenario: Long native select options do not trigger horizontal scrolling on iOS PWA
- **WHEN** a user views a page containing long native `<select>` options (such as `/settings?tab=printing`) in iOS Safari or standalone PWA mode where form controls render at `16px`
- **THEN** `<select>` text is clipped cleanly inside its box (`max-width: 100%`, `overflow: hidden`, `text-overflow: ellipsis`) and `<main id="main-content">` explicitly sets `overflow-x-hidden` so the page cannot scroll horizontally into blank space
