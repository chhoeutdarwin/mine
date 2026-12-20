// reset-admin.js
// Put this file next to server.js (same folder as .env).
//
//   node reset-admin.js                      -> list all users (no passwords are shown, they are hashed)
//   node reset-admin.js <username> <password> -> set a new password for that user,
//                                                or create it as an admin if it does not exist
//
// Password must be 8-72 characters (same rule as server.js).
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), override: true });
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

(async () => {
  const [username, password] = process.argv.slice(2);

  const db = await mysql.createConnection({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });
  console.log('Connected to database:', process.env.DB_NAME);

  if (username) {
    if (!/^[A-Za-z0-9_.-]{3,30}$/.test(username)) throw new Error('Username: 3-30 characters (letters, numbers, . _ -)');
    if (!password || password.length < 8 || password.length > 72) throw new Error('Password must be 8-72 characters');

    const hash = await bcrypt.hash(password, 10);
    const [r] = await db.query('UPDATE users SET password_hash = ? WHERE username = ?', [hash, username]);
    if (r.affectedRows) {
      console.log(`Password updated for "${username}".`);
    } else {
      await db.query('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)', [username, hash, 'admin']);
      console.log(`Created new admin "${username}".`);
    }
  }

  const [rows] = await db.query('SELECT id, username, role, employee_id FROM users ORDER BY id');
  console.table(rows);
  await db.end();
})().catch(err => { console.error('Error:', err.message); process.exit(1); });