-- Optional disposition for why an item left stock.
-- NULL while in stock (and for legacy consumed rows, which map to 'used').
ALTER TABLE items
    ADD COLUMN consumed_reason TEXT CHECK (consumed_reason IS NULL OR consumed_reason IN ('used', 'spoiled', 'missing'));
