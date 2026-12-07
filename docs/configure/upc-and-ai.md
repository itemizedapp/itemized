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

Out of the box, the Open Facts databases provide raw product titles and brands. To automatically normalize names into your `Item, Variety, Detail` style and suggest the best matching **Category** and **Location**:

1. Open **Settings → AI & Classification**.
2. Choose a provider: **Anthropic**, **OpenAI**, **Gemini**, or **OpenAI-Compatible (Ollama)**.
3. Enter the **Product Classification Model** (`llm_model`), or leave it blank to disable UPC classification. Add an optional **Receipt Matching Model** (`llm_receipt_model`) with a vision-capable model to enable receipt matching. Both features share the provider, optional **Base URL** (for Ollama or self-hosted endpoints, such as `http://ollama:11434/v1`), and **API Key**.
4. Select **Save AI Settings**.

You can also configure these via environment variables (`LLM_PROVIDER`, `LLM_MODEL`, `LLM_RECEIPT_MODEL`, `LLM_BASE_URL`, `LLM_API_KEY`). Clearing `LLM_MODEL` disables classification only, clearing `LLM_RECEIPT_MODEL` disables receipt matching only, and clearing `LLM_PROVIDER` disables both. See the [Configuration reference](../self-hosting/configuration.md).

## Bulk reclassifying existing products

When an LLM provider is configured:

1. Select one or more products on any desktop or mobile list view.
2. Open **More** in the bulk actions bar and click **Reclassify**.
3. Review the suggested standardized names in the **Reclassify Products** modal. Edit any target name, uncheck rows you want to skip, and check live **Rename** or **Merge** badges.
4. Confirm to apply all selected changes in one batch.
