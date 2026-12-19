-- itemized:no_fk_tx
CREATE TABLE category_custom_fields_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    name TEXT NOT NULL,
    scope TEXT NOT NULL CHECK (scope IN ('product', 'item')),
    field_type TEXT NOT NULL CHECK (field_type IN ('text', 'number', 'boolean', 'image')),
    sensitive INTEGER NOT NULL DEFAULT 0 CHECK (sensitive IN (0, 1)),
    required INTEGER NOT NULL DEFAULT 0 CHECK (required IN (0, 1)),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(category_id, key)
);

INSERT INTO category_custom_fields_new (
    id, category_id, key, name, scope, field_type, sensitive, required, sort_order, created_at, updated_at
)
SELECT
    id, category_id, key, name, scope, field_type, sensitive, required, sort_order, created_at, updated_at
FROM category_custom_fields;

DROP TABLE category_custom_fields;
ALTER TABLE category_custom_fields_new RENAME TO category_custom_fields;

CREATE INDEX idx_category_custom_fields_category_order
    ON category_custom_fields(category_id, sort_order, id);

CREATE TABLE custom_field_images (
    id TEXT PRIMARY KEY,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    created_at TEXT NOT NULL
);

ALTER TABLE product_custom_field_values
    ADD COLUMN value_image_id TEXT REFERENCES custom_field_images(id);

CREATE INDEX idx_product_cfv_value_image_id
    ON product_custom_field_values(value_image_id)
    WHERE value_image_id IS NOT NULL;

ALTER TABLE variant_custom_field_values
    ADD COLUMN value_image_id TEXT REFERENCES custom_field_images(id);

CREATE INDEX idx_variant_cfv_value_image_id
    ON variant_custom_field_values(value_image_id)
    WHERE value_image_id IS NOT NULL;

ALTER TABLE item_custom_field_values
    ADD COLUMN value_image_id TEXT REFERENCES custom_field_images(id);

CREATE INDEX idx_item_cfv_value_image_id
    ON item_custom_field_values(value_image_id)
    WHERE value_image_id IS NOT NULL;
