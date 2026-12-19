CREATE TABLE category_custom_fields (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    name TEXT NOT NULL,
    scope TEXT NOT NULL CHECK (scope IN ('product', 'item')),
    field_type TEXT NOT NULL CHECK (field_type IN ('text', 'number', 'boolean')),
    sensitive INTEGER NOT NULL DEFAULT 0 CHECK (sensitive IN (0, 1)),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(category_id, key)
);

CREATE INDEX idx_category_custom_fields_category_order
    ON category_custom_fields(category_id, sort_order, id);

CREATE TABLE product_custom_field_values (
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    field_id INTEGER NOT NULL REFERENCES category_custom_fields(id) ON DELETE CASCADE,
    value_text TEXT,
    value_number REAL,
    value_bool INTEGER CHECK (value_bool IS NULL OR value_bool IN (0, 1)),
    updated_at TEXT NOT NULL,
    PRIMARY KEY (product_id, field_id)
);

CREATE INDEX idx_product_cfv_field_id
    ON product_custom_field_values(field_id);

CREATE TABLE variant_custom_field_values (
    variant_id INTEGER NOT NULL REFERENCES variants(id) ON DELETE CASCADE,
    field_id INTEGER NOT NULL REFERENCES category_custom_fields(id) ON DELETE CASCADE,
    value_text TEXT,
    value_number REAL,
    value_bool INTEGER CHECK (value_bool IS NULL OR value_bool IN (0, 1)),
    updated_at TEXT NOT NULL,
    PRIMARY KEY (variant_id, field_id)
);

CREATE INDEX idx_variant_cfv_field_id
    ON variant_custom_field_values(field_id);

CREATE TABLE item_custom_field_values (
    item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    field_id INTEGER NOT NULL REFERENCES category_custom_fields(id) ON DELETE CASCADE,
    value_text TEXT,
    value_number REAL,
    value_bool INTEGER CHECK (value_bool IS NULL OR value_bool IN (0, 1)),
    updated_at TEXT NOT NULL,
    PRIMARY KEY (item_id, field_id)
);

CREATE INDEX idx_item_cfv_field_id
    ON item_custom_field_values(field_id);
