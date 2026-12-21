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
app.get('/favicon.ico', (req, res) => res.redirect(301, '/logo.svg')); // browser ស្នើ favicon.ico ដោយខ្លួនឯង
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
// ច្បាប់ម៉ោងយឺត (តាម work_schedule) និងថ្ងៃឈប់សម្រាក នៅក្នុង src/rules.js
const rules = require('./src/rules')(LATE_AFTER);
const { lateSql, offDaySql, isLateSql } = rules;
const USERNAME_RE = /^[A-Za-z0-9_.-]{3,30}$/;
const goodPassword = p => typeof p === 'string' && p.length >= 8 && p.length <= 72;
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10); // ឱ្យពេល Login ខុសមានល្បឿនដូចគ្នា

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
    res.set('Cache-Control', 'no-store'); // កុំឱ្យ browser/proxy ចាំទិន្នន័យ API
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
  await db.query('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(password, 10), req.user.id]);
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
    const [e] = await db.query('SELECT id FROM employees WHERE id = ? AND active = 1', [empId]);
    if (!e.length) return res.status(400).json({ error: 'Employee not found' });
  }
  await db.query('INSERT INTO users (username, password_hash, role, employee_id) VALUES (?,?,?,?)',
    [username, await bcrypt.hash(password, 10), role, empId]);
  res.status(201).json({ ok: true });
}));

app.post('/api/users/:id/reset-password', adminOnly, wrap(async (req, res) => {
  if (!goodPassword(req.body.password)) return res.status(400).json({ error: 'Password must be 8-72 characters' });
  await db.query('UPDATE users SET password_hash = ? WHERE id = ?',
    [await bcrypt.hash(req.body.password, 10), req.params.id]);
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
//   check-in time -> On time (Present) or Late (by the employee's own work_schedule),
//   then a day off (weekend / public holiday) -> Off, then approved leave -> On Leave,
//   then marked by an admin -> Absent, otherwise -> Pending (not checked in yet)
// Only active employees (active = 1) are listed.
const TODAY_SQL = `
  SELECT e.id, e.name, e.position, CURDATE() AS work_date, a.check_in, a.check_out,
         a.check_in_method, a.check_in_dist, a.check_out_method, a.check_out_dist,
         CASE
           WHEN a.check_in IS NOT NULL THEN IF(${isLateSql('a', 'e')}, 'Late', 'Present')
           WHEN ${offDaySql('CURDATE()')} THEN 'Off'
           WHEN EXISTS (SELECT 1 FROM leave_requests l WHERE l.employee_id = e.id AND l.status = 'Approved'
                        AND CURDATE() BETWEEN l.start_date AND l.end_date) THEN 'On Leave'
           WHEN a.status = 'Absent' THEN 'Absent'
           ELSE 'Pending'
         END AS state
  FROM employees e
  LEFT JOIN attendance a ON a.employee_id = e.id AND a.work_date = CURDATE()
  WHERE e.active = 1`;

// Today: is it a weekend or a public holiday? (used for the dashboard banner)
async function dayInfo() {
  const [[d]] = await db.query('SELECT CURDATE() AS today, DAYOFWEEK(CURDATE()) AS dow');
  const [h] = await db.query("SELECT title_en, title_kh FROM calendar_events WHERE event_date = CURDATE() AND type = 'holiday' LIMIT 1");
  const weekend = d.dow === 1 || d.dow === 7;
  return { today: d.today, weekend, holiday: h[0] || null, off: weekend || h.length > 0 };
}

// Admin sees everyone / Employee sees only themselves
app.get('/api/attendance', wrap(async (req, res) => {
  const admin = isAdmin(req);
  const [rows] = await db.query(`${TODAY_SQL} ${admin ? '' : 'AND e.id = ?'} ORDER BY e.name`,
    admin ? [] : [req.user.employeeId]);
  res.json(rows);
}));

// The first check-in of the day stays. Checking in again after a check-out only clears the check-out.
// Late = after the employee's own late time (see src/rules.js). On a day off nobody is "late".
async function recordCheckIn(empId, method, dist) {
  const lateFor = `(SELECT ${lateSql('x')} FROM employees x WHERE x.id = ?)`;
  const off = offDaySql('CURDATE()');
  await db.query(
    `INSERT INTO attendance (employee_id, work_date, check_in, status, check_in_method, check_in_dist)
     VALUES (?, CURDATE(), CURTIME(), IF(${off}, 'Present', IF(CURTIME() > ${lateFor}, 'Late', 'Present')), ?, ?)
     ON DUPLICATE KEY UPDATE
       check_in_method = IF(check_in IS NULL, VALUES(check_in_method), check_in_method),
       check_in_dist   = IF(check_in IS NULL, VALUES(check_in_dist), check_in_dist),
       check_in        = COALESCE(check_in, VALUES(check_in)),
       status          = IF(${off}, 'Present', IF(check_in > ${lateFor}, 'Late', 'Present')),
       check_out = NULL, check_out_method = NULL, check_out_dist = NULL`,
    [empId, empId, method, dist, empId]);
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

// Manual records only work for employees that are still on the list (active = 1)
const activeEmployee = wrap2(async (req, res, next) => {
  const [r] = await db.query('SELECT 1 FROM employees WHERE id = ? AND active = 1', [req.params.id]);
  if (!r.length) return res.status(404).json({ error: 'Employee not found' });
  next();
});
function wrap2(fn) { // like wrap, but for middleware (keeps the same error answers)
  return (req, res, next) => fn(req, res, next).catch(err => { console.error(err); res.status(500).json({ error: 'Server error' }); });
}

app.post('/api/attendance/:id/check-in', manualOnly, activeEmployee, wrap(async (req, res) => {
  await recordCheckIn(req.params.id, 'manual', null);
  res.json({ ok: true });
}));

app.post('/api/attendance/:id/check-out', manualOnly, activeEmployee, wrap(async (req, res) => {
  if (!(await recordCheckOut(req.params.id, 'manual', null))) return res.status(400).json({ error: 'Check in first' });
  res.json({ ok: true });
}));

// កំណត់ Absent: Admin ប៉ុណ្ណោះ
app.post('/api/attendance/:id/absent', adminOnly, activeEmployee, wrap(async (req, res) => {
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
    `SELECT id, name, position, email FROM employees WHERE active = 1 ${admin ? '' : 'AND id = ?'} ORDER BY id`,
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

// "Delete" = archive: the person disappears from every list and their login is removed,
// but their attendance and leave history are KEPT (reports still need them).
// To bring someone back:  UPDATE employees SET active = 1, left_date = NULL WHERE id = <id>;  then create an account again.
app.delete('/api/employees/:id', adminOnly, wrap(async (req, res) => {
  if (Number(req.params.id) === req.user.employeeId)
    return res.status(400).json({ error: 'You cannot delete your own employee record' });
  // (the person doing this is an admin and keeps their own account, so at least one admin always remains)
  await db.query('DELETE FROM users WHERE employee_id = ?', [req.params.id]); // លុបគណនីរបស់គេ
  const [r] = await db.query('UPDATE employees SET active = 0, left_date = CURDATE() WHERE id = ? AND active = 1', [req.params.id]);
  if (!r.affectedRows) return res.status(404).json({ error: 'Employee not found' });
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
  const [rows] = await db.query(`${TODAY_SQL} ORDER BY e.name`);
  const [[p]] = await db.query(
    "SELECT COUNT(*) AS n FROM leave_requests l JOIN employees e ON e.id = l.employee_id AND e.active = 1 WHERE l.status = 'Pending'");
  const counts = { Present: 0, Late: 0, 'On Leave': 0, Pending: 0, Absent: 0, Off: 0 };
  let checkedOut = 0;
  for (const r of rows) { counts[r.state]++; if (r.check_out) checkedOut++; }
  const day = await dayInfo();
  res.json({ total: rows.length, counts, checkedOut, pendingLeaves: p.n, lateAfter: LATE_AFTER, dayOff: day, rows });
}));

// ----- date helpers (work on 'YYYY-MM-DD' strings, no time zone surprises) -----
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const fmtYmd = d => d.toISOString().slice(0, 10);
const addDays = (d, n) => new Date(d.getTime() + n * 864e5);
const isRealYmd = s => YMD_RE.test(s) && fmtYmd(parseYmd(s)) === s;
const isWeekendDate = d => d.getUTCDay() === 0 || d.getUTCDay() === 6;

// Last 7 WORKING days (Mon-Fri, not a public holiday): how many were on time / late
app.get('/api/dashboard/history', adminOnly, wrap(async (req, res) => {
  const [[t]] = await db.query('SELECT CURDATE() AS today');
  const [hol] = await db.query(
    "SELECT event_date FROM calendar_events WHERE type = 'holiday' AND event_date BETWEEN CURDATE() - INTERVAL 45 DAY AND CURDATE()");
  const holidays = new Set(hol.map(h => h.event_date));
  const days = [];
  for (let d = parseYmd(t.today), i = 0; i < 45 && days.length < 7; i++, d = addDays(d, -1)) {
    if (!isWeekendDate(d) && !holidays.has(fmtYmd(d))) days.unshift(fmtYmd(d));
  }
  const [rows] = await db.query(
    `SELECT a.work_date, COUNT(*) AS came, SUM(CASE WHEN ${isLateSql('a', 'e')} THEN 1 ELSE 0 END) AS late
     FROM attendance a JOIN employees e ON e.id = a.employee_id
     WHERE a.check_in IS NOT NULL AND a.work_date BETWEEN ? AND ? GROUP BY a.work_date`,
    [days[0], days[days.length - 1]]);
  const byDate = new Map(rows.map(r => [r.work_date, r]));
  const [[c]] = await db.query('SELECT COUNT(*) AS n FROM employees WHERE active = 1');
  res.json({
    today: t.today, employees: c.n,
    days: days.map(date => {
      const r = byDate.get(date), late = r ? Number(r.late) : 0, came = r ? Number(r.came) : 0;
      return { date, ontime: came - late, late };
    }),
  });
}));

// ===== សប្តាហ៍នេះ: ច័ន្ទ → សៅរ៍ (ទិន្នន័យក្រាហ្វ Dashboard) =====
app.get('/api/dashboard/week', adminOnly, wrap(async (req, res) => {
  const [[t]] = await db.query('SELECT CURDATE() AS today');
  const mon = addDays(parseYmd(t.today), -((parseYmd(t.today).getUTCDay() + 6) % 7));
  const days = Array.from({ length: 6 }, (_, i) => fmtYmd(addDays(mon, i)));
  const [hol] = await db.query(
    "SELECT event_date FROM calendar_events WHERE type = 'holiday' AND event_date BETWEEN ? AND ?", [days[0], days[5]]);
  const holidays = new Set(hol.map(h => h.event_date));
  const [rows] = await db.query(
    `SELECT a.work_date, COUNT(*) AS came, SUM(CASE WHEN ${isLateSql('a', 'e')} THEN 1 ELSE 0 END) AS late
     FROM attendance a JOIN employees e ON e.id = a.employee_id
     WHERE a.check_in IS NOT NULL AND a.work_date BETWEEN ? AND ? GROUP BY a.work_date`, [days[0], days[5]]);
  const byDate = new Map(rows.map(r => [r.work_date, r]));
  const [[c]] = await db.query('SELECT COUNT(*) AS n FROM employees WHERE active = 1');
  res.json({
    today: t.today, employees: c.n,
    days: days.map(date => {
      const r = byDate.get(date), late = r ? Number(r.late) : 0, came = r ? Number(r.came) : 0;
      return { date, ontime: came - late, late, off: holidays.has(date) };
    }),
  });
}));

// ===== Public holidays / days off (Admin ប៉ុណ្ណោះ) — stored in calendar_events =====
app.get('/api/holidays', adminOnly, wrap(async (req, res) => {
  const [rows] = await db.query(
    "SELECT id, event_date, title_en, title_kh FROM calendar_events WHERE type = 'holiday' ORDER BY event_date");
  res.json(rows);
}));

app.post('/api/holidays', adminOnly, wrap(async (req, res) => {
  const date = String(req.body.date || '');
  if (!isRealYmd(date)) return res.status(400).json({ error: 'Choose a valid date' });
  const clean = v => String(v || '').replace(/[<>]/g, '').trim().slice(0, 150);
  const en = clean(req.body.title_en) || clean(req.body.title_kh) || 'Day off';
  const kh = clean(req.body.title_kh) || en;
  const [dup] = await db.query("SELECT id FROM calendar_events WHERE type = 'holiday' AND event_date = ?", [date]);
  if (dup.length) return res.status(409).json({ error: 'This date is already a day off' });
  const [r] = await db.query("INSERT INTO calendar_events (event_date, type, title_en, title_kh) VALUES (?, 'holiday', ?, ?)", [date, en, kh]);
  res.status(201).json({ id: r.insertId });
}));

app.delete('/api/holidays/:id', adminOnly, wrap(async (req, res) => {
  await db.query("DELETE FROM calendar_events WHERE id = ? AND type = 'holiday'", [req.params.id]);
  res.json({ ok: true });
}));

// ===== Attendance report as a CSV file (opens in Excel; Admin ប៉ុណ្ណោះ) =====
// One row per employee per working day: On time / Late / On leave / Absent / Not checked in.
// Weekends and public holidays have no row (unless someone really checked in that day).
const csvCell = v => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop Excel from running a name like =HYPERLINK(...) as a formula
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
app.get('/api/reports/attendance', adminOnly, wrap(async (req, res) => {
  const from = String(req.query.from || ''), to = String(req.query.to || '');
  if (!isRealYmd(from) || !isRealYmd(to) || from > to) return res.status(400).json({ error: 'Choose a valid date range' });
  if ((parseYmd(to) - parseYmd(from)) / 864e5 > 366) return res.status(400).json({ error: 'Choose at most one year' });

  const [[t]] = await db.query('SELECT CURDATE() AS today');
  const [emps] = await db.query(
    `SELECT e.id, e.name, e.name_kh, e.join_date, e.left_date, d.name_en AS dept
     FROM employees e LEFT JOIN departments d ON d.id = e.department_id
     WHERE e.active = 1 OR e.id IN (SELECT employee_id FROM attendance WHERE work_date BETWEEN ? AND ?)
     ORDER BY e.id`, [from, to]);
  const [att] = await db.query(
    `SELECT a.employee_id, a.work_date, a.check_in, a.check_out, a.check_in_method, ${isLateSql('a', 'e')} AS late
     FROM attendance a JOIN employees e ON e.id = a.employee_id WHERE a.work_date BETWEEN ? AND ?`, [from, to]);
  const [lv] = await db.query(
    "SELECT employee_id, start_date, end_date FROM leave_requests WHERE status = 'Approved' AND start_date <= ? AND end_date >= ?", [to, from]);
  const [hol] = await db.query("SELECT event_date FROM calendar_events WHERE type = 'holiday' AND event_date BETWEEN ? AND ?", [from, to]);

  const attBy = new Map(att.map(a => [a.employee_id + '|' + a.work_date, a]));
  const holidays = new Set(hol.map(h => h.event_date));
  const leaveBy = new Map();
  for (const l of lv) { if (!leaveBy.has(l.employee_id)) leaveBy.set(l.employee_id, []); leaveBy.get(l.employee_id).push(l); }
  const hm = v => (v ? String(v).slice(0, 5) : '');

  const lines = [['Date', 'Employee ID', 'Name', 'Name (Khmer)', 'Department', 'Check-in', 'Check-out', 'Status', 'Method']];
  for (let d = parseYmd(from); fmtYmd(d) <= to; d = addDays(d, 1)) {
    const date = fmtYmd(d), dayOff = isWeekendDate(d) || holidays.has(date);
    for (const e of emps) {
      const a = attBy.get(e.id + '|' + date);
      let status;
      if (a && a.check_in) status = Number(a.late) ? 'Late' : 'On time';
      else if (dayOff || date > t.today) continue;
      else if (e.join_date && date < e.join_date) continue;
      else if (e.left_date && date > e.left_date) continue;
      else if ((leaveBy.get(e.id) || []).some(l => l.start_date <= date && l.end_date >= date)) status = 'On leave';
      else status = date === t.today ? 'Not checked in' : 'Absent';
      lines.push([date, 'ST-' + String(e.id).padStart(4, '0'), e.name, e.name_kh, e.dept,
        a ? hm(a.check_in) : '', a ? hm(a.check_out) : '', status, a ? a.check_in_method || '' : '']);
    }
  }
  if (req.query.format === 'xlsx') { // Excel ពិត: ទទឹងជួរត្រឹមត្រូវ កាលបរិច្ឆេទជាថ្ងៃខែពិត មិនបាត់ជា ########
    let ExcelJS;
    try { ExcelJS = require('exceljs'); } catch (e) {
      return res.status(501).json({ error: 'Excel export needs one more package. Run: npm install exceljs  then restart the server.' });
    }
    const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Attendance', { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = [17, 12, 24, 24, 20, 11, 11, 16, 10].map(width => ({ width }));
    const fills = { Late: 'FFFDF1D3', Absent: 'FFFDE8E8', 'Not checked in': 'FFFDE8E8', 'On leave': 'FFE7EDF5' };
    const head = ws.addRow(lines[0]);
    head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    head.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F1B2D' } }; });
    for (const r of lines.slice(1)) {
      const row = ws.addRow([parseYmd(r[0]), ...r.slice(1)]);
      row.getCell(1).numFmt = 'ddd dd mmm yyyy';
      if (fills[r[7]]) row.getCell(8).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fills[r[7]] } };
    }
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 9 } };
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="attendance_${from}_to_${to}.xlsx"`,
    });
    await wb.xlsx.write(res);
    return res.end();
  }
  res.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="attendance_${from}_to_${to}.csv"`,
  });
  res.send('\ufeff' + lines.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n'); // BOM so Excel reads Khmer correctly
}));

// ===== Leaves =====
app.get('/api/leaves', wrap(async (req, res) => {
  const admin = isAdmin(req);
  const [rows] = await db.query(
    `SELECT l.id, l.employee_id, e.name, l.leave_type, l.start_date, l.end_date, l.reason, l.status
     FROM leave_requests l JOIN employees e ON e.id=l.employee_id AND e.active = 1
     ${admin ? '' : 'WHERE l.employee_id = ?'} ORDER BY l.id DESC`,
    admin ? [] : [req.user.employeeId]);
  res.json(rows);
}));

// Employee សុំបានតែសម្រាប់ខ្លួនឯង (មិនអើពើ employee_id ដែលផ្ញើមក)
app.post('/api/leaves', wrap(async (req, res) => {
  const b = req.body;
  const empId = isAdmin(req) ? Number(b.employee_id) : req.user.employeeId;
  if (!empId || !b.start_date || !b.end_date) return res.status(400).json({ error: 'Fill all fields' });
  if (!isRealYmd(String(b.start_date)) || !isRealYmd(String(b.end_date))) return res.status(400).json({ error: 'Choose valid dates' });
  if (b.end_date < b.start_date) return res.status(400).json({ error: 'End date is before start date' });
  const [who] = await db.query('SELECT 1 FROM employees WHERE id = ? AND active = 1', [empId]);
  if (!who.length) return res.status(400).json({ error: 'Employee not found' });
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
// Adds missing tables / columns / indexes so an older database keeps working, and a random QR token.
const FIXED_HOLIDAYS = [ // the same fixed-date holidays the calendar always showed; admins can add/remove more
  ['01-01', 'International New Year', 'ទិវាចូលឆ្នាំសកល'], ['01-07', 'Victory over Genocide Day', 'ទិវាជ័យជម្នះលើរបបប្រល័យពូជសាសន៍'],
  ['03-08', "International Women's Day", 'ទិវាអន្តរជាតិនារី'], ['04-14', 'Khmer New Year', 'ពិធីបុណ្យចូលឆ្នាំថ្មី'],
  ['04-15', 'Khmer New Year', 'ពិធីបុណ្យចូលឆ្នាំថ្មី'], ['04-16', 'Khmer New Year', 'ពិធីបុណ្យចូលឆ្នាំថ្មី'],
  ['05-01', 'International Labour Day', 'ទិវាពលកម្មអន្តរជាតិ'], ['10-29', 'Coronation Day', 'ព្រះរាជពិធីគ្រងព្រះបរមរាជសម្បត្តិ'],
  ['11-09', 'Independence Day', 'ទិវាបុណ្យឯករាជ្យជាតិ'],
];
async function addColumn(table, name, def) {
  const [c] = await db.query(
    'SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?', [table, name]);
  if (!c.length) await db.query(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`); // table/name/def are fixed strings above, never user input
}
async function migrate() {
  await db.query(`CREATE TABLE IF NOT EXISTS settings (k VARCHAR(40) PRIMARY KEY, v VARCHAR(255) NOT NULL)`);
  await db.query(`CREATE TABLE IF NOT EXISTS calendar_events (
    id INT AUTO_INCREMENT PRIMARY KEY, event_date DATE NOT NULL, event_time TIME,
    type ENUM('event','holiday') NOT NULL DEFAULT 'event', title_en VARCHAR(150) NOT NULL, title_kh VARCHAR(150),
    INDEX (event_date))`);
  for (const [name, def] of Object.entries({
    check_in_method: 'VARCHAR(10) NULL', check_in_dist: 'SMALLINT NULL',
    check_out_method: 'VARCHAR(10) NULL', check_out_dist: 'SMALLINT NULL',
  })) await addColumn('attendance', name, def);
  await addColumn('employees', 'active', 'TINYINT(1) NOT NULL DEFAULT 1');
  await addColumn('employees', 'left_date', 'DATE NULL');
  const [ix] = await db.query(
    "SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'attendance' AND INDEX_NAME = 'idx_att_date'");
  if (!ix.length) await db.query('CREATE INDEX idx_att_date ON attendance (work_date)'); // faster reports as history grows
  await db.query("INSERT IGNORE INTO settings (k, v) VALUES ('radius_m', '50')");
  await db.query("INSERT IGNORE INTO settings (k, v) VALUES ('qr_secret', ?)", [crypto.randomBytes(24).toString('base64url')]);
  // Fill the holiday list once per year (this year + next). After that the admin owns the list.
  const [[now]] = await db.query('SELECT YEAR(CURDATE()) AS y');
  for (const y of [now.y, now.y + 1]) {
    const [r] = await db.query('INSERT IGNORE INTO settings (k, v) VALUES (?, ?)', ['holidays_seeded_' + y, '1']);
    if (!r.affectedRows) continue;
    const [have] = await db.query("SELECT 1 FROM calendar_events WHERE type = 'holiday' AND YEAR(event_date) = ? LIMIT 1", [y]);
    if (have.length) continue;
    await db.query("INSERT INTO calendar_events (event_date, type, title_en, title_kh) VALUES ?",
      [FIXED_HOLIDAYS.map(([md, en, kh]) => [`${y}-${md}`, 'holiday', en, kh])]);
  }
}
require('./src/employees')(app, db, { wrap, adminOnly, rules });
require('./src/photo')(app, db, { wrap, adminOnly });
const port = process.env.PORT || 3000;
migrate()
  .then(() => app.listen(port, () => console.log(`Running at http://localhost:${port}`)))
  .catch(err => { console.error('Database setup failed:', err.message); process.exit(1); });