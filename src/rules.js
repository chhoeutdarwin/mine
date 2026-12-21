// ច្បាប់វត្តមានតែមួយកន្លែង (ម៉ោងយឺត + ថ្ងៃឈប់សម្រាក) ប្រើដូចគ្នាទាំង Dashboard, Report, Profile
//
// ម៉ោងយឺត:
//   - LATE_AFTER (.env) គឺសម្រាប់វេនស្តង់ដារ 08:00 (ឧ. 08:15 => អនុគ្រោះ ១៥ នាទី)
//   - បុគ្គលិកម្នាក់ៗប្រើ work_schedule របស់ខ្លួន: "09:00-18:00" => យឺតក្រោយ 09:15
//   - "Shift" ឬទម្រង់ផ្សេង => ប្រើ LATE_AFTER ផ្ទាល់
// ថ្ងៃឈប់សម្រាក: ថ្ងៃសៅរ៍/អាទិត្យ និងថ្ងៃដែលមានក្នុង calendar_events (type = 'holiday')
module.exports = function makeRules(LATE_AFTER) {
  if (!/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(LATE_AFTER)) throw new Error('LATE_AFTER must be HH:MM:SS');
  const [h, m, s] = LATE_AFTER.split(':').map(Number);
  const GRACE_SEC = Math.max(0, h * 3600 + m * 60 + s - 8 * 3600);

  // SQL: ម៉ោង "យឺតក្រោយ" របស់បុគ្គលិក (e = alias នៃតារាង employees)
  const lateSql = e =>
    `IF(${e}.work_schedule REGEXP '^[0-2][0-9]:[0-5][0-9]-[0-2][0-9]:[0-5][0-9]$', ` +
    `ADDTIME(CONCAT(LEFT(${e}.work_schedule, 5), ':00'), SEC_TO_TIME(${GRACE_SEC})), TIME('${LATE_AFTER}'))`;

  // SQL: ថ្ងៃនោះជាថ្ងៃឈប់សម្រាកឬទេ (d = កន្សោមកាលបរិច្ឆេទ ឧ. CURDATE() ឬ a.work_date)
  const offDaySql = d =>
    `(DAYOFWEEK(${d}) IN (1, 7) OR EXISTS (SELECT 1 FROM calendar_events c WHERE c.event_date = ${d} AND c.type = 'holiday'))`;

  // SQL: កំណត់ត្រាវត្តមាន a (របស់បុគ្គលិក e) ជា "យឺត" ដែរឬទេ (ថ្ងៃឈប់សម្រាកមិនរាប់ថាយឺត)
  const isLateSql = (a, e) =>
    `(${a}.check_in IS NOT NULL AND ${a}.check_in > ${lateSql(e)} AND NOT ${offDaySql(a + '.work_date')})`;

  return { GRACE_SEC, lateSql, offDaySql, isLateSql };
};
