import { QueryClient, useQuery } from "@tanstack/react-query";
import { withBase } from "./basePath";

export type ThemePreference = "system" | "light" | "dark";
export type LabelPrintMode = "none" | "single" | "per_item";
export type { LanguagePreference, SupportedLanguage } from "./i18n/languages";

export interface AvailablePrinter {
  id: number;
  name: string;
  driver: PrinterDriver;
  label_width_mm: number;
  label_height_mm: number;
}

export interface User {
  id: number;
  email: string;
  role: "admin" | "member";
  theme?: ThemePreference;
  quick_actions_enabled?: boolean;
  language?: string;
  default_printer_id?: number | null;
  display_name?: string | null;
  username?: string | null;
  oidc_issuer?: string;
  oidc_subject?: string;
  created_at: string;
  updated_at: string;
}

export interface APIToken {
  id: number;
  user_id: number;
  name: string;
  token_prefix: string;
  last_used_at: string | null;
  expires_at: string | null;
  created_at: string;
}

export interface OAuthClient {
  id: string;
  user_id: number;
  name: string;
  redirect_uris: string[];
  created_at: string;
  user_email?: string;
}

export interface OAuthConsentDetails {
  client_name: string;
  redirect_host: string;
  user_email: string;
  loopback: boolean;
}

export interface UpdateAvailable {
  latest_version: string;
  release_url: string;
}

export interface AuthStatus {
  initialized: boolean;
  auth_mode?: "local" | "home_assistant";
  oidc_enabled: boolean;
  oidc_force: boolean;
  llm_enabled?: boolean;
  receipt_scan_enabled?: boolean;
  printers_enabled?: boolean;
  network_printers_enabled?: boolean;
  default_label_print_mode?: LabelPrintMode;
  default_printer_id?: number | null;
  available_printers?: AvailablePrinter[];
  currency_code?: string;
  default_language?: string;
  audit_interval_days?: number;
  pairing_enabled?: boolean;
  mcp_oauth_enabled?: boolean;
  ha_app_slug?: string;
  demo_mode?: boolean;
  demo_reset_at?: string;
  media_max_file_size?: number;
  media_uploads_enabled?: boolean;
  update_available?: UpdateAvailable | null;
  user: User | null;
}

export type CustomFieldScope = "product" | "item";
export type CustomFieldType = "text" | "number" | "boolean" | "image";
export type CustomFieldValue = string | number | boolean | null;
export type CustomFieldsMap = Record<string, string | number | boolean>;

export interface CategoryCustomField {
  id: number;
  category_id: number;
  category_name?: string;
  key: string;
  name: string;
  scope: CustomFieldScope;
  field_type: CustomFieldType;
  required: boolean;
  sensitive: boolean;
  sort_order: number;
  inherited: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface Category {
  id: number;
  name: string;
  parent_id: number | null;
  hierarchy_name: string;
  default_location_id?: number | null;
  default_location_name?: string;
  effective_default_location_id?: number | null;
  effective_default_location_name?: string;
  default_location_inherited?: boolean;
  default_location_source_category_id?: number | null;
  default_location_source_category_name?: string;
}

export function fetchCategoryFields(categoryId: number): Promise<{ fields: CategoryCustomField[] }> {
  return apiFetch<{ fields: CategoryCustomField[] }>(`/api/categories/${categoryId}/fields`);
}

export function createCategoryField(
  categoryId: number,
  input: {
    name: string;
    key?: string;
    scope: CustomFieldScope;
    field_type: CustomFieldType;
    required?: boolean;
    sensitive: boolean;
    sort_order?: number;
  }
): Promise<{ field: CategoryCustomField }> {
  return apiFetch<{ field: CategoryCustomField }>(`/api/categories/${categoryId}/fields`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateCategoryField(
  categoryId: number,
  fieldId: number,
  input: { name?: string; required?: boolean; sensitive?: boolean; sort_order?: number }
): Promise<{ field: CategoryCustomField }> {
  return apiFetch<{ field: CategoryCustomField }>(`/api/categories/${categoryId}/fields/${fieldId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function reorderCategoryFields(
  categoryId: number,
  fieldIds: number[]
): Promise<{ fields: CategoryCustomField[] }> {
  return apiFetch<{ fields: CategoryCustomField[] }>(`/api/categories/${categoryId}/fields/reorder`, {
    method: "PUT",
    body: JSON.stringify({ field_ids: fieldIds }),
  });
}

export function deleteCategoryField(categoryId: number, fieldId: number): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(`/api/categories/${categoryId}/fields/${fieldId}`, {
    method: "DELETE",
  });
}

export interface CustomFieldImageUploadResponse {
  image: {
    id: string;
    mime_type: string;
    size_bytes: number;
  };
}

export function customFieldImageUrl(id: string): string {
  return withBase(`/api/custom-field-images/${encodeURIComponent(id)}`);
}

export async function uploadCustomFieldImage(file: File): Promise<CustomFieldImageUploadResponse> {
  const form = new FormData();
  form.append("file", file, file.name || "image.jpg");
  const res = await fetch(withBase("/api/custom-field-images"), {
    method: "POST",
    credentials: "include",
    body: form,
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }
  if (!res.ok) {
    throw new ApiError(res.status, (data.error as string) || res.statusText, data);
  }
  return data as unknown as CustomFieldImageUploadResponse;
}

export interface Location {
  id: number;
  legacy_uuid?: string;
  name: string;
  parent_id: number | null;
  is_freezer: boolean;
  last_audited_at?: string | null;
  item_count?: number;
  hierarchy_name: string;
}

export interface Barcode {
  id: number;
  variant_id: number;
  barcode: string;
  default_quantity: number;
}

export interface Variant {
  id: number;
  product_id: number;
  name: string;
  volume_value: number | null;
  volume_unit: string | null;
  weight_value: number | null;
  weight_unit: string | null;
  length_value: number | null;
  length_unit: string | null;
  count_value: number | null;
  count_unit: string | null;
  barcodes: Barcode[];
  custom_fields?: CustomFieldsMap;
  sensitive_fields_set?: string[];
}

export interface DepletionForecast {
  estimated_remaining_percent: number;
  estimated_depletion_date: string | null;
  days_until_depletion: number | null;
}

export interface ProductLocationCount {
  location_id: number;
  location_name: string;
  count: number;
}

export interface Product {
  id: number;
  legacy_uuid?: string;
  name: string;
  category_id: number;
  category_name: string;
  default_location_id: number;
  default_location_name: string;
  default_due_days: number | null;
  calculated_due_days?: number | null;
  default_due_days_on_open: number | null;
  default_due_days_on_freeze: number | null;
  default_due_days_on_thaw: number | null;
  use_average_for_due_date: boolean;
  disable_due_date?: boolean;
  use_item_names?: boolean;
  use_item_measurements?: boolean;
  label_print_mode: "none" | "single" | "per_item";
  minimum_value: number | null;
  manually_added_to_shopping_list: boolean;
  track_partial_stock?: boolean;
  replenish_lead_days?: number | null;
  depletion_forecast?: DepletionForecast | null;
  effective_stock_count?: number | null;
  volume_value: number | null;
  volume_unit: string | null;
  weight_value: number | null;
  weight_unit: string | null;
  length_value: number | null;
  length_unit: string | null;
  count_value: number | null;
  count_unit: string | null;
  in_stock_count: number;
  unopened_count: number;
  next_due_on_date: string | null;
  next_location_name?: string;
  location_counts?: ProductLocationCount[];
  matched_variant_names?: string[];
  matched_item_names?: string[];
  on_shopping_list: boolean;
  low_stock: boolean;
  low_stock_amount: number | null;
  due_soon: boolean;
  overdue: boolean;
  custom_fields?: CustomFieldsMap;
  sensitive_fields_set?: string[];
}

export interface Item {
  id: number;
  legacy_uuid?: string;
  product_id: number;
  product_name: string;
  name?: string | null;
  variant_id: number | null;
  variant_name: string;
  location_id: number | null;
  location_name: string;
  store_id?: number | null;
  store_name?: string;
  price_cents?: number | null;
  volume_value?: number | null;
  volume_unit?: string | null;
  weight_value?: number | null;
  weight_unit?: string | null;
  length_value?: number | null;
  length_unit?: string | null;
  count_value?: number | null;
  count_unit?: string | null;
  purchased_on_date: string | null;
  opened_on_date: string | null;
  due_on_date: string | null;
  consumed_on_date: string | null;
  consumed_reason?: ConsumedReason | null;
  remaining_percent?: number | null;
  remaining_updated_at?: string | null;
  depletion_forecast?: DepletionForecast | null;
  notes: string | null;
  custom_fields?: CustomFieldsMap;
  sensitive_fields_set?: string[];
}

/** How a consumed unit left stock. `missing` is only set by audit reconciliation. */
export type ConsumedReason = "used" | "spoiled" | "missing";

export interface ProductDetailResponse {
  product: Product;
  variants: Variant[];
  items: Item[];
  price_history?: PriceHistory;
  recent_consumed?: Item[];
  category_custom_fields?: CategoryCustomField[];
}

export interface OpenItemResponse {
  item: Item;
  previous: Item;
  already_opened?: boolean;
  print_warnings?: string[] | null;
  pdf_urls?: string[] | null;
}

/** Open the soonest-due unopened in-stock item of a product. */
export function openNextProductItem(productId: number): Promise<OpenItemResponse> {
  return apiFetch<OpenItemResponse>(`/api/products/${productId}/open-next`, {
    method: "POST",
  });
}

export interface ConsumeItemResponse {
  item: Item;
  previous: Item;
  already_consumed?: boolean;
}

/** Consume a specific item, optionally recording a non-"used" disposition. */
export function consumeItem(id: number, reason: "used" | "spoiled" = "used"): Promise<ConsumeItemResponse> {
  return apiFetch<ConsumeItemResponse>(`/api/items/${id}/consume`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

/** Consume the soonest-due in-stock item of a product. */
export function consumeNextProductItem(
  productId: number,
  reason: "used" | "spoiled" = "used"
): Promise<ConsumeItemResponse> {
  return apiFetch<ConsumeItemResponse>(`/api/products/${productId}/consume-next`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export interface ConsumeAllItemsResponse {
  items: Item[];
  consumed_count: number;
}

/** Consume all unconsumed in-stock items of a product. */
export function consumeAllProductItems(
  productId: number,
  reason: "used" | "spoiled" = "used"
): Promise<ConsumeAllItemsResponse> {
  return apiFetch<ConsumeAllItemsResponse>(`/api/products/${productId}/consume-all`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

/** Bulk-consume items, optionally recording a non-"used" disposition. */
export function bulkConsumeItems(
  itemIds: number[],
  reason: "used" | "spoiled" = "used"
): Promise<PrintLabelResponse> {
  return apiFetch<PrintLabelResponse>("/api/items/bulk", {
    method: "POST",
    body: JSON.stringify({ action: "consume", item_ids: itemIds, reason }),
  });
}

export interface PriceHistorySummaryItem {
  price_cents: number;
  store_id: number | null;
  store_name?: string;
  purchased_on_date: string;
  variant_id: number | null;
  variant_name?: string;
  unit_price_cents: number | null;
  unit_price_unit: string | null;
  measurement_value?: number | null;
  measurement_unit?: string | null;
  comparable_unit_price_cents?: number | null;
  comparable_unit_price_unit?: string | null;
}

export interface PriceHistoryEntry {
  purchased_on_date: string;
  store_id: number | null;
  store_name?: string;
  variant_id: number | null;
  variant_name?: string;
  quantity: number;
  price_cents: number | null;
  unit_price_cents: number | null;
  unit_price_unit: string | null;
  measurement_value?: number | null;
  measurement_unit?: string | null;
  comparable_unit_price_cents?: number | null;
  comparable_unit_price_unit?: string | null;
}

export interface PriceHistory {
  last_purchase: PriceHistorySummaryItem | null;
  lowest_price: PriceHistorySummaryItem | null;
  entries: PriceHistoryEntry[];
}

export type PriceHistoryRange = "3m" | "1y" | "all";
export type PriceHistoryComparisonBasis = "unit_price" | "item_price";
export type UnitTrendStatus =
  | "available"
  | "no_measurements"
  | "partial_or_incomparable"
  | "insufficient_history";

export interface PriceHistoryTrend {
  basis: PriceHistoryComparisonBasis;
  unit: string | null;
  direction: "up" | "down" | "steady";
  percent_change: number;
  prior_avg: number;
  latest: number;
  prior_count: number;
}

export interface PriceHistoryStoreSummary {
  store_id: number;
  store_name: string;
  latest: PriceHistorySummaryItem;
  lowest: PriceHistorySummaryItem;
  last_purchased_date: string;
  entry_count: number;
}

export interface ProductPriceHistoryResponse {
  range: PriceHistoryRange;
  has_any_entries: boolean;
  total_priced_entries: number;
  comparison_basis: PriceHistoryComparisonBasis;
  comparison_unit: string | null;
  unit_trend_status: UnitTrendStatus;
  last_purchase: PriceHistorySummaryItem | null;
  lowest_price: PriceHistorySummaryItem | null;
  trend: PriceHistoryTrend | null;
  deal: "lowest" | "near_lowest" | null;
  store_summaries: PriceHistoryStoreSummary[];
  entries: PriceHistoryEntry[];
}

export function fetchProductPriceHistory(
  productId: number | string,
  range: PriceHistoryRange = "all"
): Promise<ProductPriceHistoryResponse> {
  return apiFetch<ProductPriceHistoryResponse>(
    `/api/products/${productId}/price-history?range=${encodeURIComponent(range)}`
  );
}

export type PrinterDriver =
  | "ipp_zpl"
  | "raw_tcp_zpl"
  | "ipp_pdf"
  | "brother_ql_tcp"
  | "tspl_tcp"
  | "browser_pdf";

export type PrinterMediaType = "die_cut" | "continuous";

export type PrinterRotation = 0 | 90 | 180 | 270;

export interface PrinterRecord {
  id: number;
  name: string;
  description: string | null;
  driver: PrinterDriver;
  endpoint: string;
  printer_model: string | null;
  enabled: boolean;
  label_width_mm?: number;
  label_height_mm?: number;
  dpi?: number;
  media_type?: PrinterMediaType;
  rotation?: PrinterRotation;
  auto_detect_media?: boolean;
}

export interface PrintersResponse {
  printers: PrinterRecord[];
  network_printers_enabled?: boolean;
}

export type AnchorPosition =
  | "top_left"
  | "top_center"
  | "top_right"
  | "middle_left"
  | "middle_center"
  | "middle_right"
  | "bottom_left"
  | "bottom_center"
  | "bottom_right";

export type TextAlign = "left" | "center" | "right";

export interface LabelTemplateQR {
  enabled: boolean;
  position: AnchorPosition;
  size: "sm" | "md" | "lg";
}

export interface LabelTemplateField {
  field:
    | "product_name"
    | "item_name"
    | "due_date"
    | "purchased_date"
    | "location_name"
    | "parent_location_name"
    | "category_name"
    | "freezer_badge"
    | "barcode_text"
    | "custom_text";
  enabled: boolean;
  position: AnchorPosition;
  align: TextAlign;
  size: "xs" | "sm" | "md" | "lg" | "xl" | "auto";
  bold: boolean;
  max_lines: number;
  icon?: "" | "none" | "hourglass" | "snowflake" | "calendar" | "box" | "pin";
  prefix?: string;
  date_format?: string;
}

export interface LabelTemplateSpec {
  version: number;
  padding_mm: number;
  qr: LabelTemplateQR;
  fields: LabelTemplateField[];
}

export interface LabelTemplate {
  entity_type: "item" | "product" | "location";
  content: string;
  is_custom: boolean;
  default_content: string;
}

export interface PrintLabelResponse {
  ok?: boolean;
  print_warnings?: string[];
  pdf_urls?: string[];
}

export interface AppSettings {
  base_url: string;
  base_url_source: "managed" | "env" | "db" | "request";
  base_url_configured: string;
  timezone: string;
  timezone_configured: string;
  due_date_average_count: number;
  currency_code?: string;
  default_language?: string;
  default_language_source?: "env" | "demo" | "db" | "auto";
  default_language_configured?: string;
  default_label_print_mode?: LabelPrintMode;
  default_printer_id?: number | null;
  audit_interval_days?: number;
  app_version?: string;
  update_check_enabled?: boolean;
  update_check_source?: "managed" | "env" | "db" | "default";
  update_latest_version?: string;
  update_release_url?: string;
  update_checked_at?: string;
  oidc_issuer: string;
  oidc_client_id: string;
  oidc_has_secret: boolean;
  oidc_scopes?: string;
  oidc_groups_claim?: string;
  oidc_admin_group?: string;
  oidc_auto_provision: boolean;
  oidc_force: boolean;
  llm_managed?: boolean;
  llm_provider: string;
  llm_model: string;
  llm_receipt_model: string;
  llm_base_url: string;
  llm_has_api_key: boolean;
}

export function triggerUpdateCheck(): Promise<AppSettings> {
  return apiFetch<AppSettings>("/api/settings/update-check", {
    method: "POST",
  });
}

export interface NotificationConfig {
  enabled: boolean;
  vapid_public_key: string;
  timezone: string;
}

export interface NotificationPreferences {
  expiration_enabled: boolean;
  expiration_digest_time: string;
  expiration_days: number[];
  shopping_list_enabled: boolean;
  shopping_list_digest_time: string;
  shopping_list_days: number[];
  timezone: string;
}

export interface NotificationTarget {
  id: number;
  channel: string;
  label: string;
  dedupe_key?: string;
  created_at: string;
  last_used_at: string | null;
  last_error: string | null;
}

export interface NotificationDeliveryResult {
  sent: number;
  failed: number;
  pruned: number;
}

export type ScanResolutionVariant = Pick<
  Variant,
  | "id"
  | "product_id"
  | "name"
  | "volume_value"
  | "volume_unit"
  | "weight_value"
  | "weight_unit"
  | "length_value"
  | "length_unit"
  | "count_value"
  | "count_unit"
>;

export type ScanResolution =
  | { kind: "item"; item: Item; product: Product }
  | { kind: "product"; product: Product; items: Item[] }
  | { kind: "location"; location: Location; items: Item[] }
  | { kind: "barcode"; barcode: Barcode; variant_id: number; variant_name: string; variant?: ScanResolutionVariant; product: Product; items: Item[] }
  | { kind: "unknown"; barcode?: string; input?: string };

export interface StoreLayoutCategoryRule {
  category_id: number;
  sort_order: number;
  excluded: boolean;
}

export interface StoreLayout {
  id: number;
  name: string;
  categories: StoreLayoutCategoryRule[];
  created_at: string;
  updated_at: string;
}

export interface ShoppingListItem extends Product {
  reason: "manual" | "low_stock" | "depleting" | "pending" | null;
  needed_quantity: number;
  pending_quantity: number;
  pending_purchased_on_date: string | null;
  checked: boolean;
}

export interface ShoppingListResponse {
  items: ShoppingListItem[];
}

export interface ShoppingListMutationResponse {
  item: ShoppingListItem;
}

export interface ShoppingListAddResponse extends ShoppingListMutationResponse {
  created: boolean;
}

export interface ShoppingListDeleteResponse {
  ok: boolean;
  still_on_list: boolean;
  reason: "low_stock" | "depleting" | null;
}

export interface ShoppingListPutAwayResponse {
  items: Item[];
  print_warnings?: string[];
  pdf_urls?: string[];
  remaining_pending_quantity: number;
}

export interface ShoppingCheaperStore {
  store_id: number | null;
  store_name: string;
  price_cents: number;
  purchased_on_date: string;
  unit_price_cents: number | null;
  unit_price_unit: string | null;
  compared_by: "unit_price" | "item_price";
  savings_percent: number;
}

export interface ShoppingPriceHint {
  last_price_cents: number;
  last_store_id: number | null;
  last_store_name?: string;
  last_purchased_on_date: string;
  from_selected_store: boolean;
  lowest_price_cents: number;
  lowest_store_id: number | null;
  lowest_store_name?: string;
  lowest_purchased_on_date: string;
  cheaper_store: ShoppingCheaperStore | null;
}

export interface ShoppingListItemView {
  product_id: number;
  name: string;
  category_id: number;
  category_name: string;
  default_location_id: number;
  default_location_name: string;
  default_location_is_freezer: boolean;
  in_stock_count: number;
  minimum_value: number | null;
  manually_added_to_shopping_list: boolean;
  reason: "manual" | "low_stock" | "depleting" | null;
  needed_quantity: number;
  min_needed_quantity: number;
  in_cart_quantity: number;
  captured: boolean;
  default_due_days: number | null;
  calculated_due_days: number | null;
  default_due_days_on_freeze: number | null;
  disable_due_date?: boolean;
  label_print_mode: "none" | "single" | "per_item";
  price_hint?: ShoppingPriceHint | null;
  depletion_forecast?: DepletionForecast | null;
}

export interface ShoppingCategoryGroup {
  category_id: number;
  category_name: string;
  unordered: boolean;
  items: ShoppingListItemView[];
}

export interface ShoppingDismissedItem {
  product_id: number;
  name: string;
  category_id: number;
  category_name: string;
}

export interface ShoppingCartItem {
  id: number;
  product_id: number;
  product_name: string;
  category_name: string;
  variant_id: number | null;
  variant_name?: string;
  store_id?: number | null;
  store_name?: string;
  item_price_cents?: number | null;
  volume_value?: number | null;
  volume_unit?: string | null;
  weight_value?: number | null;
  weight_unit?: string | null;
  length_value?: number | null;
  length_unit?: string | null;
  count_value?: number | null;
  count_unit?: string | null;
  use_item_measurements?: boolean;
  product_volume_value?: number | null;
  product_volume_unit?: string | null;
  product_weight_value?: number | null;
  product_weight_unit?: string | null;
  product_length_value?: number | null;
  product_length_unit?: string | null;
  product_count_value?: number | null;
  product_count_unit?: string | null;
  default_location_id: number;
  default_location_name: string;
  default_location_is_freezer: boolean;
  default_due_days: number | null;
  calculated_due_days: number | null;
  default_due_days_on_freeze: number | null;
  disable_due_date?: boolean;
  quantity: number;
  purchased_on_date: string | null;
  due_on_date: string | null;
  effective_due_on_date: string | null;
  going_to_freezer: boolean;
  notes: string | null;
  label_print_mode: "none" | "single" | "per_item";
  details_confirmed: boolean;
  added_by_user_id: number | null;
  created_at: string;
  updated_at: string;
  price_hint?: ShoppingPriceHint | null;
}

export interface ShoppingPutAwayItem {
  item_id: number;
  product_id: number;
  product_name: string;
  name?: string | null;
  variant_id: number | null;
  variant_name?: string;
  location_id: number | null;
  location_name?: string;
  default_location_id: number;
  default_location_name: string;
  default_location_is_freezer: boolean;
  due_on_date: string | null;
  going_to_freezer: boolean;
  notes: string | null;
  volume_value?: number | null;
  volume_unit?: string | null;
  weight_value?: number | null;
  weight_unit?: string | null;
  length_value?: number | null;
  length_unit?: string | null;
  count_value?: number | null;
  count_unit?: string | null;
}

export interface ShoppingCounts {
  to_buy: number;
  in_cart: number;
  needs_details: number;
  put_away: number;
}

export interface ShoppingState {
  store_layout: StoreLayout | null;
  groups: ShoppingCategoryGroup[];
  dismissed_items: ShoppingDismissedItem[];
  cart_items: ShoppingCartItem[];
  put_away_items: ShoppingPutAwayItem[];
  counts: ShoppingCounts;
}

export interface ShoppingCommitResponse {
  shopping: ShoppingState;
  committed_items: Item[];
  created_count: number;
  print_warnings?: string[];
  pdf_urls?: string[];
}

export interface ShoppingTransferResponse {
  shopping: ShoppingState;
  transferred: number;
  default_location_updated?: number;
  remaining: number;
  print_warnings?: string[];
  pdf_urls?: string[];
}

export interface ShoppingPutAwayDoneResponse {
  shopping: ShoppingState;
  placed?: number;
  remaining?: number;
  print_warnings?: string[];
  pdf_urls?: string[];
}

export interface ReceiptMatchLine {
  cart_item_id: number | null;
  confidence: number;
  description: string;
  quantity: number | null;
  measurement_value?: number | null;
  measurement_unit?: string | null;
  total_price_cents: number | null;
  item_price_cents: number | null;
  discount_cents?: number | null;
}

export interface ReceiptMatchResult {
  matched_store_id: number | null;
  store_name: string;
  receipt_date: string | null;
  lines: ReceiptMatchLine[];
  unmatched_line_indices: number[];
}

export interface ReceiptApplyUpdate {
  cart_item_id: number;
  item_price_cents: number | null;
  volume_value?: number | null;
  volume_unit?: string | null;
  weight_value?: number | null;
  weight_unit?: string | null;
  length_value?: number | null;
  length_unit?: string | null;
  count_value?: number | null;
  count_unit?: string | null;
}

export interface ReceiptApplyInput {
  store_id?: number | null;
  clear_store?: boolean;
  updates: ReceiptApplyUpdate[];
}

export interface ReceiptApplyResponse {
  shopping: ShoppingState;
}

export async function matchReceipt(files: File[]): Promise<ReceiptMatchResult> {
  const form = new FormData();
  for (const file of files) {
    form.append("files", file, file.name || "receipt.jpg");
  }
  const res = await fetch(withBase("/api/shopping/cart/match-receipt"), {
    method: "POST",
    credentials: "include",
    body: form,
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }
  if (!res.ok) {
    throw new ApiError(res.status, (data.error as string) || res.statusText, data);
  }
  return data as unknown as ReceiptMatchResult;
}

export function applyReceipt(input: ReceiptApplyInput): Promise<ReceiptApplyResponse> {
  return apiFetch<ReceiptApplyResponse>("/api/shopping/cart/apply-receipt", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export class ApiError extends Error {
  status: number;
  data?: Record<string, unknown>;
  constructor(status: number, message: string, data?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(withBase(path), {
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    ...init,
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }
  if (!res.ok) {
    throw new ApiError(res.status, (data.error as string) || res.statusText, data);
  }
  return data as T;
}

export function invalidateInventoryQueries(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: ["products"] });
  void qc.invalidateQueries({ queryKey: ["product"] });
  void qc.invalidateQueries({ queryKey: ["product-price-history"] });
  void qc.invalidateQueries({ queryKey: ["purchase-shortcuts"] });
  void qc.invalidateQueries({ queryKey: ["quick-search"] });
  void qc.invalidateQueries({ queryKey: ["location"] });
  void qc.invalidateQueries({ queryKey: ["shopping-list"] });
  void qc.invalidateQueries({ queryKey: ["shopping"] });
}

export function usePrintersEnabled(): boolean {
  const { data } = useQuery({
    queryKey: ["auth-status"],
    queryFn: () => apiFetch<AuthStatus>("/api/auth/status"),
  });
  return Boolean(data?.printers_enabled);
}

export function useDefaultLabelPrintMode(): LabelPrintMode {
  const { data } = useQuery({
    queryKey: ["auth-status"],
    queryFn: () => apiFetch<AuthStatus>("/api/auth/status"),
  });
  const mode = data?.default_label_print_mode;
  if (mode === "none" || mode === "single" || mode === "per_item") {
    return mode;
  }
  return "per_item";
}

export function useCurrencyCode(): string {
  const { data } = useQuery({
    queryKey: ["auth-status"],
    queryFn: () => apiFetch<AuthStatus>("/api/auth/status"),
  });
  return data?.currency_code || "USD";
}

export function useAuditIntervalDays(): number {
  const { data } = useQuery({
    queryKey: ["auth-status"],
    queryFn: () => apiFetch<AuthStatus>("/api/auth/status"),
  });
  return data?.audit_interval_days ?? 90;
}

export function useReceiptMatchEnabled(): boolean {
  const { data } = useQuery({
    queryKey: ["auth-status"],
    queryFn: () => apiFetch<AuthStatus>("/api/auth/status"),
  });
  return Boolean(data?.receipt_scan_enabled);
}

export async function openPDFForPrint(url: string, init?: RequestInit): Promise<void> {
  const res = await fetch(withBase(url), { credentials: "include", ...init });
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(text || "Failed to render label PDF");
  }
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.src = blobUrl;
  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      window.open(blobUrl, "_blank", "noopener");
    }
    window.setTimeout(() => {
      iframe.remove();
      URL.revokeObjectURL(blobUrl);
    }, 60_000);
  };
  document.body.appendChild(iframe);
}
