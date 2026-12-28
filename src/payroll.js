'use strict';
// បូកប្រាក់ខែ (Payroll) — Admin ប៉ុណ្ណោះ។ ប្រាក់ខែគោល ÷ ថ្ងៃធ្វើការពេញខែ = ប្រាក់ក្នុងមួយថ្ងៃ
// កាត់: អវត្តមាន + ច្បាប់គ្មានប្រាក់ (Unpaid) + ថ្ងៃមុនចូលធ្វើការ ; បូក: ថែមម៉ោង (×1.5 / ×2)
// មិនរួមបញ្ចូល: ពន្ធ និង NSSF (ត្រូវគណនាដោយគណនេយ្យករ)
const { validMonth, addDays, lastDayOfMonth } = require('./rules');

const HOURS_PER_DAY = Number(process.env.PAYROLL_HOURS_PER_DAY) || 8;
// លំហែមាតុភាព: ច្បាប់កម្ពុជា ទទួលប្រាក់ ៥០% (កែបានតាម .env PAYROLL_MATERNITY_PAY_PCT)
const MATERNITY_PCT = (() => { const v = Number(process.env.PAYROLL_MATERNITY_PAY_PCT); return v >= 0 && v <= 100 && process.env.PAYROLL_MATERNITY_PAY_PCT !== undefined && process.env.PAYROLL_MATERNITY_PAY_PCT !== '' ? v : 50; })() / 100;
const round2 = n => Math.round(n * 100) / 100;

// មុខងារសុទ្ធ (តេស្តបាន)
function compute({ salary, fullDays, absent = 0, unpaid = 0, notEmployed = 0, maternity = 0, otWeighted = 0, hoursPerDay = HOURS_PER_DAY, maternityPct = MATERNITY_PCT }) {
  if (salary == null || !(fullDays > 0)) return null;
  const daily = salary / fullDays, hourly = daily / hoursPerDay;
  const deduction = Math.min(salary, daily * (absent + unpaid + notEmployed) + daily * maternity * (1 - maternityPct));
  const otPay = hourly * otWeighted;
  return { daily: round2(daily), hourly: round2(hourly), deduction: round2(deduction), otPay: round2(otPay), net: round2(Math.max(0, salary - deduction + otPay)) };
}

module.exports = (app, db, { wrap, adminOnly, rules, httpError, today, holidayMap, monthReport }) => {
  app.get('/api/payroll', adminOnly, wrap(async (req, res) => {
    const todayStr = await today();
    const month = req.query.month || todayStr.slice(0, 7);
    if (!validMonth(month)) throw httpError(400, 'Choose a valid month', 'BAD_MONTH');
    const first = month + '-01', last = lastDayOfMonth(month), upto = last < todayStr ? last : todayStr;
    const hol = await holidayMap(first, last);
    const days = []; for (let d = first; d <= last; d = addDays(d, 1)) days.push(d);
    const isWork = d => !rules.dayOffReason(d, hol);
    const fullDays = days.filter(isWork).length;

    const rep = await monthReport(month);
    const [emps] = await db.query(
      "SELECT id, base_salary, COALESCE(join_date, DATE(created_at)) AS start_date FROM employees WHERE is_active = 1");
    const emp = new Map(emps.map(e => [e.id, e]));
    const [leaves] = await db.query(
      "SELECT employee_id, start_date, end_date, days, half_day FROM leave_requests WHERE status = 'Approved' AND leave_type = 'Unpaid' AND start_date <= ? AND end_date >= ?", [last, first]);
    const [mats] = await db.query(
      "SELECT employee_id, start_date, end_date FROM leave_requests WHERE status = 'Approved' AND leave_type = 'Maternity' AND start_date <= ? AND end_date >= ?", [last, first]);
    const [ots] = await db.query(
      "SELECT employee_id, work_date, hours FROM overtime_requests WHERE status = 'Approved' AND work_date BETWEEN ? AND ?", [first, last]);

    const rows = [];
    for (const r of rep.rows) {
      const e = emp.get(r.id); if (!e) continue;
      const salary = e.base_salary == null ? null : Number(e.base_salary);
      let unpaid = 0;
      for (const l of leaves.filter(x => x.employee_id === r.id)) {
        if (l.half_day && l.start_date === l.end_date) { if (l.start_date <= upto && isWork(l.start_date)) unpaid += 0.5; continue; }
        for (let d = l.start_date < first ? first : l.start_date; d <= (l.end_date > upto ? upto : l.end_date); d = addDays(d, 1)) if (isWork(d)) unpaid++;
      }
      let maternity = 0;
      for (const l of mats.filter(x => x.employee_id === r.id))
        for (let d = l.start_date < first ? first : l.start_date; d <= (l.end_date > upto ? upto : l.end_date); d = addDays(d, 1)) if (isWork(d)) maternity++;
      const notEmployed = days.filter(d => isWork(d) && d < e.start_date).length;
      const otHours = ots.filter(o => o.employee_id === r.id).reduce((s, o) => s + Number(o.hours), 0);
      const otWeighted = ots.filter(o => o.employee_id === r.id).reduce((s, o) => s + Number(o.hours) * (rules.dayOffReason(o.work_date, hol) ? 2 : 1.5), 0);
      const c = compute({ salary, fullDays, absent: r.absent, unpaid, notEmployed, maternity, otWeighted });
      rows.push({ id: r.id, name: r.name, name_kh: r.name_kh, position: r.position, salary, absent: r.absent, unpaid, notEmployed, maternity,
        late: r.late, early: r.early, hours: r.hours, otHours, otWeighted: round2(otWeighted), ...(c || { daily: null, hourly: null, deduction: null, otPay: null, net: null }) });
    }
    const sum = k => round2(rows.reduce((s, r) => s + (r[k] || 0), 0));
    const body = { month, fullDays, upTo: upto, partial: upto < last, hoursPerDay: HOURS_PER_DAY, rows,
      totals: { salary: sum('salary'), deduction: sum('deduction'), otPay: sum('otPay'), net: sum('net'), missingSalary: rows.filter(r => r.salary == null).length } };
    if (req.query.format !== 'csv') return res.json(body);
    const cell = v => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const head = ['ID', 'Name', 'Name (Khmer)', 'Position', 'Base salary', 'Working days (month)', 'Absent', 'Unpaid leave', 'Before joining', 'Maternity days (50% pay)', 'Deduction', 'OT hours', 'OT weighted hours', 'OT pay', 'Net pay'];
    const lines = [head, ...rows.map(r => ['ST-' + String(r.id).padStart(4, '0'), r.name, r.name_kh, r.position, r.salary ?? '', fullDays, r.absent, r.unpaid, r.notEmployed, r.maternity, r.deduction ?? '', r.otHours, r.otWeighted, r.otPay ?? '', r.net ?? ''])];
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="payroll-${month}.csv"` });
    res.send('\ufeff' + lines.map(l => l.map(cell).join(',')).join('\r\n'));
  }));
};
module.exports.compute = compute;