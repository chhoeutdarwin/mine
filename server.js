// ===== server.js (កំណែមាន Login/Logout + Role: admin / employee) =====
// (1) ភ្ជាប់ MySQL (2) Login ដោយ Session Cookie (3) API ត្រូវពិនិត្យសិទ្ធិរាល់ពេល
require('dotenv').config({ override: true });
const express = require('express');
const mysql = require('mysql2/promise');
const path = require('path');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const crypto = require('crypto');
const MySQLStore = require('express-mysql-session')(session);
const QRCode = require('qrcode');

// SESSION_SECRET = ពាក្យសម្ងាត់សម្រាប់ចុះហត្ថលេខា Cookie (ដាក់ក្នុង .env)
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 16) {
  console.error('Missing SESSION_SECRET in .env (at least 16 characters)');
  process.exit(1);
}

const app = express();
if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1); // ពេលនៅពីក្រោយ Railway/Render
app.use(express.json());

const TZ = process.env.TZ_OFFSET || '+07:00'; // ម៉ោងកម្ពុជា ដើម្បីឲ្យ CURDATE()/CURTIME() ត្រូវ
const db = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  dateStrings: true,
});
db.pool.on('connection', c => c.query(`SET time_zone = '${TZ}'`));
// Session: ចាំថាអ្នកណា Login. Cookie ជា httpOnly (JavaScript អានមិនបាន) ហើយផុតកំណត់ក្រោយ ៨ ម៉ោង
app.use(session({
  store: new MySQLStore({ createDatabaseTable: true }, db), // Session រក្សាក្នុង MySQL មិនបាត់ពេល restart
  name: 'sid',
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production', // HTTPS តែពេល Deploy
    maxAge: 8 * 60 * 60 * 1000,
  },
}));

require('./src/security')(app, db);

const wrap = fn => (req, res) =>
  fn(req, res).catch(err => {
    if (err.code === 'ER_NO_REFERENCED_ROW_2') return res.status(400).json({ error: 'Employee not found' });
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Already exists (username or employee already has an account)' });
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  });

// ===== Frontend =====
// "/" ត្រូវ Login សិន បើមិនទាន់ក៏ទៅទំព័រ Login
app.get('/', wrap(async (req, res) => {
  if (!req.session.userId) return res.redirect('/login.html');
  const [[u]] = await db.query('SELECT role FROM users WHERE id = ?', [req.session.userId]);
  res.sendFile(path.join(__dirname, 'public', u && u.role === 'admin' ? 'index.html' : 'me.html'));
}));
app.get('/index.html', (req, res) => res.redirect('/'));
app.get('/me.html', (req, res) => res.redirect('/'));
app.use(express.static(path.join(__dirname, 'public'), { index: false, dotfiles: 'deny' }));

// ===== Helpers សិទ្ធិ =====
const isAdmin = req => req.user.role === 'admin';
const canAct = (req, id) => isAdmin(req) || Number(id) === req.user.employeeId; // Admin ឬខ្លួនឯង
const adminOnly = (req, res, next) =>
  isAdmin(req) ? next() : res.status(403).json({ error: 'Admins only' });

const LEAVE_TYPES = ['Annual', 'Sick', 'Unpaid', 'Other'];
// LATE_AFTER ក្នុង .env (ឧ. 08:15 ឬ 08:15:00). Late = Check-in "ក្រោយ" ម៉ោងនេះ (ប្រៀបធៀបដល់វិនាទី)។
//   08:15:00 => ទាន់ពេល, 08:15:01 => យឺត. បើអត់ដាក់ ឬខុសទម្រង់ ប្រើ 08:15:00
const _la = String(process.env.LATE_AFTER || '08:15').trim();
const LATE_AFTER = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(_la) ? (_la.length === 5 ? _la + ':00' : _la) : '08:15:00';
console.log('Late after ' + LATE_AFTER);
const USERNAME_RE = /^[A-Za-z0-9_.-]{3,30}$/;
const goodPassword = p => typeof p === 'string' && p.length >= 8 && p.length <= 72;
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12); // ឱ្យពេល Login ខុសមានល្បឿនដូចគ្នា

// ===== Login (កំណត់ ១០ ដងក្នុង ១៥ នាទី ក្នុងមួយ IP ការពារការទាយ Password) =====
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Try again in 15 minutes.' },
});

app.post('/api/login', loginLimiter, wrap(async (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  const [rows] = await db.query('SELECT id, password_hash FROM users WHERE username = ?', [username]);
  const u = rows[0];
  const ok = await bcrypt.compare(password, u ? u.password_hash : DUMMY_HASH);
  if (!u || !ok) return res.status(401).json({ error: 'Wrong username or password' });
  // regenerate = ID Session ថ្មី (ការពារ Session Fixation)
  req.session.regenerate(err => {
    if (err) { console.error(err); return res.status(500).json({ error: 'Server error' }); }
    req.session.userId = u.id;
    res.json({ ok: true });
  });
}));

// ===== ទ្វារត្រួតពិនិត្យ: គ្រប់ /api ក្រៅពី /login ត្រូវ Login ហើយ =====
// ពិនិត្យ DB រាល់ពេល ដូច្នេះបើ Admin លុបគណនី អ្នកនោះត្រូវចេញភ្លាម
app.use('/api', async (req, res, next) => {
  try {
    if (req.path === '/login') return next();
    const uid = req.session.userId;
    if (!uid) return res.status(401).json({ error: 'Please log in' });
    const [rows] = await db.query('SELECT id, username, role, employee_id FROM users WHERE id = ?', [uid]);
    if (!rows.length) return req.session.destroy(() => res.status(401).json({ error: 'Please log in' }));
    const u = rows[0];
    req.user = { id: u.id, username: u.username, role: u.role, employeeId: u.employee_id, lateAfter: LATE_AFTER };
    next();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => { res.clearCookie('sid'); res.json({ ok: true }); });
});

app.get('/api/me', (req, res) => res.json(req.user));

// ប្តូរ Password ខ្លួនឯង
app.post('/api/me/password', wrap(async (req, res) => {
  const { current, password } = req.body;
  if (!goodPassword(password)) return res.status(400).json({ error: 'New password must be 8-72 characters' });
  const [rows] = await db.query('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
  if (!(await bcrypt.compare(String(current || ''), rows[0].password_hash)))
    return res.status(400).json({ error: 'Current password is wrong' });
  await db.query('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(password, 12), req.user.id]);
  res.json({ ok: true });
}));

// ===== គ្រប់គ្រងគណនី (Admin ប៉ុណ្ណោះ) =====
app.get('/api/users', adminOnly, wrap(async (req, res) => {
  const [rows] = await db.query(
    `SELECT u.id, u.username, u.role, u.employee_id, e.name AS employee_name
     FROM users u LEFT JOIN employees e ON e.id = u.employee_id ORDER BY u.id`);
  res.json(rows);
}));

app.post('/api/users', adminOnly, wrap(async (req, res) => {
  const { username, password, role } = req.body;
  const empId = req.body.employee_id ? Number(req.body.employee_id) : null;
  if (!USERNAME_RE.test(username || '')) return res.status(400).json({ error: 'Username: 3-30 characters (letters, numbers, . _ -)' });
  if (!goodPassword(password)) return res.status(400).json({ error: 'Password must be 8-72 characters' });
  if (!['admin', 'employee'].includes(role)) return res.status(400).json({ error: 'Bad role' });
  if (role === 'employee' && !empId) return res.status(400).json({ error: 'Choose an employee for this account' });
  if (empId) {
    const [e] = await db.query('SELECT id FROM employees WHERE id = ?', [empId]);
    if (!e.length) return res.status(400).json({ error: 'Employee not found' });
  }
  await db.query('INSERT INTO users (username, password_hash, role, employee_id) VALUES (?,?,?,?)',
    [username, await bcrypt.hash(password, 12), role, empId]);
  res.status(201).json({ ok: true });
}));

app.post('/api/users/:id/reset-password', adminOnly, wrap(async (req, res) => {
  if (!goodPassword(req.body.password)) return res.status(400).json({ error: 'Password must be 8-72 characters' });
  await db.query('UPDATE users SET password_hash = ? WHERE id = ?',
    [await bcrypt.hash(req.body.password, 12), req.params.id]);
  res.json({ ok: true });
}));

app.delete('/api/users/:id', adminOnly, wrap(async (req, res) => {
  if (Number(req.params.id) === req.user.id) return res.status(400).json({ error: 'You cannot delete your own account' });
  const [[t]] = await db.query('SELECT role FROM users WHERE id = ?', [req.params.id]);
  const [[n]] = await db.query("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'");
  if (t && t.role === 'admin' && n.n <= 1) return res.status(400).json({ error: 'Keep at least one admin' });
  await db.query('DELETE FROM users WHERE id = ?', [req.params.id]);
  res.json({ ok: true });
}));

// ===== Attendance =====
// "state" is worked out from the real data, in this order:
//   check-in time -> On time (Present) or Late, then approved leave -> On Leave,
//   then marked by an admin -> Absent, otherwise -> Pending (not checked in yet)
const TODAY_SQL = `
  SELECT e.id, e.name, e.position, CURDATE() AS work_date, a.check_in, a.check_out,
         a.check_in_method, a.check_in_dist, a.check_out_method, a.check_out_dist,
         CASE
           WHEN a.check_in IS NOT NULL THEN IF(a.check_in > ?, 'Late', 'Present')
           WHEN EXISTS (SELECT 1 FROM leave_requests l WHERE l.employee_id = e.id AND l.status = 'Approved'
                        AND CURDATE() BETWEEN l.start_date AND l.end_date) THEN 'On Leave'
           WHEN a.status = 'Absent' THEN 'Absent'
           ELSE 'Pending'
         END AS state
  FROM employees e
  LEFT JOIN attendance a ON a.employee_id = e.id AND a.work_date = CURDATE()`;

// Admin sees everyone / Employee sees only themselves
app.get('/api/attendance', wrap(async (req, res) => {
  const admin = isAdmin(req);
  const [rows] = await db.query(`${TODAY_SQL} ${admin ? '' : 'WHERE e.id = ?'} ORDER BY e.name`,
    admin ? [LATE_AFTER] : [LATE_AFTER, req.user.employeeId]);
  res.json(rows);
}));

// The first check-in of the day stays. Checking in again after a check-out only clears the check-out.
async function recordCheckIn(empId, method, dist) {
  await db.query(
    `INSERT INTO attendance (employee_id, work_date, check_in, status, check_in_method, check_in_dist)
     VALUES (?, CURDATE(), CURTIME(), IF(CURTIME() > ?, 'Late', 'Present'), ?, ?)
     ON DUPLICATE KEY UPDATE
       check_in_method = IF(check_in IS NULL, VALUES(check_in_method), check_in_method),
       check_in_dist   = IF(check_in IS NULL, VALUES(check_in_dist), check_in_dist),
       check_in        = COALESCE(check_in, VALUES(check_in)),
       status          = IF(check_in > ?, 'Late', 'Present'),
       check_out = NULL, check_out_method = NULL, check_out_dist = NULL`,
    [empId, LATE_AFTER, method, dist, LATE_AFTER]);
}
async function recordCheckOut(empId, method, dist) {
  const [r] = await db.query(
    `UPDATE attendance SET check_out = CURTIME(), status = 'Checked-Out', check_out_method = ?, check_out_dist = ?
     WHERE employee_id = ? AND work_date = CURDATE() AND check_in IS NOT NULL`,
    [method, dist, empId]);
  return r.affectedRows > 0;
}

// ----- Distance + QR helpers -----
const MAX_GPS_ACCURACY_M = Number(process.env.MAX_GPS_ACCURACY_M) || 100;
const toRad = d => (d * Math.PI) / 180;
function distanceM(lat1, lng1, lat2, lng2) { // Haversine formula, result in meters
  const R = 6371000, dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const numOrNaN = v => (v === null || v === undefined || v === '' ? NaN : Number(v));
async function getSettings() {
  const [rows] = await db.query('SELECT k, v FROM settings');
  return Object.fromEntries(rows.map(r => [r.k, r.v]));
}

// ===== QR check-in: the ONLY way for employees to check in / out =====
// Needs: (1) the current office QR token, (2) a GPS position inside the office radius.
// Admins can still record attendance by hand (stored as "manual") for staff without a phone.
app.post('/api/attendance/scan', wrap(async (req, res) => {
  if (!req.user.employeeId) return res.status(400).json({ error: 'This account is not linked to an employee.' });
  const { token, action } = req.body;
  if (!['in', 'out'].includes(action)) return res.status(400).json({ error: 'Bad action' });

  const s = await getSettings();
  if (!safeEqual(token, s.qr_secret))
    return res.status(403).json({ error: 'This QR code is not valid. Scan the current QR code at the office.' });
  if (!s.office_lat || !s.office_lng)
    return res.status(409).json({ error: 'The office location is not set yet. Ask an admin to set it.' });

  const lat = numOrNaN(req.body.lat), lng = numOrNaN(req.body.lng), acc = numOrNaN(req.body.accuracy);
  if (!(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180) || !(acc >= 0))
    return res.status(400).json({ error: 'Your location is required. Allow location access and try again.' });
  if (acc > MAX_GPS_ACCURACY_M)
    return res.status(400).json({ error: `GPS signal is too weak (about ${Math.round(acc)} m). Move near a window or outside and try again.` });

  const dist = Math.round(distanceM(lat, lng, Number(s.office_lat), Number(s.office_lng)));
  const radius = Number(s.radius_m) || 50;
  if (dist > radius)
    return res.status(403).json({ error: `You are about ${dist} m from the office. You must be within ${radius} m.`, distance: dist });

  if (action === 'in') {
    await recordCheckIn(req.user.employeeId, 'qr', dist);
  } else if (!(await recordCheckOut(req.user.employeeId, 'qr', dist))) {
    return res.status(400).json({ error: 'Check in first' });
  }
  res.json({ ok: true, action, distance: dist });
}));

// Plain check-in / check-out buttons: Admin only (manual record). Employees must scan the QR.
const manualOnly = (req, res, next) =>
  isAdmin(req) ? next() : res.status(403).json({ error: 'Check in and out by scanning the office QR code.' });

app.post('/api/attendance/:id/check-in', manualOnly, wrap(async (req, res) => {
  await recordCheckIn(req.params.id, 'manual', null);
  res.json({ ok: true });
}));

app.post('/api/attendance/:id/check-out', manualOnly, wrap(async (req, res) => {
  if (!(await recordCheckOut(req.params.id, 'manual', null))) return res.status(400).json({ error: 'Check in first' });
  res.json({ ok: true });
}));

// កំណត់ Absent: Admin ប៉ុណ្ណោះ
app.post('/api/attendance/:id/absent', adminOnly, wrap(async (req, res) => {
  await db.query(
    `INSERT INTO attendance (employee_id, work_date, status) VALUES (?, CURDATE(), 'Absent')
     ON DUPLICATE KEY UPDATE check_in = NULL, check_out = NULL, status = 'Absent',
       check_in_method = NULL, check_in_dist = NULL, check_out_method = NULL, check_out_dist = NULL`,
    [req.params.id]);
  res.json({ ok: true });
}));

// ===== Office location + QR code (Admin ប៉ុណ្ណោះ) =====
const baseUrl = req => (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');

app.get('/api/office', adminOnly, wrap(async (req, res) => {
  const s = await getSettings();
  const url = `${baseUrl(req)}/checkin.html?t=${encodeURIComponent(s.qr_secret)}`;
  const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
  let warn = '';
  if (/^https?:\/\/(localhost|127\.0\.0\.1)/.test(url)) warn = 'This link only works on this computer. Set PUBLIC_URL in .env to the address staff open on their phones.';
  else if (url.startsWith('http://')) warn = 'Phones only share their location on HTTPS pages. Use an https:// address or check-in will fail.';
  res.json({
    configured: !!(s.office_lat && s.office_lng),
    lat: s.office_lat ? Number(s.office_lat) : null,
    lng: s.office_lng ? Number(s.office_lng) : null,
    radius: Number(s.radius_m) || 50,
    url, svg, warn,
  });
}));

app.put('/api/office', adminOnly, wrap(async (req, res) => {
  const lat = numOrNaN(req.body.lat), lng = numOrNaN(req.body.lng), radius = numOrNaN(req.body.radius);
  if (!(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) return res.status(400).json({ error: 'Enter a valid latitude and longitude' });
  if (!(radius >= 10 && radius <= 1000)) return res.status(400).json({ error: 'Radius must be between 10 and 1000 meters' });
  await db.query('INSERT INTO settings (k, v) VALUES ? ON DUPLICATE KEY UPDATE v = VALUES(v)',
    [[['office_lat', String(lat)], ['office_lng', String(lng)], ['radius_m', String(Math.round(radius))]]]);
  res.json({ ok: true });
}));

// New QR token: every printed QR code with the old token stops working
app.post('/api/office/qr/regenerate', adminOnly, wrap(async (req, res) => {
  await db.query("UPDATE settings SET v = ? WHERE k = 'qr_secret'", [crypto.randomBytes(24).toString('base64url')]);
  res.json({ ok: true });
}));

// ===== Employees =====
app.get('/api/employees', wrap(async (req, res) => {
  const admin = isAdmin(req);
  const [rows] = await db.query(
    `SELECT id, name, position, email FROM employees ${admin ? '' : 'WHERE id = ?'} ORDER BY id`,
    admin ? [] : [req.user.employeeId]);
  res.json(rows);
}));

app.post('/api/employees', adminOnly, wrap(async (req, res) => {
  const name = (req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Name required' });
  const [r] = await db.query('INSERT INTO employees (name, position, email) VALUES (?,?,?)',
    [name, req.body.position || null, req.body.email || null]);
  res.status(201).json({ id: r.insertId, name });
}));

app.delete('/api/employees/:id', adminOnly, wrap(async (req, res) => {
  if (Number(req.params.id) === req.user.employeeId)
    return res.status(400).json({ error: 'You cannot delete your own employee record' });
  await db.query('DELETE FROM users WHERE employee_id = ?', [req.params.id]); // លុបគណនីរបស់គេដែរ
  await db.query('DELETE FROM employees WHERE id = ?', [req.params.id]);
  res.json({ ok: true });
}));

// Admin កែបានទាំងអស់ / Employee កែបានតែ Name និង Email របស់ខ្លួន (មិនអាចកែ Position)
app.put('/api/employees/:id', wrap(async (req, res) => {
  if (!canAct(req, req.params.id)) return res.status(403).json({ error: 'Not allowed' });
  const name = (req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Name required' });
  if (isAdmin(req)) {
    await db.query('UPDATE employees SET name=?, position=?, email=? WHERE id=?',
      [name, req.body.position || null, req.body.email || null, req.params.id]);
  } else {
    await db.query('UPDATE employees SET name=?, email=? WHERE id=?',
      [name, req.body.email || null, req.params.id]);
  }
  res.json({ ok: true });
}));

// ===== Dashboard (Admin ប៉ុណ្ណោះ) =====
app.get('/api/dashboard', adminOnly, wrap(async (req, res) => {
  const [rows] = await db.query(`${TODAY_SQL} ORDER BY e.name`, [LATE_AFTER]);
  const [[p]] = await db.query("SELECT COUNT(*) AS n FROM leave_requests WHERE status='Pending'");
  const counts = { Present: 0, Late: 0, 'On Leave': 0, Pending: 0, Absent: 0 };
  let checkedOut = 0;
  for (const r of rows) { counts[r.state]++; if (r.check_out) checkedOut++; }
  res.json({ total: rows.length, counts, checkedOut, pendingLeaves: p.n, lateAfter: LATE_AFTER, rows });
}));

// ===== Leaves =====
app.get('/api/leaves', wrap(async (req, res) => {
  const admin = isAdmin(req);
  const [rows] = await db.query(
    `SELECT l.id, l.employee_id, e.name, l.leave_type, l.start_date, l.end_date, l.reason, l.status
     FROM leave_requests l JOIN employees e ON e.id=l.employee_id
     ${admin ? '' : 'WHERE l.employee_id = ?'} ORDER BY l.id DESC`,
    admin ? [] : [req.user.employeeId]);
  res.json(rows);
}));

// Employee សុំបានតែសម្រាប់ខ្លួនឯង (មិនអើពើ employee_id ដែលផ្ញើមក)
app.post('/api/leaves', wrap(async (req, res) => {
  const b = req.body;
  const empId = isAdmin(req) ? Number(b.employee_id) : req.user.employeeId;
  if (!empId || !b.start_date || !b.end_date) return res.status(400).json({ error: 'Fill all fields' });
  if (b.end_date < b.start_date) return res.status(400).json({ error: 'End date is before start date' });
  if (b.leave_type && !LEAVE_TYPES.includes(b.leave_type)) return res.status(400).json({ error: 'Bad leave type' });
  const [clash] = await db.query(
    "SELECT 1 FROM leave_requests WHERE employee_id = ? AND status <> 'Rejected' AND start_date <= ? AND end_date >= ? LIMIT 1",
    [empId, b.end_date, b.start_date]);
  if (clash.length) return res.status(409).json({ error: 'These dates overlap another leave request' });
  await db.query(
    'INSERT INTO leave_requests (employee_id, leave_type, start_date, end_date, reason) VALUES (?,?,?,?,?)',
    [empId, b.leave_type || 'Annual', b.start_date, b.end_date, b.reason || null]);
  res.status(201).json({ ok: true });
}));

// Approve / Reject: Admin ប៉ុណ្ណោះ
app.post('/api/leaves/:id/:action', adminOnly, wrap(async (req, res) => {
  const st = { approve: 'Approved', reject: 'Rejected' }[req.params.action];
  if (!st) return res.status(400).json({ error: 'Bad action' });
  const [r] = await db.query("UPDATE leave_requests SET status=? WHERE id=? AND status='Pending'", [st, req.params.id]);
  if (!r.affectedRows) return res.status(409).json({ error: 'This request was already decided' });
  res.json({ ok: true });
}));

// ===== Database upgrade (runs on every start, safe to repeat) =====
// Adds the settings table, the new attendance columns and a random QR token if they are missing.
async function migrate() {
  await db.query(`CREATE TABLE IF NOT EXISTS settings (k VARCHAR(40) PRIMARY KEY, v VARCHAR(255) NOT NULL)`);
  const [cols] = await db.query(
    `SELECT COLUMN_NAME AS name FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'attendance'`);
  const have = new Set(cols.map(c => c.name));
  const want = {
    check_in_method: 'VARCHAR(10) NULL', check_in_dist: 'SMALLINT NULL',
    check_out_method: 'VARCHAR(10) NULL', check_out_dist: 'SMALLINT NULL',
  };
  for (const [name, def] of Object.entries(want))
    if (!have.has(name)) await db.query(`ALTER TABLE attendance ADD COLUMN ${name} ${def}`);
  await db.query("INSERT IGNORE INTO settings (k, v) VALUES ('radius_m', '50')");
  await db.query("INSERT IGNORE INTO settings (k, v) VALUES ('qr_secret', ?)", [crypto.randomBytes(24).toString('base64url')]);
}
require('./src/employees')(app, db, { wrap, adminOnly });
require('./src/photo')(app, db, { wrap, adminOnly });
const port = process.env.PORT || 3000;
migrate()
  .then(() => app.listen(port, () => console.log(`Running at http://localhost:${port}`)))
  .catch(err => { console.error('Database setup failed:', err.message); process.exit(1); });