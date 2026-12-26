# Translation Glossary

Canonical domain terminology and style rules for LLM-assisted UI translation passes in itemized.
Keep every term below consistent across locales. When a native speaker reports awkward phrasing or a mistranslation via a GitHub Issue, update both the locale file and this glossary so future passes do not regress.

## Style Rules

- Keep the brand name lowercase (`itemized`) everywhere, including at the start of sentences when styled as the brand wordmark.
- Preserve every `{{variable}}` interpolation placeholder verbatim (never translate or rename variable names).
- Preserve `i18next` CLDR plural suffixes matching `Intl.PluralRules(locale).resolvedOptions().pluralCategories`:
  - `en`, `de`, `nl`, `sv`, `nb`, `da`, `fi`, `tr`: `_one`, `_other`
  - `fr`, `es`, `it`, `pt-BR`: `_one`, `_many`, `_other`
  - `pl`, `cs`: `_one`, `_few`, `_many`, `_other`
  - `ja`, `zh-CN`, `zh-TW`, `ko`: `_other` only
- Use concise button, tab, and badge labels so strings (especially in German, Finnish, Polish, Czech, and CJK) do not clip or wrap awkwardly on mobile viewports.
- Use natural everyday household register per language:
  - **Western EU:** neutral `du` in German (`de`), concise infinitives/imperatives or `vous` in French (`fr`), neutral `tú`/infinitive in Spanish (`es`), neutral `je`/infinitive in Dutch (`nl`).
  - **Romance & Nordics:** neutral infinitive/`tu` in Italian (`it`), neutral `você`/infinitive in Brazilian Portuguese (`pt-BR`), natural `du`/infinitive in Swedish (`sv`), Norwegian Bokmål (`nb`), and Danish (`da`), concise everyday imperative/noun in Finnish (`fi`).
  - **Slavic & Turkish:** neutral infinitive/imperative (or `ty`) in Polish (`pl`) and Czech (`cs`), neutral `sen`/infinitive in Turkish (`tr`).
  - **East Asian (CJK):** polite-neutral `です・ます` for descriptions and concise nouns/verbs for buttons in Japanese (`ja`); natural Mainland Simplified terminology in `zh-CN` vs. natural Taiwan Traditional terminology in `zh-TW`; polite-neutral `해요` for sentences and concise nouns for labels in Korean (`ko`).
- Format localized decimal examples inside placeholders using each locale's `Intl.NumberFormat` decimal separator (`.` for `en`, `ja`, `zh-CN`, `zh-TW`, `ko`; `,` for `de`, `fr`, `es`, `nl`, `it`, `pt-BR`, `pl`, `sv`, `nb`, `da`, `fi`, `cs`, `tr`).
- Leave environment variable names (`DEFAULT_LANGUAGE`, `BASE_URL`, `DISABLE_UPDATE_CHECK`), canonical API codes (`en`, `de`, `fr`, `es`, `nl`, `it`, `pt-BR`, `pl`, `sv`, `nb`, `da`, `fi`, `cs`, `ja`, `zh-CN`, `zh-TW`, `ko`, `tr`), barcode standards (`UPC`, `EAN`, `QR`, `ZPL`, `TSPL`, `IPP`, `CUPS`), and protocol acronyms (`OIDC`, `SSO`, `PWA`, `API`) untranslated.

## Core Terminology — Western Europe (`de`, `fr`, `es`, `nl`)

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

## Core Terminology — Romance & Nordics (`it`, `pt-BR`, `sv`, `nb`, `da`, `fi`)

| English (`en`) | Italian (`it`) | Portuguese BR (`pt-BR`) | Swedish (`sv`) | Norwegian Bokmål (`nb`) | Danish (`da`) | Finnish (`fi`) |
| --- | --- | --- | --- | --- | --- | --- |
| **Product** | Prodotto | Produto | Produkt | Produkt | Produkt | Tuote |
| **Item** | Articolo | Item | Artikel | Artikkel | Artikel | Erä |
| **Variant** | Variante | Variante | Variant | Variant | Variant | Muunnos |
| **Location** | Posizione | Local | Plats | Plassering | Placering | Sijainti |
| **Sub-location** | Sottoposizione | Sublocal | Underplats | Underplassering | Underplacering | Alisijainti |
| **Category** | Categoria | Categoria | Kategori | Kategori | Kategori | Kategoria |
| **Store** | Negozio | Loja | Butik | Butikk | Butik | Kauppa |
| **In Stock** | Disponibile | Em estoque | I lager | På lager | På lager | Varastossa |
| **Due** | Scadenza | Validade | Bäst före | Utløper | Udløber | Erääntyy |
| **Due Soon** | In scadenza | Vence em breve | Löper snart ut | Utløper snart | Udløber snart | Erääntyy pian |
| **Overdue** | Scaduto | Vencido | Utgången | Utgått | Udløbet | Vanhentunut |
| **Consume** | Consuma | Consumir | Förbruka | Forbruk | Forbrug | Käytä |
| **Consume All** | Consuma tutto | Consumir tudo | Förbruka alla | Forbruk alle | Forbrug alle | Käytä kaikki |
| **Mark Spoiled / Spoiled** | Segna come avariato / Avariato | Marcar como estragado / Estragado | Markera som förstörd / Förstörd | Merk som ødelagt / Ødelagt | Marker som fordærvet / Fordærvet | Merkitse pilaantuneeksi / Pilaantunut |
| **Open / Opened** | Apri / Aperto | Abrir / Aberto | Öppna / Öppnad | Åpne / Åpnet | Åbn / Åbnet | Avaa / Avattu |
| **Transfer** | Sposta | Transferir | Flytta | Flytt | Flyt | Siirrä |
| **Shopping List** | Lista della spesa | Lista de compras | Inköpslista | Handleliste | Indkøbsliste | Ostoslista |
| **Shopping Mode** | Modalità spesa | Modo compras | Handlingsläge | Handlemodus | Indkøbstilstand | Ostostila |
| **Cart** | Carrello | Carrinho | Varukorg | Handlevogn | Kurv | Ostoskori |
| **Put Away** | Riponi | Guardar | Plocka undan | Sett på plass | Sæt på plads | Laita paikalleen |
| **Quick Actions** | Azioni rapide | Ações rápidas | Snabbåtgärder | Hurtighandlinger | Hurtighandlinger | Pikatoiminnot |
| **Audit** | Inventario | Auditoria | Inventering | Varetelling | Optælling | Inventaario |
| **Barcode** | Codice a barre | Código de barras | Streckkod | Strekkode | Stregkode | Viivakoodi |
| **Label** | Etichetta | Etiqueta | Etikett | Etikett | Etiket | Tarra |
| **Custom Fields** | Campi personalizzati | Campos personalizados | Egna fält | Egendefinerte felt | Brugerdefinerede felter | Mukautetut kentät |
| **Demo Mode** | Modalità demo | Modo demo | Demoläge | Demomodus | Demotilstand | Demotila |
| **Personal API Token** | Token API personale | Token de API pessoal | Personlig API-token | Personlig API-token | Personligt API-token | Henkilökohtainen API-avain |

## Core Terminology — Slavic & Turkish (`pl`, `cs`, `tr`)

| English (`en`) | Polish (`pl`) | Czech (`cs`) | Turkish (`tr`) |
| --- | --- | --- | --- |
| **Product** | Produkt | Produkt | Ürün |
| **Item** | Sztuka / Artykuł (use *Artykuł* consistently) | Položka | Öğe |
| **Variant** | Wariant | Varianta | Çeşit |
| **Location** | Lokalizacja | Umístění | Konum |
| **Sub-location** | Podlokalizacja | Podumístění | Alt konum |
| **Category** | Kategoria | Kategorie | Kategori |
| **Store** | Sklep | Obchod | Mağaza |
| **In Stock** | Na stanie | Skladem | Stokta |
| **Due** | Ważność / Termin | Trvanlivost / Termín | Son kullanma |
| **Due Soon** | Wkrótce wygasa | Brzy vyprší | Yakında dolacak |
| **Overdue** | Przeterminowane | Prošlé | Süresi doldu |
| **Consume** | Zużyj | Spotřebovat | Tüket |
| **Consume All** | Zużyj wszystko | Spotřebovat vše | Tümünü tüket |
| **Mark Spoiled / Spoiled** | Oznacz jako zepsute / Zepsute | Označit jako zkažené / Zkažené | Bozuldu işaretle / Bozuk |
| **Open / Opened** | Otwórz / Otwarte | Otevřít / Otevřeno | Aç / Açıldı |
| **Transfer** | Przenieś | Přesunout | Taşı |
| **Shopping List** | Lista zakupów | Nákupní seznam | Alışveriş listesi |
| **Shopping Mode** | Tryb zakupów | Nákupní režim | Alışveriş modu |
| **Cart** | Koszyk | Košík | Sepet |
| **Put Away** | Odłóż na miejsce | Uložit | Yerleştir |
| **Quick Actions** | Szybkie akcje | Rychlé akce | Hızlı işlemler |
| **Audit** | Inwentaryzacja | Inventura | Sayım |
| **Barcode** | Kod kreskowy | Čárový kód | Barkod |
| **Label** | Etykieta | Štítek | Etiket |
| **Custom Fields** | Pola niestandardowe | Vlastní pole | Özel alanlar |
| **Demo Mode** | Tryb demo | Demo režim | Demo modu |
| **Personal API Token** | Osobisty token API | Osobní API token | Kişisel API belirteci |

## Core Terminology — East Asian (`ja`, `zh-CN`, `zh-TW`, `ko`)

| English (`en`) | Japanese (`ja`) | Simplified Chinese (`zh-CN`) | Traditional Chinese (`zh-TW`) | Korean (`ko`) |
| --- | --- | --- | --- | --- |
| **Product** | 商品 | 商品 | 商品 | 제품 |
| **Item** | 在庫アイテム | 物品 | 物品 | 항목 |
| **Variant** | バリエーション | 规格 | 規格 | 옵션 |
| **Location** | 保管場所 | 位置 | 位置 | 위치 |
| **Sub-location** | サブ保管場所 | 子位置 | 子位置 | 하위 위치 |
| **Category** | カテゴリ | 分类 | 分類 | 카테고리 |
| **Store** | 店舗 | 商店 | 商店 | 매장 |
| **In Stock** | 在庫あり | 有库存 | 有庫存 | 재고 있음 |
| **Due** | 賞味期限 | 到期日 | 到期日 | 소비기한 |
| **Due Soon** | 期限間近 | 即将到期 | 即將到期 | 만료 임박 |
| **Overdue** | 期限切れ | 已过期 | 已過期 | 만료됨 |
| **Consume** | 消費 | 消耗 | 消耗 | 소비 |
| **Consume All** | すべて消費 | 全部消耗 | 全部消耗 | 모두 소비 |
| **Mark Spoiled / Spoiled** | 廃棄済みにする / 廃棄 | 标记为变质 / 已变质 | 標記為變質 / 已變質 | 상함 표시 / 상함 |
| **Open / Opened** | 開封 / 開封済み | 开封 / 已开封 | 開封 / 已開封 | 개봉 / 개봉됨 |
| **Transfer** | 移動 | 转移 | 轉移 | 이동 |
| **Shopping List** | 買い物リスト | 购物清单 | 購物清單 | 장보기 목록 |
| **Shopping Mode** | 買い物モード | 购物模式 | 購物模式 | 장보기 모드 |
| **Cart** | カート | 购物车 | 購物車 | 장바구니 |
| **Put Away** | 収納 | 入库收纳 | 收納歸位 | 정리하기 |
| **Quick Actions** | クイック操作 | 快捷操作 | 快捷操作 | 빠른 작업 |
| **Audit** | 棚卸し | 盘点 | 盤點 | 재고 조사 |
| **Barcode** | バーコード | 条形码 | 條碼 | 바코드 |
| **Label** | ラベル | 标签 | 標籤 | 라벨 |
| **Custom Fields** | カスタム項目 | 自定义字段 | 自訂欄位 | 사용자 지정 필드 |
| **Demo Mode** | デモモード | 演示模式 | 示範模式 | 데모 모드 |
| **Personal API Token** | 個人用APIトークン | 个人 API 令牌 | 個人 API 權杖 | 개인 API 토큰 |
