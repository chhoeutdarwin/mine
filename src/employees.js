// Phase 1: បុគ្គលិកព័ត៌មានពេញលេញ (ដាក់ក្បែរ server.js)
module.exports = (app, db, { wrap, adminOnly }) => {
  const COLS = ['name','name_kh','position','email','phone','department_id','join_date','dob','national_id',
    'address','gender','employment_type','work_schedule','emergency_name','emergency_relation','emergency_phone'];
  const read = body => COLS.map(c => String(body[c] ?? '').replace(/[<>]/g, '').trim() || null);
  const valid = v => v[0] && v[1]; // name និង name_kh

  app.get('/api/v2/employees', adminOnly, wrap(async (req, res) => {
    const [rows] = await db.query(`SELECT id, ${COLS.join(', ')} FROM employees ORDER BY id`);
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
    const [days] = await db.query(
      "SELECT work_date, check_in FROM attendance WHERE employee_id = ? AND check_in IS NOT NULL AND work_date >= DATE_FORMAT(CURDATE(), '%Y-%m-01')", [id]);
    const [leave] = await db.query(
      "SELECT leave_type, start_date, end_date FROM leave_requests WHERE employee_id = ? AND status = 'Approved' AND YEAR(start_date) = YEAR(CURDATE())", [id]);
    res.json({
      employee,
      days: days.map(d => ({ date: d.work_date, late: d.check_in > req.user.lateAfter })),
      leave,
    });
  }));
};