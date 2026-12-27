// បុគ្គលិក (បន្ថែម/កែ/ឈប់ធ្វើការ/ស្តារ/លុបអចិន្ត្រៃយ៍), គណនី v2, profile ផ្ទាល់ខ្លួន, សង្ខេបប្រចាំខែ
const { SCHEDULES, validDate, validMonth } = require('./rules');

module.exports = (app, db, ctx) => {
  const { wrap, adminOnly, httpError, createUser, dropPhoto, monthReport, today, USERNAME_RE } = ctx;
  const COLS = ['name', 'name_kh', 'position', 'email', 'phone', 'department_id', 'join_date', 'dob', 'national_id',
    'address', 'gender', 'employment_type', 'work_schedule', 'emergency_name', 'emergency_relation', 'emergency_phone', 'base_salary'];
  const MAXLEN = { name: 100, name_kh: 100, position: 100, email: 150, phone: 20, national_id: 20, address: 255,
    emergency_name: 100, emergency_relation: 30, emergency_phone: 20 };
  const ENUMS = { gender: ['M', 'F'], employment_type: ['Full-time', 'Part-time', 'Contract', 'Intern'], work_schedule: SCHEDULES };

  // អានតម្លៃពី body: យកតែ field ដែលផ្ញើមក, សម្អាត < >, ពិនិត្យប្រវែង/ប្រភេទ
  async function readBody(body, { create }) {
    const out = {};
    for (const c of COLS) {
      if (!(c in body)) continue;
      let v = String(body[c] ?? '').replace(/[<>]/g, '').trim() || null;
      if (v !== null) {
        if (MAXLEN[c] && v.length > MAXLEN[c]) throw httpError(400, `${c} is too long (max ${MAXLEN[c]})`, 'TOO_LONG');
        if (ENUMS[c] && !ENUMS[c].includes(v)) throw httpError(400, `Bad ${c}`, 'BAD_VALUE');
        if ((c === 'join_date' || c === 'dob') && !validDate(v)) throw httpError(400, `Bad date: ${c}`, 'BAD_DATE');
        if (c === 'base_salary') {
          v = Number(String(v).replace(/,/g, ''));
          if (!Number.isFinite(v) || v < 0 || v > 1000000) throw httpError(400, 'Salary must be a number between 0 and 1,000,000', 'BAD_SALARY');
          v = Math.round(v * 100) / 100;
        }
        if (c === 'email' && !/^\S+@\S+\.\S+$/.test(v)) throw httpError(400, 'Email is not valid', 'BAD_EMAIL');
        if ((c === 'phone' || c === 'emergency_phone') && !/^[0-9+\-\s()]{6,20}$/.test(v)) throw httpError(400, 'Phone number is not valid', 'BAD_PHONE');
        if (c === 'department_id') {
          v = Number(v);
          const [d] = await db.query('SELECT id FROM departments WHERE id = ?', [v]);
          if (!d.length) throw httpError(400, 'Department not found', 'BAD_DEPT');
        }
      }
      out[c] = v;
    }
    if (create ? !(out.name && out.name_kh) : ('name' in out && !out.name) || ('name_kh' in out && !out.name_kh))
      throw httpError(400, 'Name required', 'NAME_REQUIRED');
    return out;
  }

  // បញ្ជីបុគ្គលិក: លំនាំដើម = កំពុងធ្វើការ។ ?former=1 = អតីតបុគ្គលិក
  app.get('/api/v2/employees', adminOnly, wrap(async (req, res) => {
    const former = req.query.former === '1';
    const [rows] = await db.query(
      `SELECT id, ${COLS.join(', ')}, left_date FROM employees WHERE is_active = ? ORDER BY id`, [former ? 0 : 1]);
    res.json(rows);
  }));

  // បន្ថែមបុគ្គលិក (ជាមួយគណនី login ជាជម្រើស ក្នុង transaction តែមួយ)
  app.post('/api/v2/employees', adminOnly, wrap(async (req, res) => {
    const v = await readBody(req.body, { create: true });
    const acc = req.body.account && typeof req.body.account === 'object' ? req.body.account : null;
    if (acc && !USERNAME_RE.test(acc.username || '')) throw httpError(400, 'Username: 3-30 characters (letters, numbers, . _ -)', 'BAD_USERNAME');
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const keys = Object.keys(v);
      const [r] = await conn.query(`INSERT INTO employees (${keys.join(', ')}) VALUES (?)`, [keys.map(k => v[k])]);
      if (acc) await createUser(conn, { username: acc.username, password: acc.password, role: acc.role, employeeId: r.insertId });
      await conn.commit();
      res.status(201).json({ id: r.insertId, account: !!acc });
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  }));

  app.put('/api/v2/employees/:id', adminOnly, wrap(async (req, res) => {
    const id = Number(req.params.id);
    const [[cur]] = await db.query('SELECT id FROM employees WHERE id = ?', [id]);
    if (!cur) throw httpError(404, 'Employee not found', 'NO_EMPLOYEE');
    const v = await readBody(req.body, { create: false });
    const keys = Object.keys(v);
    if (keys.length) await db.query(`UPDATE employees SET ${keys.map(k => k + '=?').join(', ')} WHERE id = ?`, [...keys.map(k => v[k]), id]);
    res.json({ ok: true });
  }));

  // "លុប" = ឈប់ធ្វើការ: រក្សាប្រវត្តិវត្តមាន/ច្បាប់ទាំងអស់ លុបតែគណនី login។ ?permanent=1 = លុបពិតប្រាកដ (ត្រូវឈប់ធ្វើការជាមុន)
  app.delete('/api/employees/:id', adminOnly, wrap(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) throw httpError(400, 'Bad employee id', 'BAD_ID');
    if (id === req.user.employeeId) throw httpError(400, 'You cannot remove your own employee record', 'SELF');
    const [[e]] = await db.query('SELECT id, is_active, photo_path FROM employees WHERE id = ?', [id]);
    if (!e) throw httpError(404, 'Employee not found', 'NO_EMPLOYEE');
    if (req.query.permanent === '1') {
      if (e.is_active) throw httpError(409, 'Remove the employee first, then delete permanently', 'NOT_FORMER');
      await db.query('DELETE FROM employees WHERE id = ?', [id]); // attendance + leave លុបតាម CASCADE
      await dropPhoto(e.photo_path);
      return res.json({ ok: true });
    }
    const [accs] = await db.query('SELECT role FROM users WHERE employee_id = ?', [id]);
    if (accs.some(a => a.role === 'admin')) {
      const [[n]] = await db.query("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND (employee_id IS NULL OR employee_id <> ?)", [id]);
      if (!n.n) throw httpError(400, 'Keep at least one admin', 'LAST_ADMIN');
    }
    await db.query('DELETE FROM users WHERE employee_id = ?', [id]);
    await db.query("UPDATE leave_requests SET status = 'Rejected' WHERE employee_id = ? AND status = 'Pending'", [id]);
    await db.query('UPDATE employees SET is_active = 0, left_date = CURDATE() WHERE id = ?', [id]);
    res.json({ ok: true });
  }));

  app.post('/api/employees/:id/restore', adminOnly, wrap(async (req, res) => {
    const [r] = await db.query('UPDATE employees SET is_active = 1, left_date = NULL WHERE id = ?', [req.params.id]);
    if (!r.affectedRows) throw httpError(404, 'Employee not found', 'NO_EMPLOYEE');
    res.json({ ok: true });
  }));

  app.get('/api/v2/users', adminOnly, wrap(async (req, res) => {
    const [rows] = await db.query('SELECT id, username, role, employee_id, status, last_login_at, must_change_password FROM users ORDER BY id');
    res.json(rows);
  }));

  app.post('/api/v2/users/:id/unlock', adminOnly, wrap(async (req, res) => {
    await db.query("UPDATE users SET status='active', failed_attempts=0 WHERE id=?", [req.params.id]);
    res.json({ ok: true });
  }));

  // ព័ត៌មានផ្ទាល់ខ្លួន: profile + វត្តមានខែនេះ (?month=YYYY-MM) + ច្បាប់ដែលបានប្រើក្នុងឆ្នាំនេះ (admin និង employee)
  app.get('/api/v2/me/summary', wrap(async (req, res) => {
    const id = req.user.employeeId;
    if (!id) return res.json({ employee: null });
    const month = validMonth(req.query.month) ? req.query.month : (await today()).slice(0, 7);
    const [[employee]] = await db.query(
      `SELECT e.*, d.name_en AS dept_en, d.name_kh AS dept_kh FROM employees e
       LEFT JOIN departments d ON d.id = e.department_id WHERE e.id = ?`, [id]);
    delete employee.photo_path; delete employee.base_salary; // ប្រាក់ខែ: Admin ប៉ុណ្ណោះ
    const [leave] = await db.query(
      "SELECT leave_type, start_date, end_date FROM leave_requests WHERE employee_id = ? AND status = 'Approved' AND YEAR(start_date) = YEAR(CURDATE())", [id]);
    const rep = await monthReport(month, { employeeId: id, withDays: true });
    res.json({ employee, leave, month: { month, workingDays: rep.workingDays, ...(rep.rows[0] || {}) } });
  }));

  // កែព័ត៌មានផ្ទាល់ខ្លួន (admin)។ បើគណនីនេះមិនទាន់ភ្ជាប់នឹងបុគ្គលិក នឹងបង្កើតកំណត់ត្រាថ្មី ហើយភ្ជាប់ឲ្យស្វ័យប្រវត្តិ
  const MINE = { name: 100, name_kh: 100, email: 150, phone: 20, national_id: 20, address: 255, dob: 10 };
  app.post('/api/v2/me/profile', adminOnly, wrap(async (req, res) => {
    const b = req.body || {};
    const vals = {};
    for (const [k, max] of Object.entries(MINE)) {
      if (b[k] === undefined) continue;
      const v = String(b[k] ?? '').replace(/[<>]/g, '').trim() || null;
      if (v && v.length > max) throw httpError(400, `${k} is too long (max ${max})`, 'TOO_LONG');
      vals[k] = v;
    }
    if ('name' in vals && !vals.name) throw httpError(400, 'Name in Latin is required', 'NAME_REQUIRED');
    if (vals.dob && !validDate(vals.dob)) throw httpError(400, 'Invalid date of birth', 'BAD_DATE');
    if (vals.email && !/^\S+@\S+\.\S+$/.test(vals.email)) throw httpError(400, 'Email is not valid', 'BAD_EMAIL');

    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [[u]] = await conn.query('SELECT employee_id FROM users WHERE id = ? FOR UPDATE', [req.user.id]);
      let empId = u && u.employee_id;
      if (!empId) {
        const [r] = await conn.query('INSERT INTO employees (name) VALUES (?)', [vals.name || req.user.username]);
        empId = r.insertId;
        await conn.query('UPDATE users SET employee_id = ? WHERE id = ?', [empId, req.user.id]);
      }
      const keys = Object.keys(vals);
      if (keys.length)
        await conn.query(`UPDATE employees SET ${keys.map(k => k + '=?').join(', ')} WHERE id = ?`,
          [...keys.map(k => vals[k]), empId]);
      await conn.commit();
      res.json({ ok: true, employeeId: empId });
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  }));
};