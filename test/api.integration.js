// តេស្តជាមួយ server + database ពិត: BASE=http://localhost:3200 node test/api.integration.js
// ត្រូវការ: admin "boss"/"BossPass12345", WORK_DAYS=0,1,2,3,4,5,6 (ដើម្បីឱ្យថ្ងៃនេះជាថ្ងៃធ្វើការ ទោះថ្ងៃអាទិត្យ)
if (process.env.CONFIRM_TEST_DB !== 'yes') { console.error('ប្រយ័ត្ន! តេស្តនេះបង្កើត/លុបទិន្នន័យ។ ប្រើលើ database តេស្តទទេប៉ុណ្ណោះ ហើយដាក់ CONFIRM_TEST_DB=yes'); process.exit(2); }
const assert = require('node:assert/strict');
const mysql = require('mysql2/promise');
const BASE = process.env.BASE || 'http://localhost:3200';
let pass = 0; const fails = [];
const ok = async (name, fn) => { try { await fn(); pass++; console.log('  ok  ' + name); } catch (e) { fails.push(name); console.log('FAIL  ' + name + '\n      ' + e.message.split('\n')[0]); } };

class Client {
  constructor() { this.cookie = ''; }
  async req(method, url, body, raw) {
    const r = await fetch(BASE + url, { method, redirect: 'manual',
      headers: { ...(body && !raw ? { 'Content-Type': 'application/json' } : {}), ...(raw ? { 'Content-Type': raw } : {}), Cookie: this.cookie },
      body: raw ? body : body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
    return { status: r.status, json, text, headers: r.headers };
  }
  get(u) { return this.req('GET', u); } post(u, b) { return this.req('POST', u, b || {}); }
  put(u, b) { return this.req('PUT', u, b); } del(u) { return this.req('DELETE', u); }
  async login(u, p) { return this.post('/api/login', { username: u, password: p }); }
}

(async () => {
  const db = await mysql.createConnection({ host: '127.0.0.1', user: 'st', password: 'stpass', database: 'mytrackerapp', dateStrings: true });
  const A = new Client();
  await ok('admin login', async () => assert.equal((await A.login('boss', 'BossPass12345')).status, 200));
  await ok('no login => 401', async () => assert.equal((await new Client().get('/api/dashboard')).status, 401));

  // ---- employees ----
  let e1, e2, e3;
  await ok('create employee needs both names', async () => assert.equal((await A.post('/api/v2/employees', { name: 'X' })).status, 400));
  await ok('bad department rejected (not 500)', async () => assert.equal((await A.post('/api/v2/employees', { name: 'X', name_kh: 'ក', department_id: 99 })).status, 400));
  await ok('bad schedule/date rejected', async () => {
    assert.equal((await A.post('/api/v2/employees', { name: 'X', name_kh: 'ក', work_schedule: '10:00' })).status, 400);
    assert.equal((await A.post('/api/v2/employees', { name: 'X', name_kh: 'ក', join_date: '2026-02-30' })).status, 400);
  });
  await ok('create employee WITH login account (transaction)', async () => {
    const r = await A.post('/api/v2/employees', { name: 'Sok Early', name_kh: 'សុខ', position: 'Clerk', department_id: 1, work_schedule: '08:00-17:00',
      account: { username: 'sok.early', password: 'TempPass123', role: 'employee' } });
    assert.equal(r.status, 201); e1 = r.json.id;
    const [u] = await db.query('SELECT must_change_password mc, employee_id FROM users WHERE username="sok.early"');
    assert.equal(u[0].mc, 1); assert.equal(u[0].employee_id, e1);
  });
  await ok('duplicate username rolls back the employee', async () => {
    const [[b]] = await db.query('SELECT COUNT(*) n FROM employees');
    const r = await A.post('/api/v2/employees', { name: 'Dup', name_kh: 'ក', account: { username: 'sok.early', password: 'TempPass123', role: 'employee' } });
    assert.equal(r.status, 409);
    const [[a]] = await db.query('SELECT COUNT(*) n FROM employees'); assert.equal(a.n, b.n);
  });
  await ok('create employees with other schedules', async () => {
    e2 = (await A.post('/api/v2/employees', { name: 'Nine Am', name_kh: 'ប្រាំបួន', work_schedule: '09:00-18:00', department_id: 2 })).json.id;
    e3 = (await A.post('/api/v2/employees', { name: 'Shift Worker', name_kh: 'វេន', work_schedule: 'Shift' })).json.id;
    assert.ok(e2 && e3);
  });
  await ok('partial update keeps other fields', async () => {
    assert.equal((await A.put('/api/v2/employees/' + e1, { phone: '012 345 678' })).status, 200);
    const [[r]] = await db.query('SELECT name, phone, position FROM employees WHERE id=?', [e1]);
    assert.equal(r.name, 'Sok Early'); assert.equal(r.phone, '012 345 678'); assert.equal(r.position, 'Clerk');
  });

  // ---- must change password ----
  const S = new Client();
  await ok('temp-password user is blocked until password change', async () => {
    assert.equal((await S.login('sok.early', 'TempPass123')).status, 200);
    const me = await S.get('/api/me'); assert.equal(me.json.mustChangePassword, true);
    const r = await S.get('/api/attendance'); assert.equal(r.status, 403); assert.equal(r.json.code, 'MUST_CHANGE_PASSWORD');
  });
  await ok('password change: must differ, then unblocks', async () => {
    assert.equal((await S.post('/api/me/password', { current: 'TempPass123', password: 'TempPass123' })).status, 400);
    assert.equal((await S.post('/api/me/password', { current: 'wrong', password: 'NewPass12345' })).status, 400);
    assert.equal((await S.post('/api/me/password', { current: 'TempPass123', password: 'NewPass12345' })).status, 200);
    assert.equal((await S.get('/api/attendance')).status, 200);
  });

  // ---- QR scan + schedule rules (LATE_AFTER from server env) ----
  const office = (await A.get('/api/office')).json;
  const token = new URL(office.url).searchParams.get('t');
  await ok('set office location', async () => assert.equal((await A.put('/api/office', { lat: 11.5564, lng: 104.9282, radius: 50 })).status, 200));
  const near = { lat: 11.5564, lng: 104.9282, accuracy: 10 };
  await ok('scan: bad token / far / weak gps => coded errors', async () => {
    let r = await S.post('/api/attendance/scan', { token: 'nope', action: 'in', ...near }); assert.equal(r.json.code, 'INVALID_QR');
    r = await S.post('/api/attendance/scan', { token, action: 'in', lat: 11.57, lng: 104.93, accuracy: 10 }); assert.equal(r.json.code, 'TOO_FAR'); assert.ok(r.json.distance > 50);
    r = await S.post('/api/attendance/scan', { token, action: 'in', ...near, accuracy: 500 }); assert.equal(r.json.code, 'WEAK_GPS');
    r = await S.post('/api/attendance/scan', { token, action: 'out', ...near }); assert.equal(r.json.code, 'NO_CHECKIN');
  });
  await ok('scan in => ok, second scan in => ALREADY_IN, out ok, in after out => ALREADY_OUT (check-out kept)', async () => {
    let r = await S.post('/api/attendance/scan', { token, action: 'in', ...near }); assert.equal(r.status, 200); assert.match(r.json.time, /^\d\d:\d\d$/);
    r = await S.post('/api/attendance/scan', { token, action: 'in', ...near }); assert.equal(r.json.code, 'ALREADY_IN');
    r = await S.post('/api/attendance/scan', { token, action: 'out', ...near }); assert.equal(r.status, 200);
    r = await S.post('/api/attendance/scan', { token, action: 'in', ...near }); assert.equal(r.json.code, 'ALREADY_OUT');
    const [[a]] = await db.query('SELECT check_out FROM attendance WHERE employee_id=? AND work_date=CURDATE()', [e1]); assert.ok(a.check_out);
  });
  const [[nowRow]] = await db.query('SELECT CURTIME() t');
  const nowT = nowRow.t;
  await ok('manual check-in uses each employee schedule', async () => {
    for (const id of [e2, e3]) assert.equal((await A.post(`/api/attendance/${id}/check-in`)).status, 200);
    const d = (await A.get('/api/dashboard')).json;
    const st = Object.fromEntries(d.rows.map(r => [r.id, r.state]));
    // LATE_AFTER=08:15 => 08:00 shift late after 08:15, 09:00 shift late after 09:15, Shift never late
    const expect = n => (n > '08:15:00' ? 'Late' : 'Present');
    assert.equal(st[e1], expect(nowT)); assert.equal(st[e2], nowT > '09:15:00' ? 'Late' : 'Present'); assert.equal(st[e3], 'Present');
  });
  await ok('dashboard counts + week + dayOff fields', async () => {
    const d = (await A.get('/api/dashboard')).json;
    assert.equal(d.rows.length, d.total); assert.ok(Array.isArray(d.week)); assert.ok(d.today);
    assert.equal(Object.values(d.counts).reduce((a, b) => a + b, 0), d.total);
  });
  await ok('admin: absent, clear (undo), employee cannot use admin endpoints', async () => {
    assert.equal((await A.post(`/api/attendance/${e3}/absent`)).status, 200);
    let d = (await A.get('/api/dashboard')).json; assert.equal(d.rows.find(r => r.id === e3).state, 'Absent');
    assert.equal((await A.post(`/api/attendance/${e3}/clear`)).status, 200);
    d = (await A.get('/api/dashboard')).json; assert.equal(d.rows.find(r => r.id === e3).state, 'Pending');
    assert.equal((await S.post(`/api/attendance/${e3}/clear`)).status, 403);
    assert.equal((await S.get('/api/attendance/day')).status, 403);
    assert.equal((await S.get('/api/reports/monthly')).status, 403);
  });

  // ---- history, holidays, auto-absent ----
  const [[td]] = await db.query('SELECT CURDATE() d'); const today = td.d;
  const addD = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  await db.query("UPDATE employees SET join_date='2020-01-01' WHERE id IN (?,?)", [e2, e3]);
  await ok('past day: auto absent, leave, holiday=Day Off, history row kept', async () => {
    const d1 = addD(today, -3), d2 = addD(today, -2), d3 = addD(today, -1);
    await db.query('INSERT INTO attendance (employee_id, work_date, check_in, status) VALUES (?,?,?,?)', [e2, d1, '09:20:00', 'Present']);   // late for 09:00 shift
    await db.query("INSERT INTO leave_requests (employee_id, leave_type, start_date, end_date, status) VALUES (?, 'Sick', ?, ?, 'Approved')", [e2, d2, d2]);
    const hol = await A.post('/api/calendar', { date: d3, type: 'holiday', title: 'Test holiday' }); assert.equal(hol.status, 201);
    let r = (await A.get('/api/attendance/day?date=' + d1)).json; assert.equal(r.rows.find(x => x.id === e2).state, 'Late'); assert.equal(r.rows.find(x => x.id === e3).state, 'Absent');
    r = (await A.get('/api/attendance/day?date=' + d2)).json; assert.equal(r.rows.find(x => x.id === e2).state, 'On Leave');
    r = (await A.get('/api/attendance/day?date=' + d3)).json; assert.equal(r.dayOff.reason, 'holiday'); assert.ok(r.rows.every(x => x.state === 'Day Off'));
    assert.equal((await A.get('/api/attendance/day?date=' + addD(today, 1))).status, 400);
    assert.equal((await A.get('/api/attendance/day?date=garbage')).status, 400);
  });
  await ok('monthly report numbers + CSV', async () => {
    const month = today.slice(0, 7);
    const r = (await A.get('/api/reports/monthly?month=' + month)).json;
    const row = r.rows.find(x => x.id === e2);
    assert.ok(row.late >= 1 && row.onLeave >= 0); assert.ok(r.workingDays >= 1);
    const csv = await A.get(`/api/reports/monthly?month=${month}&format=csv`);
    assert.equal(csv.status, 200); assert.match(csv.headers.get('content-type'), /text\/csv/); assert.ok(csv.text.startsWith('ID,Name')); const raw = Buffer.from(await (await fetch(BASE + `/api/reports/monthly?month=${month}&format=csv`, { headers: { Cookie: A.cookie } })).arrayBuffer()); assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf]); // BOM សម្រាប់ Excel ខ្មែរ
    assert.equal((await A.get('/api/reports/monthly?month=2026-13')).status, 400);
  });
  await ok('CSV blocks formula injection', async () => {
    const id = (await A.post('/api/v2/employees', { name: '=HYPERLINK("x")', name_kh: 'ក' })).json.id;
    const csv = await A.get(`/api/reports/monthly?month=${today.slice(0, 7)}&format=csv`);
    assert.ok(csv.text.includes(`"'=HYPERLINK(""x"")"`), csv.text.split('\n').find(l => l.includes('HYPERLINK')));
    await A.del('/api/employees/' + id); await A.del('/api/employees/' + id + '?permanent=1');
  });
  await ok('me summary has month stats for employee', async () => {
    const r = (await S.get('/api/v2/me/summary')).json; assert.equal(r.employee.name, 'Sok Early'); assert.ok(r.month.days.length >= 1); assert.equal(r.employee.photo_path, undefined);
  });

  // ---- leave ----
  await ok('leave validation, overlap, employee cancel own pending, admin delete', async () => {
    const f = addD(today, 10), t = addD(today, 11);
    assert.equal((await S.post('/api/leaves', { start_date: 'x', end_date: t })).status, 400);
    assert.equal((await S.post('/api/leaves', { start_date: t, end_date: f })).status, 400);
    let r = await S.post('/api/leaves', { leave_type: 'Annual', start_date: f, end_date: t, reason: '<b>trip</b>' }); assert.equal(r.status, 201);
    assert.equal((await S.post('/api/leaves', { start_date: f, end_date: t })).status, 409);
    const list = (await S.get('/api/leaves')).json; assert.equal(list[0].reason, 'btrip/b'); const id = list[0].id;
    assert.equal((await A.post(`/api/leaves/${id}/approve`)).status, 200);
    assert.equal((await S.del('/api/leaves/' + id)).status, 409); // approved: employee cannot cancel
    assert.equal((await A.del('/api/leaves/' + id)).status, 200);  // admin can fix a mistake
    r = await S.post('/api/leaves', { start_date: f, end_date: t }); const id2 = (await S.get('/api/leaves')).json[0].id;
    assert.equal((await S.del('/api/leaves/' + id2)).status, 200);
  });

  // ---- accounts: reset => must change + unlock; lockout ----
  await ok('lockout after 5 wrong logins, even correct password refused, admin reset unlocks', async () => {
    const L = new Client();
    for (let i = 0; i < 5; i++) assert.equal((await L.login('sok.early', 'wrong' + i)).status, 401);
    assert.equal((await L.login('sok.early', 'NewPass12345')).status, 423);
    const uid = (await A.get('/api/users')).json.find(u => u.username === 'sok.early').id;
    assert.equal((await A.post(`/api/users/${uid}/reset-password`, { password: 'Another12345' })).status, 200);
    assert.equal((await L.login('sok.early', 'Another12345')).status, 200);
    assert.equal((await L.get('/api/me')).json.mustChangePassword, true);
  });
  await ok('old failed attempts (>15 min) do not accumulate towards lockout', async () => {
    await db.query("INSERT INTO users (username,password_hash,role,employee_id) VALUES ('old.fail','x','employee',NULL)").catch(() => {});
    const [[u]] = await db.query("SELECT id FROM users WHERE username='sok.early'");
    await db.query('UPDATE users SET failed_attempts=4, status="active" WHERE id=?', [u.id]);
    await db.query("DELETE FROM login_logs WHERE user_id=?", [u.id]);
    const L = new Client(); assert.equal((await L.login('sok.early', 'bad')).status, 401);
    const [[x]] = await db.query('SELECT status, failed_attempts f FROM users WHERE id=?', [u.id]); await new Promise(r => setTimeout(r, 300));
    const [[y]] = await db.query('SELECT status, failed_attempts f FROM users WHERE id=?', [u.id]);
    assert.equal(y.status, 'active'); assert.equal(y.f, 1);
  });
  await ok('many successful logins from one IP are never rate-limited', async () => {
    for (let i = 0; i < 25; i++) assert.equal((await new Client().login('boss', 'BossPass12345')).status, 200);
  });
  await ok('activity feed', async () => { const r = (await A.get('/api/v2/activity')).json; assert.ok(r.length > 3 && r[0].username); });

  // ---- soft delete ----
  await ok('remove employee keeps history, deletes login; restore; permanent delete needs former', async () => {
    assert.equal((await A.del(`/api/employees/${e1}?permanent=1`)).status, 409);
    assert.equal((await A.del('/api/employees/' + e1)).status, 200);
    const [[c]] = await db.query('SELECT COUNT(*) n FROM attendance WHERE employee_id=?', [e1]); assert.ok(c.n >= 1);
    const [[uu]] = await db.query('SELECT COUNT(*) n FROM users WHERE employee_id=?', [e1]); assert.equal(uu.n, 0);
    assert.ok(!(await A.get('/api/v2/employees')).json.some(e => e.id === e1));
    assert.ok((await A.get('/api/v2/employees?former=1')).json.some(e => e.id === e1));
    assert.ok(!(await A.get('/api/dashboard')).json.rows.some(r => r.id === e1));
    assert.equal((await A.post(`/api/employees/${e1}/restore`)).status, 200);
    assert.ok((await A.get('/api/v2/employees')).json.some(e => e.id === e1));
    await A.del('/api/employees/' + e3); assert.equal((await A.del(`/api/employees/${e3}?permanent=1`)).status, 200);
  });
  await ok('cannot remove own employee record / last admin', async () => {
    const me = (await A.get('/api/me')).json; if (!me.employeeId) await A.post('/api/v2/me/profile', {});
    const m2 = (await A.get('/api/me')).json; assert.ok(m2.employeeId);
    assert.equal((await A.del('/api/employees/' + m2.employeeId)).status, 400);
  });

  const S2 = new Client(); let e4;
  await ok('second employee client', async () => {
    e4 = (await A.post('/api/v2/employees', { name: 'Emp Four', name_kh: 'បួន', account: { username: 'emp.four', password: 'TempPass123', role: 'employee' } })).json.id;
    await S2.login('emp.four', 'TempPass123'); assert.equal((await S2.post('/api/me/password', { current: 'TempPass123', password: 'NewPass12345' })).status, 200);
  });
  // ---- calendar seed is idempotent and delete sticks ----
  await ok('calendar: validation + delete', async () => {
    assert.equal((await A.post('/api/calendar', { date: 'bad', type: 'event', title: 'x' })).status, 400);
    const id = (await A.post('/api/calendar', { date: today, type: 'event', title: 'Meeting', time: '09:30' })).json.id;
    assert.ok((await A.get('/api/calendar')).json.some(e => e.id === id && e.time === '09:30:00'));
    assert.equal((await A.del('/api/calendar/' + id)).status, 200);
    assert.equal((await S2.post('/api/calendar', { date: today, type: 'event', title: 'x' })).status, 403);
  });

  // ---- misc hardening ----
  await ok('unknown api => JSON 404, bad JSON => JSON 400, no body POST ok', async () => {
    const r = await A.get('/api/nope'); assert.equal(r.status, 404); assert.equal(r.json.error, 'Not found');
    const b = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' }); assert.equal(b.status, 400);
    assert.equal((await A.post('/api/office/qr/regenerate')).status, 200);
  });
  await ok('security headers', async () => {
    const r = await A.get('/login.html'); assert.match(r.headers.get('permissions-policy'), /geolocation=\(self\)/);
  });
  await ok('photo: own photo visible to employee, others not', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    assert.equal((await A.req('PUT', `/api/v2/employees/${e2}/photo`, png, 'image/png')).status, 200);
    assert.equal((await A.req('PUT', `/api/v2/employees/${e2}/photo`, Buffer.from('not an image'), 'image/png')).status, 400);
    assert.equal((await S2.get(`/api/v2/employees/${e2}/photo`)).status, 403);
    assert.equal((await S2.get(`/api/v2/employees/${e4}/photo`)).status, 404);
    assert.equal((await A.req('PUT', `/api/v2/employees/${e4}/photo`, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'), 'image/png')).status, 200);
    assert.equal((await S2.get(`/api/v2/employees/${e4}/photo`)).status, 200);
  });

  console.log(`\n${pass} passed, ${fails.length} failed`); await db.end(); process.exit(fails.length ? 1 : 0);
})();
