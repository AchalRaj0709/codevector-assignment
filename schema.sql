-- Drop table if exists for reproducibility
DROP TABLE IF EXISTS products CASCADE;

-- Create products table
CREATE TABLE products (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  category VARCHAR(100) NOT NULL,
  price NUMERIC(10, 2) NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- Index 1: Global Keyset Pagination
-- We sort descending (newest first) and use id DESC as a tiebreaker
CREATE INDEX idx_products_created_at_id ON products (created_at DESC, id DESC);

-- Index 2: Category Filter Keyset Pagination
-- When category is specified, we filter on category, then sort by created_at DESC, id DESC.
-- Having category as the leading column in the composite index allows PG to scan category
-- and sort in a single index operation.
CREATE INDEX idx_products_category_created_at_id ON products (category, created_at DESC, id DESC);
