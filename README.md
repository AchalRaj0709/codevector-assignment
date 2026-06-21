# Product Browsing Backend: Keyset Pagination Design

This repository implements a high-performance, consistent product browsing backend using **Node.js, Express, and PostgreSQL**. 

It is designed to serve a dataset of 200,000 products, sorted newest first, with optional category filtering and cursor-based pagination. It satisfies two hard constraints:
1. **Performance**: Pagination remains extremely fast even at deep pages (e.g. Page 5,000 load times match Page 1 load times).
2. **Consistency (Data Drift)**: Page listings remain accurate, with no skipped or duplicated items, even when concurrent insertions are occurring while the user is actively paginating.

---

## Technical Architecture & Design Decisions

### 1. The Limitation of `OFFSET` Pagination
In naive pagination, we use:
```sql
SELECT * FROM products ORDER BY created_at DESC LIMIT 20 OFFSET 100000;
```
This fails both of our core requirements:
- **Performance ($O(N)$)**: PostgreSQL cannot jump directly to row 100,000. It must scan through all 100,000 previous rows, read them, discard them, and only then return the next 20. As the offset size ($N$) increases, the response time degrades linearly.
- **Inconsistency (Data Drift)**: If a user is viewing Page 1 (items 1–20) and 5 new products are added, everything shifts down by 5. When the user requests Page 2 using `OFFSET 20`, they will see the items originally at ranks 16–20 repeated at the top of Page 2.

### 2. The Solution: Keyset (Cursor) Pagination
Instead of telling the database how many rows to skip, we query for rows that come after a specific point (the cursor). 
For sorted data (newest first), the ordering boundary is `(created_at, id)` where:
```sql
WHERE (created_at, id) < (cursor_created_at, cursor_id)
ORDER BY created_at DESC, id DESC
LIMIT 20;
```
- **Performance ($O(\log N)$)**: With a composite index, the database uses a B-Tree binary search to jump directly to the cursor boundary, reading only the next 20 items.
- **Consistency**: If a user is on Page 1, any concurrently inserted products get newer timestamps than the page 1 cursor. The cursor filter automatically excludes these new items, ensuring that the viewport remains perfectly stable.

#### Why a Tiebreaker Column (`id`) is Required
Timestamps (`created_at`) are not unique. High traffic or bulk seeds can result in multiple products sharing the exact same millisecond. If we filtered only by `created_at < cursor_created_at`, we would skip products that share the same timestamp as the cursor boundary.
Combining `(created_at, id)` creates a unique, deterministic keyset. PostgreSQL translates `(created_at, id) < (c_time, c_id)` to:
```sql
created_at < c_time OR (created_at = c_time AND id < c_id)
```

---

## Database Index Design
To make cursor pagination fast, we created two composite indexes:
1. `idx_products_created_at_id` on `(created_at DESC, id DESC)`: Used for global catalog browsing.
2. `idx_products_category_created_at_id` on `(category, created_at DESC, id DESC)`: Used when filtering by category. Having `category` as the prefix column allows PostgreSQL to narrow down the category and retrieve sorted pagination results in a single index scan.

---

## Performance Proof: `EXPLAIN ANALYZE` Benchmarks
Benchmarks were captured at a pagination depth equivalent to **100,000 rows (Page 5,000)**:

* **Naive OFFSET Query**:
  - **Execution Time**: `44.77 ms`
  - **Memory Buffers Hit**: `100,559 pages` (~800 MB scanned)
  - **Explanation**: The planner used an index scan but had to traverse and count 100,020 keys sequentially.
* **Keyset Query**:
  - **Execution Time**: `0.21 ms` (**213x faster**)
  - **Memory Buffers Hit**: `23 pages` (**4,372x less memory I/O**)
  - **Explanation**: The planner jumped directly to the cursor row using the B-Tree index, processing exactly 20 rows.

---

## Getting Started

### Prerequisites
- Node.js (v18+)
- PostgreSQL (v14+)

### 1. Environment Configuration
Create a `.env` file based on `.env.example`:
```env
DATABASE_URL=postgresql://postgres:root@localhost:5432/products_db
PORT=3000
```

### 2. Install Dependencies
```bash
npm install
```

### 3. Initialize Schema & Seed Data
This will drop existing tables, create the table and indexes, and bulk insert **200,000 products** in batches of 5,000.
```bash
# Apply schema
psql -d products_db -f schema.sql

# Seed 200,000 rows
node seed.js
```
*Note: The bulk seeding process completes in less than 10 seconds due to batched inserts and transaction atomicity.*

### 4. Run API Server
```bash
npm start
```

### 5. Run Consistency & Integration Tests
Runs the automated test verifying that concurrent writes do not cause skipped or duplicated products.
```bash
npm test
```

### 6. Access the Visual Dashboard
Once the server is running, open your web browser and visit:
👉 **[http://localhost:3000/](http://localhost:3000/)**

The dashboard allows you to:
* Browse products dynamically with a premium, responsive glassmorphic UI.
* Filter by product category and adjust query page limits.
* Monitor pagination parameters through the **Live Cursor Monitor** (which outputs the active Base64 token and decodes it in real-time to show the exact timestamp and tiebreaker ID boundary PostgreSQL uses).

---

## API Endpoints

### 1. Browse Products
* **Endpoint**: `GET /products`
* **Query Parameters**:
  - `limit` (optional): Default 20, max 100.
  - `category` (optional): Filter products by category.
  - `cursor` (optional): Opaque Base64 string containing `{ createdAt, id }`. Omitted for Page 1.
* **Response**:
  ```json
  {
    "products": [
      {
        "id": 199980,
        "name": "Nova Compact Backpack",
        "category": "Clothing",
        "price": "349.99",
        "created_at": "2026-06-21T18:00:00.000Z",
        "updated_at": "2026-06-21T18:00:00.000Z"
      }
    ],
    "has_more": true,
    "next_cursor": "eyJjcmVhdGVkQXQiOiIyMDI2LTA2LTIxVDE4OjAwOjAwLjAwMFoiLCJpZCI6MTk5OTgwfQ=="
  }
  ```

### 2. Get Categories
* **Endpoint**: `GET /categories`
* **Response**:
  ```json
  {
    "categories": [
      "Automotive",
      "Beauty",
      "Books",
      "Clothing",
      "Electronics",
      "Grocery & Gourmet Food",
      "Home & Kitchen",
      "Sports & Outdoors",
      "Tools & Home Improvement",
      "Toys & Games"
    ]
  }
  ```

---

## Future Improvements & Production Scale
If given more time, these enhancements would prepare the service for production:
1. **Caching**: Cache the distinct category list (`GET /categories`) using Redis to avoid hit-overhead on database reads, as categories change infrequently.
2. **Partial Indexing / Partitioning**: If the database grows to tens of millions of rows, we could partition the table by `category` or partition historically by date to keep index sizes smaller.
3. **Cursor Encryption**: Encrypt the cursor token instead of using simple Base64 to prevent clients from tampering with timestamps or scanning database ids.
4. **Connection Pool Tuning**: Fine-tune pool size based on container limits (e.g. Render Web Service vCPU memory metrics).

---

## Explaining Keyset Pagination to a Non-Technical Interviewer

> "Imagine you're reading a massive physical book with 200,000 pages. 
> 
> **OFFSET pagination** is like telling someone: *'Go back to page 1, count 100,000 pages one-by-one, throw them over your shoulder, and then read me the next 20 pages.'* Every time we want to read further, we have to start counting from page 1 again, which takes longer and longer. Furthermore, if someone inserts 5 new pages at the front of the book while you're counting, all page numbers shift. You end up reading the last 5 pages you just saw all over again.
> 
> **Keyset/Cursor pagination** is like saying: *'I just finished reading the product with ID 65619 created at 11:38 AM. Show me the next 20 products that are older than that.'* We bypass counting altogether, jumping straight to our bookmark. And because we only look at items older than our bookmark, any new pages inserted at the front of the book are completely ignored, giving us a smooth and consistent reading experience."
