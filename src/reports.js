// វត្តមានតាមថ្ងៃ, ផ្ទាំង Dashboard, ចំណាត់ការ ៧ ថ្ងៃធ្វើការ, របាយការណ៍ប្រចាំខែ (JSON/CSV)
const { validDate, validMonth, addDays, lastDayOfMonth, leftEarly, workedHours } = require('./rules');

module.exports = (app, db, { wrap, adminOnly, isAdmin, rules, httpError, today, holidayMap, LATE_AFTER }) => {
  const START = 'COALESCE(e.join_date, DATE(e.created_at))'; // ថ្ងៃចាប់ផ្តើមធ្វើការ (បើគ្មាន join_date ប្រើថ្ងៃបង្កើត)

  // បុគ្គលិកទាំងអស់ + ស្ថានភាពរបស់ខ្លួនក្នុងថ្ងៃ date
  async function dayRows(date, todayStr, { employeeId = null } = {}) {
    const hol = await holidayMap(date, date);
    const reason = rules.dayOffReason(date, hol);
    const past = date < todayStr;
    const [rows] = await db.query(
      `SELECT e.id, e.name, e.name_kh, e.position, e.department_id, e.work_schedule,
              a.check_in, a.check_out, a.check_in_method, a.check_in_dist, a.check_out_method, a.check_out_dist,
              a.status AS a_status,
              EXISTS (SELECT 1 FROM leave_requests l WHERE l.employee_id = e.id AND l.status = 'Approved'
                      AND ? BETWEEN l.start_date AND l.end_date) AS on_leave
       FROM employees e
       LEFT JOIN attendance a ON a.employee_id = e.id AND a.work_date = ?
       WHERE ((e.is_active = 1 AND ${START} <= ?) ${past ? 'OR a.id IS NOT NULL' : ''})
       ${employeeId ? 'AND e.id = ?' : ''}
       ORDER BY e.name`,
      employeeId ? [date, date, date, employeeId] : [date, date, date]);
    return {
      date, dayOff: reason ? { reason, name: hol.get(date) || null } : null,
      rows: rows.map(r => ({
        id: r.id, name: r.name, name_kh: r.name_kh, position: r.position, department_id: r.department_id,
        work_schedule: r.work_schedule, work_date: date,
        check_in: r.check_in, check_out: r.check_out,
        check_in_method: r.check_in_method, check_in_dist: r.check_in_dist,
        check_out_method: r.check_out_method, check_out_dist: r.check_out_dist,
        hours: workedHours(r.check_in, r.check_out), early: leftEarly(r.check_out, r.work_schedule),
        state: rules.stateOf({
          checkIn: r.check_in, markedAbsent: r.a_status === 'Absent', onLeave: !!r.on_leave,
          dayOff: !!reason, past, schedule: r.work_schedule,
        }),
      })),
    };
  }

  // ៧ ថ្ងៃធ្វើការចុងក្រោយ (រំលងថ្ងៃឈប់): ចំនួនទាន់ពេល/យឺតក្នុងមួយថ្ងៃ
  async function weekSummary(todayStr) {
    const from = addDays(todayStr, -45);
    const hol = await holidayMap(from, todayStr);
    const days = [];
    for (let d = todayStr; days.length < 7 && d >= from; d = addDays(d, -1))
      if (!rules.dayOffReason(d, hol)) days.unshift(d);
    if (!days.length) return [];
    const [rows] = await db.query(
      `SELECT a.work_date, a.check_in, e.work_schedule FROM attendance a JOIN employees e ON e.id = a.employee_id
       WHERE a.check_in IS NOT NULL AND a.work_date BETWEEN ? AND ?`, [days[0], todayStr]);
    const out = days.map(date => ({ date, onTime: 0, late: 0 }));
    const idx = new Map(out.map(o => [o.date, o]));
    for (const r of rows) {
      const o = idx.get(r.work_date);
      if (o) rules.isLate(r.check_in, r.work_schedule) ? o.late++ : o.onTime++;
    }
    return out;
  }

  // របាយការណ៍ខែ month ("YYYY-MM") សម្រាប់បុគ្គលិកទាំងអស់ (ឬម្នាក់ ជាមួយ withDays)
  // ថ្ងៃកន្លងទៅដែលគ្មានការចុះ គ្មានច្បាប់ ហើយមិនមែនថ្ងៃឈប់ = អវត្តមាន (គណនាស្វ័យប្រវត្តិ)
  async function monthReport(month, { employeeId = null, withDays = false } = {}) {
    const todayStr = await today();
    const first = month + '-01', last = lastDayOfMonth(month);
    const upto = last < todayStr ? last : todayStr;
    const days = [];
    for (let d = first; d <= upto; d = addDays(d, 1)) days.push(d);
    const hol = await holidayMap(first, last);
    const dayOff = new Map(days.map(d => [d, rules.dayOffReason(d, hol)]));
    const workingDays = days.filter(d => !dayOff.get(d)).length;

    const [emps] = await db.query(
      `SELECT e.id, e.name, e.name_kh, e.position, e.department_id, e.work_schedule, e.is_active, ${START} AS start_date
       FROM employees e ${employeeId ? 'WHERE e.id = ?' : ''} ORDER BY e.name`, employeeId ? [employeeId] : []);
    const [att] = await db.query(
      'SELECT employee_id, work_date, check_in, check_out, status FROM attendance WHERE work_date BETWEEN ? AND ?', [first, last]);
    const [lv] = await db.query(
      "SELECT employee_id, start_date, end_date FROM leave_requests WHERE status = 'Approved' AND start_date <= ? AND end_date >= ?", [last, first]);
    const attBy = new Map(), lvBy = new Map();
    for (const a of att) { if (!attBy.has(a.employee_id)) attBy.set(a.employee_id, new Map()); attBy.get(a.employee_id).set(a.work_date, a); }
    for (const l of lv) { if (!lvBy.has(l.employee_id)) lvBy.set(l.employee_id, []); lvBy.get(l.employee_id).push(l); }

    const rows = [];
    for (const e of emps) {
      const recs = attBy.get(e.id) || new Map(), leaves = lvBy.get(e.id) || [];
      if (!employeeId && !e.is_active && !recs.size) continue;          // អតីតបុគ្គលិកគ្មានប្រវត្តិក្នុងខែនេះ
      if (!employeeId && e.start_date > last && !recs.size) continue;   // មិនទាន់ចាប់ផ្តើម
      const c = { present: 0, late: 0, onLeave: 0, absent: 0, pending: 0, extra: 0, expected: 0, hours: 0, early: 0, missedOut: 0 };
      const perDay = [];
      for (const d of days) {
        const rec = recs.get(d), off = dayOff.get(d);
        if (e.start_date > d && !rec) { if (withDays) perDay.push({ date: d, state: 'N/A' }); continue; }
        const state = rules.stateOf({
          checkIn: rec && rec.check_in, markedAbsent: !!rec && rec.status === 'Absent',
          onLeave: leaves.some(l => l.start_date <= d && d <= l.end_date),
          dayOff: !!off, past: d < todayStr, schedule: e.work_schedule,
        });
        if (rec && rec.check_in) {
          c.hours += workedHours(rec.check_in, rec.check_out);
          if (leftEarly(rec.check_out, e.work_schedule)) c.early++;
          if (!rec.check_out && d < todayStr) c.missedOut++;
        }
        if (withDays) perDay.push({ date: d, state });
        if (off) { if (state === 'Present' || state === 'Late') c.extra++; continue; } // ធ្វើការថ្ងៃឈប់ = បន្ថែម
        c.expected++;
        if (state === 'Present') c.present++;
        else if (state === 'Late') c.late++;
        else if (state === 'On Leave') c.onLeave++;
        else if (state === 'Absent') c.absent++;
        else c.pending++;
      }
      const base = c.expected - c.onLeave - c.pending; // ថ្ងៃដែលត្រូវមកធ្វើការពិតប្រាកដ
      rows.push({
        id: e.id, name: e.name, name_kh: e.name_kh, position: e.position, department_id: e.department_id,
        active: !!e.is_active, workingDays: c.expected, present: c.present, late: c.late, onLeave: c.onLeave,
        absent: c.absent, pending: c.pending, extra: c.extra,
        hours: Math.round(c.hours * 10) / 10, early: c.early, missedOut: c.missedOut,
        rate: base > 0 ? Math.round(((c.present + c.late) / base) * 100) : null,
        ...(withDays ? { days: perDay } : {}),
      });
    }
    return { month, from: first, to: upto, workingDays, rows };
  }

  // ----- API -----
  // វត្តមានថ្ងៃនេះ: Admin ឃើញទាំងអស់ / បុគ្គលិកឃើញតែខ្លួន
  app.get('/api/attendance', wrap(async (req, res) => {
    const d = await today();
    const r = await dayRows(d, d, isAdmin(req) ? {} : { employeeId: req.user.employeeId || -1 });
    res.json(r.rows.map(x => ({ ...x, dayOff: r.dayOff })));
  }));

  // វត្តមានថ្ងៃណាមួយ (មើលប្រវត្តិ) — Admin ប៉ុណ្ណោះ
  app.get('/api/attendance/day', adminOnly, wrap(async (req, res) => {
    const t = await today();
    const date = req.query.date || t;
    if (!validDate(date) || date > t) throw httpError(400, 'Choose a valid date (not in the future)', 'BAD_DATE');
    res.json(await dayRows(date, t));
  }));

  app.get('/api/dashboard', adminOnly, wrap(async (req, res) => {
    const t = await today();
    const { rows, dayOff } = await dayRows(t, t);
    const [[p]] = await db.query(
      "SELECT COUNT(*) AS n FROM leave_requests l JOIN employees e ON e.id = l.employee_id WHERE l.status = 'Pending' AND e.is_active = 1");
    const counts = { Present: 0, Late: 0, 'On Leave': 0, Pending: 0, Absent: 0, 'Day Off': 0 };
    let checkedOut = 0;
    for (const r of rows) { counts[r.state]++; if (r.check_out) checkedOut++; }
    res.json({ today: t, total: rows.length, counts, checkedOut, pendingLeaves: p.n, lateAfter: LATE_AFTER,
      dayOff, week: await weekSummary(t), rows });
  }));

  app.get('/api/reports/monthly', adminOnly, wrap(async (req, res) => {
    const month = req.query.month || (await today()).slice(0, 7);
    if (!validMonth(month)) throw httpError(400, 'Choose a valid month', 'BAD_MONTH');
    const rep = await monthReport(month);
    if (req.query.format !== 'csv') return res.json(rep);
    // CSV: ដាក់ ' ពីមុខតម្លៃដែលចាប់ផ្តើមដោយ = + - @ ការពារ formula injection ក្នុង Excel
    const cell = v => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const head = ['ID', 'Name', 'Name (Khmer)', 'Position', 'Working days', 'On time', 'Late', 'On leave', 'Absent', 'Worked on day off', 'Attendance %', 'Hours worked', 'Left early', 'No check-out'];
    const lines = [head, ...rep.rows.map(r => ['ST-' + String(r.id).padStart(4, '0'), r.name, r.name_kh, r.position,
      r.workingDays, r.present, r.late, r.onLeave, r.absent, r.extra, r.rate === null ? '' : r.rate, r.hours, r.early, r.missedOut])];
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="attendance-${month}.csv"` });
    res.send('\ufeff' + lines.map(l => l.map(cell).join(',')).join('\r\n'));
  }));

  return { dayRows, monthReport };
};