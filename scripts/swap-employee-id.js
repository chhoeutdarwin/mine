// ===== swap-employee-id.js: ប្តូរលេខ ID បុគ្គលិកពីរនាក់ឱ្យគ្នា (ឧ. 8 <-> 1 ដើម្បីឱ្យ Boss បាន ST-0001) =====
//   npm run swap-employee-id -- 8 1          => បង្ហាញផែនការតែប៉ុណ្ណោះ (មិនកែអ្វី)
//   npm run swap-employee-id -- 8 1 --yes    => ធ្វើការប្តូរពិតប្រាកដ
// ⚠ ត្រូវ backup database មុន! ស្គ្រីបកែគ្រប់តារាងដែលភ្ជាប់នឹង employees.id ក្នុង transaction តែមួយ
//   ហើយពិនិត្យថាគ្មានទិន្នន័យអាណាថ្លៃ (orphan) មុន commit បើមានបញ្ហា នឹង rollback ទាំងអស់។
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), override: true });
const mysql = require('mysql2/promise');

(async () => {
  const args = process.argv.slice(2);
  const yes = args.includes('--yes');
  const [a, b] = args.filter(x => !x.startsWith('--')).map(Number);
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < 1 || a === b) {
    console.log('Usage: node scripts/swap-employee-id.js <idA> <idB> [--yes]');
    process.exit(1);
  }
  const db = await mysql.createConnection({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME,
  });
  const [emps] = await db.query('SELECT id, name FROM employees WHERE id IN (?, ?)', [a, b]);
  if (emps.length !== 2) throw new Error(`Both employees must exist (found ${emps.map(e => e.id).join(', ') || 'none'})`);
  const [refs] = await db.query(
    `SELECT TABLE_NAME t, COLUMN_NAME c FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
     WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME = 'employees' AND REFERENCED_COLUMN_NAME = 'id'`);
  console.log(`Swap ST-${String(a).padStart(4, '0')} (${emps.find(e => e.id === a).name})  <->  ST-${String(b).padStart(4, '0')} (${emps.find(e => e.id === b).name})`);
  for (const { t, c } of refs) {
    const [[n]] = await db.query(`SELECT SUM(${c} = ?) a, SUM(${c} = ?) b FROM \`${t}\``, [a, b]);
    console.log(`  ${t}.${c}: ${n.a || 0} rows for ${a}, ${n.b || 0} rows for ${b}`);
  }
  if (!yes) { console.log('\nPlan only. Back up the database, stop the server, then add --yes to apply.'); await db.end(); return; }

  const [[{ m }]] = await db.query('SELECT MAX(id) + 1 AS m FROM employees');
  const tmp = m + 1000000; // លេខបណ្តោះអាសន្នដែលមិនទាន់មាន
  await db.query('SET FOREIGN_KEY_CHECKS = 0');
  await db.beginTransaction();
  try {
    // ៣ ជំហាន (a -> tmp, b -> a, tmp -> b) ដើម្បីកុំឱ្យប៉ះទង្គិច UNIQUE (ឧ. attendance employee_id + work_date)
    for (const [from, to] of [[a, tmp], [b, a], [tmp, b]]) {
      for (const { t, c } of refs) await db.query(`UPDATE \`${t}\` SET ${c} = ? WHERE ${c} = ?`, [to, from]);
      await db.query('UPDATE employees SET id = ? WHERE id = ?', [to, from]);
    }
    for (const { t, c } of refs) { // ពិនិត្យ orphan
      const [[o]] = await db.query(`SELECT COUNT(*) n FROM \`${t}\` x WHERE x.${c} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM employees e WHERE e.id = x.${c})`);
      if (o.n) throw new Error(`Orphan rows found in ${t}.${c}: rolled back`);
    }
    await db.commit();
    console.log('\nDone. IDs swapped.');
  } catch (e) { await db.rollback(); throw e; }
  finally { await db.query('SET FOREIGN_KEY_CHECKS = 1'); await db.end(); }
})().catch(e => { console.error('Failed:', e.message); process.exit(1); });
