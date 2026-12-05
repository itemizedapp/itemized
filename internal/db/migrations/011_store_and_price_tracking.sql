ALTER TABLE shopping_cart_items ADD COLUMN store_id INTEGER REFERENCES store_layouts(id) ON DELETE SET NULL;
ALTER TABLE shopping_cart_items ADD COLUMN unit_price_cents INTEGER CHECK (unit_price_cents IS NULL OR unit_price_cents >= 0);

ALTER TABLE items ADD COLUMN store_id INTEGER REFERENCES store_layouts(id) ON DELETE SET NULL;
ALTER TABLE items ADD COLUMN price_cents INTEGER CHECK (price_cents IS NULL OR price_cents >= 0);

CREATE INDEX idx_items_store_id ON items (store_id);
CREATE INDEX idx_items_product_price_history
    ON items (product_id, purchased_on_date DESC, id DESC)
    WHERE price_cents IS NOT NULL OR store_id IS NOT NULL;
