# Spec Delta

## ADDED Requirements

### Requirement: Mobile auto-started live camera in Shopping Mode scanners
Matching `Scan / Action`, opening the Shopping Mode **Scan / Add Item** drawer (`shopping` phase) or Transfer Mode **Scan Location** scanner (`transferring` phase) SHALL auto-start the live camera viewfinder by default on mobile viewports or coarse-pointer touch devices (while allowing the user to toggle the camera off or enter/search manually) and SHALL keep the live camera hidden by default on non-mobile desktop devices.

#### Scenario: Scan / Add Item auto-starts live camera on mobile devices
- **WHEN** a user opens **Scan / Add Item** in Shopping Mode (for example, from the mobile bottom dock) on a mobile viewport or coarse-pointer touch device
- **THEN** the live camera viewfinder is enabled by default without requiring an extra tap on the Camera button, and the user can still toggle the camera off or type to search

#### Scenario: Scan / Add Item keeps camera hidden by default on desktop
- **WHEN** a user opens **Scan / Add Item** in Shopping Mode on a non-mobile desktop viewport
- **THEN** the live camera viewfinder remains hidden by default until the user clicks the Camera button

#### Scenario: Scan Location auto-starts live camera on mobile devices
- **WHEN** a user checks one or more items and opens **Scan Location** in Transfer Mode (from the mobile bottom dock or the bottom transfer action bar) on a mobile viewport or coarse-pointer touch device
- **THEN** the live camera viewfinder is enabled by default without requiring an extra tap on the Camera button, and the user can still toggle the camera off or enter a code manually

#### Scenario: Scan Location keeps camera hidden by default on desktop
- **WHEN** a user checks one or more items and opens **Scan Location** in Transfer Mode on a non-mobile desktop viewport
- **THEN** the live camera viewfinder remains hidden by default until the user clicks the Camera button

### Requirement: Consistent modal presentation for Shopping Mode scanners
The Transfer Mode **Scan Location QR Code** scanner modal SHALL match the visual presentation of the **Scan & Add to Cart** modal: a full-width bottom-docked sheet on mobile viewports (centered up to `max-w-2xl` on larger viewports) with a bordered header, matching title font size, helper subtitle, and close button sizing.

#### Scenario: Scan Location modal matches Scan & Add to Cart layout and typography
- **WHEN** a user opens **Scan Location** in Transfer Mode
- **THEN** the modal renders as a full-width bottom-docked sheet on mobile (without floating outer mobile margins), displays a bordered header with the title and helper subtitle in the same typography as **Scan & Add to Cart**, and provides a matching close button and scanner body padding
