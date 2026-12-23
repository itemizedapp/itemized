---
title: UPC lookup and AI classification
summary: Automatically look up unknown retail barcodes across the Open Facts databases and optionally normalize names with an LLM.
audience: user
entry_point: configure
order: 2
capabilities:
  - upc-and-classification
  - receipt-price-scanning
screens:
  - dialog/reclassify-products
  - settings/llm
---

![New Product form showing standardized naming hints and live duplicate detection](../assets/product-form.png)

When you scan an unknown retail barcode in **Purchase** mode, itemized looks up the UPC/EAN across the **Open Facts** databases—**OpenFoodFacts**, **OpenProductsFacts**, **OpenBeautyFacts**, and **OpenPetFoodFacts**—and pre-fills the product details so you do not have to type everything by hand. The match banner names the database that supplied the result.

## Configuring optional AI classification

Out of the box, the Open Facts databases provide raw product titles and brands. To automatically normalize names into your `Item, Variety, Detail` style, suggest the best matching **Category** and **Location**, and match receipt photos in Shopping Mode:

1. Open **Settings → AI & Classification**.
2. Pick a quick-setup preset (or choose **Anthropic**, **OpenAI**, **Gemini**, or **OpenAI-Compatible** manually):
   - **Google Gemini (Recommended · Free tier):** Pre-fills `gemini-flash-lite-latest` for both product classification and receipt vision with a link to create a free API key in Google AI Studio (no credit card required; paid-tier users can swap **Receipt Matching Model** to a heavier vision model for complex receipts). Free-tier requests may be used by Google to improve its models.
   - **Groq (Free tier · Fast naming):** Pre-fills `https://api.groq.com/openai/v1` with an editable fast text model and a link to Groq Console (no credit card required; leave **Receipt Matching Model** blank unless using a vision-capable model).
   - **Ollama (Local · Private):** Pre-fills `http://ollama:11434/v1` for self-hosted local inference with no API key required.
3. Paste your **API Key** (if required) and adjust **Product Classification Model**, **Receipt Matching Model** (leave blank to disable receipt matching), or **Base URL (optional)** as needed.
4. Click **Test Connection** to verify classification and vision support before saving, then select **Save AI Settings**.

You can also configure these via environment variables (`LLM_PROVIDER`, `LLM_MODEL`, `LLM_RECEIPT_MODEL`, `LLM_BASE_URL`, `LLM_API_KEY`). Clearing `LLM_MODEL` disables classification only, clearing `LLM_RECEIPT_MODEL` disables receipt matching only, and clearing `LLM_PROVIDER` disables both. See the [Configuration reference](../self-hosting/configuration.md).

## Household language behavior

OpenFoodFacts localized title lookup, LLM product naming and reclassification, and receipt matching follow the **Household Language** setting (`DEFAULT_LANGUAGE` or **Settings → General**) rather than individual user language preferences, keeping shared household catalog names consistent. When set to a supported language, OpenFoodFacts prefers localized titles (`product_name_<lang>` / `generic_name_<lang>`) and AI prompts standardize names in that language; receipt matching also handles European comma decimals (such as `10,99` and `1,44 kg`) and localized unit abbreviations. When set to **Auto**, itemized preserves the language of existing catalog items (or the scanned product title when the catalog is empty) rather than translating names into English.

## Bulk reclassifying existing products

When an LLM provider is configured:

1. Select one or more products on any desktop or mobile list view.
2. Open **More** in the bulk actions bar and click **Reclassify**.
3. Review the suggested standardized names in the **Reclassify Products** modal. Edit any target name, uncheck rows you want to skip, and check live **Rename** or **Merge** badges.
4. Confirm to apply all selected changes in one batch.
