const db = require('./db');

const CATEGORIES = ['Electronics', 'Books', 'Clothing', 'Home & Kitchen', 'Beauty', 'Sports & Outdoors', 'Toys & Games', 'Automotive', 'Tools & Home Improvement', 'Grocery & Gourmet Food'];
const PREFIXES   = ['Pro', 'Ultra', 'Premium', 'Eco', 'Smart', 'Elite', 'Classic', 'Apex', 'Flex', 'Nova'];
const ADJECTIVES = ['Wireless', 'Ergonomic', 'Portable', 'Durable', 'Digital', 'Automatic', 'Compact', 'Waterproof', 'Heavy-Duty', 'Luxury'];
const NOUNS      = ['Headphones', 'Keyboard', 'Coffee Maker', 'Backpack', 'Water Bottle', 'Desk Lamp', 'Vacuum Cleaner', 'Fitness Tracker', 'Speaker', 'Toaster'];

const pick  = (arr) => arr[Math.floor(Math.random() * arr.length)];
const price = (min, max) => parseFloat((Math.random() * (max - min) + min).toFixed(2));
const pastDate = (days = 730) => new Date(Date.now() - Math.random() * days * 864e5);

function generateProduct() {
  return {
    name: `${pick(PREFIXES)} ${pick(ADJECTIVES)} ${pick(NOUNS)}`,
    category: pick(CATEGORIES),
    price: price(5, 1000),
    createdAt: pastDate(),
  };
}

async function seed() {
  const TOTAL = 200000;
  const BATCH = 5000;
  const client = await db.pool.connect();

  try {
    await client.query('BEGIN');
    await client.query('TRUNCATE TABLE products RESTART IDENTITY');

    for (let b = 0; b < TOTAL / BATCH; b++) {
      const placeholders = [];
      const values = [];

      for (let i = 0; i < BATCH; i++) {
        const p = generateProduct();
        const o = i * 4;
        placeholders.push(`($${o + 1}, $${o + 2}, $${o + 3}, $${o + 4})`);
        values.push(p.name, p.category, p.price, p.createdAt);
      }

      await client.query(
        `INSERT INTO products (name, category, price, created_at) VALUES ${placeholders.join(',')}`,
        values
      );
    }

    await client.query('COMMIT');
    console.log(`Seeded ${TOTAL} products.`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Seed failed:', err);
  } finally {
    client.release();
    await db.pool.end();
  }
}

seed();
