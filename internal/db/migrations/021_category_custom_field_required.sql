ALTER TABLE category_custom_fields
    ADD COLUMN required INTEGER NOT NULL DEFAULT 0 CHECK (required IN (0, 1));
