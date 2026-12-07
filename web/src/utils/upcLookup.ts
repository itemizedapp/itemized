import { apiFetch, Product } from "../api";

export interface UpcLookupResult {
  title: string;
  description?: string;
  measurement?: string;
  source?: string;
}

export interface UpcLookupResponse {
  found: boolean;
  result?: UpcLookupResult;
}

export interface UpcClassification {
  product_name?: string;
  matched_product_id?: number | null;
  product_value?: number | null;
  product_unit_type?: string | null;
  product_unit?: string | null;
  category_id?: number | null;
}

export interface UpcClassifyResponse {
  enabled: boolean;
  warning?: string;
  classification?: UpcClassification | null;
  matched_product?: Product | null;
}

export function lookupUpcBarcode(barcode: string): Promise<UpcLookupResponse> {
  return apiFetch<UpcLookupResponse>("/api/upc/lookup", {
    method: "POST",
    body: JSON.stringify({ barcode }),
  });
}

export function classifyUpcProduct(input: {
  title: string;
  description?: string;
  quantity?: string;
}): Promise<UpcClassifyResponse> {
  return apiFetch<UpcClassifyResponse>("/api/upc/classify", {
    method: "POST",
    body: JSON.stringify({
      title: input.title,
      description: input.description || "",
      quantity: input.quantity || "",
    }),
  });
}

export function formatUpcHint(result: UpcLookupResult): string {
  return `${result.source || "OpenFoodFacts"}: ${result.title || ""}${result.measurement ? ` (${result.measurement})` : ""}`;
}
