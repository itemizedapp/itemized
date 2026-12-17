## MODIFIED Requirements

### Requirement: Keyboard shortcuts for desktop navigation
The web application SHALL support desktop and command-palette keyboard shortcuts: `Cmd+K` / `Ctrl+K` globally (even inside inputs) to toggle Quick Search, `/` outside inputs to open Quick Search, `g i` (In Stock), `g s` (Shopping), `g d` (Due Soon), `g o` (Overdue), `g a` (All Items), `g ?` (Open User Guide), `n` (New), `Esc` (close active modal or navigate back), and `?` (shortcuts modal), listing Quick Search in the shortcuts modal.

#### Scenario: Navigating with keyboard shortcut
- **WHEN** a user presses `g` followed by `s` outside of an input field
- **THEN** the application navigates to `/shopping`

#### Scenario: Opening and toggling Quick Search with Cmd+K, Ctrl+K, or /
- **WHEN** a user presses `Cmd+K` or `Ctrl+K` anywhere in the app (even while focus is inside an input), or presses `/` outside of an input field
- **THEN** Quick Search opens and focuses its search input (without typing `/` into the field), and pressing `Cmd+K` or `Ctrl+K` again while Quick Search is open closes it
- **AND** opening the Keyboard Shortcuts help modal (`?`) lists the Quick Search shortcut

#### Scenario: Shortcuts suppressed while typing
- **WHEN** a user types `g`, `n`, or `/` inside a search or form input
- **THEN** no navigation or `/` Quick Search shortcut is triggered

### Requirement: Sidebar footer menu alignment
The navigation sidebar footer (in both the desktop sidebar and mobile slide-out drawer) SHALL align the `User Guide` link (`BookOpen` icon linking to `/help`) and the account/settings link (`user.email`) on the same leading horizontal axis with matching padding, icon sizing, icon-to-label spacing, and interactive surface styling, while preserving email truncation, the right-aligned `Logout` button (outside demo mode), and mobile bottom safe-area inset padding.

#### Scenario: Help and account settings links align vertically in sidebar footer
- **WHEN** a user views the navigation sidebar footer on desktop or in the mobile slide-out drawer
- **THEN** the `User Guide` link and the account/settings (`user.email`) link share the same horizontal inset (`px-2`), vertical padding (`py-1.5`), rounded surface treatment (`rounded-lg`), and icon-to-label gap (`gap-2`) so their icons and text labels align on the same vertical axis

#### Scenario: Long email address truncates without misaligning icons or pushing Logout out of view
- **WHEN** a signed-in user has a long email address in a non-demo session
- **THEN** the settings icon remains fixed-size (`shrink-0`), the email text truncates cleanly with an ellipsis inside its flex container (`min-w-0 flex-1`), and the `Logout` button remains visible and right-aligned beside it

#### Scenario: Active route state highlighted for both Help and Settings links
- **WHEN** a user navigates to `/help` or `/settings`
- **THEN** the corresponding sidebar footer link displays the active highlight style while maintaining identical horizontal alignment with the other footer link
