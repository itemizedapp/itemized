ALTER TABLE products
    ADD COLUMN track_partial_stock INTEGER NOT NULL DEFAULT 0;
ALTER TABLE products
    ADD COLUMN replenish_lead_days INTEGER CHECK (replenish_lead_days IS NULL OR replenish_lead_days > 0);

ALTER TABLE items
    ADD COLUMN remaining_percent INTEGER CHECK (remaining_percent IS NULL OR (remaining_percent >= 1 AND remaining_percent <= 100));
ALTER TABLE items
    ADD COLUMN remaining_updated_at TEXT;
