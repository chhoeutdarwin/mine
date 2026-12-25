// ===== create-admin.js: បង្កើត Admin ដំបូង (ដំណើរការម្តងតែប៉ុណ្ណោះ) =====
// របៀបប្រើ (PowerShell ប្រើ ' ' ព័ទ្ធ Password):
//   npm run create-admin -- boss 'MyStrongPass123'
// ស្គ្រីបនេះបង្កើតកំណត់ត្រាបុគ្គលិកភ្ជាប់ឲ្យដែរ (admin ដំបូងបានលេខ ST-0001 បើតារាងបុគ្គលិកទទេ)
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), override: true });
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

(async () => {
  const [, , username, password] = process.argv;
  if (!username || !password || password.length < 10 || password.length > 72 || !/^[A-Za-z0-9_.-]{3,30}$/.test(username)) {
    console.log("Usage: node create-admin.js <username 3-30 chars> '<password, 10-72 characters>'");
    process.exit(1);
  }
  const w = require('../src/passwords').weakness(password, username);
  if (w) { console.log('Weak password: ' + w); process.exit(1); }
  const db = await mysql.createConnection({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME,
  });
  const hash = await bcrypt.hash(password, 12);
  await db.beginTransaction();
  try {
    const [e] = await db.query('INSERT INTO employees (name) VALUES (?)', [username]);
    await db.query("INSERT INTO users (username, password_hash, role, employee_id) VALUES (?, ?, 'admin', ?)", [username, hash, e.insertId]);
    await db.commit();
    console.log(`Admin created: ${username} (employee ST-${String(e.insertId).padStart(4, '0')})`);
  } catch (err) { await db.rollback(); throw err; }
  await db.end();
})().catch(e => { console.error('Failed:', e.message); process.exit(1); });
