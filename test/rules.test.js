// រត់ដោយ: npm test   (មិនត្រូវការ database)
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../src/rules');

const rules = R.createRules({ lateAfter: R.parseLateAfter('08:15'), workDays: R.parseWorkDays() });

test('parseLateAfter', () => {
  assert.equal(R.parseLateAfter('08:15'), '08:15:00');
  assert.equal(R.parseLateAfter('08:15:30'), '08:15:30');
  assert.equal(R.parseLateAfter(undefined), '08:15:00');
  assert.equal(R.parseLateAfter('25:00'), '08:15:00');
  assert.equal(R.parseLateAfter('abc'), '08:15:00');
});

test('parseWorkDays', () => {
  assert.deepEqual([...R.parseWorkDays()], [1, 2, 3, 4, 5, 6]);
  assert.deepEqual([...R.parseWorkDays('1,2,3,4,5,6')], [1, 2, 3, 4, 5, 6]);
  assert.deepEqual([...R.parseWorkDays('9,x')], [1, 2, 3, 4, 5, 6]);
});

test('late rule: 08:15:00 on time, 08:15:01 late (schedule 08:00-17:00)', () => {
  assert.equal(rules.isLate('08:15:00', '08:00-17:00'), false);
  assert.equal(rules.isLate('08:15:01', '08:00-17:00'), true);
  assert.equal(rules.isLate('07:00:00', '08:00-17:00'), false);
});

test('late rule follows each work schedule', () => {
  assert.equal(rules.lateThreshold('09:00-18:00'), '09:15:00');
  assert.equal(rules.isLate('08:30:00', '09:00-18:00'), false);
  assert.equal(rules.isLate('09:15:00', '09:00-18:00'), false);
  assert.equal(rules.isLate('09:15:01', '09:00-18:00'), true);
});

test('Shift workers are never late; missing schedule uses LATE_AFTER', () => {
  assert.equal(rules.lateThreshold('Shift'), null);
  assert.equal(rules.isLate('23:59:59', 'Shift'), false);
  assert.equal(rules.lateThreshold(null), '08:15:00');
  assert.equal(rules.lateThreshold('weird'), '08:15:00');
});

test('LATE_AFTER 08:30 gives a 30 minute grace for every schedule', () => {
  const r = R.createRules({ lateAfter: '08:30:00' });
  assert.equal(r.lateThreshold('08:00-17:00'), '08:30:00');
  assert.equal(r.lateThreshold('09:00-18:00'), '09:30:00');
});

test('day off: weekend and holidays', () => {
  const hol = new Map([['2026-12-23', 'x']]);
  assert.equal(rules.dayOffReason('2026-12-20', hol), 'weekend'); // Sunday
  assert.equal(rules.dayOffReason('2026-12-19', hol), null);      // Saturday = working day (Mon-Sat)
  assert.equal(rules.dayOffReason('2026-12-21', hol), null);      // Monday
  assert.equal(rules.dayOffReason('2026-12-23', hol), 'holiday'); // Wednesday holiday
});

test('stateOf priority', () => {
  const base = { schedule: '08:00-17:00', dayOff: false, past: false };
  assert.equal(rules.stateOf({ ...base, checkIn: '08:00:00' }), 'Present');
  assert.equal(rules.stateOf({ ...base, checkIn: '08:16:00' }), 'Late');
  assert.equal(rules.stateOf({ ...base, dayOff: true, checkIn: '09:00:00' }), 'Late'); // worked on a day off
  assert.equal(rules.stateOf({ ...base, dayOff: true }), 'Day Off');
  assert.equal(rules.stateOf({ ...base, dayOff: true, onLeave: true }), 'Day Off');
  assert.equal(rules.stateOf({ ...base, onLeave: true }), 'On Leave');
  assert.equal(rules.stateOf({ ...base, onLeave: true, markedAbsent: true }), 'On Leave');
  assert.equal(rules.stateOf({ ...base, markedAbsent: true }), 'Absent');
  assert.equal(rules.stateOf({ ...base }), 'Pending');
  assert.equal(rules.stateOf({ ...base, past: true }), 'Absent');
});

test('date helpers', () => {
  assert.equal(R.validDate('2026-02-29'), false);
  assert.equal(R.validDate('2028-02-29'), true);
  assert.equal(R.validDate('2026-1-1'), false);
  assert.equal(R.validMonth('2026-12'), true);
  assert.equal(R.validMonth('2026-13'), false);
  assert.equal(R.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(R.addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(R.lastDayOfMonth('2026-02'), '2026-02-28');
  assert.equal(R.lastDayOfMonth('2028-02'), '2028-02-29');
  assert.equal(R.lastDayOfMonth('2026-12'), '2026-12-31');
});

test('worked hours and early leave', () => {
  assert.equal(R.workedHours('08:00:00', '17:00:00'), 8);   // ដក ១ ម៉ោងសម្រាក
  assert.equal(R.workedHours('08:00:00', '12:00:00'), 4);   // ក្រោម ៥ ម៉ោង មិនដក
  assert.equal(R.workedHours('08:00:00', null), 0);
  assert.equal(R.leftEarly('16:59:59', '08:00-17:00'), true);
  assert.equal(R.leftEarly('17:00:00', '08:00-17:00'), false);
  assert.equal(R.leftEarly(null, '08:00-17:00'), false);
  assert.equal(R.leftEarly('10:00:00', 'Shift'), false);
});

test('payroll math', () => {
  const { compute } = require('../src/payroll');
  const r = compute({ salary: 300, fullDays: 26, absent: 1, unpaid: 0.5, otWeighted: 4 });
  assert.deepEqual(r, { daily: 11.54, hourly: 1.44, deduction: 17.31, otPay: 5.77, net: 288.46 });
  assert.equal(compute({ salary: null, fullDays: 26 }), null);
  // មាតុភាព ១០ ថ្ងៃ ៥០% : 300/26×10×0.5 = 57.69
  assert.equal(compute({ salary: 300, fullDays: 26, maternity: 10 }).deduction, 57.69);
  // ចូលធ្វើការពាក់កណ្ដាលខែ: មុនចូល ១០ ថ្ងៃ
  assert.equal(compute({ salary: 260, fullDays: 26, notEmployed: 10 }).net, 160);
  assert.equal(compute({ salary: 100, fullDays: 26, absent: 99 }).net, 0); // មិនអវិជ្ជមាន
});