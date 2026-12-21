# Graph Report - itemized  (2026-12-21)

## Corpus Check
- 330 files · ~458,686 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 12 file(s) not represented in the graph (top: (none) 11, .toml 1)

## Summary
- 3197 nodes · 11587 edges · 167 communities (151 shown, 16 thin omitted)
- Extraction: 82% EXTRACTED · 18% INFERRED · 0% AMBIGUOUS · INFERRED: 2084 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- HTTP Handlers & Responses
- Receipt Parsing & LLM Classifier
- Server Setup & Notifications
- Users & Auth Service
- Purchase Workflow & Bulk Updates
- App Entrypoint & API Docs Tests
- Inventory Change Publishing
- Server Construction & Demo Mode
- Catalog & Item Naming
- Product Creation & Transactions
- Home Assistant & Pairing Tests
- Store & Scheduler
- Domain Model & Measurements
- Product Detail Page
- Settings & Auth Middleware
- Action Menus & Bulk Bars
- Shopping State & Receipt Apply
- Digest Snapshots & Pairing Store
- Consume & Audit Test Setup
- Release Tooling
- Web Package Dependencies
- Products Page Actions
- CI Deploy Workflows
- Barcode Scanner Overlay
- Cart Review & Purchase Forms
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
- Subpath & Proxy Config
- Community 40
- Community 41
- Community 42
- Community 43
- Community 44
- Community 45
- Community 46
- Community 47
- Community 48
- Community 49
- Community 50
- Community 51
- Community 52
- Community 53
- Community 54
- Community 55
- Community 56
- Community 57
- Community 58
- Community 59
- Community 60
- Community 61
- Community 62
- Community 63
- Community 64
- Community 65
- Community 66
- Community 67
- Community 68
- Community 69
- Community 70
- Community 71
- Community 72
- Community 73
- Community 74
- Community 75
- Community 76
- Community 77
- Community 78
- Community 79
- Community 80
- Community 81
- Community 82
- Community 83
- Community 84
- Community 85
- Community 86
- Community 87
- Community 88
- Community 89
- Community 90
- Community 91
- Community 92
- Community 93
- Community 94
- Community 95
- Community 96
- Community 97
- Community 98
- Community 99
- Community 100
- Community 101
- Community 102
- Community 103
- Community 104
- Community 105
- Community 106
- Community 107
- Community 108
- Community 109
- Community 110
- Community 111
- Community 112
- Community 113
- Community 114
- Community 115
- Community 116
- Community 117
- Community 118
- Community 119
- Community 120
- Community 121
- Community 122
- Community 123
- Community 124
- Community 125
- Community 126
- Community 127
- Community 128
- Community 129
- Community 130
- Community 131
- Community 132
- Community 133
- Community 134
- Community 136
- Community 137
- Community 138
- Community 139
- Community 140
- Community 141
- Community 142
- Community 143
- Community 144
- Community 145
- Community 146
- Community 147
- Community 148
- Community 149
- Community 150
- Community 151
- Community 152
- Community 153
- Community 154
- Community 155
- Community 156
- Community 157
- Community 158
- Community 159
- Community 160
- Community 161
- Community 162
- Community 165

## God Nodes (most connected - your core abstractions)
1. `Server` - 272 edges
2. `doReq()` - 144 edges
3. `apiFetch()` - 121 edges
4. `writeJSON()` - 120 edges
5. `writeError()` - 114 edges
6. `writeInternalError()` - 107 edges
7. `Open()` - 96 edges
8. `NowUTC()` - 92 edges
9. `NewServer()` - 80 edges
10. `react` - 68 edges

## Surprising Connections (you probably didn't know these)
- `changelog.d fragments` --semantically_similar_to--> `Changelog fragment rules`  [INFERRED] [semantically similar]
  changelog.d/README.md → .agents/rules/changelog.md
- `Monthly salted instance ID hashing` --semantically_similar_to--> `Sensitive custom fields`  [INFERRED] [semantically similar]
  PRIVACY.md → docs/use/locations-and-categories.md
- `Public app embedding facade` --references--> `OpenDB()`  [EXTRACTED]
  docs/contributing/packages.md → app/app.go
- `Public app embedding facade` --references--> `CheckpointAndClose()`  [EXTRACTED]
  docs/contributing/packages.md → app/app.go
- `Architecture tour: scan and purchase` --references--> `BarcodeScanner()`  [EXTRACTED]
  docs/contributing/architecture-tour.md → web/src/components/BarcodeScanner.tsx

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Release preparation pipeline** — agents_skills_release_prepare_skill_release_prepare, agents_agents_security_reviewer_agent_security_reviewer, changelog_d_readme_changelog_fragments, changelog_changelog [EXTRACTED 1.00]
- **List to cart to put away flow** — docs_use_shopping_list_minimum_stock, docs_use_shopping_mode_in_cart_staging, docs_use_shopping_mode_shared_stores, docs_use_shopping_mode_receipt_matching [EXTRACTED 1.00]
- **Privacy-preserving update check** — privacy_update_check, docs_architecture_internal_updates, privacy_update_receiver_worker, privacy_monthly_salted_hashing [EXTRACTED 1.00]
- **Home Assistant integration paths** — docs_self_hosting_home_assistant_doc, docs_configure_home_assistant_itemized_hass, docs_configure_home_assistant_blueprints_rest_command_package, docs_configure_api_tokens_and_integrations_personal_api_token [INFERRED 0.85]

## Communities (167 total, 16 thin omitted)

### Community 0 - "HTTP Handlers & Responses"
Cohesion: 0.11
Nodes (14): parseConsumeReason(), clientIP(), receiptImageMIME(), decodeJSON(), parseIDParam(), writeError(), writeInternalError(), writeJSON() (+6 more)

### Community 1 - "Receipt Parsing & LLM Classifier"
Cohesion: 0.06
Nodes (65): cancelOnFirstPrintDriver, receiptApplyRequest, receiptApplyUpdate, buildPrompt(), buildPromptWithContext(), buildReclassifyPrompt(), extractJSONObject(), isTimeoutError() (+57 more)

### Community 2 - "Server Setup & Notifications"
Cohesion: 0.09
Nodes (22): baseURLResolution, llmFeatureProbeResult, shoppingListAddInput, shoppingListCheckInput, updateCheckResolution, ctxKey, ctxKey, isMutatingMethod() (+14 more)

### Community 3 - "Users & Auth Service"
Cohesion: 0.08
Nodes (31): APIToken, OIDCConfig, OIDCManager, OIDCResult, pendingOIDCState, Service, Session, User (+23 more)

### Community 4 - "Purchase Workflow & Bulk Updates"
Cohesion: 0.10
Nodes (15): Item, Location, Product, buildLocationPath(), collectDescendantLocationIDs(), dueDateChanged(), strPtrEqual(), trimOptionalString() (+7 more)

### Community 5 - "App Entrypoint & API Docs Tests"
Cohesion: 0.20
Nodes (7): ErrorSpec, EventBroker, integrationsResponse, starterCategoryNode, starterLocationNode, newEventBroker(), newShoppingBroker()

### Community 6 - "Inventory Change Publishing"
Cohesion: 0.10
Nodes (25): Category, CategoryCustomField, customFieldOp, loadedEntityCustomValues, sqlQuerier, boolToInt(), buildCategoryPath(), collectDescendantCategoryIDs() (+17 more)

### Community 7 - "Server Construction & Demo Mode"
Cohesion: 0.10
Nodes (51): main(), TestAdminUserRoleManagement(), TestAuthStatusPrintersEnabled(), TestAutoReprintOnDueDateChangeAndInventoryAudit(), TestCalculatedRollingAverageDueDays(), TestForceOIDCSettingAndLoginEnforcement(), TestFullAPILifecycle(), TestFuzzyProductSearch() (+43 more)

### Community 8 - "Catalog & Item Naming"
Cohesion: 0.11
Nodes (14): Barcode, batchLabelEntry, Variant, leadingCommaPrefix(), prefixMatches(), uniqueStrings(), normalizeDatePtr(), parsePositiveJSONInt64() (+6 more)

### Community 9 - "Product Creation & Transactions"
Cohesion: 0.07
Nodes (30): productInput, ShoppingListItem, shoppingListPending, sqlExecer, StoreLayout, StoreLayoutCategoryRule, backfillProductMeasurementTx(), findOrInsertCategoryTx() (+22 more)

### Community 10 - "Home Assistant & Pairing Tests"
Cohesion: 0.08
Nodes (47): apiExampleBlock, TestPATDeniedCategoryCustomFieldMutationsHomeAssistantMode(), TestSensitiveRevealHomeAssistantMode(), readNextSSEEvent(), TestEventsStreamAuthAndMutations(), decodeStatus(), haRequest(), newHATestServer() (+39 more)

### Community 11 - "Store & Scheduler"
Cohesion: 0.10
Nodes (27): NewStore(), openTestDB(), seedDigestInventory(), TestGetBaseURLIsolationForEmbeddedStores(), TestGetBaseURLPrefersEnvForVAPIDSubscriber(), TestNotificationScheduleSnapshot(), TestPreferencesDefaultsUpdateAndValidation(), TestResolveLocationPrecedence() (+19 more)

### Community 12 - "Domain Model & Measurements"
Cohesion: 0.10
Nodes (39): ResolveCandidate, Measurement, measurementDimension, UnitPrice, unitSpec, firstPositiveMeasurementValueAndUnit(), hasMeasurementPatchKeys(), patchOptionalMeasurementFloat() (+31 more)

### Community 13 - "Product Detail Page"
Cohesion: 0.09
Nodes (38): customFieldImageUrl(), CustomFieldImageValue(), CustomFieldImageValueProps, ImageLightbox(), ImageLightboxProps, formatCustomFieldValue(), SensitiveValueDisplay(), ProductDetailPage() (+30 more)

### Community 14 - "Settings & Auth Middleware"
Cohesion: 0.12
Nodes (6): Server, TestDisableEnvFallbackIsolation(), bearerToken(), stripPort(), normalizeBaseURL(), NormalizeCurrencyCode()

### Community 15 - "Action Menus & Bulk Bars"
Cohesion: 0.09
Nodes (31): ActionMenu(), ActionMenuGroup, ActionMenuGroups(), ActionMenuGroupsProps, ActionMenuItem, ActionMenuProps, ActionMenuSheet(), ActionMenuSheetProps (+23 more)

### Community 16 - "Shopping State & Receipt Apply"
Cohesion: 0.10
Nodes (12): rowScanner, nullFloatPtr(), nullInt64Ptr(), nullIntPtr(), nullStrPtr(), scanProduct(), decodeCustomFieldValue(), measurementFromSQL() (+4 more)

### Community 17 - "Digest Snapshots & Pairing Store"
Cohesion: 0.10
Nodes (29): pairingMetadata, pairingPollResult, pairingSession, pairingStore, formatPairingCode(), newPairingStore(), normalizePairingCode(), randomPairingCode() (+21 more)

### Community 18 - "Consume & Audit Test Setup"
Cohesion: 0.10
Nodes (37): doReq(), listLocations(), newLocationAuditTestEnv(), TestAuditIntervalDaysSetting(), TestLocationAuditFreshnessAndItemCount(), setupTestAuthedHandler(), TestStarterTaxonomyFullAndIdempotent(), TestStarterTaxonomyPartialAndPreexistingOverlap() (+29 more)

### Community 19 - "Release Tooling"
Cohesion: 0.13
Nodes (30): changelogInfo, fragmentSet, jsonFrame, jsonSpan, options, semver, bumpJSONFile(), bumpOptionalRegexFile() (+22 more)

### Community 20 - "Web Package Dependencies"
Cohesion: 0.08
Nodes (36): @axe-core/playwright, gray-matter, jsdom, marked, tailwindcss, @tailwindcss/vite, @testing-library/jest-dom, tsx (+28 more)

### Community 21 - "Products Page Actions"
Cohesion: 0.09
Nodes (22): invalidateInventoryQueries(), ProductsPage(), dismissStatusToast(), dismissUndoToast(), handleBulkAddToShoppingList(), handleBulkConsume(), handleBulkConsumeAll(), handleBulkDelete() (+14 more)

### Community 22 - "CI Deploy Workflows"
Cohesion: 0.07
Nodes (34): run, defaults, if, needs, runs-on, steps, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN (+26 more)

### Community 23 - "Barcode Scanner Overlay"
Cohesion: 0.10
Nodes (32): zxing-wasm, zxing-wasm@^3.1.7, buildCornerBracketPaths(), clamp(), computeScanOverlayGeometry(), extractNativeDetectorQuad(), extractZxingQuad(), isFinitePoint() (+24 more)

### Community 24 - "Cart Review & Purchase Forms"
Cohesion: 0.18
Nodes (27): Category, CategoryCustomField, CustomFieldsMap, CustomFieldValue, Location, ProductDetailResponse, ShoppingPriceHint, StoreLayout (+19 more)

### Community 25 - "Scanner Drawer & Due Dates"
Cohesion: 0.13
Nodes (27): formatItemLabel(), ScannerDrawerContent(), applyCandidateItems(), applyInventoryAudit(), applyPurchaseProduct(), associateUnknownBarcode(), clearPendingPurchasePause(), executeTransfer() (+19 more)

### Community 26 - "Shopping Page & Label Printing"
Cohesion: 0.09
Nodes (23): openPDFForPrint(), ShoppingCommitResponse, ShoppingListItemView, ShoppingPutAwayDoneResponse, ShoppingPutAwayItem, ShoppingTransferResponse, useReceiptMatchEnabled(), isMobileDevice() (+15 more)

### Community 27 - "UPC Lookup"
Cohesion: 0.12
Nodes (20): countingTransport, roundTripFunc, countingTransport, checkRedirect(), isTrustedOpenFactsHost(), NewClient(), sourceFromHost(), sourceFromProductType() (+12 more)

### Community 28 - "Stores & Event Brokers"
Cohesion: 0.13
Nodes (15): ShoppingBroker, ShoppingEvent, NewDiskStore(), NewID(), NewMemoryStore(), TestDiskStoreContract(), TestDiskStoreMissingBlob(), TestDiskStoreShardedLayoutAndSweep() (+7 more)

### Community 29 - "Currency & Price History"
Cohesion: 0.17
Nodes (27): fetchProductPriceHistory(), PriceHistory, PriceHistoryComparisonBasis, PriceHistoryEntry, buildStoreColorMap(), formatChartTickValue(), formatCompactMeasurement(), formatShortDate() (+19 more)

### Community 30 - "Shopping List Tests"
Cohesion: 0.18
Nodes (22): shoppingListTestEnv, TestBulkUpdateItems(), TestCountMeasurementProductVariantPurchaseAndCart(), TestCreateVariantWithBarcodesAtomic(), TestPurchaseAndCreateItemsSetAsDefaultLocation(), TestShoppingListQuantityClearedOnPurchaseWorkflows(), decodeShoppingListItem(), findShoppingItem() (+14 more)

### Community 31 - "Update Checker"
Cohesion: 0.16
Nodes (16): applyPragmas(), NewChecker(), EnsureInstanceID(), getSetting(), newUUIDv4(), ReadCachedStatus(), ReadEnabled(), saveCachedStatus() (+8 more)

### Community 32 - "Settings Panels & Help"
Cohesion: 0.17
Nodes (23): lucide-react, react, AppSettings, HelpContext, HelpContextValue, useHelp(), THEME_OPTIONS, AI_PRESETS (+15 more)

### Community 33 - "Label Rendering"
Cohesion: 0.15
Nodes (19): closeBlockFaces(), closeRowLayouts(), computeRowBands(), drawCellBlocks(), drawIcon(), drawQRCode(), fontPoints(), layoutBlocks() (+11 more)

### Community 34 - "Update Metrics Worker"
Cohesion: 0.13
Nodes (23): ALLOWED_INSTALL_METHODS, BreakdownRow, CheckinHeaders, constantTimeEqual(), Env, fetch(), handleLatest(), handlePublishRelease() (+15 more)

### Community 35 - "Docs Check & Generation"
Cohesion: 0.13
Nodes (18): checkDocs(), CheckOptions, checkReadmeFile(), stripCode(), ParsedDoc, VALID_AUDIENCES, VALID_ENTRY_POINTS, DESKTOP_SHOWCASE (+10 more)

### Community 36 - "Products Page & Scroll Restore"
Cohesion: 0.09
Nodes (23): ConsumeAllItemsResponse, ShoppingListDeleteResponse, BulkBusyAction, ReclassifyPreviewAction, ReclassifyRow, SORT_OPTIONS, MOCK_PRODUCTS, renderProductsPage() (+15 more)

### Community 37 - "Web API Types"
Cohesion: 0.08
Nodes (26): APIToken, Barcode, ConsumedReason, ConsumeItemResponse, CustomFieldImageUploadResponse, LabelTemplateQR, NotificationConfig, NotificationDeliveryResult (+18 more)

### Community 38 - "Receipt Upload Tests"
Cohesion: 0.17
Nodes (24): apiRoundTripFunc, receiptTestFile, TestBulkReclassifySuggestAndApply(), TestCatalogAwareUPCClassifyAndAuthStatusLLMEnabled(), TestReclassifySuggestPrefixAwareAndCategoryContext(), TestSettingsLLMConnectionTestEndpoint(), clearDemoLLMEnv(), configureDemoEnvLLM() (+16 more)

### Community 39 - "Subpath & Proxy Config"
Cohesion: 0.16
Nodes (22): HAConfig, ParseAuthMode(), ParseHAAppSlug(), ParseHAConfig(), ParseTrustedProxies(), TestParseHAConfig(), newSubpathServer(), requestWithPrefix() (+14 more)

### Community 40 - "Community 40"
Cohesion: 0.18
Nodes (19): CheckpointAndClose(), New(), OpenDB(), decode(), doJSON(), setupAdmin(), TestEmbeddedIsolationAndPolicies(), testFS() (+11 more)

### Community 41 - "Community 41"
Cohesion: 0.10
Nodes (23): Accept, Authorization, Content-Type, headers, method, timeout, url, content_type (+15 more)

### Community 42 - "Community 42"
Cohesion: 0.16
Nodes (17): NewService(), assertDisjointRects(), runTCPDriverTest(), TestDriversZPLIPPPDFBrotherQLTSPLAndBrowser(), TestIPPDriverTransientRetryAndMalformedResponse(), TestParseMediaReady(), TestPDFEncoding(), TestPrintBatchSingleMediaReadyAndPacing() (+9 more)

### Community 43 - "Community 43"
Cohesion: 0.14
Nodes (7): @tanstack/react-query, @testing-library/react, ScannerControlContext, renderQrRoute(), sampleLocations, sampleProduct, UndoAction

### Community 44 - "Community 44"
Cohesion: 0.15
Nodes (11): loginRateLimiter, Manager, pruneTimes(), TestLoginRateLimiterAllowNChargesTokensAtomically(), RebuildFTS(), TestManagerLazyResetAndConcurrency(), TestSeedPopulatesExpectedStatesAndFTS(), alignNextReset() (+3 more)

### Community 45 - "Community 45"
Cohesion: 0.11
Nodes (15): Architecture tour: scan and purchase, BarcodeScanModal(), clearPendingClose(), handleClose(), BarcodeScanModalProps, BarcodeScanner(), ScanSource, MockAudioContext (+7 more)

### Community 46 - "Community 46"
Cohesion: 0.16
Nodes (12): AuthStatus, App(), AppRoutes(), AppRoutesProps, LazyHelpPage, queryClient, testUser, HelpProvider() (+4 more)

### Community 47 - "Community 47"
Cohesion: 0.16
Nodes (17): playwright, playwright@^1.65.1, assertAxeClean(), assertNoHorizontalOverflow(), findFreePort(), main(), MIME, startStaticServer() (+9 more)

### Community 48 - "Community 48"
Cohesion: 0.12
Nodes (19): apiFetch(), bulkConsumeItems(), consumeAllProductItems(), consumeItem(), consumeNextProductItem(), handleLogout(), handleSave(), handleToggleUpdateCheck() (+11 more)

### Community 49 - "Community 49"
Cohesion: 0.15
Nodes (18): splitSuffix(), withBaseInHTML(), withoutBase(), ContextualHelpDrawer(), handleContentClick(), ContextualHelpDrawerProps, HelpBundle, HELP_DOCS_BASE_URL (+10 more)

### Community 50 - "Community 50"
Cohesion: 0.14
Nodes (17): formatMeasurement(), HasMeasurement, MEASUREMENT_UNITS, MeasurementFields(), MeasurementFieldsProps, MeasurementPayloadOptions, MeasurementType, Harness() (+9 more)

### Community 51 - "Community 51"
Cohesion: 0.12
Nodes (12): SectionNavGroup, SectionNavItem, SectionNavLayout(), SectionNavLayoutProps, AccountPreferencesPanel(), saveAccount(), ApiTokensPanel(), handleRevokeToken() (+4 more)

### Community 52 - "Community 52"
Cohesion: 0.19
Nodes (11): crc16XMODEM(), EncodeBrotherQL(), EncodeTSPL(), EncodeZPL(), encodeZPLZ64(), EncodeMultiPagePDF(), NormalizeRawTCPEndpoint(), TestEncodeZPLZ64RoundTrip() (+3 more)

### Community 53 - "Community 53"
Cohesion: 0.10
Nodes (19): compilerOptions, types, extends, include, compilerOptions, allowImportingTsExtensions, isolatedModules, jsx (+11 more)

### Community 54 - "Community 54"
Cohesion: 0.16
Nodes (17): putAwayPlacementResult, ShoppingCartItem, ShoppingCategoryGroup, ShoppingCounts, ShoppingDismissedItem, ShoppingListItemView, ShoppingPutAwayItem, ShoppingState (+9 more)

### Community 55 - "Community 55"
Cohesion: 0.13
Nodes (8): SummaryCounts, SummaryProduct, deriveCustomFieldKey(), isLifecycleOnlyItemPatch(), isValidCustomFieldScope(), isValidCustomFieldType(), sortSummaryByDueDate(), toSummaryProduct()

### Community 56 - "Community 56"
Cohesion: 0.10
Nodes (20): with, cache, cache-dependency-path, cache-from, cache-to, context, flavor, go-version-file (+12 more)

### Community 57 - "Community 57"
Cohesion: 0.24
Nodes (19): buildAllDocs(), BuildResult, buildSearchScript(), buildSidebarHtml(), buildStylesheet(), buildTocHtml(), detectDocsVersion(), generateHelpFilesContent() (+11 more)

### Community 58 - "Community 58"
Cohesion: 0.17
Nodes (17): ThemePreference, applyResolvedTheme(), DARK_THEME_COLOR, getSystemDark(), LIGHT_THEME_COLOR, normalizeThemePreference(), readStoredPreference(), ResolvedTheme (+9 more)

### Community 59 - "Community 59"
Cohesion: 0.16
Nodes (11): fetchCategoryFields(), useCurrencyCode(), usePrintersEnabled(), measurementFromEntity(), AddItemModal(), renderVariantModal(), VariantModal(), CartReviewModal() (+3 more)

### Community 60 - "Community 60"
Cohesion: 0.19
Nodes (16): Item, PrintLabelResponse, ScanResolution, measurementFromLLM(), BarcodeRowDraft, handleBarcodeScan(), InventorySummary, MODES (+8 more)

### Community 61 - "Community 61"
Cohesion: 0.20
Nodes (17): addDaysISO(), dueBadge(), formatItemLabel(), QrActionPage(), handleConfirmTransfer(), handleConsume(), handleMarkSpoiled(), handleOpen() (+9 more)

### Community 62 - "Community 62"
Cohesion: 0.12
Nodes (17): Architecture overview, internal/api HTTP API package, internal/auth Auth package, internal/basepath Base path package, internal/db Database package, internal/demo Demo package, internal/docsverify Docs drift test package, internal/media Media blob storage package (+9 more)

### Community 63 - "Community 63"
Cohesion: 0.14
Nodes (17): @cloudflare/workers-types, wrangler, devDependencies, @cloudflare/workers-types@^4.20250214.0, typescript@^5.7.3, vitest@^3.0.7, wrangler@^3.109.2, typescript (+9 more)

### Community 64 - "Community 64"
Cohesion: 0.21
Nodes (7): stubPushChannel, Channel, Dispatcher, Message, mockChannel, Target, WebPushChannel

### Community 65 - "Community 65"
Cohesion: 0.22
Nodes (14): uploadImageMultipart(), containsSubstr(), doJSONReqWithCookie(), jsonContainsString(), setupCustomFieldsTestServer(), TestCategoryCustomFieldDefinitionsAndInheritance(), TestCategoryCustomFieldsRequiredEnforcement(), TestPATDeniedCategoryCustomFieldMutations() (+6 more)

### Community 66 - "Community 66"
Cohesion: 0.12
Nodes (17): needs, permissions, runs-on, runs-on, jobs, build-and-push, docs, release (+9 more)

### Community 67 - "Community 67"
Cohesion: 0.16
Nodes (16): TestSubpathOIDCCallbackTargetJoinsBase(), TestSanitizeNextPath(), SanitizeNextPath(), Join(), Middleware(), Normalize(), safeAppPath(), TestJoin() (+8 more)

### Community 68 - "Community 68"
Cohesion: 0.21
Nodes (13): DefaultDPI(), TestDefaultTemplatesAndValidation(), RenderLabel(), resolveFieldValue(), DefaultTemplate(), DefaultTemplateStruct(), ParseAndValidateTemplate(), splitPosition() (+5 more)

### Community 69 - "Community 69"
Cohesion: 0.13
Nodes (14): Audience, DocFrontMatter, DocHeading, DocImage, DocLink, ENTRY_POINTS, EntryPointId, EntryPointMeta (+6 more)

### Community 70 - "Community 70"
Cohesion: 0.12
Nodes (16): AnchorPosition, LabelTemplate, LabelTemplateField, LabelTemplateSpec, PrinterDriver, PrinterMediaType, PrintersResponse, TextAlign (+8 more)

### Community 71 - "Community 71"
Cohesion: 0.18
Nodes (14): UpdateAvailable, BrandLogo(), BrandLogoProps, formatDemoCountdown(), Layout(), handleDismissUpdate(), LayoutProps, MobileDockContextValue (+6 more)

### Community 72 - "Community 72"
Cohesion: 0.18
Nodes (11): CustomFieldInputs(), customFieldsToDraft(), EditFieldKey, FieldConsensus, getConsensus(), ItemEditModal(), measurementFromItem(), StoreSelect() (+3 more)

### Community 73 - "Community 73"
Cohesion: 0.27
Nodes (17): clampNumber(), evaluateMathExpression(), parseExpr(), parsePrimary(), parseTerm(), parseUnary(), skipWs(), formatResolvedNumber() (+9 more)

### Community 74 - "Community 74"
Cohesion: 0.15
Nodes (11): mockCategories, mockLayouts, mockLocations, clearStoredLayoutIfMatches(), StoreLayoutsPage(), handleConfirmDelete(), refreshStoreQueries(), mockCategories (+3 more)

### Community 75 - "Community 75"
Cohesion: 0.37
Nodes (15): ResolveResponse, setupCatalogTestServer(), TestDuplicateProductNameGuard(), TestIndependentClassificationAndReceiptScanningConfiguration(), candidateNames(), createResolveProduct(), insertResolveItem(), resolveRequest() (+7 more)

### Community 76 - "Community 76"
Cohesion: 0.25
Nodes (15): Admin and Member roles, Household accounts and OIDC SSO, AUTH_MODE=home_assistant managed accounts, Single binary, Configuration reference, Docker Compose, Docker Run, Home Assistant App (+7 more)

### Community 77 - "Community 77"
Cohesion: 0.23
Nodes (12): SearchMatch, BarcodeCandidates(), extractWords(), IsBarcodeQuery(), MatchProductSearch(), NormalizeSearchQuery(), TestBarcodeQueryAndCandidates(), TestMatchProductSearch() (+4 more)

### Community 78 - "Community 78"
Cohesion: 0.17
Nodes (10): imageField, ImageHarness(), canvasToBlob(), downscaleImage(), ImageSource, loadImageSource(), RECEIPT_IMAGE_JPEG_QUALITY, RECEIPT_IMAGE_MAX_EDGE (+2 more)

### Community 79 - "Community 79"
Cohesion: 0.13
Nodes (7): failingNthDriver, fakeAutoDetectDriver, fakeDriver, safePrinterDialContext(), ValidatePrinterIP(), BrowserPDFDriver, RawTCPDriver

### Community 80 - "Community 80"
Cohesion: 0.28
Nodes (13): PriceHistory, PriceHistoryEntry, PriceHistoryStoreSummary, PriceHistorySummaryItem, PriceHistoryTrend, ProductPriceHistoryResponse, ShoppingCheaperStore, shoppingPriceAccumulator (+5 more)

### Community 81 - "Community 81"
Cohesion: 0.25
Nodes (14): assertImageGone(), assertImagePresent(), createTestCategoryAndLocation(), createTestImageField(), setupImageTestServer(), TestCustomFieldImageDemoMode(), TestCustomFieldImageOrphanGC(), TestCustomFieldImageReferencesSharingAndCleanup() (+6 more)

### Community 82 - "Community 82"
Cohesion: 0.15
Nodes (15): itemized Changelog, Consume All bulk action (1.11.1), Consumed dispositions and history (1.9.0), Home Assistant auth mode (1.6.1), Home Assistant pairing and SSE event stream (1.6.2), Named individual items (1.10.0), Price history charts and store comparisons (1.15.0), Unified Quick Search (1.14.0) (+7 more)

### Community 83 - "Community 83"
Cohesion: 0.15
Nodes (15): Variable item measurements (1.17.0), Subpath and Ingress deployments (1.3.0), Personal API Tokens, API error response catalog, HTTP API reference, Integration discovery (GET /api/integrations), Inventory summary (GET /api/summary), Items API (GET /api/items) (+7 more)

### Community 84 - "Community 84"
Cohesion: 0.17
Nodes (12): AlignPicker(), cellLabel(), defaultAlignForCell(), defaultDPIForDriver(), driverKind(), driverLabel(), driverSupportsMediaType(), LabelPrintingPanel() (+4 more)

### Community 85 - "Community 85"
Cohesion: 0.18
Nodes (13): Local development setup, internal/api package, internal/auth package, internal/db package, internal/docsverify package, internal/domain package, internal/llm package, internal/printer package (+5 more)

### Community 86 - "Community 86"
Cohesion: 0.24
Nodes (13): RFC-3339, createCategoryField(), CustomFieldScope, CustomFieldType, deleteCategoryField(), updateCategoryField(), formatCustomFieldTypeLabel(), CategoryCustomFieldsPanel() (+5 more)

### Community 87 - "Community 87"
Cohesion: 0.18
Nodes (10): useAuditIntervalDays(), auditFreshnessLabel(), daysSinceAudit(), isAuditOverdue(), LocationDetailPage(), saveEdit(), LocationsPage(), create() (+2 more)

### Community 88 - "Community 88"
Cohesion: 0.15
Nodes (13): tag, on, pull_request, push, workflow_dispatch, branches, branches, tags (+5 more)

### Community 89 - "Community 89"
Cohesion: 0.15
Nodes (13): Migrate(), TestCleanIngressBaseURLMigration(), TestHomeAssistantIdentityMigration(), TestMigration007UniversalLabelPrinting(), TestMigration014ShoppingListQuantity(), TestMigration018CountMeasurement(), TestMigration019RenameItemPriceCents(), TestMigration020CategoryCustomFields() (+5 more)

### Community 90 - "Community 90"
Cohesion: 0.18
Nodes (9): StoreLayoutCategoryRule, buildHierarchyTree(), build(), flattenHierarchyTree(), walk(), EditableRow, StoreLayoutEditorModal(), handleDelete() (+1 more)

### Community 91 - "Community 91"
Cohesion: 0.26
Nodes (9): arrayBufferToBase64Url(), detectPushEnvironment(), NotificationsCard(), handleEnrollDevice(), handleRemoveTarget(), NotificationsCardProps, sha256Hex(), renderCard() (+1 more)

### Community 92 - "Community 92"
Cohesion: 0.22
Nodes (9): cartItemMeasurement(), draftForLine(), measurementDraftForLine(), productDefaultMeasurement(), ReceiptMatchModal(), assignLine(), handleAnalyze(), initializeReview() (+1 more)

### Community 93 - "Community 93"
Cohesion: 0.23
Nodes (12): internal/domain Domain logic package, Inventory and expiration tracking, Due-date rules (rolling average, open/freeze/thaw), Price history and unit pricing, Variable measurement per item, Search and keyboard shortcuts, FTS5 trigram typo-tolerant search, Shopping list and minimum stock (+4 more)

### Community 94 - "Community 94"
Cohesion: 0.26
Nodes (5): isRetryableIPPStatus(), makeAttrCollection(), NormalizeIPPEndpoint(), TestNormalizeIPPEndpointAndSSRFHardening(), IPPDriver

### Community 95 - "Community 95"
Cohesion: 0.21
Nodes (11): applyReceipt(), ReceiptApplyUpdate, ReceiptMatchLine, compactMeasurementPayload(), makePreview(), measurementNumericValue(), PhotoItem, PriceDraft (+3 more)

### Community 96 - "Community 96"
Cohesion: 0.27
Nodes (8): Product, ShoppingListItem, formatMatchedItemNames(), QuickSearchContent(), QuickSearchContentProps, QuickSearchModal(), QuickSearchModalProps, UpcClassifyResponse

### Community 97 - "Community 97"
Cohesion: 0.24
Nodes (8): appBasePath, normalizeBase(), readMetaBasePath(), BaseModule, loadBasePath(), withBase(), ShoppingStreamEvent, useShoppingStream()

### Community 98 - "Community 98"
Cohesion: 0.26
Nodes (10): collectDescendantIds(), HierarchyItem, HierarchySelect(), closeMenu(), handleCreateInline(), handleItemClick(), selectAndClose(), HierarchySelectProps (+2 more)

### Community 99 - "Community 99"
Cohesion: 0.17
Nodes (11): compilerOptions, isolatedModules, lib, module, moduleResolution, noEmit, skipLibCheck, strict (+3 more)

### Community 100 - "Community 100"
Cohesion: 0.24
Nodes (4): PrinterRecord, IsIPPDriver(), IsRawTCPDriver(), IsValidDriver()

### Community 101 - "Community 101"
Cohesion: 0.20
Nodes (11): default, description, name, selector, input, base_url, notify_action, description (+3 more)

### Community 102 - "Community 102"
Cohesion: 0.18
Nodes (10): blueprint, description, domain, name, condition, trigger, entity_id, event (+2 more)

### Community 103 - "Community 103"
Cohesion: 0.18
Nodes (11): action, action, condition, continue_on_error, response_variable, value_template, variables, remaining_count (+3 more)

### Community 104 - "Community 104"
Cohesion: 0.20
Nodes (11): default, description, name, selector, input, base_url, notify_action, description (+3 more)

### Community 105 - "Community 105"
Cohesion: 0.44
Nodes (11): serializeCustomFieldsDraft(), validateRequiredCustomFieldsDraft(), measurementToPayload(), measurementToVariantWorkflowPayload(), handleSubmit(), handleSubmit(), handleSubmit(), handleSubmit() (+3 more)

### Community 106 - "Community 106"
Cohesion: 0.20
Nodes (8): concurrency, cancel-in-progress, group, env, IMAGE_NAME, REGISTRY, name, release-notes.sh script

### Community 107 - "Community 107"
Cohesion: 0.38
Nodes (10): steps, steps, steps, id, if, name, run, uses (+2 more)

### Community 108 - "Community 108"
Cohesion: 0.20
Nodes (10): sequence, action, choose, condition, continue_on_error, data, repeat, response_variable (+2 more)

### Community 109 - "Community 109"
Cohesion: 0.20
Nodes (10): max_notifications, default, description, name, selector, max, min, mode (+2 more)

### Community 110 - "Community 110"
Cohesion: 0.20
Nodes (10): domain, person, zone, description, name, selector, entity, description (+2 more)

### Community 111 - "Community 111"
Cohesion: 0.20
Nodes (9): background_color, description, display, icons, name, scope, short_name, start_url (+1 more)

### Community 112 - "Community 112"
Cohesion: 0.20
Nodes (7): ReceiptMatchResult, applyReceiptMock, CART_ITEMS, EMPTY_SHOPPING, MATCH_RESULT, matchReceiptMock, STORES

### Community 113 - "Community 113"
Cohesion: 0.16
Nodes (3): ModalBarcodeDetector, PurchaseBarcodeDetector, FakeEventSource

### Community 114 - "Community 114"
Cohesion: 0.24
Nodes (6): ClickListener, NodeFs, NodePath, PushListener, readWebFile(), WorkerHarness

### Community 115 - "Community 115"
Cohesion: 0.22
Nodes (6): Changelog fragment rules, itemized-ha-app release cascade, Home Assistant App contract, Conditional Home Assistant App smoke test, release-prepare skill, changelog.d fragments

### Community 116 - "Community 116"
Cohesion: 0.28
Nodes (9): internal/llm LLM client package, internal/upc UPC lookup package, Optional AI product classification, UPC lookup and AI classification, Open Facts barcode lookup, Barcode scanning and workflows, QR Quick Action, Five scanning workflows (+1 more)

### Community 117 - "Community 117"
Cohesion: 0.33
Nodes (9): internal/printer Printer package, Label printing and visual label designer, Product Label Mode, Printed QR labels (/go/ URLs), Visual Label Designer, Daily digest Web Push (VAPID), Push notifications, Settings overview (+1 more)

### Community 118 - "Community 118"
Cohesion: 0.31
Nodes (8): internal/updates Update check package, Category custom fields, Locations and categories, Location audit freshness, Sensitive custom fields, Privacy policy, Self-hosted update check, Cloudflare Worker update receiver (D1)

### Community 119 - "Community 119"
Cohesion: 0.50
Nodes (9): Browser pairing (/pair), API tokens and external integrations, GET /api/summary endpoint, Personal API Token (itm_), Home Assistant blueprints, itemized_rest_commands.yaml package, Home Assistant integration, itemized-hass HACS integration (+1 more)

### Community 120 - "Community 120"
Cohesion: 0.53
Nodes (6): mappingValue(), parseYAML(), scalarValues(), TestBlueprintStructure(), TestRestCommandPackage(), walk()

### Community 121 - "Community 121"
Cohesion: 0.36
Nodes (3): Bold(), load(), Regular()

### Community 122 - "Community 122"
Cohesion: 0.22
Nodes (9): max_items, default, description, name, selector, max, min, mode (+1 more)

### Community 123 - "Community 123"
Cohesion: 0.25
Nodes (7): blueprint, description, domain, name, condition, max, mode

### Community 124 - "Community 124"
Cohesion: 0.25
Nodes (8): variables, base_url, due_soon_end, max_notifications, notify_action, notify_time, snooze_days, today

### Community 125 - "Community 125"
Cohesion: 0.25
Nodes (8): data, base_url, clickAction, data, message, path, title, url

### Community 126 - "Community 126"
Cohesion: 0.32
Nodes (8): strPtr(), TestLoadDigestSnapshotNamedItems(), FormatExpirationMessage(), formatNamePreview(), FormatShoppingListMessage(), sortByDueDate(), DigestProduct, DigestSnapshot

### Community 127 - "Community 127"
Cohesion: 0.25
Nodes (8): scripts, build, dev, docs:a11y, docs:build, docs:check, docs:screenshots, test

### Community 128 - "Community 128"
Cohesion: 0.29
Nodes (6): ShoppingCartItem, ShoppingState, CartReviewTarget, EMPTY_SHOPPING, renderModal(), ReceiptMatchModalProps

### Community 129 - "Community 129"
Cohesion: 0.43
Nodes (5): extractHomeAssistantDarkMode(), HomeAssistantPropertiesMessage, sanitizeHomeAssistantPath(), Harness(), useHomeAssistantPanel()

### Community 130 - "Community 130"
Cohesion: 0.29
Nodes (3): security-reviewer subagent, internal/demo package, Demo mode

### Community 131 - "Community 131"
Cohesion: 0.29
Nodes (7): react-dom, dependencies, lucide-react@^0.475.0, react@^19.0.0, react-dom@^19.0.0, react-router-dom@^7.1.5, @tanstack/react-query@^5.66.0

### Community 132 - "Community 132"
Cohesion: 0.38
Nodes (4): react-router-dom, SearchPage(), MOCK_PRODUCT_DETAIL, MOCK_SEARCH_PRODUCTS

### Community 133 - "Community 133"
Cohesion: 0.29
Nodes (6): ApiError, matchReceipt(), uploadCustomFieldImage(), CustomFieldImageInput(), handleFileChange(), formatFileSizeLimit()

### Community 134 - "Community 134"
Cohesion: 0.33
Nodes (5): PrinterRecord, ADMIN_USER, LocationProbe(), MEMBER_USER, renderSettings()

### Community 136 - "Community 136"
Cohesion: 0.33
Nodes (5): Category-scoped custom fields (1.16.0), Image custom fields (1.17.0), Category custom fields API, Custom field images API, internal/media package

### Community 137 - "Community 137"
Cohesion: 0.33
Nodes (6): DEPLOY_HOOK, GH_REPO, GH_TOKEN, PUBLISH_TOKEN, RELEASE_TAG, env

### Community 138 - "Community 138"
Cohesion: 0.33
Nodes (6): notify_time, default, description, name, selector, time

### Community 139 - "Community 139"
Cohesion: 0.33
Nodes (6): variables, base_url, max_items, notify_action, person, zone

### Community 140 - "Community 140"
Cohesion: 0.53
Nodes (5): IsNewerStable(), IsStableVersion(), ParseSemVer(), TestSemVerComparison(), SemVer

### Community 141 - "Community 141"
Cohesion: 0.40
Nodes (5): User, AccountPreferencesPanelProps, AuthPageProps, PairPageProps, SettingsPageProps

### Community 144 - "Community 144"
Cohesion: 0.47
Nodes (3): NodeFs, NodePath, readWebFile()

### Community 145 - "Community 145"
Cohesion: 0.40
Nodes (5): action, choose, conditions, condition, value_template

### Community 146 - "Community 146"
Cohesion: 0.40
Nodes (5): snooze_days, default, description, name, selector

### Community 147 - "Community 147"
Cohesion: 0.40
Nodes (5): trigger, at, event_type, id, platform

### Community 148 - "Community 148"
Cohesion: 0.50
Nodes (4): triggerUpdateCheck(), GeneralSettingsPanel(), handleCheckNow(), isNewerStableVersion()

### Community 149 - "Community 149"
Cohesion: 0.50
Nodes (4): AiClassificationPanel(), applyPreset(), clearTestFeedback(), handleSave()

### Community 151 - "Community 151"
Cohesion: 0.50
Nodes (4): Location audit freshness (1.9.0), Privacy-respecting update checks (1.17.1), Settings API, internal/updates package

### Community 156 - "Community 156"
Cohesion: 0.67
Nodes (3): integrationItem, listItemsResponse, itemIDs()

### Community 157 - "Community 157"
Cohesion: 0.67
Nodes (3): Install itemized PWA, Web SPA HTML shell, Pre-render theme bootstrap script

### Community 158 - "Community 158"
Cohesion: 1.00
Nodes (3): Variants and barcodes, Merge duplicate products, Product variants and barcodes

## Knowledge Gaps
- **41 isolated node(s):** `itemized`, `RFC-3339`, `Home Assistant App contract`, `itemized-ha-app release cascade`, `PR template: no external contributions` (+36 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 649 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **16 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Architecture tour: scan and purchase` connect `Community 45` to `Purchase Workflow & Bulk Updates`, `Community 83`, `Community 85`?**
  _High betweenness centrality (0.371) - this node is a cross-community bridge._
- **Are the 104 inferred relationships involving `doReq()` (e.g. with `.addStock()` and `.createLocation()`) actually correct?**
  _`doReq()` has 104 INFERRED edges - model-reasoned connections that need verification._
- **What connects `itemized`, `RFC-3339`, `Home Assistant App contract` to the rest of the system?**
  _41 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `HTTP Handlers & Responses` be split into smaller, more focused modules?**
  _Cohesion score 0.10609207338179301 - nodes in this community are weakly interconnected._
- **Why does `BarcodeScanner()` connect `Community 45` to `Barcode Scanner Overlay`, `Cart Review & Purchase Forms`, `Scanner Drawer & Due Dates`, `Shopping Page & Label Printing`, `Community 59`, `Community 60`?**
  _High betweenness centrality (0.214) - this node is a cross-community bridge._
- **Should `Receipt Parsing & LLM Classifier` be split into smaller, more focused modules?**
  _Cohesion score 0.05531914893617021 - nodes in this community are weakly interconnected._
- **Why does `Server` connect `Settings & Auth Middleware` to `HTTP Handlers & Responses`, `Receipt Parsing & LLM Classifier`, `Server Setup & Notifications`, `Users & Auth Service`, `Purchase Workflow & Bulk Updates`, `App Entrypoint & API Docs Tests`, `Inventory Change Publishing`, `Server Construction & Demo Mode`, `Product Creation & Transactions`, `Home Assistant & Pairing Tests`, `Store & Scheduler`, `Shopping State & Receipt Apply`, `Digest Snapshots & Pairing Store`, `Consume & Audit Test Setup`, `UPC Lookup`, `Stores & Event Brokers`, `Shopping List Tests`, `Update Checker`, `Receipt Upload Tests`, `Subpath & Proxy Config`, `Community 40`, `Community 42`, `Community 44`, `Community 64`, `Community 65`, `Community 75`, `Community 81`, `Community 100`?**
  _High betweenness centrality (0.153) - this node is a cross-community bridge._