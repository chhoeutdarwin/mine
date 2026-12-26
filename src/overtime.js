'use strict';
// ថែមម៉ោង (Overtime): បុគ្គលិកស្នើ => Admin អនុម័ត។ ថ្ងៃធម្មតា ×1.5, ថ្ងៃឈប់/បុណ្យ ×2 (តាមច្បាប់ការងារកម្ពុជា)
const { validDate, addDays, validMonth, lastDayOfMonth } = require('./rules');

const MAX_DAY = Number(process.env.OT_MAX_HOURS_DAY) || 4;      // ម៉ោង/ថ្ងៃ
const MAX_MONTH = Number(process.env.OT_MAX_HOURS_MONTH) || 40; // ម៉ោង/ខែ
const BACKDATE = Number(process.env.OT_BACKDATE_DAYS) || 7;     // ស្នើថយក្រោយបានប៉ុន្មានថ្ងៃ

module.exports = (app, db, { wrap, adminOnly, isAdmin, rules, httpError, today, holidayMap }) => {
  const rate = (date, hol) => (rules.dayOffReason(date, hol) ? 2 : 1.5);

  app.get('/api/overtime', wrap(async (req, res) => {
    const month = validMonth(req.query.month) ? req.query.month : null;
    const where = [], args = [];
    if (!isAdmin(req)) { where.push('o.employee_id = ?'); args.push(req.user.employeeId); }
    if (month) { where.push('o.work_date BETWEEN ? AND ?'); args.push(month + '-01', lastDayOfMonth(month)); }
    const [rows] = await db.query(
      `SELECT o.id, o.employee_id, e.name, e.work_schedule, o.work_date, o.hours, o.reason, o.status,
              a.check_in, a.check_out
       FROM overtime_requests o JOIN employees e ON e.id = o.employee_id
       LEFT JOIN attendance a ON a.employee_id = o.employee_id AND a.work_date = o.work_date
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY o.work_date DESC, o.id DESC LIMIT 500`, args);
    const hol = rows.length ? await holidayMap(rows[rows.length - 1].work_date, rows[0].work_date) : new Map();
    res.json(rows.map(r => ({ ...r, rate: rate(r.work_date, hol) })));
  }));

  app.post('/api/overtime', wrap(async (req, res) => {
    const b = req.body || {};
    const empId = isAdmin(req) ? Number(b.employee_id) : req.user.employeeId;
    const hours = Number(b.hours);
    if (!empId || !validDate(b.work_date)) throw httpError(400, 'Fill all fields', 'MISSING');
    if (!(hours >= 0.5 && hours <= MAX_DAY) || (hours * 2) % 1 !== 0) throw httpError(400, `Overtime must be 0.5 to ${MAX_DAY} hours, in steps of 0.5`, 'BAD_HOURS');
    const t0 = await today();
    if (!isAdmin(req) && (b.work_date < addDays(t0, -BACKDATE) || b.work_date > addDays(t0, 14)))
      throw httpError(400, `Overtime date must be within the last ${BACKDATE} days or the next 14 days`, 'BAD_DATE');
    const [[emp]] = await db.query('SELECT id FROM employees WHERE id = ? AND is_active = 1', [empId]);
    if (!emp) throw httpError(400, 'Employee not found', 'NO_EMPLOYEE');
    const [[lv]] = await db.query("SELECT 1 AS x FROM leave_requests WHERE employee_id = ? AND status = 'Approved' AND ? BETWEEN start_date AND end_date LIMIT 1", [empId, b.work_date]);
    if (lv) throw httpError(409, 'The employee is on approved leave that day', 'ON_LEAVE');
    const month = b.work_date.slice(0, 7);
    const [[m]] = await db.query("SELECT COALESCE(SUM(hours),0) AS h FROM overtime_requests WHERE employee_id = ? AND status <> 'Rejected' AND work_date BETWEEN ? AND ?",
      [empId, month + '-01', lastDayOfMonth(month)]);
    if (Number(m.h) + hours > MAX_MONTH) throw httpError(400, `Monthly overtime limit is ${MAX_MONTH} hours (${m.h} already requested)`, 'MONTH_LIMIT');
    const reason = String(b.reason || '').replace(/[<>]/g, '').trim().slice(0, 255);
    if (!reason) throw httpError(400, 'Please give a reason', 'MISSING');
    try {
      await db.query('INSERT INTO overtime_requests (employee_id, work_date, hours, reason) VALUES (?,?,?,?)', [empId, b.work_date, hours, reason]);
    } catch (e) { if (e.code === 'ER_DUP_ENTRY') throw httpError(409, 'You already have an overtime request for that day', 'DUPLICATE'); throw e; }
    res.status(201).json({ ok: true });
  }));

  app.post('/api/overtime/:id/:action', adminOnly, wrap(async (req, res) => {
    const st = { approve: 'Approved', reject: 'Rejected' }[req.params.action];
    if (!st) throw httpError(400, 'Bad action', 'BAD_ACTION');
    const [r] = await db.query("UPDATE overtime_requests SET status = ?, decided_by = ? WHERE id = ? AND status = 'Pending'", [st, req.user.id, req.params.id]);
    if (!r.affectedRows) throw httpError(409, 'This request was already decided', 'DECIDED');
    res.json({ ok: true });
  }));

  app.delete('/api/overtime/:id', wrap(async (req, res) => {
    const [[o]] = await db.query('SELECT employee_id, status FROM overtime_requests WHERE id = ?', [req.params.id]);
    if (!o) throw httpError(404, 'Request not found', 'NOT_FOUND');
    if (!isAdmin(req)) {
      if (o.employee_id !== req.user.employeeId) throw httpError(403, 'Not allowed', 'FORBIDDEN');
      if (o.status !== 'Pending') throw httpError(409, 'Only pending requests can be cancelled', 'DECIDED');
    }
    await db.query('DELETE FROM overtime_requests WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
  }));
};