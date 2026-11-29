CREATE TABLE store_layouts (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE store_layout_categories (
    store_layout_id INTEGER NOT NULL REFERENCES store_layouts(id) ON DELETE CASCADE,
    category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    excluded INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (store_layout_id, category_id)
);

CREATE INDEX idx_store_layout_categories_layout
    ON store_layout_categories (store_layout_id, sort_order);

CREATE TABLE shopping_sessions (
    id INTEGER PRIMARY KEY,
    store_layout_id INTEGER NOT NULL REFERENCES store_layouts(id) ON DELETE CASCADE,
    phase TEXT NOT NULL DEFAULT 'shopping' CHECK (phase IN ('shopping', 'transferring', 'completed', 'cancelled')),
    started_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    committed_at TEXT,
    completed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX idx_shopping_sessions_active_layout
    ON shopping_sessions (store_layout_id)
    WHERE phase IN ('shopping', 'transferring');

CREATE INDEX idx_shopping_sessions_phase
    ON shopping_sessions (phase);

CREATE TABLE shopping_session_dismissals (
    session_id INTEGER NOT NULL REFERENCES shopping_sessions(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    dismissed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (session_id, product_id)
);

CREATE TABLE shopping_cart_items (
    id INTEGER PRIMARY KEY,
    session_id INTEGER NOT NULL REFERENCES shopping_sessions(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    variant_id INTEGER REFERENCES variants(id) ON DELETE SET NULL,
    quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
    purchased_on_date TEXT,
    due_on_date TEXT,
    going_to_freezer INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    label_print_mode TEXT NOT NULL DEFAULT 'per_item' CHECK (label_print_mode IN ('none', 'single', 'per_item')),
    added_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX idx_shopping_cart_items_session
    ON shopping_cart_items (session_id);

CREATE TABLE shopping_session_committed_items (
    session_id INTEGER NOT NULL REFERENCES shopping_sessions(id) ON DELETE CASCADE,
    item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    going_to_freezer INTEGER NOT NULL DEFAULT 0,
    non_freezer_due_on_date TEXT,
    transferred_at TEXT,
    PRIMARY KEY (session_id, item_id)
);

CREATE INDEX idx_shopping_session_committed_items_session
    ON shopping_session_committed_items (session_id, transferred_at);
