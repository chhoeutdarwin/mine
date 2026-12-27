'use strict';
// ច្បាប់ធុរកិច្ចសុទ្ធ (មិនប៉ះ database) ដូច្នេះអាចតេស្តបានងាយ។
// Business rules in plain JavaScript (no database): late time, working days, daily state.

const HMS = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
const SCHEDULE = /^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const SCHEDULES = ['08:00-17:00', '09:00-18:00', 'Shift'];

const toSec = hms => { const [h, m, s = 0] = hms.split(':').map(Number); return h * 3600 + m * 60 + s; };
const fromSec = n => {
  n = Math.max(0, Math.min(86399, n));
  return [Math.floor(n / 3600), Math.floor((n % 3600) / 60), n % 60].map(x => String(x).padStart(2, '0')).join(':');
};

// LATE_AFTER ក្នុង .env: "08:15" ឬ "08:15:00"។ ខុសទម្រង់ => 08:15:00
function parseLateAfter(v) {
  const s = String(v || '08:15').trim();
  return HMS.test(s) ? (s.length === 5 ? s + ':00' : s) : '08:15:00';
}

// WORK_DAYS ក្នុង .env: "1,2,3,4,5" (0 = អាទិត្យ, 6 = សៅរ៍)។ ខុសទម្រង់ => ច័ន្ទ-សៅរ៍
function parseWorkDays(v) {
  const list = String(v ?? '1,2,3,4,5,6').split(',').map(s => s.trim()).filter(Boolean).map(Number);
  const ok = list.length > 0 && list.every(n => Number.isInteger(n) && n >= 0 && n <= 6);
  return new Set(ok ? list : [1, 2, 3, 4, 5, 6]);
}

const validDate = s => typeof s === 'string' && DATE.test(s) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const validMonth = s => typeof s === 'string' && MONTH.test(s);
const weekday = s => new Date(s + 'T00:00:00Z').getUTCDay();
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const lastDayOfMonth = m => { // "2026-12" => "2026-12-31"
  const [y, mo] = m.split('-').map(Number);
  return m + '-' + String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0');
};

function createRules({ lateAfter = '08:15:00', workDays = new Set([1, 2, 3, 4, 5, 6]) } = {}) {
  // ពេលអនុគ្រោះ = LATE_AFTER ដកម៉ោង 08:00 (លំនាំដើម ១៥ នាទី)
  const grace = Math.max(0, toSec(lateAfter) - 8 * 3600);

  // ម៉ោងដែលបន្ទាប់ពីនោះ "យឺត" តាមកាលវិភាគបុគ្គលិក។ null = មិនដែលយឺត (ធ្វើការជាវេន)
  //   08:00-17:00 => 08:15:00 (ស្មើ LATE_AFTER)    09:00-18:00 => 09:15:00    Shift => null
  function lateThreshold(schedule) {
    const m = SCHEDULE.exec(schedule || '');
    if (m) return fromSec(Number(m[1]) * 3600 + Number(m[2]) * 60 + grace);
    if (schedule === 'Shift') return null;
    return lateAfter; // មិនទាន់កំណត់កាលវិភាគ
  }

  // checkIn = 'HH:MM:SS'។ ប្រៀបធៀបដល់វិនាទី: ស្មើ threshold = ទាន់ពេល, ក្រោយមួយវិនាទី = យឺត
  function isLate(checkIn, schedule) {
    const limit = lateThreshold(schedule);
    return !!(limit && checkIn && checkIn > limit);
  }

  // ថ្ងៃឈប់? holidays = Map(date => ...)។ លទ្ធផល 'holiday' | 'weekend' | null
  function dayOffReason(date, holidays) {
    if (holidays && holidays.has(date)) return 'holiday';
    return workDays.has(weekday(date)) ? null : 'weekend';
  }

  // ស្ថានភាពរបស់បុគ្គលិកម្នាក់ក្នុងមួយថ្ងៃ (លំដាប់អាទិភាព):
  //   មាន check-in > ថ្ងៃឈប់ > ច្បាប់ដែលអនុម័ត > admin កត់ថាអវត្តមាន > ថ្ងៃកន្លងទៅគ្មានអ្វី = អវត្តមាន > មិនទាន់ចុះ
  function stateOf({ checkIn, markedAbsent, onLeave, dayOff, past, schedule }) {
    if (checkIn) return isLate(checkIn, schedule) ? 'Late' : 'Present';
    if (dayOff) return 'Day Off';
    if (onLeave) return 'On Leave';
    if (markedAbsent) return 'Absent';
    return past ? 'Absent' : 'Pending';
  }

  return { lateAfter, grace, workDays, lateThreshold, isLate, dayOffReason, stateOf };
}

// ម៉ោងចេញតាម schedule ("08:00-17:00" => 17:00); Shift => null
const SCHED_END = /^\d{2}:\d{2}-(\d{2}):(\d{2})$/;
const LUNCH_MIN = Number(process.env.LUNCH_MIN) >= 0 && process.env.LUNCH_MIN !== undefined && process.env.LUNCH_MIN !== '' ? Number(process.env.LUNCH_MIN) : 60;
const EARLY_GRACE_MIN = Number(process.env.EARLY_GRACE_MIN) || 0;
function scheduleEnd(schedule) { const m = SCHED_END.exec(schedule || ''); return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 : null; }
// ចេញមុនម៉ោង: មានម៉ោងចេញ ហើយមុនម៉ោងបញ្ចប់ schedule (កែប្រែបានដោយ EARLY_GRACE_MIN)
function leftEarly(checkOut, schedule) {
  const end = scheduleEnd(schedule); if (end === null || !checkOut) return false;
  return toSec(checkOut) < end - EARLY_GRACE_MIN * 60;
}
// ម៉ោងធ្វើការសុទ្ធ (ម៉ោង) = ចេញ − ចូល, ដក LUNCH_MIN បើធ្វើលើស ៥ ម៉ោង
function workedHours(checkIn, checkOut) {
  if (!checkIn || !checkOut) return 0;
  let s = toSec(checkOut) - toSec(checkIn); if (s <= 0) return 0;
  if (s > 5 * 3600) s -= LUNCH_MIN * 60;
  return Math.round((s / 3600) * 100) / 100;
}

module.exports = {
  scheduleEnd, leftEarly, workedHours,
  createRules, parseLateAfter, parseWorkDays, validDate, validMonth, weekday, addDays, lastDayOfMonth,
  toSec, fromSec, SCHEDULES, HMS,
};