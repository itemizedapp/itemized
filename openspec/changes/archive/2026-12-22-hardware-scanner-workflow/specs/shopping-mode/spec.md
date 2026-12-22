# Spec Delta

## MODIFIED Requirements

### Requirement: Mobile auto-started live camera in Shopping Mode scanners
Matching `Scan`, `Scan to Cart` (`Purchase` -> `Add to Cart`) and `Put Away` **`Set Location`** SHALL honor `Scanner Camera`: `Auto` (on for mobile, off for desktop), `On` (always on, still toggleable off), and `Off` (always off with input focused and manual `Camera` usable). **`Add Details`** / **`Add to Cart`** enrichment modals SHALL keep their scanner camera collapsed by default.

#### Scenario: Scan / Add Item auto-starts live camera on mobile devices
- **WHEN** a user opens **Scan to Cart** (or **Scan Item to Cart**) on `/shopping` on a mobile viewport or coarse-pointer touch device with the device-local `Scanner Camera` preference set to `Auto`
- **THEN** the live camera viewfinder is enabled by default without requiring an extra tap on the Camera button, and the user can still toggle the camera off or type to search

#### Scenario: Scan / Add Item keeps camera hidden by default on desktop
- **WHEN** a user opens **Scan to Cart** (or **Scan Item to Cart**) on `/shopping` on a non-mobile desktop viewport with the device-local `Scanner Camera` preference set to `Auto`
- **THEN** the live camera viewfinder remains hidden by default until the user clicks the Camera button

#### Scenario: Scan Location auto-starts live camera on mobile devices
- **WHEN** a user checks one or more items and opens **Set Location** in `Put Away` (from the mobile bottom dock or desktop action bar) on a mobile viewport or coarse-pointer touch device with the device-local `Scanner Camera` preference set to `Auto`
- **THEN** the live camera viewfinder is enabled by default without requiring an extra tap on the Camera button, and the user can still toggle the camera off, enter a QR code manually, or pick a destination from the hierarchy selector

#### Scenario: Scan Location keeps camera hidden by default on desktop
- **WHEN** a user checks one or more items and opens **Set Location** in `Put Away` on a non-mobile desktop viewport with the device-local `Scanner Camera` preference set to `Auto`
- **THEN** the live camera viewfinder remains hidden by default until the user clicks the Camera button

#### Scenario: Shopping Mode scanners respect device-local Scanner Camera On on desktop
- **WHEN** a user sets the device-local `Scanner Camera` preference to `On` and opens **Scan to Cart** or `Put Away` **Set Location** on a non-mobile desktop viewport
- **THEN** the live camera viewfinder is enabled by default without requiring an extra tap on the Camera button, and the user can still toggle the camera off

#### Scenario: Shopping Mode scanners respect device-local Scanner Camera Off on mobile
- **WHEN** a user sets the device-local `Scanner Camera` preference to `Off` and opens **Scan to Cart** or `Put Away` **Set Location** on a mobile viewport or coarse-pointer touch device
- **THEN** the live camera viewfinder remains hidden by default, the scanner input receives focus automatically, and the manual `Camera` button remains available
