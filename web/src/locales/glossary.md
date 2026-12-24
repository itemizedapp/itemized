# Translation Glossary

Canonical domain terminology and style rules for LLM-assisted UI translation passes in itemized.
Keep every term below consistent across locales. When a native speaker reports awkward phrasing or a mistranslation via a GitHub Issue, update both the locale file and this glossary so future passes do not regress.

## Style Rules

- Keep the brand name lowercase (`itemized`) everywhere, including at the start of sentences when styled as the brand wordmark.
- Preserve every `{{variable}}` interpolation placeholder verbatim (never translate or rename variable names).
- Preserve `i18next` plural suffixes (`_one`, `_other`, and any locale-specific CLDR forms).
- Use concise button, tab, and badge labels so German, French, Spanish, and Dutch strings do not clip or wrap awkwardly on mobile viewports.
- Use informal/neutral everyday household register (natural `du` in German, `tu`/`vous`-consistent neutral imperative or `vous` in French — prefer concise infinitives/imperatives in buttons, neutral `tú`/infinitive in Spanish, neutral `je`/`u`-free infinitive/imperative in Dutch).
- Leave environment variable names (`DEFAULT_LANGUAGE`, `BASE_URL`, `DISABLE_UPDATE_CHECK`), canonical API codes (`en`, `de`, `fr`, `es`, `nl`), barcode standards (`UPC`, `EAN`, `QR`, `ZPL`, `TSPL`, `IPP`, `CUPS`), and protocol acronyms (`OIDC`, `SSO`, `PWA`, `API`) untranslated.

## Core Terminology

| English (`en`) | Meaning / Context | German (`de`) | French (`fr`) | Spanish (`es`) | Dutch (`nl`) |
| --- | --- | --- | --- | --- | --- |
| **Product** | Catalog definition (e.g., "Milk", "Eggs") | Produkt | Produit | Producto | Product |
| **Item** | Individual physical unit/lot in stock | Artikel / Einheit (use *Artikel* consistently) | Article | Artículo | Artikel |
| **Variant** | Specific size/flavor/brand option of a product | Variante | Variante | Variante | Variant |
| **Location** | Storage place (e.g., Pantry, Fridge) | Lagerort | Emplacement | Ubicación | Locatie |
| **Sub-location** | Nested child location inside another | Unterort | Sous-emplacement | Sububicación | Sublocatie |
| **Category** | Classification group (e.g., Food, Cleaning) | Kategorie | Catégorie | Categoría | Categorie |
| **Store** | Retail/grocery store (NEVER "save") | Geschäft | Magasin | Tienda | Winkel |
| **In Stock** | Status: currently available in inventory | Vorrätig | En stock | En stock | Op voorraad |
| **Due** | Expiration / best-by date (NOT payment due) | Haltbar bis / Fällig (use *Fällig* for status/labels, *MHD* or *Ablaufdatum* for date field) | Date limite / À consommer | Vencimiento / Caduca | Houdbaar tot / Vervalt |
| **Due Soon** | Status: approaching expiration date | Bald fällig | Bientôt périmé | Próximo a vencer | Vervalt binnenkort |
| **Overdue** | Status: past expiration date | Abgelaufen | Périmé | Vencido | Verlopen |
| **Consume** | Action: mark one stocked unit as used | Verbrauchen | Consommer | Consumir | Verbruiken |
| **Consume All** | Action: mark all stocked units as used | Alle verbrauchen | Tout consommer | Consumir todo | Alles verbruiken |
| **Mark Spoiled / Spoiled** | Status/action: discarded because spoiled/expired | Als verdorben markieren / Verdorben | Marquer périmé / Périmé | Marcar como echado a perder / Echado a perder | Als bedorven markeren / Bedorven |
| **Open / Opened** | Action/state: package seal broken (NOT "open file") | Öffnen / Geöffnet | Ouvrir / Ouvert | Abrir / Abierto | Openen / Geopend |
| **Transfer** | Action: move an item to another location | Umlagern | Déplacer | Mover | Verplaatsen |
| **Shopping List** | Planned items to buy | Einkaufsliste | Liste de courses | Lista de compras | Boodschappenlijst |
| **Shopping Mode** | In-store checklist mode while shopping | Einkaufsmodus | Mode courses | Modo compra | Winkelmodus |
| **Cart** | Staged items picked up during shopping | Warenkorb | Panier | Carrito | Winkelwagen |
| **Put Away** | Action: move purchased items from cart/list into stock | Einräumen | Ranger | Guardar | Opbergen |
| **Quick Actions** | One-tap Consume / Add to Cart buttons on lists | Schnellaktionen | Actions rapides | Acciones rápidas | Snelle acties |
| **Audit** | Periodic physical check of a location's inventory | Inventur | Inventaire | Auditoría | Controle |
| **Barcode** | Scannable UPC/EAN/QR code | Barcode | Code-barres | Código de barras | Barcode |
| **Label** | Printed physical sticker for a unit/location | Etikett | Étiquette | Etiqueta | Label |
| **Custom Fields** | User-defined metadata fields per category | Eigene Felder | Champs personnalisés | Campos personalizados | Aangepaste velden |
| **Demo Mode** | Public sandbox with periodic sample resets | Demomodus | Mode démo | Modo demo | Demomodus |
| **Personal API Token** | Long-lived bearer token (`itm_...`) | Persönliches API-Token | Jeton API personnel | Token API personal | Persoonlijk API-token |
