// ===== seed-sample.js: បន្ថែមបុគ្គលិកគំរូ តាមរយៈ API ដដែលនៃទំព័រ "Add Employee" =====
// (ប្រើ validation ដូចគ្នា: name + name_kh ចាំបាច់, department ត្រូវមាន, phone/email ត្រូវត្រឹមត្រូវ)
// របៀបប្រើ (server ត្រូវដំណើរការ `npm start` ជាមុន):
//   node scripts/seed-sample.js <admin-username> '<admin-password>' [http://localhost:3000]
// ស្គ្រីបមិនបង្កើតគណនី login ទេ (មានតែកំណត់ត្រាបុគ្គលិក) ហើយរំលងអ្នកដែលមានឈ្មោះដូចគ្នារួចហើយ => run ម្តងទៀតបាន។
// department_id តាមលំដាប់ schema.sql: 1 HR · 2 Finance · 3 Operations · 4 IT · 5 Sales · 6 Logistics · 7 Other
const [, , username, password, base = 'http://localhost:3000'] = process.argv;
if (!username || !password) { console.log("Usage: node scripts/seed-sample.js <admin-username> '<password>' [baseUrl]"); process.exit(1); }

const common = { employment_type: 'Full-time', work_schedule: '08:00-17:00' };
const STAFF = [
  // HR (Doctor Doom)
  { name: 'Victor von Doom', name_kh: 'វិចទ័រ វ៉ុន ឌូម', position: 'HR Manager', department_id: 1, gender: 'M', join_date: '2024-01-08' },
  // Avengers
  { name: 'Tony Stark', name_kh: 'តូនី ស្តាក', position: 'Software Engineer', department_id: 4, gender: 'M', join_date: '2024-02-01' },
  { name: 'Steve Rogers', name_kh: 'ស្ទីវ រ៉ូជឺស៍', position: 'Operations Officer', department_id: 3, gender: 'M', join_date: '2024-02-15' },
  { name: 'Thor Odinson', name_kh: 'ថរ អូឌីនសុន', position: 'Logistics Coordinator', department_id: 6, gender: 'M', join_date: '2024-03-01' },
  { name: 'Bruce Banner', name_kh: 'ប្រ៊ូស បេនណឺ', position: 'Data Analyst', department_id: 4, gender: 'M', join_date: '2024-03-18' },
  { name: 'Natasha Romanoff', name_kh: 'ណាតាសា រ៉ូម៉ាណូហ្វ', position: 'Accountant', department_id: 2, gender: 'F', join_date: '2024-04-01' },
  { name: 'Clint Barton', name_kh: 'ក្លីន បាតុន', position: 'Sales Executive', department_id: 5, gender: 'M', join_date: '2024-04-20' },
  // Fantastic Four
  { name: 'Reed Richards', name_kh: 'រីដ រីឆាត', position: 'Systems Engineer', department_id: 4, gender: 'M', join_date: '2024-05-06' },
  { name: 'Sue Storm', name_kh: 'ស៊ូ ស្តម', position: 'Account Manager', department_id: 5, gender: 'F', join_date: '2024-05-06' },
  { name: 'Johnny Storm', name_kh: 'ចននី ស្តម', position: 'Sales Associate', department_id: 5, gender: 'M', join_date: '2024-06-03' },
  { name: 'Ben Grimm', name_kh: 'បិន គ្រីម', position: 'Warehouse Supervisor', department_id: 6, gender: 'M', join_date: '2024-06-03' },
  { name: 'Dara', name_kh: 'មេថ្នាំ', position: 'Street Pharmacist', department_id: 5, gender: 'M', join_date: '2025-06-03' },

].map((p, i) => ({
  ...common, ...p,
  email: p.name.toLowerCase().replace(/[^a-z]+/g, '.') + '@example.com',
  phone: '012 000 ' + String(100 + i), // លេខគំរូ មិនមែនលេខពិត
}));

(async () => {
  const host = new URL(base).host;
  const jar = {};
  const call = async (method, path, body) => {
    const r = await fetch(base + path, {
      method, redirect: 'manual',
      headers: { 'Content-Type': 'application/json', Origin: 'http://' + host, Cookie: Object.entries(jar).map(([k, v]) => k + '=' + v).join('; ') },
      body: body ? JSON.stringify(body) : undefined,
    });
    for (const c of r.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };

  const login = await call('POST', '/api/login', { username, password });
  if (login.status !== 200 || login.data.role !== 'admin') { console.log('Login failed or not an admin:', login.data.error || login.status); process.exit(1); }

  const existing = new Set((await call('GET', '/api/v2/employees')).data.map?.(e => e.name.toLowerCase()) || []);
  let added = 0, skipped = 0;
  for (const p of STAFF) {
    if (existing.has(p.name.toLowerCase())) { console.log('skip (exists):', p.name); skipped++; continue; }
    const r = await call('POST', '/api/v2/employees', p);
    if (r.status === 201) { console.log('added:', p.name, '-', p.position); added++; }
    else console.log('FAILED:', p.name, '->', r.data.error || r.status);
  }
  console.log(`Done. added ${added}, skipped ${skipped}.`);
})().catch(e => {
  const c = e.cause && (e.cause.code || e.cause.message);
  console.error('Error:', e.message + (c ? ' (' + c + ')' : ''));
  if (c === 'ECONNREFUSED' || e.message === 'fetch failed') console.error('=> Cannot reach the server at ' + base + '. Run "npm start" in another terminal first, or try http://127.0.0.1:3000');
  process.exit(1);
});