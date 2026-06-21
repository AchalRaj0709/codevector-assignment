const app = require('./app');
const db = require('./db');
const assert = require('assert');
const test = require('node:test');

test('Keyset pagination consistency under concurrent writes', async () => {
  const server = app.listen(0);
  const base = `http://localhost:${server.address().port}`;

  try {
    await db.query('TRUNCATE TABLE products RESTART IDENTITY CASCADE');

    const now = Date.now();
    await db.query(
      `INSERT INTO products (name, category, price, created_at) VALUES
       ('Product A', 'Test', 10, $1),
       ('Product B', 'Test', 20, $2),
       ('Product C', 'Test', 30, $3),
       ('Product D', 'Test', 40, $4),
       ('Product E', 'Test', 50, $5)`,
      [now - 10000, now - 20000, now - 30000, now - 40000, now - 50000].map(t => new Date(t))
    );

    // Page 1
    const data1 = await fetch(`${base}/products?limit=2`).then(r => r.json());
    assert.deepStrictEqual(data1.products.map(p => p.name), ['Product A', 'Product B']);
    assert.ok(data1.has_more);
    assert.ok(data1.next_cursor);

    // Concurrent insert — newer than all existing products
    await db.query(`INSERT INTO products (name, category, price, created_at) VALUES ('Product F', 'Test', 60, $1)`, [new Date()]);

    // Page 2 — must not include Product F or repeat Product B
    const data2 = await fetch(`${base}/products?limit=2&cursor=${data1.next_cursor}`).then(r => r.json());
    assert.deepStrictEqual(data2.products.map(p => p.name), ['Product C', 'Product D']);
    assert.ok(data2.has_more);

    // Page 3
    const data3 = await fetch(`${base}/products?limit=2&cursor=${data2.next_cursor}`).then(r => r.json());
    assert.deepStrictEqual(data3.products.map(p => p.name), ['Product E']);
    assert.strictEqual(data3.has_more, false);
  } finally {
    server.close();
    await db.pool.end();
  }
});
