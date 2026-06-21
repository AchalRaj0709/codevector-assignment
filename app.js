const express = require('express');
const path = require('path');
const db = require('./db');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function encodeCursor(createdAt, id) {
  const payload = {
    createdAt: createdAt instanceof Date ? createdAt.toISOString() : new Date(createdAt).toISOString(),
    id: Number(id),
  };
  return Buffer.from(JSON.stringify(payload)).toString('base64');
}

function decodeCursor(cursorStr) {
  try {
    const data = JSON.parse(Buffer.from(cursorStr, 'base64').toString('utf-8'));
    if (!data.createdAt || isNaN(Date.parse(data.createdAt)) || typeof data.id !== 'number') return null;
    return { createdAt: new Date(data.createdAt), id: data.id };
  } catch {
    return null;
  }
}

app.get('/products', async (req, res) => {
  try {
    let limit = parseInt(req.query.limit, 10);
    if (isNaN(limit) || limit <= 0) limit = 20;
    if (limit > 100) limit = 100;

    const category = req.query.category ? String(req.query.category).trim() : null;

    let cursor = null;
    if (req.query.cursor) {
      cursor = decodeCursor(req.query.cursor);
      if (!cursor) return res.status(400).json({ error: 'Invalid cursor.' });
    }

    let sql = 'SELECT id, name, category, price, created_at, updated_at FROM products';
    const params = [];
    const conditions = [];

    if (category) {
      params.push(category);
      conditions.push(`category = $${params.length}`);
    }

    if (cursor) {
      params.push(cursor.createdAt, cursor.id);
      conditions.push(`(created_at, id) < ($${params.length - 1}, $${params.length})`);
    }

    if (conditions.length) sql += ` WHERE ${conditions.join(' AND ')}`;
    sql += ' ORDER BY created_at DESC, id DESC';
    params.push(limit + 1);
    sql += ` LIMIT $${params.length}`;

    const { rows } = await db.query(sql, params);
    const hasMore = rows.length > limit;
    const products = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore ? encodeCursor(products.at(-1).created_at, products.at(-1).id) : null;

    res.json({ products, has_more: hasMore, next_cursor: nextCursor });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

app.get('/categories', async (req, res) => {
  try {
    const { rows } = await db.query('SELECT DISTINCT category FROM products ORDER BY category ASC');
    res.json({ categories: rows.map(r => r.category) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

module.exports = app;
