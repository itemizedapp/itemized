-- Timestamp of the most recent completed Inventory Audit for a location.
-- NULL until the location has been audited at least once.
ALTER TABLE locations
    ADD COLUMN last_audited_at TEXT;
