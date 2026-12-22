ALTER TABLE categories ADD COLUMN default_location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL;
CREATE INDEX idx_categories_default_location_id ON categories (default_location_id);
