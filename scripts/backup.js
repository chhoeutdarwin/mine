'use strict';
// Backup database + រូបភាព => backups/backup-YYYY-MM-DD_HHMM.sql (+ uploads-….tar.gz ប្រសិនបើមាន tar)
// ប្រើ: npm run backup      កំណត់: BACKUP_KEEP (លំនាំដើម 14) · MYSQLDUMP_PATH (បើ mysqldump មិនក្នុង PATH)
require('dotenv').config({ override: true });
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'backups');
const keep = Math.max(1, parseInt(process.env.BACKUP_KEEP, 10) || 14);
const bin = process.env.MYSQLDUMP_PATH || 'mysqldump';
const stamp = new Date().toLocaleString('sv', { timeZone: 'Asia/Phnom_Penh' }).replace(' ', '_').replace(/:/g, '').slice(0, 15);

fs.mkdirSync(dir, { recursive: true });
const out = path.join(dir, `backup-${stamp}.sql`);
const args = ['-h', process.env.DB_HOST || 'localhost', '-P', String(process.env.DB_PORT || 3306), '-u', process.env.DB_USER || 'root',
  '--single-transaction', '--routines', '--default-character-set=utf8mb4', process.env.DB_NAME || 'mytrackerapp'];
// ពាក្យសម្ងាត់ផ្ញើតាម environment (មិនលេចក្នុង command line)
const p = spawn(bin, args, { env: { ...process.env, MYSQL_PWD: process.env.DB_PASSWORD || '' }, stdio: ['ignore', fs.openSync(out, 'w'), 'pipe'] });
let err = '';
p.stderr.on('data', d => { err += d; });
p.on('error', e => {
  fs.rmSync(out, { force: true });
  console.error(e.code === 'ENOENT'
    ? `រក "${bin}" មិនឃើញ។ ដាក់ផ្លូវពេញក្នុង .env ឧ. MYSQLDUMP_PATH=C:\\Program Files\\MySQL\\MySQL Server 8.0\\bin\\mysqldump.exe`
    : e.message);
  process.exit(1);
});
p.on('close', code => {
  if (code !== 0) { fs.rmSync(out, { force: true }); console.error('Backup failed:', err.trim()); process.exit(1); }
  const mb = (fs.statSync(out).size / 1048576).toFixed(2);
  console.log(`✔ Database => ${path.relative(root, out)} (${mb} MB)`);
  // រូបថត/selfie/លិខិតពេទ្យ (ត្រូវការ tar: មានលើ Windows 10+, Mac, Linux)
  if (fs.existsSync(path.join(root, 'uploads'))) {
    const tgz = path.join(dir, `uploads-${stamp}.tar.gz`);
    const t = spawnSync('tar', ['-czf', tgz, '-C', root, 'uploads']);
    console.log(t.status === 0 ? `✔ Uploads  => ${path.relative(root, tgz)}` : '! មិនអាច backup uploads (មិនមាន tar) — copy folder uploads ដោយដៃ');
  }
  // រក្សាតែ ${keep} ចុងក្រោយ
  for (const prefix of ['backup-', 'uploads-']) {
    const files = fs.readdirSync(dir).filter(f => f.startsWith(prefix)).sort();
    files.slice(0, Math.max(0, files.length - keep)).forEach(f => fs.rmSync(path.join(dir, f), { force: true }));
  }
  console.log(`រក្សាទុក ${keep} ច្បាប់ចុងក្រោយ។ ចម្លង folder backups/ ទៅកន្លែងផ្សេង (Google Drive / flash) ជាប្រចាំ។`);
});