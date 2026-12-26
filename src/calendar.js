// ប្រតិទិន: ថ្ងៃបុណ្យ (holiday) និងព្រឹត្តិការណ៍។ ថ្ងៃបុណ្យ = ថ្ងៃឈប់ (មិនរាប់ជាអវត្តមាន)
const { validDate } = require('./rules');

// ថ្ងៃបុណ្យកាលបរិច្ឆេទថេរ (ដាក់ម្តងក្នុងមួយឆ្នាំ) — ថ្ងៃបុណ្យផ្លាស់ប្តូរ (វិសាខបូជា ភ្ជុំបិណ្ឌ ...) admin បន្ថែមខ្លួនឯង
const FIXED = [ // តែបុណ្យធំៗដែលប្រជាជនឈប់ច្រើន។ ភ្ជុំបិណ្ឌ និងអុំទូក ផ្លាស់ប្តូរថ្ងៃរាល់ឆ្នាំ => Admin ថែមដោយដៃក្នុង Calendar
  ['04-14', 'Khmer New Year', 'ពិធីបុណ្យចូលឆ្នាំថ្មី'],
  ['04-15', 'Khmer New Year', 'ពិធីបុណ្យចូលឆ្នាំថ្មី'],
  ['04-16', 'Khmer New Year', 'ពិធីបុណ្យចូលឆ្នាំថ្មី'],
];
// ថ្ងៃបុណ្យតូចដែលធ្លាប់ដាក់ស្វ័យប្រវត្តិ => លុបម្តងគត់ (សម្រាប់ database ដែលមានស្រាប់)
const MINOR = [['01-01', 'International New Year'], ['01-07', 'Victory over Genocide Day'], ['03-08', "International Women's Day"],
  ['05-01', 'International Labour Day'], ['10-29', 'Coronation Day'], ['11-09', 'Independence Day']];

module.exports = (app, db, { wrap, adminOnly, httpError, today }) => {
  // Map(date => {en, kh}) នៃថ្ងៃបុណ្យក្នុងចន្លោះ from..to
  async function holidayMap(from, to) {
    const [rows] = await db.query(
      "SELECT event_date, title_en, title_kh FROM calendar_events WHERE type = 'holiday' AND event_date BETWEEN ? AND ?", [from, to]);
    return new Map(rows.map(r => [r.event_date, { en: r.title_en, kh: r.title_kh || r.title_en }]));
  }

  // ដាក់ថ្ងៃបុណ្យថេរសម្រាប់ឆ្នាំនេះ និងឆ្នាំក្រោយ "ម្តងគត់" (សម្គាល់ក្នុង settings ដូច្នេះបើ admin លុប វានឹងមិនត្រលប់មកវិញទេ)
  async function seedHolidays() {
    const year = Number((await today()).slice(0, 4));
    const [tr] = await db.query('INSERT IGNORE INTO settings (k, v) VALUES (?, ?)', ['holidays_trimmed_v1', '1']);
    if (tr.affectedRows) for (const [md, en] of MINOR)
      await db.query("DELETE FROM calendar_events WHERE type = 'holiday' AND title_en = ? AND DATE_FORMAT(event_date, '%m-%d') = ?", [en, md]);
    for (const y of [year, year + 1]) {
      const [r] = await db.query('INSERT IGNORE INTO settings (k, v) VALUES (?, ?)', ['holidays_seeded_' + y, '1']);
      if (!r.affectedRows) continue;
      await db.query('INSERT INTO calendar_events (event_date, type, title_en, title_kh) VALUES ?',
        [FIXED.map(([md, en, kh]) => [`${y}-${md}`, 'holiday', en, kh])]);
    }
  }

  app.get('/api/calendar', wrap(async (req, res) => {
    const [rows] = await db.query(
      `SELECT id, event_date AS date, event_time AS time, type, title_en, title_kh FROM calendar_events
       WHERE event_date >= CURDATE() - INTERVAL 400 DAY ORDER BY event_date, event_time LIMIT 3000`);
    res.json(rows);
  }));

  app.post('/api/calendar', adminOnly, wrap(async (req, res) => {
    const b = req.body;
    const title = String(b.title || '').replace(/[<>]/g, '').trim();
    if (!validDate(b.date)) throw httpError(400, 'Choose a valid date', 'BAD_DATE');
    if (!['event', 'holiday'].includes(b.type)) throw httpError(400, 'Bad type', 'BAD_TYPE');
    if (!title || title.length > 150) throw httpError(400, 'Title is required (max 150 characters)', 'BAD_TITLE');
    const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(b.time || '') ? b.time + ':00' : null;
    const [r] = await db.query(
      'INSERT INTO calendar_events (event_date, event_time, type, title_en, title_kh) VALUES (?,?,?,?,?)',
      [b.date, time, b.type, title, title]);
    res.status(201).json({ id: r.insertId });
  }));

  app.delete('/api/calendar/:id', adminOnly, wrap(async (req, res) => {
    await db.query('DELETE FROM calendar_events WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
  }));

  return { holidayMap, seedHolidays };
};