// Phase 1: បុគ្គលិកព័ត៌មានពេញលេញ (ដាក់ក្បែរ server.js)
module.exports = (app, db, { wrap, adminOnly, rules }) => {
  const COLS = ['name','name_kh','position','email','phone','department_id','join_date','dob','national_id',
    'address','gender','employment_type','work_schedule','emergency_name','emergency_relation','emergency_phone'];
  const read = body => COLS.map(c => String(body[c] ?? '').replace(/[<>]/g, '').trim() || null);
  const valid = v => v[0] && v[1]; // name និង name_kh

  app.get('/api/v2/employees', adminOnly, wrap(async (req, res) => {
    const [rows] = await db.query(`SELECT id, ${COLS.join(', ')} FROM employees WHERE active = 1 ORDER BY id`);
    res.json(rows);
  }));

  app.post('/api/v2/employees', adminOnly, wrap(async (req, res) => {
    const v = read(req.body);
    if (!valid(v)) return res.status(400).json({ error: 'Name required' });
    // column ដែលទទេ ទុកឲ្យ database ដាក់ default
    const used = COLS.map((c, i) => [c, v[i]]).filter(x => x[1] !== null);
    const [r] = await db.query(`INSERT INTO employees (${used.map(x => x[0])}) VALUES (?)`, [used.map(x => x[1])]);
    res.status(201).json({ id: r.insertId });
  }));

  app.put('/api/v2/employees/:id', adminOnly, wrap(async (req, res) => {
    const v = read(req.body);
    if (!valid(v)) return res.status(400).json({ error: 'Name required' });
    await db.query(`UPDATE employees SET ${COLS.map(c => c + '=?')} WHERE id=?`, [...v, req.params.id]);
    res.json({ ok: true });
  }));

  app.get('/api/v2/users', adminOnly, wrap(async (req, res) => {
    const [rows] = await db.query('SELECT id, username, role, employee_id, status, last_login_at FROM users ORDER BY id');
    res.json(rows);
  }));

  app.post('/api/v2/users/:id/unlock', adminOnly, wrap(async (req, res) => {
    await db.query("UPDATE users SET status='active', failed_attempts=0 WHERE id=?", [req.params.id]);
    res.json({ ok: true });
  }));

  // ព័ត៌មានផ្ទាល់ខ្លួន: profile, វត្តមានខែនេះ, ច្បាប់ដែលបានប្រើក្នុងឆ្នាំនេះ (admin និង employee)
  app.get('/api/v2/me/summary', wrap(async (req, res) => {
    const id = req.user.employeeId;
    if (!id) return res.json({ employee: null });
    const [[employee]] = await db.query(
      `SELECT e.*, d.name_en AS dept_en, d.name_kh AS dept_kh FROM employees e
       LEFT JOIN departments d ON d.id = e.department_id WHERE e.id = ?`, [id]);
    // "late" uses the same rule as the dashboard (the employee's own schedule, no lateness on days off)
    const [days] = await db.query(
      `SELECT a.work_date, ${rules.isLateSql('a', 'e')} AS late
       FROM attendance a JOIN employees e ON e.id = a.employee_id
       WHERE a.employee_id = ? AND a.check_in IS NOT NULL AND a.work_date >= DATE_FORMAT(CURDATE(), '%Y-%m-01')`, [id]);
    const [leave] = await db.query(
      "SELECT leave_type, start_date, end_date FROM leave_requests WHERE employee_id = ? AND status = 'Approved' AND YEAR(start_date) = YEAR(CURDATE())", [id]);
    const [hol] = await db.query(
      "SELECT event_date FROM calendar_events WHERE type = 'holiday' AND YEAR(event_date) = YEAR(CURDATE())");
    res.json({
      employee,
      days: days.map(d => ({ date: d.work_date, late: Number(d.late) === 1 })),
      leave,
      holidays: hol.map(h => h.event_date),
    });
  }));

  // កែព័ត៌មានផ្ទាល់ខ្លួន (admin)។ បើ account នេះមិនទាន់ភ្ជាប់នឹងបុគ្គលិក (ឧ. admin ដែលបង្កើតដោយ create-admin)
  // នឹងបង្កើតកំណត់ត្រាបុគ្គលិកថ្មី ហើយភ្ជាប់ឲ្យស្វ័យប្រវត្តិ។ កែតែ field ដែលផ្ញើមក (body ទទេ = គ្រាន់តែបង្កើត/ភ្ជាប់)
  const MINE = { name: 100, name_kh: 100, email: 150, phone: 20, national_id: 20, address: 255, dob: 10 };
  app.post('/api/v2/me/profile', adminOnly, wrap(async (req, res) => {
    const b = req.body || {};
    const vals = {};
    for (const [k, max] of Object.entries(MINE)) {
      if (b[k] === undefined) continue;
      const v = String(b[k] ?? '').replace(/[<>]/g, '').trim() || null;
      if (v && v.length > max) return res.status(400).json({ error: `${k} is too long (max ${max})` });
      vals[k] = v;
    }
    if ('name' in vals && !vals.name) return res.status(400).json({ error: 'Name in Latin is required' });
    if (vals.dob && (!/^\d{4}-\d{2}-\d{2}$/.test(vals.dob) || isNaN(Date.parse(vals.dob))))
      return res.status(400).json({ error: 'Invalid date of birth' });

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