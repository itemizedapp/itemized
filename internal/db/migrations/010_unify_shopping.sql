CREATE TABLE shopping_cart_items_v2 (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    variant_id INTEGER REFERENCES variants(id) ON DELETE SET NULL,
    quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
    purchased_on_date TEXT,
    due_on_date TEXT,
    going_to_freezer INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    label_print_mode TEXT NOT NULL DEFAULT 'per_item' CHECK (label_print_mode IN ('none', 'single', 'per_item')),
    details_confirmed INTEGER NOT NULL DEFAULT 0,
    added_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE shopping_dismissals (
    product_id INTEGER PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
    dismissed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE shopping_put_away_items (
    item_id INTEGER PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
    going_to_freezer INTEGER NOT NULL DEFAULT 0,
    non_freezer_due_on_date TEXT,
    created_at TEXT NOT NULL
);

INSERT INTO shopping_cart_items_v2 (
    product_id,
    variant_id,
    quantity,
    purchased_on_date,
    due_on_date,
    going_to_freezer,
    notes,
    label_print_mode,
    details_confirmed,
    added_by_user_id,
    created_at,
    updated_at
)
SELECT
    c.product_id,
    c.variant_id,
    c.quantity,
    c.purchased_on_date,
    c.due_on_date,
    c.going_to_freezer,
    c.notes,
    c.label_print_mode,
    1,
    c.added_by_user_id,
    c.created_at,
    c.updated_at
FROM shopping_cart_items c
JOIN shopping_sessions ss ON ss.id = c.session_id
WHERE ss.phase = 'shopping';

INSERT INTO shopping_cart_items_v2 (
    product_id,
    variant_id,
    quantity,
    purchased_on_date,
    due_on_date,
    going_to_freezer,
    notes,
    label_print_mode,
    details_confirmed,
    added_by_user_id,
    created_at,
    updated_at
)
SELECT
    p.product_id,
    NULL,
    p.quantity,
    p.purchased_on_date,
    NULL,
    COALESCE((SELECT l.is_freezer FROM locations l WHERE l.id = pr.default_location_id), 0),
    NULL,
    COALESCE(NULLIF(pr.label_print_mode, ''), 'per_item'),
    0,
    p.created_by_user_id,
    p.created_at,
    p.updated_at
FROM shopping_list_pending p
JOIN products pr ON pr.id = p.product_id;

INSERT OR IGNORE INTO shopping_dismissals (product_id, dismissed_by_user_id, created_at)
SELECT d.product_id, d.dismissed_by_user_id, d.created_at
FROM shopping_session_dismissals d
JOIN shopping_sessions ss ON ss.id = d.session_id
WHERE ss.phase = 'shopping';

INSERT OR IGNORE INTO shopping_put_away_items (item_id, going_to_freezer, non_freezer_due_on_date, created_at)
SELECT
    ci.item_id,
    ci.going_to_freezer,
    ci.non_freezer_due_on_date,
    COALESCE(NULLIF(ss.committed_at, ''), ss.updated_at)
FROM shopping_session_committed_items ci
JOIN shopping_sessions ss ON ss.id = ci.session_id
WHERE ss.phase = 'transferring' AND ci.transferred_at IS NULL;

DROP TABLE shopping_session_committed_items;
DROP TABLE shopping_session_dismissals;
DROP TABLE shopping_cart_items;
DROP TABLE shopping_sessions;
DROP TABLE shopping_list_pending;

ALTER TABLE shopping_cart_items_v2 RENAME TO shopping_cart_items;

CREATE INDEX idx_shopping_cart_items_product
    ON shopping_cart_items (product_id, details_confirmed, id);
