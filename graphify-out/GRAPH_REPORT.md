# Graph Report - itemized  (2026-12-23)

## Corpus Check
- 340 files · ~484,584 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 12 file(s) not represented in the graph (top: (none) 11, .toml 1)

## Summary
- 3470 nodes · 12934 edges · 151 communities (134 shown, 17 thin omitted)
- Extraction: 81% EXTRACTED · 19% INFERRED · 0% AMBIGUOUS · INFERRED: 2418 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `e9546eda`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- HTTP Handlers & Responses
- Classifier
- go_pkg_context
- Users & Auth Service
- NowUTC
- App Entrypoint & API Docs Tests
- .listAllCategories
- Server Construction & Demo Mode
- Catalog & Item Naming
- .handleCheckShoppingListProduct
- newHATestServer
- Store
- Domain Model & Measurements
- ProductDetailPage.test.tsx
- context.Context
- Action Menus & Bulk Bars
- .computeProductPriceHistory
- time.Time
- testing.T
- Release Tooling
- Web Package Dependencies
- apiFetch
- CI Deploy Workflows
- Barcode Scanner Overlay
- ScannerDrawer.tsx
- Scanner Drawer & Due Dates
- Shopping Page & Label Printing
- UPC Lookup
- Stores & Event Brokers
- Currency & Price History
- Shopping List Tests
- Update Checker
- Settings Panels & Help
- Label Rendering
- Update Metrics Worker
- Docs Check & Generation
- Products Page & Scroll Restore
- Web API Types
- Receipt Upload Tests
- subpath_test.go
- main
- itemized_patch
- .Render
- ref_vitest
- main
- Scanner.test.tsx
- @tanstack/react-query
- a11y.ts
- pairingStore
- HelpPage.tsx
- mcp_test.go
- SettingsPage.tsx
- RenderedLabel
- compilerOptions
- api/shopping.go
- llm/receipt.go
- with
- time.Duration
- ThemeContext.tsx
- .ClassifyWithContext
- .ParseReceipt
- QrActionPage.tsx
- Architecture overview
- updates/package.json
- Message
- Available tools
- release
- shared.go
- RenderLabel
- lib.ts
- LabelPrintingPanel.tsx
- Layout.tsx
- UPC lookup and AI classification
- NumberInput.tsx
- StoreLayoutsPage.test.tsx
- setupCatalogTestServer
- itemized README
- search.go
- CustomFieldImageInputs.test.tsx
- .MediaReady
- store_price.go
- basepath_test.go
- itemized Changelog
- BarcodeScanner
- net/http.Response
- Architecture overview
- Privacy policy
- TaxonomyPages.tsx
- tag
- MiddlewareWithTrust
- StoreLayoutEditorModal.tsx
- NotificationsCard.tsx
- ReceiptMatchModal.tsx
- Inventory and expiration tracking
- time.Duration
- newVariantTestEnv
- QuickSearch.tsx
- withBase
- VariantModal
- compilerOptions
- .handleUpdatePrinter
- input
- shopping_reminder.yaml
- action
- input
- .reclassifyBatch
- docker-publish.yml
- steps
- sequence
- number
- person
- manifest.json
- createShoppingListFetch
- FakeEventSource
- pwa-basepath.test.ts
- release-prepare skill
- ShoppingPage.test.tsx
- Home Assistant integration
- blueprints_test.go
- max_items
- expiration_actions.yaml
- variables
- data
- scripts
- dependencies
- env
- notify_time
- variables
- updates/updates_test.go
- ProductsPage.test.tsx
- pwa.test.ts
- choose
- snooze_days
- trigger
- MockResizeObserver
- MockBarcodeDetector
- jsdom.d.ts
- react
- MockBarcodeDetector
- integrationItem
- Variants and barcodes
- docker-entrypoint.sh
- isPrivateOrLocal
- itemized

## God Nodes (most connected - your core abstractions)
1. `Server` - 316 edges
2. `doReq()` - 159 edges
3. `writeJSON()` - 121 edges
4. `apiFetch()` - 121 edges
5. `writeError()` - 111 edges
6. `writeInternalError()` - 111 edges
7. `Open()` - 103 edges
8. `NowUTC()` - 94 edges
9. `NewServer()` - 87 edges
10. `setupTestServer()` - 78 edges

## Surprising Connections (you probably didn't know these)
- `Architecture tour: scan and purchase` --references--> `ScannerDrawer()`  [EXTRACTED]
  docs/contributing/architecture-tour.md → web/src/components/ScannerDrawer.tsx
- `changelog.d fragments` --semantically_similar_to--> `Changelog fragment rules`  [INFERRED] [semantically similar]
  changelog.d/README.md → .agents/rules/changelog.md
- `Monthly salted instance ID hashing` --semantically_similar_to--> `Sensitive custom fields`  [INFERRED] [semantically similar]
  PRIVACY.md → docs/use/locations-and-categories.md
- `Public app embedding facade` --references--> `CheckpointAndClose()`  [EXTRACTED]
  docs/contributing/packages.md → app/app.go
- `Public app embedding facade` --references--> `OpenDB()`  [EXTRACTED]
  docs/contributing/packages.md → app/app.go

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Release preparation pipeline** — agents_skills_release_prepare_skill_release_prepare, agents_agents_security_reviewer_agent_security_reviewer, changelog_d_readme_changelog_fragments, changelog_changelog [EXTRACTED 1.00]
- **List to cart to put away flow** — docs_use_shopping_list_minimum_stock, docs_use_shopping_mode_in_cart_staging, docs_use_shopping_mode_shared_stores, docs_use_shopping_mode_receipt_matching [EXTRACTED 1.00]
- **Privacy-preserving update check** — privacy_update_check, docs_architecture_internal_updates, privacy_update_receiver_worker, privacy_monthly_salted_hashing [EXTRACTED 1.00]
- **Home Assistant integration paths** — docs_self_hosting_home_assistant_doc, docs_configure_home_assistant_itemized_hass, docs_configure_home_assistant_blueprints_rest_command_package, docs_configure_api_tokens_and_integrations_personal_api_token [INFERRED 0.85]

## Communities (151 total, 17 thin omitted)

### Community 0 - "HTTP Handlers & Responses"
Cohesion: 0.09
Nodes (17): parseConsumeReason(), clientIP(), receiptImageMIME(), decodeJSON(), parseIDParam(), writeError(), writeInternalError(), writeJSON() (+9 more)

### Community 1 - "Classifier"
Cohesion: 0.17
Nodes (8): cancelOnFirstPrintDriver, newHTTPClient(), TestConfigEnabledIndependentOfReceiptModel(), withProbeTimeout(), dataURL(), Classifier, Config, ReceiptImage

### Community 2 - "go_pkg_context"
Cohesion: 0.14
Nodes (7): baseURLResolution, llmFeatureProbeResult, ctxKey, uniqueStrings(), isMutatingMethod(), firstForwardedValue(), sanitizeForwardedHost()

### Community 3 - "Users & Auth Service"
Cohesion: 0.08
Nodes (33): APIToken, OIDCConfig, OIDCManager, OIDCResult, pendingOIDCState, Service, Session, User (+25 more)

### Community 4 - "NowUTC"
Cohesion: 0.07
Nodes (38): CategoryInput, ConsumeAllItemsResult, ConsumeItemResult, ConsumeNextItemResult, CreateItemsResult, GetLocationResult, GetProductResult, ListProductsResult (+30 more)

### Community 5 - "App Entrypoint & API Docs Tests"
Cohesion: 0.21
Nodes (7): ErrorSpec, EventBroker, integrationsResponse, starterCategoryNode, starterLocationNode, newEventBroker(), newShoppingBroker()

### Community 6 - ".listAllCategories"
Cohesion: 0.08
Nodes (26): Barcode, BarcodeInput, Category, CategoryCustomField, customFieldOp, Location, sqlQuerier, Variant (+18 more)

### Community 7 - "Server Construction & Demo Mode"
Cohesion: 0.08
Nodes (70): doReq(), TestAdminUserRoleManagement(), TestAuthStatusPrintersEnabled(), TestAutoReprintOnDueDateChangeAndInventoryAudit(), TestBulkReclassifySuggestAndApply(), TestCalculatedRollingAverageDueDays(), TestDuplicateProductNameGuard(), TestForceOIDCSettingAndLoginEnforcement() (+62 more)

### Community 8 - "Catalog & Item Naming"
Cohesion: 0.10
Nodes (15): batchLabelEntry, ctxKey, normalizeDatePtr(), parsePositiveJSONInt64(), parsePositiveQueryInt(), validateConsumedReason(), isASCIIAllDigits(), retailBarcodeCandidates() (+7 more)

### Community 9 - ".handleCheckShoppingListProduct"
Cohesion: 0.21
Nodes (6): ShoppingListItem, shoppingListPending, buildShoppingListItem(), normalizeRequestedQuantity(), parseShoppingListCheckInput(), shoppingListBaseNeed()

### Community 10 - "newHATestServer"
Cohesion: 0.19
Nodes (18): containsSubstr(), TestPATDeniedCategoryCustomFieldMutationsHomeAssistantMode(), TestSensitiveRevealHomeAssistantMode(), readNextSSEEvent(), TestEventsStreamAuthAndMutations(), decodeStatus(), haRequest(), newHATestServer() (+10 more)

### Community 11 - "Store"
Cohesion: 0.10
Nodes (29): Instance, NewStore(), openTestDB(), seedDigestInventory(), TestGetBaseURLIsolationForEmbeddedStores(), TestGetBaseURLPrefersEnvForVAPIDSubscriber(), TestNotificationScheduleSnapshot(), TestPreferencesDefaultsUpdateAndValidation() (+21 more)

### Community 12 - "Domain Model & Measurements"
Cohesion: 0.09
Nodes (44): ResolveCandidate, LayoutCategoryNode, Measurement, measurementDimension, ResolvedLayoutCategory, StoreLayoutRule, UnitPrice, unitSpec (+36 more)

### Community 13 - "ProductDetailPage.test.tsx"
Cohesion: 0.31
Nodes (8): chooseMenuItem(), editItemViaMenu(), editMenuPrintItem(), jsonResponse(), MOCK_PRODUCT_RESPONSE, mockBaseFetch(), openItemMenu(), renderDetail()

### Community 14 - "context.Context"
Cohesion: 0.05
Nodes (23): Item, PrinterRecord, Server, StoreLayout, StoreLayoutCategoryRule, TestDisableEnvFallbackIsolation(), bearerToken(), dueDateChanged() (+15 more)

### Community 15 - "Action Menus & Bulk Bars"
Cohesion: 0.09
Nodes (31): ActionMenu(), ActionMenuGroup, ActionMenuGroups(), ActionMenuGroupsProps, ActionMenuItem, ActionMenuProps, ActionMenuSheet(), ActionMenuSheetProps (+23 more)

### Community 16 - ".computeProductPriceHistory"
Cohesion: 0.21
Nodes (5): nullFloatPtr(), measurementFromSQL(), nullFloat64Ptr(), nullStringPtr(), parsePriceHistoryRange()

### Community 17 - "time.Time"
Cohesion: 0.10
Nodes (30): CalculateOpenDueDate(), CalculatePurchaseDueDate(), CalculateRollingAverageDueDays(), dateOnly(), IsDueSoon(), IsLowStock(), IsOnShoppingList(), IsOverdue() (+22 more)

### Community 18 - "testing.T"
Cohesion: 0.05
Nodes (68): apiExampleBlock, decodeMap(), llmOverrideServer(), TestLLMOverrideHidesSettingsAndStaysActive(), TestLLMOverrideRejectsSettingMutations(), TestNotificationPrefsCallbackOnPreferenceUpdate(), TestNotificationPrefsCallbackOnSettingsTimezoneChange(), setupTestAuthedHandler() (+60 more)

### Community 19 - "Release Tooling"
Cohesion: 0.13
Nodes (30): changelogInfo, fragmentSet, jsonFrame, jsonSpan, options, semver, bumpJSONFile(), bumpOptionalRegexFile() (+22 more)

### Community 20 - "Web Package Dependencies"
Cohesion: 0.08
Nodes (36): @axe-core/playwright, gray-matter, jsdom, marked, tailwindcss, @tailwindcss/vite, @testing-library/jest-dom, tsx (+28 more)

### Community 21 - "apiFetch"
Cohesion: 0.05
Nodes (61): apiFetch(), bulkConsumeItems(), consumeAllProductItems(), consumeItem(), consumeNextProductItem(), invalidateInventoryQueries(), formatCustomFieldValue(), SensitiveValueDisplay() (+53 more)

### Community 22 - "CI Deploy Workflows"
Cohesion: 0.07
Nodes (34): run, defaults, if, needs, runs-on, steps, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN (+26 more)

### Community 23 - "Barcode Scanner Overlay"
Cohesion: 0.11
Nodes (30): buildCornerBracketPaths(), clamp(), computeScanOverlayGeometry(), extractNativeDetectorQuad(), extractZxingQuad(), isFinitePoint(), NativeBarcodeHitLike, Point2D (+22 more)

### Community 24 - "ScannerDrawer.tsx"
Cohesion: 0.05
Nodes (107): Category, CategoryCustomField, CustomFieldsMap, fetchCategoryFields(), Item, Location, PrintLabelResponse, Product (+99 more)

### Community 25 - "Scanner Drawer & Due Dates"
Cohesion: 0.15
Nodes (20): formatItemLabel(), ScannerDrawerContent(), applyCandidateItems(), applyInventoryAudit(), associateUnknownBarcode(), clearPendingPurchasePause(), executeTransfer(), handleCameraEnabledChange() (+12 more)

### Community 26 - "Shopping Page & Label Printing"
Cohesion: 0.09
Nodes (24): openPDFForPrint(), ShoppingCommitResponse, ShoppingListItemView, ShoppingPutAwayDoneResponse, ShoppingPutAwayItem, ShoppingTransferResponse, useReceiptMatchEnabled(), isMobileDevice() (+16 more)

### Community 27 - "UPC Lookup"
Cohesion: 0.19
Nodes (16): checkRedirect(), isTrustedOpenFactsHost(), NewClient(), sourceFromHost(), sourceFromProductType(), jsonResponse(), productResponse(), TestCheckRedirectBoundsHops() (+8 more)

### Community 28 - "Stores & Event Brokers"
Cohesion: 0.09
Nodes (29): ShoppingBroker, ShoppingEvent, assertImageGone(), assertImagePresent(), createTestCategoryAndLocation(), createTestImageField(), setupImageTestServer(), TestCustomFieldImageDemoMode() (+21 more)

### Community 29 - "Currency & Price History"
Cohesion: 0.19
Nodes (25): fetchProductPriceHistory(), PriceHistory, PriceHistoryComparisonBasis, PriceHistoryEntry, PriceHistoryRange, PriceHistorySummaryItem, ProductPriceHistoryResponse, buildStoreColorMap() (+17 more)

### Community 30 - "Shopping List Tests"
Cohesion: 0.18
Nodes (22): shoppingListTestEnv, TestBulkUpdateItems(), TestCountMeasurementProductVariantPurchaseAndCart(), TestCreateVariantWithBarcodesAtomic(), TestPurchaseAndCreateItemsSetAsDefaultLocation(), TestShoppingListQuantityClearedOnPurchaseWorkflows(), decodeShoppingListItem(), findShoppingItem() (+14 more)

### Community 31 - "Update Checker"
Cohesion: 0.18
Nodes (12): applyPragmas(), EnsureInstanceID(), getSetting(), newUUIDv4(), ReadCachedStatus(), ReadEnabled(), saveCachedStatus(), TestCheckerHeadersCacheAndUpgradeClear() (+4 more)

### Community 32 - "Settings Panels & Help"
Cohesion: 0.16
Nodes (23): lucide-react, AppSettings, triggerUpdateCheck(), useHelp(), AccountPreferencesPanelProps, THEME_OPTIONS, AI_PRESETS, AiClassificationPanelProps (+15 more)

### Community 33 - "Label Rendering"
Cohesion: 0.12
Nodes (20): Bold(), load(), Regular(), closeBlockFaces(), closeRowLayouts(), computeRowBands(), drawCellBlocks(), drawIcon() (+12 more)

### Community 34 - "Update Metrics Worker"
Cohesion: 0.13
Nodes (23): ALLOWED_INSTALL_METHODS, BreakdownRow, CheckinHeaders, constantTimeEqual(), Env, fetch(), handleLatest(), handlePublishRelease() (+15 more)

### Community 35 - "Docs Check & Generation"
Cohesion: 0.12
Nodes (19): detectDocsVersion(), checkDocs(), CheckOptions, checkReadmeFile(), stripCode(), ParsedDoc, VALID_AUDIENCES, VALID_ENTRY_POINTS (+11 more)

### Community 36 - "Products Page & Scroll Restore"
Cohesion: 0.15
Nodes (15): ConsumeAllItemsResponse, ShoppingListDeleteResponse, ReclassifyPreviewAction, ReclassifyRow, SORT_OPTIONS, SearchPage(), clearListSelection(), clearSavedScrollPositions() (+7 more)

### Community 37 - "Web API Types"
Cohesion: 0.08
Nodes (25): APIToken, Barcode, ConsumedReason, ConsumeItemResponse, CustomFieldImageUploadResponse, CustomFieldValue, LabelTemplateQR, NotificationConfig (+17 more)

### Community 38 - "Receipt Upload Tests"
Cohesion: 0.12
Nodes (31): apiRoundTripFunc, receiptTestFile, uploadImageMultipart(), doJSONReqWithCookie(), jsonContainsString(), setupCustomFieldsTestServer(), TestCategoryCustomFieldDefinitionsAndInheritance(), TestCategoryCustomFieldsRequiredEnforcement() (+23 more)

### Community 39 - "subpath_test.go"
Cohesion: 0.16
Nodes (22): HAConfig, ParseAuthMode(), ParseHAAppSlug(), ParseHAConfig(), ParseTrustedProxies(), TestParseHAConfig(), newSubpathServer(), requestWithPrefix() (+14 more)

### Community 40 - "main"
Cohesion: 0.17
Nodes (19): CheckpointAndClose(), New(), OpenDB(), decode(), doJSON(), setupAdmin(), TestEmbeddedIsolationAndPolicies(), testFS() (+11 more)

### Community 41 - "itemized_patch"
Cohesion: 0.10
Nodes (23): Accept, Authorization, Content-Type, headers, method, timeout, url, content_type (+15 more)

### Community 42 - ".Render"
Cohesion: 0.16
Nodes (17): crc16XMODEM(), encodeZPLZ64(), EncodeMultiPagePDF(), NewService(), assertDisjointRects(), runTCPDriverTest(), TestDriversZPLIPPPDFBrotherQLTSPLAndBrowser(), TestEncodeZPLZ64RoundTrip() (+9 more)

### Community 43 - "ref_vitest"
Cohesion: 0.18
Nodes (5): @testing-library/react, sampleLocations, sampleProduct, MOCK_PRODUCT_DETAIL, MOCK_SEARCH_PRODUCTS

### Community 44 - "main"
Cohesion: 0.10
Nodes (25): main(), TestDemoModePriceHistoryAndShoppingHints(), TestNotificationsBlockedInDemoMode(), TestPairingRateLimitsValidationAndDemoMode(), newLoginRateLimiter(), TestLoginRateLimiterAllowNChargesTokensAtomically(), TestAPITokensDisabledInDemoMode(), doAPIJSON() (+17 more)

### Community 45 - "Scanner.test.tsx"
Cohesion: 0.13
Nodes (6): MockAudioContext, ModalBarcodeDetector, { prepareZXingModuleMock, readBarcodesMock }, PurchaseBarcodeDetector, SpatialBarcodeDetector, SCAN_MODE_STORAGE_KEY

### Community 46 - "@tanstack/react-query"
Cohesion: 0.14
Nodes (16): react-router-dom, @tanstack/react-query, AuthStatus, App(), AppRoutesProps, queryClient, testUser, HelpContext (+8 more)

### Community 47 - "a11y.ts"
Cohesion: 0.16
Nodes (17): playwright, playwright@^1.65.1, assertAxeClean(), assertNoHorizontalOverflow(), findFreePort(), main(), MIME, startStaticServer() (+9 more)

### Community 48 - "pairingStore"
Cohesion: 0.22
Nodes (9): pairingMetadata, pairingPollResult, pairingSession, pairingStore, formatPairingCode(), newPairingStore(), normalizePairingCode(), randomPairingCode() (+1 more)

### Community 49 - "HelpPage.tsx"
Cohesion: 0.11
Nodes (24): LazyHelpPage, appBasePath, normalizeBase(), readMetaBasePath(), splitSuffix(), BaseModule, loadBasePath(), withBaseInHTML() (+16 more)

### Community 50 - "mcp_test.go"
Cohesion: 0.05
Nodes (109): mcpError(), normalizeConsumeReason(), overlayPatch(), patchIDArg(), patchInt64(), registerTools(), authCtx(), mustCreateVariantTool() (+101 more)

### Community 51 - "SettingsPage.tsx"
Cohesion: 0.10
Nodes (15): SectionNavGroup, SectionNavItem, SectionNavLayout(), SectionNavLayoutProps, AccountPreferencesPanel(), saveAccount(), AiClassificationPanel(), applyPreset() (+7 more)

### Community 52 - "RenderedLabel"
Cohesion: 0.26
Nodes (7): EncodeBrotherQL(), EncodeTSPL(), EncodeZPL(), NormalizeRawTCPEndpoint(), TestNormalizeRawTCPEndpoint(), PrinterConfig, RenderedLabel

### Community 53 - "compilerOptions"
Cohesion: 0.10
Nodes (19): compilerOptions, types, extends, include, compilerOptions, allowImportingTsExtensions, isolatedModules, jsx (+11 more)

### Community 54 - "api/shopping.go"
Cohesion: 0.24
Nodes (11): putAwayPlacementResult, ShoppingCartItem, ShoppingCategoryGroup, ShoppingCounts, ShoppingDismissedItem, ShoppingListItemView, ShoppingPutAwayItem, ShoppingState (+3 more)

### Community 55 - "llm/receipt.go"
Cohesion: 0.44
Nodes (8): absInt64(), extractCostcoRebateSKU(), foldCostcoSKURebates(), grossLineTotalCents(), lineContainsSKU(), rebateMagnitude(), ReceiptLineMatch, ReceiptParseResult

### Community 56 - "with"
Cohesion: 0.10
Nodes (20): with, cache, cache-dependency-path, cache-from, cache-to, context, flavor, go-version-file (+12 more)

### Community 57 - "time.Duration"
Cohesion: 0.17
Nodes (7): loginRateLimiter, Manager, pruneTimes(), RebuildFTS(), alignNextReset(), retryDelay(), pacedDriver

### Community 58 - "ThemeContext.tsx"
Cohesion: 0.09
Nodes (29): PrinterRecord, ThemePreference, AppRoutes(), handleLogout(), applyResolvedTheme(), DARK_THEME_COLOR, getSystemDark(), LIGHT_THEME_COLOR (+21 more)

### Community 59 - ".ClassifyWithContext"
Cohesion: 0.13
Nodes (19): receiptApplyRequest, receiptApplyUpdate, buildPrompt(), buildPromptWithContext(), extractJSONObject(), isValidMeasurementTuple(), parseClassificationJSON(), parseFlexibleFloat() (+11 more)

### Community 60 - ".ParseReceipt"
Cohesion: 0.22
Nodes (21): NewClassifier(), strconvQuote(), TestClassifierBlocksCrossHostRedirects(), TestClassifierFlexibleJSONParsing(), TestClassifierGeminiUsesHeaderAuth(), TestClassifierTransientRetriesOn429And503(), TestClassifierUnconfiguredAndOpenAICompat(), TestClassifierUnitValidationAndPrompt() (+13 more)

### Community 61 - "QrActionPage.tsx"
Cohesion: 0.18
Nodes (18): addDaysISO(), dueBadge(), formatItemLabel(), QrActionPage(), handleConfirmTransfer(), handleConsume(), handleMarkSpoiled(), handleOpen() (+10 more)

### Community 62 - "Architecture overview"
Cohesion: 0.14
Nodes (14): Architecture overview, internal/api HTTP API package, internal/auth Auth package, internal/basepath Base path package, internal/db Database package, internal/demo Demo package, internal/docsverify Docs drift test package, internal/media Media blob storage package (+6 more)

### Community 63 - "updates/package.json"
Cohesion: 0.14
Nodes (17): @cloudflare/workers-types, wrangler, devDependencies, @cloudflare/workers-types@^4.20250214.0, typescript@^5.7.3, vitest@^3.0.7, wrangler@^3.109.2, typescript (+9 more)

### Community 64 - "Message"
Cohesion: 0.22
Nodes (6): stubPushChannel, Channel, Message, mockChannel, Target, WebPushChannel

### Community 65 - "Available tools"
Cohesion: 0.10
Nodes (19): 1. Create a Personal API Token, 2. Configure your AI assistant, 3. Start a conversation, Available tools, Categories (read/write), Claude Desktop, Demo mode, How it works (+11 more)

### Community 66 - "release"
Cohesion: 0.12
Nodes (17): needs, permissions, runs-on, runs-on, jobs, build-and-push, docs, release (+9 more)

### Community 67 - "shared.go"
Cohesion: 0.08
Nodes (18): apiError, CreateItemsInput, ExistingProductRef, ListItemsParams, ListProductsParams, loadedEntityCustomValues, PurchaseItemParams, RemoveFromShoppingListResult (+10 more)

### Community 68 - "RenderLabel"
Cohesion: 0.21
Nodes (13): DefaultDPI(), TestDefaultTemplatesAndValidation(), RenderLabel(), resolveFieldValue(), DefaultTemplate(), DefaultTemplateStruct(), ParseAndValidateTemplate(), splitPosition() (+5 more)

### Community 69 - "lib.ts"
Cohesion: 0.12
Nodes (32): buildAllDocs(), BuildResult, buildSearchScript(), buildSidebarHtml(), buildStylesheet(), buildTocHtml(), generateHelpFilesContent(), relativePrefix() (+24 more)

### Community 70 - "LabelPrintingPanel.tsx"
Cohesion: 0.09
Nodes (28): AnchorPosition, LabelTemplate, LabelTemplateField, LabelTemplateSpec, PrinterDriver, PrinterMediaType, PrintersResponse, TextAlign (+20 more)

### Community 71 - "Layout.tsx"
Cohesion: 0.15
Nodes (17): UpdateAvailable, BrandLogo(), BrandLogoProps, formatDemoCountdown(), Layout(), handleDismissUpdate(), LayoutProps, MobileDockContextValue (+9 more)

### Community 72 - "UPC lookup and AI classification"
Cohesion: 0.15
Nodes (16): internal/llm LLM client package, internal/printer Printer package, internal/upc UPC lookup package, Label printing and visual label designer, Product Label Mode, Printed QR labels (/go/ URLs), Visual Label Designer, Optional AI product classification (+8 more)

### Community 73 - "NumberInput.tsx"
Cohesion: 0.21
Nodes (23): clampNumber(), evaluateMathExpression(), parseExpr(), parsePrimary(), parseTerm(), parseUnary(), skipWs(), formatResolvedNumber() (+15 more)

### Community 74 - "StoreLayoutsPage.test.tsx"
Cohesion: 0.40
Nodes (3): mockCategories, mockLayouts, renderStoreLayoutsPage()

### Community 75 - "setupCatalogTestServer"
Cohesion: 0.30
Nodes (17): ResolveResponse, setupCatalogTestServer(), TestCatalogAwareUPCClassifyAndAuthStatusLLMEnabled(), TestReclassifySuggestPrefixAwareAndCategoryContext(), candidateNames(), createResolveProduct(), insertResolveItem(), resolveRequest() (+9 more)

### Community 76 - "itemized README"
Cohesion: 0.16
Nodes (26): Admin and Member roles, Household accounts and OIDC SSO, AUTH_MODE=home_assistant managed accounts, Daily digest Web Push (VAPID), Push notifications, Settings overview, Troubleshooting, Demo mode (+18 more)

### Community 77 - "search.go"
Cohesion: 0.15
Nodes (17): shoppingListAddInput, shoppingListCheckInput, SearchMatch, leadingCommaPrefix(), prefixMatches(), BarcodeCandidates(), extractWords(), IsBarcodeQuery() (+9 more)

### Community 78 - "CustomFieldImageInputs.test.tsx"
Cohesion: 0.10
Nodes (19): customFieldImageUrl(), CustomFieldImageValue(), CustomFieldImageValueProps, ImageLightbox(), ImageLightboxProps, imageField, ImageHarness(), CustomFieldImageInput() (+11 more)

### Community 79 - ".MediaReady"
Cohesion: 0.12
Nodes (7): failingNthDriver, fakeAutoDetectDriver, fakeDriver, safePrinterDialContext(), ValidatePrinterIP(), BrowserPDFDriver, RawTCPDriver

### Community 80 - "store_price.go"
Cohesion: 0.28
Nodes (13): PriceHistory, PriceHistoryEntry, PriceHistoryStoreSummary, PriceHistorySummaryItem, PriceHistoryTrend, ProductPriceHistoryResponse, ShoppingCheaperStore, shoppingPriceAccumulator (+5 more)

### Community 81 - "basepath_test.go"
Cohesion: 0.19
Nodes (14): TestSubpathOIDCCallbackTargetJoinsBase(), Join(), Middleware(), Normalize(), safeAppPath(), TestJoin(), TestMiddlewareEmptyStrippedPathBecomesRoot(), TestMiddlewarePrecedence() (+6 more)

### Community 82 - "itemized Changelog"
Cohesion: 0.07
Nodes (36): Category-scoped custom fields (1.16.0), itemized Changelog, Consume All bulk action (1.11.1), Consumed dispositions and history (1.9.0), Home Assistant auth mode (1.6.1), Home Assistant pairing and SSE event stream (1.6.2), Image custom fields (1.17.0), Variable item measurements (1.17.0) (+28 more)

### Community 83 - "BarcodeScanner"
Cohesion: 0.22
Nodes (7): Architecture tour: scan and purchase, BarcodeScanModal(), clearPendingClose(), handleClose(), BarcodeScanModalProps, BarcodeScanner(), ScanSource

### Community 84 - "net/http.Response"
Cohesion: 0.14
Nodes (5): countingTransport, roundTripFunc, countingTransport, bearerRoundTripper, roundTripFunc

### Community 85 - "Architecture overview"
Cohesion: 0.17
Nodes (14): Local development setup, internal/api package, internal/auth package, internal/db package, internal/demo package, internal/docsverify package, internal/domain package, internal/llm package (+6 more)

### Community 86 - "Privacy policy"
Cohesion: 0.31
Nodes (8): internal/updates Update check package, Category custom fields, Locations and categories, Location audit freshness, Sensitive custom fields, Privacy policy, Self-hosted update check, Cloudflare Worker update receiver (D1)

### Community 87 - "TaxonomyPages.tsx"
Cohesion: 0.06
Nodes (38): RFC-3339, createCategoryField(), CustomFieldScope, CustomFieldType, deleteCategoryField(), updateCategoryField(), useAuditIntervalDays(), formatCustomFieldTypeLabel() (+30 more)

### Community 88 - "tag"
Cohesion: 0.15
Nodes (13): tag, on, pull_request, push, workflow_dispatch, branches, branches, tags (+5 more)

### Community 89 - "MiddlewareWithTrust"
Cohesion: 0.29
Nodes (6): BasePathFromContext(), CookiePath(), MiddlewareWithTrust(), reconcileRawPath(), TestContextAccessors(), WithBasePath()

### Community 90 - "StoreLayoutEditorModal.tsx"
Cohesion: 0.16
Nodes (12): buildHierarchyTree(), build(), flattenHierarchyTree(), walk(), ModalBackdrop(), EditableRow, StoreLayoutEditorModal(), handleDelete() (+4 more)

### Community 91 - "NotificationsCard.tsx"
Cohesion: 0.26
Nodes (9): arrayBufferToBase64Url(), detectPushEnvironment(), NotificationsCard(), handleEnrollDevice(), handleRemoveTarget(), NotificationsCardProps, sha256Hex(), renderCard() (+1 more)

### Community 92 - "ReceiptMatchModal.tsx"
Cohesion: 0.07
Nodes (33): applyReceipt(), matchReceipt(), ReceiptApplyUpdate, ReceiptMatchLine, ReceiptMatchResult, ShoppingCartItem, MEASUREMENT_UNITS, CartReviewTarget (+25 more)

### Community 93 - "Inventory and expiration tracking"
Cohesion: 0.23
Nodes (12): internal/domain Domain logic package, Inventory and expiration tracking, Due-date rules (rolling average, open/freeze/thaw), Price history and unit pricing, Variable measurement per item, Search and keyboard shortcuts, FTS5 trigram typo-tolerant search, Shopping list and minimum stock (+4 more)

### Community 94 - "time.Duration"
Cohesion: 0.26
Nodes (5): isRetryableIPPStatus(), makeAttrCollection(), NormalizeIPPEndpoint(), TestNormalizeIPPEndpointAndSSRFHardening(), IPPDriver

### Community 95 - "newVariantTestEnv"
Cohesion: 0.39
Nodes (7): variantTestEnv, newVariantTestEnv(), TestCreateBarcodeErrorPaths(), TestCreateVariantErrorPaths(), TestDeleteBarcode(), TestDeleteVariant(), TestUpdateVariantErrorPaths()

### Community 96 - "QuickSearch.tsx"
Cohesion: 0.48
Nodes (3): formatMatchedItemNames(), QuickSearchContent(), QuickSearchModal()

### Community 97 - "withBase"
Cohesion: 0.32
Nodes (5): ApiError, uploadCustomFieldImage(), withBase(), ShoppingStreamEvent, useShoppingStream()

### Community 99 - "compilerOptions"
Cohesion: 0.17
Nodes (11): compilerOptions, isolatedModules, lib, module, moduleResolution, noEmit, skipLibCheck, strict (+3 more)

### Community 100 - ".handleUpdatePrinter"
Cohesion: 0.38
Nodes (4): IsIPPDriver(), IsRawTCPDriver(), IsValidDriver(), ParseMediaReady()

### Community 101 - "input"
Cohesion: 0.20
Nodes (11): default, description, name, selector, input, base_url, notify_action, description (+3 more)

### Community 102 - "shopping_reminder.yaml"
Cohesion: 0.18
Nodes (10): blueprint, description, domain, name, condition, trigger, entity_id, event (+2 more)

### Community 103 - "action"
Cohesion: 0.18
Nodes (11): action, action, condition, continue_on_error, response_variable, value_template, variables, remaining_count (+3 more)

### Community 104 - "input"
Cohesion: 0.20
Nodes (11): default, description, name, selector, input, base_url, notify_action, description (+3 more)

### Community 105 - ".reclassifyBatch"
Cohesion: 0.31
Nodes (9): buildReclassifyPrompt(), isTimeoutError(), SanitizeProbeError(), extractReclassifyPromptItems(), mockOpenAIReclassifyResp(), TestReclassifyNamesSubBatchingAndTimeoutRecovery(), ProductCandidate, ReclassifyInput (+1 more)

### Community 106 - "docker-publish.yml"
Cohesion: 0.20
Nodes (8): concurrency, cancel-in-progress, group, env, IMAGE_NAME, REGISTRY, name, release-notes.sh script

### Community 107 - "steps"
Cohesion: 0.38
Nodes (10): steps, steps, steps, id, if, name, run, uses (+2 more)

### Community 108 - "sequence"
Cohesion: 0.20
Nodes (10): sequence, action, choose, condition, continue_on_error, data, repeat, response_variable (+2 more)

### Community 109 - "number"
Cohesion: 0.20
Nodes (10): max_notifications, default, description, name, selector, max, min, mode (+2 more)

### Community 110 - "person"
Cohesion: 0.20
Nodes (10): domain, person, zone, description, name, selector, entity, description (+2 more)

### Community 111 - "manifest.json"
Cohesion: 0.20
Nodes (9): background_color, description, display, icons, name, scope, short_name, start_url (+1 more)

### Community 114 - "pwa-basepath.test.ts"
Cohesion: 0.24
Nodes (6): ClickListener, NodeFs, NodePath, PushListener, readWebFile(), WorkerHarness

### Community 115 - "release-prepare skill"
Cohesion: 0.14
Nodes (7): security-reviewer subagent, Changelog fragment rules, itemized-ha-app release cascade, Home Assistant App contract, Conditional Home Assistant App smoke test, release-prepare skill, changelog.d fragments

### Community 117 - "ShoppingPage.test.tsx"
Cohesion: 0.20
Nodes (5): FakeEventSource, mockCategories, mockLayouts, mockLocations, setLastInventoryUrl()

### Community 119 - "Home Assistant integration"
Cohesion: 0.32
Nodes (12): Subpath and Ingress deployments (1.3.0), Integration discovery (GET /api/integrations), Browser pairing (/pair), API tokens and external integrations, GET /api/summary endpoint, Personal API Token (itm_), Home Assistant blueprints, itemized_rest_commands.yaml package (+4 more)

### Community 120 - "blueprints_test.go"
Cohesion: 0.53
Nodes (6): mappingValue(), parseYAML(), scalarValues(), TestBlueprintStructure(), TestRestCommandPackage(), walk()

### Community 122 - "max_items"
Cohesion: 0.22
Nodes (9): max_items, default, description, name, selector, max, min, mode (+1 more)

### Community 123 - "expiration_actions.yaml"
Cohesion: 0.25
Nodes (7): blueprint, description, domain, name, condition, max, mode

### Community 124 - "variables"
Cohesion: 0.25
Nodes (8): variables, base_url, due_soon_end, max_notifications, notify_action, notify_time, snooze_days, today

### Community 125 - "data"
Cohesion: 0.25
Nodes (8): data, base_url, clickAction, data, message, path, title, url

### Community 127 - "scripts"
Cohesion: 0.25
Nodes (8): scripts, build, dev, docs:a11y, docs:build, docs:check, docs:screenshots, test

### Community 131 - "dependencies"
Cohesion: 0.25
Nodes (8): zxing-wasm, dependencies, lucide-react@^0.475.0, react@^19.0.0, react-dom@^19.0.0, react-router-dom@^7.1.5, @tanstack/react-query@^5.66.0, zxing-wasm@^3.1.7

### Community 137 - "env"
Cohesion: 0.33
Nodes (6): DEPLOY_HOOK, GH_REPO, GH_TOKEN, PUBLISH_TOKEN, RELEASE_TAG, env

### Community 138 - "notify_time"
Cohesion: 0.33
Nodes (6): notify_time, default, description, name, selector, time

### Community 139 - "variables"
Cohesion: 0.33
Nodes (6): variables, base_url, max_items, notify_action, person, zone

### Community 140 - "updates/updates_test.go"
Cohesion: 0.19
Nodes (6): updateCheckResolution, IsNewerStable(), IsStableVersion(), ParseSemVer(), TestSemVerComparison(), SemVer

### Community 143 - "ProductsPage.test.tsx"
Cohesion: 0.20
Nodes (8): MOCK_PRODUCTS, renderProductsPage(), renderProductsPageWithLayout(), RICH_MOCK_PRODUCTS, SHOPPING_LIST_CATEGORIES, SHOPPING_LIST_ITEMS, SHOPPING_LIST_LOCATIONS, ShoppingListFetchOptions

### Community 144 - "pwa.test.ts"
Cohesion: 0.47
Nodes (3): NodeFs, NodePath, readWebFile()

### Community 145 - "choose"
Cohesion: 0.40
Nodes (5): action, choose, conditions, condition, value_template

### Community 146 - "snooze_days"
Cohesion: 0.40
Nodes (5): snooze_days, default, description, name, selector

### Community 147 - "trigger"
Cohesion: 0.40
Nodes (5): trigger, at, event_type, id, platform

### Community 154 - "react"
Cohesion: 0.21
Nodes (8): react, react-dom, User, AuthPage(), AuthPageProps, renderPage(), PairPageProps, SettingsPageProps

### Community 156 - "integrationItem"
Cohesion: 0.67
Nodes (3): integrationItem, listItemsResponse, itemIDs()

### Community 158 - "Variants and barcodes"
Cohesion: 1.00
Nodes (3): Variants and barcodes, Merge duplicate products, Product variants and barcodes

## Knowledge Gaps
- **39 isolated node(s):** `itemized`, `RFC-3339`, `itemized-ha-app release cascade`, `Home Assistant App contract`, `internal/api HTTP API package` (+34 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 668 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **17 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Architecture tour: scan and purchase` connect `BarcodeScanner` to `context.Context`, `Architecture overview`, `Layout.tsx`, `itemized Changelog`, `Architecture overview`?**
  _High betweenness centrality (0.403) - this node is a cross-community bridge._
- **Are the 119 inferred relationships involving `doReq()` (e.g. with `.addStock()` and `.createLocation()`) actually correct?**
  _`doReq()` has 119 INFERRED edges - model-reasoned connections that need verification._
- **What connects `itemized`, `RFC-3339`, `itemized-ha-app release cascade` to the rest of the system?**
  _39 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `HTTP Handlers & Responses` be split into smaller, more focused modules?**
  _Cohesion score 0.09326177698270721 - nodes in this community are weakly interconnected._
- **Why does `BarcodeScanner()` connect `BarcodeScanner` to `Barcode Scanner Overlay`, `ScannerDrawer.tsx`, `Scanner Drawer & Due Dates`, `Shopping Page & Label Printing`, `Scanner.test.tsx`, `VariantModal`?**
  _High betweenness centrality (0.239) - this node is a cross-community bridge._
- **Should `go_pkg_context` be split into smaller, more focused modules?**
  _Cohesion score 0.14368650217706821 - nodes in this community are weakly interconnected._
- **Why does `Server` connect `context.Context` to `HTTP Handlers & Responses`, `Classifier`, `go_pkg_context`, `Users & Auth Service`, `NowUTC`, `App Entrypoint & API Docs Tests`, `.listAllCategories`, `Server Construction & Demo Mode`, `.handleCheckShoppingListProduct`, `newHATestServer`, `Store`, `.computeProductPriceHistory`, `testing.T`, `UPC Lookup`, `Stores & Event Brokers`, `Shopping List Tests`, `Update Checker`, `Receipt Upload Tests`, `subpath_test.go`, `main`, `.Render`, `main`, `pairingStore`, `mcp_test.go`, `time.Duration`, `shared.go`, `setupCatalogTestServer`, `search.go`, `MiddlewareWithTrust`, `.handleUpdatePrinter`?**
  _High betweenness centrality (0.213) - this node is a cross-community bridge._