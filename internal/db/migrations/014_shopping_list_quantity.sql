-- Optional target replenishment quantity for a product on the shopping list.
-- NULL preserves the existing derived needed_quantity behavior.
ALTER TABLE products
    ADD COLUMN shopping_list_quantity INTEGER CHECK (shopping_list_quantity IS NULL OR shopping_list_quantity >= 1);
