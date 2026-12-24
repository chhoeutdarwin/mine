// ===== server.js (v2) — Staff Tracker =====
// (1) ភ្ជាប់ MySQL (2) Login ដោយ Session Cookie (3) API ត្រូវពិនិត្យសិទ្ធិរាល់ពេល
// ឯកសារជំនួយ: src/rules.js (ច្បាប់ម៉ោង/ថ្ងៃឈប់), src/reports.js (វត្តមានតាមថ្ងៃ/ខែ), src/calendar.js,
//             src/employees.js (បុគ្គលិក/profile), src/photo.js, src/security.js
require('dotenv').config({ override: true });
const express = require('express');
const mysql = require('mysql2/promise');
const path = require('path');
const fs = require('fs/promises');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const crypto = require('crypto');
const MySQLStore = require('express-mysql-session')(session);
const QRCode = require('qrcode');
const R = require('./src/rules');
const PW = require('./src/passwords');

// SESSION_SECRET = ពាក្យសម្ងាត់សម្រាប់ចុះហត្ថលេខា Cookie (ដាក់ក្នុង .env)
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 16) {
  console.error('Missing SESSION_SECRET in .env (at least 16 characters)');
  process.exit(1);
}

const app = express();
if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1); // ពេលនៅពីក្រោយ Railway/Render
app.use(express.json());
app.use((req, res, next) => { if (req.body === undefined) req.body = {}; next(); }); // Express 5: body អាចគ្មាន

const TZ = /^[+-]\d{2}:\d{2}$/.test(process.env.TZ_OFFSET || '') ? process.env.TZ_OFFSET : '+07:00'; // ម៉ោងកម្ពុជា
const db = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  dateStrings: true,
});
db.pool.on('connection', c => c.query(`SET time_zone = '${TZ}'`)); // ឱ្យ CURDATE()/CURTIME() ត្រូវម៉ោងកម្ពុជា

// Session: ចាំថាអ្នកណា Login. Cookie ជា httpOnly ហើយផុតកំណត់ក្រោយ ៨ ម៉ោង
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

// ----- កំហុស: throw httpError(400, 'សារ', 'CODE') ដើម្បីឆ្លើយ JSON ស្អាត -----
const httpError = (status, message, code, extra) => Object.assign(new Error(message), { status, errCode: code, extra });
const wrap = fn => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(err => {
    if (err.status) return res.status(err.status).json({ error: err.message, code: err.errCode, ...err.extra });
    if (err.code === 'ER_NO_REFERENCED_ROW_2') return res.status(400).json({ error: 'Employee or department not found' });
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Already exists (username or employee already has an account)' });
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  });

// ===== Frontend =====
// ទំព័រតាមតួនាទីពិតក្នុង DB: /admin (admin) · /employee (employee) · "/" បញ្ជូនតាមតួនាទី
const homeFor = role => (role === 'admin' ? '/admin' : '/employee');
async function roleOf(req) {
  if (!req.session.userId) return null;
  const [[u]] = await db.query('SELECT role FROM users WHERE id = ?', [req.session.userId]);
  return u ? u.role : null;
}
const page = (role, file) => wrap(async (req, res) => {
  const r = await roleOf(req);
  if (!r) return res.redirect('/login.html');
  if (r !== role) return res.redirect(homeFor(r)); // តួនាទីខុស => ទៅទំព័រត្រឹមត្រូវ
  res.sendFile(path.join(__dirname, 'public', file));
});
app.get('/', wrap(async (req, res) => {
  const r = await roleOf(req);
  res.redirect(r ? homeFor(r) : '/login.html');
}));
app.get(/^\/admin(\/.*)?$/, page('admin', 'index.html'));
app.get(/^\/employee(\/.*)?$/, page('employee', 'me.html'));
app.get('/index.html', (req, res) => res.redirect('/'));
app.get('/me.html', (req, res) => res.redirect('/'));
// Login background image (ស្ថិតក្នុង src/)
app.get('/bg.png', (req, res) => {
  const f = path.join(__dirname, 'src', 'image.png');
  res.sendFile(f, err => { if (err && !res.headersSent) res.status(404).end(); });
});
app.use(express.static(path.join(__dirname, 'public'), { index: false, dotfiles: 'deny' }));

// ===== Helpers សិទ្ធិ =====
const isAdmin = req => req.user.role === 'admin';
const canAct = (req, id) => isAdmin(req) || Number(id) === req.user.employeeId; // Admin ឬខ្លួនឯង
const adminOnly = (req, res, next) =>
  isAdmin(req) ? next() : res.status(403).json({ error: 'Admins only' });
const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Forbidden' });

const LEAVE_TYPES = ['Annual', 'Sick', 'Unpaid', 'Wedding', 'Maternity', 'Bereavement', 'Other'];
const GUARANTOR_FROM_DAYS = 3; // ច្បាប់លើសពីចំនួនថ្ងៃនេះ ត្រូវមានអ្នកធានា (ឈ្មោះ + លេខទូរស័ព្ទ)

// LATE_AFTER ក្នុង .env (ឧ. 08:15)។ 08:15:00 => ទាន់ពេល, 08:15:01 => យឺត (សម្រាប់កាលវិភាគ 08:00-17:00)
// កាលវិភាគផ្សេងៗ: ពេលអនុគ្រោះដូចគ្នា (09:00-18:00 => 09:15:00), "Shift" => មិនដែលយឺត
const LATE_AFTER = R.parseLateAfter(process.env.LATE_AFTER);
const WORK_DAYS = R.parseWorkDays(process.env.WORK_DAYS); // លំនាំដើម ច័ន្ទ-សុក្រ
const rules = R.createRules({ lateAfter: LATE_AFTER, workDays: WORK_DAYS });
console.log('Late after ' + LATE_AFTER + ' (08:00 shift) · working days: ' + [...WORK_DAYS].sort().join(','));

const USERNAME_RE = /^[A-Za-z0-9_.-]{3,30}$/;
const goodPassword = p => typeof p === 'string' && p.length >= 10 && p.length <= 72;
// ពិនិត្យ Password: ខ្លី/ងាយ/មានឈ្មោះអ្នកប្រើ/ធ្លាប់លេចធ្លាយ (HIBP)
async function checkPassword(password, username) {
  if (!goodPassword(password)) throw httpError(400, PW.weakness(password, username) || 'Password must be 10-72 characters', 'BAD_PASSWORD');
  const w = PW.weakness(password, username);
  if (w) throw httpError(400, w, 'WEAK_PASSWORD');
  if (await PW.leaked(password)) throw httpError(400, 'This password appeared in a public data breach. Choose another one.', 'LEAKED_PASSWORD');
}
// ចេញពី session ផ្សេងៗរបស់គណនី (ក្រោយប្តូរ/កំណត់ Password ឬលុប)
const killSessions = (userId, exceptSid) =>
  db.query("DELETE FROM sessions WHERE JSON_UNQUOTE(JSON_EXTRACT(data,'$.userId')) = ? AND session_id <> ?", [String(userId), exceptSid || '']).catch(e => console.error(e.message));
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12); // ឱ្យពេល Login ខុសមានល្បឿនដូចគ្នា
const today = async () => (await db.query('SELECT CURDATE() AS d'))[0][0].d; // ថ្ងៃនេះតាមម៉ោងកម្ពុជា
const hm = t => String(t || '').slice(0, 5);
const UPLOAD_DIR = path.join(__dirname, 'uploads');
const dropPhoto = name => name && fs.unlink(path.join(UPLOAD_DIR, path.basename(name))).catch(() => {});
const logEvent = (userId, action) =>
  db.query('INSERT INTO login_logs (user_id, action) VALUES (?, ?)', [userId, action]).catch(e => console.error(e.message));

// បង្កើតគណនី (ប្រើក្នុង API គណនី និងពេលបង្កើតបុគ្គលិកជាមួយគណនី)។ conn = connection ឬ db
async function createUser(conn, { username, password, role, employeeId, mustChange = true }) {
  if (!USERNAME_RE.test(username || '')) throw httpError(400, 'Username: 3-30 characters (letters, numbers, . _ -)', 'BAD_USERNAME');
  await checkPassword(password, username);
  if (!['admin', 'employee'].includes(role)) throw httpError(400, 'Bad role', 'BAD_ROLE');
  if (role === 'employee' && !employeeId) throw httpError(400, 'Choose an employee for this account', 'NEED_EMPLOYEE');
  const [r] = await conn.query(
    'INSERT INTO users (username, password_hash, role, employee_id, must_change_password) VALUES (?,?,?,?,?)',
    [username, await bcrypt.hash(password, 12), role, employeeId || null, mustChange ? 1 : 0]);
  return r.insertId;
}

// ===== Login =====
// កំណត់ ២០ ដងក្នុង ១៥ នាទី ក្នុងមួយ IP "តែការ Login ខុស" (Login ត្រូវមិនរាប់)
// ព្រោះបុគ្គលិកទាំងការិយាល័យអាចប្រើ Wi-Fi តែមួយ (IP តែមួយ) ហើយ Login ព្រមគ្នាពេលព្រឹក
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Try again in 15 minutes.' },
});

app.post('/api/login', loginLimiter, wrap(async (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  const [rows] = await db.query('SELECT id, role, password_hash FROM users WHERE username = ?', [username]);
  const u = rows[0];
  const ok = await bcrypt.compare(password, u ? u.password_hash : DUMMY_HASH);
  if (!u || !ok) return res.status(401).json({ error: 'Wrong username or password' });
  // regenerate = ID Session ថ្មី (ការពារ Session Fixation)
  req.session.regenerate(err => {
    if (err) { console.error(err); return res.status(500).json({ error: 'Server error' }); }
    req.session.userId = u.id;
    res.json({ ok: true, role: u.role, redirect: homeFor(u.role) }); // តួនាទីមកពី DB ប៉ុណ្ណោះ
  });
}));

// ===== ទ្វារត្រួតពិនិត្យ: គ្រប់ /api ក្រៅពី /login ត្រូវ Login ហើយ =====
// ពិនិត្យ DB រាល់ពេល ដូច្នេះបើ Admin លុបគណនី អ្នកនោះត្រូវចេញភ្លាម
// បើគណនីត្រូវប្តូរពាក្យសម្ងាត់ (admin ទើបបង្កើត/កំណត់ឡើងវិញ) អនុញ្ញាតតែ /me, /me/password, /logout
const MUST_CHANGE_OK = new Set(['/me', '/me/password', '/logout']);
app.use('/api', async (req, res, next) => {
  try {
    if (req.path === '/login') return next();
    const uid = req.session.userId;
    if (!uid) return res.status(401).json({ error: 'Please log in' });
    const [rows] = await db.query(
      `SELECT u.id, u.username, u.role, u.employee_id, u.must_change_password, e.name, e.name_kh
       FROM users u LEFT JOIN employees e ON e.id = u.employee_id WHERE u.id = ?`, [uid]);
    if (!rows.length) return req.session.destroy(() => res.status(401).json({ error: 'Please log in' }));
    const u = rows[0];
    req.user = {
      id: u.id, username: u.username, role: u.role, employeeId: u.employee_id,
      name: u.name || null, nameKh: u.name_kh || null,
      lateAfter: LATE_AFTER, mustChangePassword: !!u.must_change_password,
    };
    if (req.user.mustChangePassword && !MUST_CHANGE_OK.has(req.path))
      return res.status(403).json({ error: 'Please change your password to continue.', code: 'MUST_CHANGE_PASSWORD' });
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
  const [rows] = await db.query('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
  if (!(await bcrypt.compare(String(current || ''), rows[0].password_hash)))
    throw httpError(400, 'Current password is wrong', 'WRONG_CURRENT');
  if (password === current) throw httpError(400, 'New password must be different from the current one', 'SAME_PASSWORD');
  await checkPassword(password, req.user.username);
  await db.query('UPDATE users SET password_hash = ?, must_change_password = 0, password_changed_at = NOW() WHERE id = ?',
    [await bcrypt.hash(password, 12), req.user.id]);
  logEvent(req.user.id, 'password_change');
  await killSessions(req.user.id, req.sessionID);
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
  if (empId) {
    const [e] = await db.query('SELECT id FROM employees WHERE id = ? AND is_active = 1', [empId]);
    if (!e.length) throw httpError(400, 'Employee not found', 'NO_EMPLOYEE');
  }
  const id = await createUser(db, { username, password, role, employeeId: empId });
  logEvent(id, 'created');
  res.status(201).json({ ok: true });
}));

// កំណត់ពាក្យសម្ងាត់ឡើងវិញ: ដោះសោគណនីដែរ ហើយអ្នកនោះត្រូវប្តូរក្នុងការចូលលើកក្រោយ (លើកលែងខ្លួនឯង)
app.post('/api/users/:id/reset-password', adminOnly, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const [[tu]] = await db.query('SELECT username FROM users WHERE id = ?', [id]);
  if (!tu) throw httpError(404, 'Account not found', 'NO_USER');
  await checkPassword(req.body.password, tu.username);
  const [r] = await db.query(
    `UPDATE users SET password_hash = ?, must_change_password = ?, status = 'active', failed_attempts = 0,
       password_changed_at = NOW() WHERE id = ?`,
    [await bcrypt.hash(req.body.password, 12), id === req.user.id ? 0 : 1, id]);
  if (!r.affectedRows) throw httpError(404, 'Account not found', 'NO_USER');
  logEvent(id, 'password_change');
  if (id !== req.user.id) await killSessions(id);
  res.json({ ok: true });
}));

app.delete('/api/users/:id', adminOnly, wrap(async (req, res) => {
  if (Number(req.params.id) === req.user.id) throw httpError(400, 'You cannot delete your own account', 'SELF');
  const [[t]] = await db.query('SELECT role FROM users WHERE id = ?', [req.params.id]);
  const [[n]] = await db.query("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'");
  if (t && t.role === 'admin' && n.n <= 1) throw httpError(400, 'Keep at least one admin', 'LAST_ADMIN');
  await db.query('DELETE FROM users WHERE id = ?', [req.params.id]);
  await killSessions(req.params.id);
  res.json({ ok: true });
}));

// សកម្មភាព Login ថ្មីៗ (កាត "Recent sign-in activity")
app.get('/api/v2/activity', adminOnly, wrap(async (req, res) => {
  const [rows] = await db.query(
    `SELECT l.id, l.action, l.created_at, u.username
     FROM login_logs l JOIN users u ON u.id = l.user_id ORDER BY l.id DESC LIMIT 12`);
  res.json(rows);
}));

// ===== Attendance: កត់ចូល/ចេញ =====
// ចុះចូលលើកដំបូងនៃថ្ងៃត្រូវរក្សា។ "យឺត" គណនាតាមកាលវិភាគរបស់បុគ្គលិកនោះ (src/rules.js)
async function recordCheckIn(empId, method, dist) {
  const [[e]] = await db.query('SELECT work_schedule FROM employees WHERE id = ? AND is_active = 1', [empId]);
  if (!e) throw httpError(404, 'Employee not found', 'NO_EMPLOYEE');
  const limit = rules.lateThreshold(e.work_schedule); // null = មិនដែលយឺត
  await db.query(
    `INSERT INTO attendance (employee_id, work_date, check_in, status, check_in_method, check_in_dist)
     VALUES (?, CURDATE(), CURTIME(), IF(? IS NOT NULL AND CURTIME() > ?, 'Late', 'Present'), ?, ?)
     ON DUPLICATE KEY UPDATE
       check_in_method = IF(check_in IS NULL, VALUES(check_in_method), check_in_method),
       check_in_dist   = IF(check_in IS NULL, VALUES(check_in_dist), check_in_dist),
       check_in        = COALESCE(check_in, VALUES(check_in)),
       status          = IF(? IS NOT NULL AND check_in > ?, 'Late', 'Present'),
       check_out = NULL, check_out_method = NULL, check_out_dist = NULL`,
    [empId, limit, limit, method, dist, limit, limit]);
}
async function recordCheckOut(empId, method, dist) {
  const [r] = await db.query(
    `UPDATE attendance SET check_out = CURTIME(), status = 'Checked-Out', check_out_method = ?, check_out_dist = ?
     WHERE employee_id = ? AND work_date = CURDATE() AND check_in IS NOT NULL`,
    [method, dist, empId]);
  return r.affectedRows > 0;
}
const todayRecord = async empId =>
  (await db.query('SELECT check_in, check_out FROM attendance WHERE employee_id = ? AND work_date = CURDATE()', [empId]))[0][0];

// ----- Distance + QR helpers -----
const MAX_GPS_ACCURACY_M = Number(process.env.MAX_GPS_ACCURACY_M) || 100;
const toRad = d => (d * Math.PI) / 180;
function distanceM(lat1, lng1, lat2, lng2) { // Haversine formula, result in meters
  const Rm = 6371000, dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * Rm * Math.asin(Math.sqrt(h));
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

// ===== QR check-in: វិធីតែមួយគត់សម្រាប់បុគ្គលិកចុះចូល/ចេញ =====
// ត្រូវការ: (1) QR token បច្ចុប្បន្ន (2) GPS នៅក្នុងរង្វង់ការិយាល័យ
// កំហុសទាំងអស់មាន "code" ដើម្បីឱ្យទំព័រ checkin.html បកប្រែជាខ្មែរបាន
app.post('/api/attendance/scan', wrap(async (req, res) => {
  if (!req.user.employeeId) throw httpError(400, 'This account is not linked to an employee.', 'NOT_LINKED');
  const { token, action } = req.body;
  if (!['in', 'out'].includes(action)) throw httpError(400, 'Bad action', 'BAD_ACTION');

  const s = await getSettings();
  if (!safeEqual(token, s.qr_secret))
    throw httpError(403, 'This QR code is not valid. Scan the current QR code at the office.', 'INVALID_QR');
  if (!s.office_lat || !s.office_lng)
    throw httpError(409, 'The office location is not set yet. Ask an admin to set it.', 'OFFICE_NOT_SET');

  const lat = numOrNaN(req.body.lat), lng = numOrNaN(req.body.lng), acc = numOrNaN(req.body.accuracy);
  if (!(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180) || !(acc >= 0))
    throw httpError(400, 'Your location is required. Allow location access and try again.', 'LOCATION_REQUIRED');
  if (acc > MAX_GPS_ACCURACY_M)
    throw httpError(400, `GPS signal is too weak (about ${Math.round(acc)} m). Move near a window or outside and try again.`,
      'WEAK_GPS', { accuracy: Math.round(acc) });

  const dist = Math.round(distanceM(lat, lng, Number(s.office_lat), Number(s.office_lng)));
  const radius = Number(s.radius_m) || 50;
  if (dist > radius)
    throw httpError(403, `You are about ${dist} m from the office. You must be within ${radius} m.`,
      'TOO_FAR', { distance: dist, radius });

  const empId = req.user.employeeId;
  const before = await todayRecord(empId);
  if (action === 'in') {
    // ការស្កេន "ចូល" ម្តងទៀត មិនត្រូវលុបម៉ោងចេញរបស់ខ្លួនឯងទេ (admin អាចកែដោយដៃ)
    if (before && before.check_in && before.check_out)
      throw httpError(409, `You already checked out at ${hm(before.check_out)} today. Ask an admin if this is a mistake.`,
        'ALREADY_OUT', { time: hm(before.check_out) });
    if (before && before.check_in)
      throw httpError(409, `You already checked in at ${hm(before.check_in)}.`, 'ALREADY_IN', { time: hm(before.check_in) });
    await recordCheckIn(empId, 'qr', dist);
  } else if (!(await recordCheckOut(empId, 'qr', dist))) {
    throw httpError(400, 'Check in first', 'NO_CHECKIN');
  }
  const after = await todayRecord(empId);
  res.json({ ok: true, action, distance: dist, time: hm(action === 'in' ? after.check_in : after.check_out) });
}));

// ប៊ូតុងចុះវត្តមានដោយដៃ: Admin ប៉ុណ្ណោះ (សម្រាប់បុគ្គលិកគ្មានទូរស័ព្ទ ឬកែកំហុស)
const manualOnly = (req, res, next) =>
  isAdmin(req) ? next() : res.status(403).json({ error: 'Check in and out by scanning the office QR code.' });
const empParam = req => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) throw httpError(400, 'Bad employee id', 'BAD_ID');
  return id;
};

app.post('/api/attendance/:id/check-in', manualOnly, wrap(async (req, res) => {
  await recordCheckIn(empParam(req), 'manual', null);
  res.json({ ok: true });
}));

app.post('/api/attendance/:id/check-out', manualOnly, wrap(async (req, res) => {
  if (!(await recordCheckOut(empParam(req), 'manual', null))) throw httpError(400, 'Check in first', 'NO_CHECKIN');
  res.json({ ok: true });
}));

// កំណត់ Absent (Admin ប៉ុណ្ណោះ)
app.post('/api/attendance/:id/absent', adminOnly, wrap(async (req, res) => {
  const id = empParam(req);
  const [e] = await db.query('SELECT id FROM employees WHERE id = ? AND is_active = 1', [id]);
  if (!e.length) throw httpError(404, 'Employee not found', 'NO_EMPLOYEE');
  await db.query(
    `INSERT INTO attendance (employee_id, work_date, status) VALUES (?, CURDATE(), 'Absent')
     ON DUPLICATE KEY UPDATE check_in = NULL, check_out = NULL, status = 'Absent',
       check_in_method = NULL, check_in_dist = NULL, check_out_method = NULL, check_out_dist = NULL`,
    [id]);
  res.json({ ok: true });
}));

// សម្អាតកំណត់ត្រាថ្ងៃនេះ (ត្រឡប់ទៅ "មិនទាន់ចុះ") ប្រើពេល admin ចុចខុស
app.post('/api/attendance/:id/clear', adminOnly, wrap(async (req, res) => {
  await db.query('DELETE FROM attendance WHERE employee_id = ? AND work_date = CURDATE()', [empParam(req)]);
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
  if (!(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) throw httpError(400, 'Enter a valid latitude and longitude', 'BAD_LOCATION');
  if (!(radius >= 10 && radius <= 1000)) throw httpError(400, 'Radius must be between 10 and 1000 meters', 'BAD_RADIUS');
  await db.query('INSERT INTO settings (k, v) VALUES ? ON DUPLICATE KEY UPDATE v = VALUES(v)',
    [[['office_lat', String(lat)], ['office_lng', String(lng)], ['radius_m', String(Math.round(radius))]]]);
  res.json({ ok: true });
}));

// QR token ថ្មី: QR ចាស់ទាំងអស់លែងដំណើរការ
app.post('/api/office/qr/regenerate', adminOnly, wrap(async (req, res) => {
  await db.query("UPDATE settings SET v = ? WHERE k = 'qr_secret'", [crypto.randomBytes(24).toString('base64url')]);
  res.json({ ok: true });
}));

// ===== Leaves =====
app.get('/api/leaves', wrap(async (req, res) => {
  const admin = isAdmin(req);
  const [rows] = await db.query(
    `SELECT l.id, l.employee_id, e.name, l.leave_type, l.start_date, l.end_date, l.reason, l.status,
            l.guarantor_name, l.guarantor_relation, l.guarantor_phone, l.handover_to, l.contact_phone
     FROM leave_requests l JOIN employees e ON e.id=l.employee_id
     ${admin ? '' : 'WHERE l.employee_id = ?'} ORDER BY l.id DESC`,
    admin ? [] : [req.user.employeeId]);
  res.json(rows);
}));

// Employee សុំបានតែសម្រាប់ខ្លួនឯង (មិនអើពើ employee_id ដែលផ្ញើមក)
app.post('/api/leaves', wrap(async (req, res) => {
  const b = req.body;
  const empId = isAdmin(req) ? Number(b.employee_id) : req.user.employeeId;
  if (!empId || !b.start_date || !b.end_date) throw httpError(400, 'Fill all fields', 'MISSING');
  if (!R.validDate(b.start_date) || !R.validDate(b.end_date)) throw httpError(400, 'Check the dates', 'BAD_DATE');
  if (b.end_date < b.start_date) throw httpError(400, 'End date is before start date', 'BAD_RANGE');
  if (R.addDays(b.start_date, 366) < b.end_date) throw httpError(400, 'A leave request can be at most one year', 'TOO_LONG');
  const type = b.leave_type || 'Annual';
  if (!LEAVE_TYPES.includes(type)) throw httpError(400, 'Bad leave type', 'BAD_TYPE');
  const reason = String(b.reason || '').replace(/[<>]/g, '').trim().slice(0, 255) || null;
  const [emp] = await db.query('SELECT id FROM employees WHERE id = ? AND is_active = 1', [empId]);
  if (!emp.length) throw httpError(400, 'Employee not found', 'NO_EMPLOYEE');
  const [clash] = await db.query(
    "SELECT 1 FROM leave_requests WHERE employee_id = ? AND status <> 'Rejected' AND start_date <= ? AND end_date >= ? LIMIT 1",
    [empId, b.end_date, b.start_date]);
  if (clash.length) throw httpError(409, 'These dates overlap another leave request', 'OVERLAP');
  const txt = (v, n) => String(v ?? '').replace(/[<>]/g, '').trim().slice(0, n) || null;
  const tel = v => String(v ?? '').replace(/[^\d+\s-]/g, '').trim().slice(0, 30) || null;
  const rel = ['Family', 'Friend', 'Colleague', 'Supervisor', 'Other'].includes(b.guarantor_relation) ? b.guarantor_relation : null;
  const gName = txt(b.guarantor_name, 100), gPhone = tel(b.guarantor_phone);
  const days = Math.round((new Date(b.end_date) - new Date(b.start_date)) / 864e5) + 1;
  if (!isAdmin(req) && days > GUARANTOR_FROM_DAYS && (!gName || !gPhone))
    throw httpError(400, `Leave longer than ${GUARANTOR_FROM_DAYS} days needs a guarantor (name and phone)`, 'GUARANTOR_REQUIRED');
  await db.query(
    `INSERT INTO leave_requests (employee_id, leave_type, start_date, end_date, reason,
       guarantor_name, guarantor_relation, guarantor_phone, handover_to, contact_phone)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [empId, type, b.start_date, b.end_date, reason, gName, rel, gPhone, txt(b.handover_to, 100), tel(b.contact_phone)]);
  res.status(201).json({ ok: true });
}));

// Approve / Reject: Admin ប៉ុណ្ណោះ
app.post('/api/leaves/:id/:action', adminOnly, wrap(async (req, res) => {
  const st = { approve: 'Approved', reject: 'Rejected' }[req.params.action];
  if (!st) throw httpError(400, 'Bad action', 'BAD_ACTION');
  const [r] = await db.query("UPDATE leave_requests SET status=? WHERE id=? AND status='Pending'", [st, req.params.id]);
  if (!r.affectedRows) throw httpError(409, 'This request was already decided', 'DECIDED');
  res.json({ ok: true });
}));

// បោះបង់/លុបសំណើ: បុគ្គលិកលុបបានតែសំណើរបស់ខ្លួនដែលនៅ "Pending"។ Admin លុបបានគ្រប់ស្ថានភាព (ដើម្បីកែកំហុស)
app.delete('/api/leaves/:id', wrap(async (req, res) => {
  const [[l]] = await db.query('SELECT employee_id, status FROM leave_requests WHERE id = ?', [req.params.id]);
  if (!l) throw httpError(404, 'Request not found', 'NOT_FOUND');
  if (!isAdmin(req)) {
    if (l.employee_id !== req.user.employeeId) throw httpError(403, 'Not allowed', 'FORBIDDEN');
    if (l.status !== 'Pending') throw httpError(409, 'Only pending requests can be cancelled', 'DECIDED');
  }
  await db.query('DELETE FROM leave_requests WHERE id = ?', [req.params.id]);
  res.json({ ok: true });
}));

// ===== បុគ្គលិក (v1: តែអានបញ្ជី) — ការបន្ថែម/កែ/លុប នៅ src/employees.js =====
app.get('/api/employees', wrap(async (req, res) => {
  const admin = isAdmin(req);
  const [rows] = await db.query(
    `SELECT id, name, position, email FROM employees WHERE is_active = 1 ${admin ? '' : 'AND id = ?'} ORDER BY id`,
    admin ? [] : [req.user.employeeId]);
  res.json(rows);
}));

// ===== ផ្នែកដាច់ដោយឡែក =====
const ctx = { wrap, adminOnly, isAdmin, canAct, rules, httpError, today, createUser, logEvent, dropPhoto, LATE_AFTER, USERNAME_RE, goodPassword };
const calendar = require('./src/calendar')(app, db, ctx);
ctx.holidayMap = calendar.holidayMap;
Object.assign(ctx, require('./src/reports')(app, db, ctx)); // dayRows, monthReport
require('./src/employees')(app, db, ctx);
require('./src/photo')(app, db, ctx);

// API មិនស្គាល់ និងកំហុសទូទៅ ឆ្លើយជា JSON
app.use('/api/admin', requireRole('admin')); // API ថ្មីក្រោម /api/admin/* ត្រូវការ admin ជានិច្ច
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Bad request' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'File too large' });
  console.error(err);
  res.status(500).json({ error: 'Server error' });
});

// ===== Database upgrade (run រាល់ពេល start, ដំណើរការម្តងទៀតមិនបង្កគ្រោះថ្នាក់) =====
// បន្ថែម table/column/index ដែលខ្វះ ដូច្នេះ database ចាស់ឡើង version ថ្មីដោយស្វ័យប្រវត្តិ (គ្មានទិន្នន័យបាត់)
async function hasColumn(table, col) {
  const [r] = await db.query(
    'SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?', [table, col]);
  return r.length > 0;
}
async function hasIndex(table, name) {
  const [r] = await db.query(
    'SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?', [table, name]);
  return r.length > 0;
}
async function ensureColumn(table, col, def) {
  if (!(await hasColumn(table, col))) await db.query(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
async function migrate() {
  await db.query('CREATE TABLE IF NOT EXISTS settings (k VARCHAR(40) PRIMARY KEY, v VARCHAR(255) NOT NULL)');
  await db.query(`CREATE TABLE IF NOT EXISTS calendar_events (
    id INT AUTO_INCREMENT PRIMARY KEY, event_date DATE NOT NULL, event_time TIME,
    type ENUM('event','holiday') NOT NULL DEFAULT 'event', title_en VARCHAR(150) NOT NULL, title_kh VARCHAR(150),
    INDEX (event_date))`);
  for (const [name, def] of Object.entries({
    check_in_method: 'VARCHAR(10) NULL', check_in_dist: 'SMALLINT NULL',
    check_out_method: 'VARCHAR(10) NULL', check_out_dist: 'SMALLINT NULL',
  })) await ensureColumn('attendance', name, def);
  for (const [name, def] of Object.entries({ // អ្នកធានា/សាក្សី នៅលើសំណើច្បាប់
    guarantor_name: 'VARCHAR(100) NULL', guarantor_relation: 'VARCHAR(40) NULL', guarantor_phone: 'VARCHAR(30) NULL',
    handover_to: 'VARCHAR(100) NULL', contact_phone: 'VARCHAR(30) NULL',
  })) await ensureColumn('leave_requests', name, def);
  await ensureColumn('employees', 'is_active', 'TINYINT(1) NOT NULL DEFAULT 1'); // លុបបែប "ឈប់ធ្វើការ" រក្សាប្រវត្តិ
  await ensureColumn('employees', 'left_date', 'DATE NULL');
  await ensureColumn('users', 'must_change_password', 'BOOLEAN NOT NULL DEFAULT FALSE');
  await ensureColumn('users', 'password_changed_at', 'DATETIME NULL');
  if (!(await hasIndex('attendance', 'idx_att_date'))) await db.query('ALTER TABLE attendance ADD INDEX idx_att_date (work_date)');
  await db.query("INSERT IGNORE INTO settings (k, v) VALUES ('radius_m', '50')");
  await db.query("INSERT IGNORE INTO settings (k, v) VALUES ('qr_secret', ?)", [crypto.randomBytes(24).toString('base64url')]);
  await calendar.seedHolidays();
}

app.get('/healthz', async (req, res) => { try { await db.query('SELECT 1'); res.json({ ok: true }); } catch { res.status(503).json({ ok: false }); } });
process.on('unhandledRejection', e => console.error('Unhandled rejection:', e));
const port = process.env.PORT || 3000;
migrate()
  .then(() => {
    const srv = app.listen(port, () => console.log(`Running at http://localhost:${port}`));
    const stop = () => srv.close(() => db.end().finally(() => process.exit(0)));
    process.on('SIGTERM', stop); process.on('SIGINT', stop);
  })
  .catch(err => { console.error('Database setup failed:', err.message); process.exit(1); });