# Staff Tracker

ប្រព័ន្ធគ្រប់គ្រងវត្តមាន និងបុគ្គលិក (Employee Attendance & HR) — Node.js + Express 5 + MySQL

## មុខងារ

**គណនី និងសុវត្ថិភាព**
- Login/Logout (session ក្នុង MySQL, bcrypt), role **admin** និង **employee** (ពិនិត្យ role ពី DB; `/admin` សម្រាប់ admin, `/employee` សម្រាប់បុគ្គលិក)
- ពាក្យសម្ងាត់ ≥ 10 តួ, ឆែកពាក្យសម្ងាត់ធម្មតា និងពាក្យសម្ងាត់ធ្លាយ (HaveIBeenPwned; បិទបាន `HIBP_CHECK=0`)
- ចាក់សោ account ក្រោយ login ខុស ៥ ដង (១៥ នាទី), CSP + security headers, ការពារ CSRF (Origin check)
- Session: បុគ្គលិក ៣០ ថ្ងៃ (`SESSION_HOURS`), admin ៨ ម៉ោង (`ADMIN_SESSION_HOURS`); ប្តូរពាក្យសម្ងាត់ => ចេញពី session ផ្សេង

**វត្តមាន**
- ចុះវត្តមានដោយ **QR + GPS** (កាត់ក្នុងកាំ ៣០ ម៉ែត្រ), ឆែក IP Wi-Fi ការិយាល័យ (`OFFICE_IPS`, soft check => រង់ចាំ admin អនុម័ត)
- **Selfie** ជា option; បើ QR ដំណើរការមិនបាន => ចុះដោយ selfie (កំណត់ `FALLBACK_MAX_PER_MONTH`)
- Admin ពិនិត្យ/អនុម័ត/បដិសេធ/លុប ក្នុង **Office QR**, មាន Recent scans log
- Absent ស្វ័យប្រវត្តិ, ម៉ោងយឺតតាម schedule (`LATE_AFTER`), ការកត់ដោយដៃសម្រាប់ admin
- ថ្ងៃធ្វើការ **ច័ន្ទ–សៅរ៍** (`WORK_DAYS`), ឈប់តែបុណ្យធំ (ចូលឆ្នាំខ្មែរ ស្វ័យប្រវត្តិ)

**ច្បាប់ និងថែមម៉ោង**
- ច្បាប់: រាប់តែថ្ងៃធ្វើការ, សមតុល្យប្រចាំឆ្នាំ (`LEAVE_ANNUAL_DAYS`), កន្លះថ្ងៃ, អ្នកធានា (ច្បាប់ > ៣ ថ្ងៃ), ប្រភេទច្បាប់ច្រើន
- **ថែមម៉ោង (Overtime)**: បុគ្គលិកស្នើ => admin អនុម័ត, អត្រា ×1.5 (ថ្ងៃធម្មតា) / ×2 (ថ្ងៃឈប់), ឆែកម៉ោងចេញពិត, កំណត់ម៉ោង/ថ្ងៃ/ខែ, Export CSV

**Admin Dashboard**
- Dashboard, Attendance (+ របាយការណ៍ប្រចាំខែ CSV), Leave, Overtime, Employees, Teams, Accounts, **Activity log** (IP/ឧបករណ៍, លុបស្វ័យប្រវត្តិក្រោយ `LOG_RETENTION_DAYS`), Office QR
- កណ្ដឹងជូនដំណឹង: selfie ចូល, ច្បាប់/ថែមម៉ោងរង់ចាំ, គណនីជាប់សោ, login ខុសច្រើន
- លេខរៀងក្នុងគ្រប់តារាង, ភាសាខ្មែរ/English, light/dark, responsive

**Employee portal (`/me.html`)** — PWA (ដាក់លើ Home screen បាន)
- ប៊ូតុងស្កេន QR ក្នុង app, វត្តមានថ្ងៃនេះ + ប្រតិទិនខែ, ស្នើ/បោះបង់ច្បាប់ និងថែមម៉ោង, សមតុល្យច្បាប់, ប្តូរពាក្យសម្ងាត់

## ដំឡើង
1. ដំឡើង Node.js 18+ និង MySQL 8
2. `npm install`
3. បង្កើត database ទទេ (ឧ. `CREATE DATABASE mytrackerapp;`) ហើយ run `database/schema.sql` (**តែលើ DB ទទេ**; DB ដែលមានទិន្នន័យ server នឹង migrate ដោយខ្លួនឯងពេល start)
4. `cp .env.example .env` (Windows: `copy .env.example .env`) រួចបំពេញ `DB_*` និង `SESSION_SECRET` (random ≥ 32 តួ):
   `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
5. បង្កើត admin ដំបូង: `npm run create-admin -- boss 'ពាក្យសម្ងាត់ខ្លាំង-≥10តួ'`
6. `npm start` => http://localhost:3000
7. ចូល admin > **Office QR** កំណត់ទីតាំង/កាំ ហើយបោះពុម្ព QR; **Calendar** ថែមថ្ងៃបុណ្យចល័ត

> កុំ commit `.env` ឬ `uploads/`; ប្រើពាក្យសម្ងាត់ DB/secret ថ្មី មិនដូចក្នុង chat ឬឧទាហរណ៍។

## កំណត់ (`.env`)
មើល `.env.example` សម្រាប់បញ្ជីពេញ។ សំខាន់ៗ៖ `DB_*`, `SESSION_SECRET`, `PUBLIC_URL`, `LATE_AFTER`, `WORK_DAYS`, `OFFICE_IPS`, `FALLBACK_MAX_PER_MONTH`, `SESSION_HOURS`, `LEAVE_ANNUAL_DAYS`, `OT_MAX_HOURS_DAY/MONTH`, `LOG_RETENTION_DAYS`

## រចនាសម្ព័ន្ធ
```
server.js            API + login + សិទ្ធិ + QR scan + ច្បាប់
src/security.js      headers, CSRF origin check, account lockout, login log
src/passwords.js     ក្បួនពាក្យសម្ងាត់ + ឆែកធ្លាយ
src/employees.js     API បុគ្គលិក + users
src/photo.js         upload រូបថត (uploads/, ត្រូវ login)
src/rules.js         ក្បួនយឺត/ថ្ងៃឈប់ (unit test: npm test)
src/reports.js       attendance/dashboard/monthly report
src/calendar.js      ថ្ងៃបុណ្យ និងព្រឹត្តិការណ៍
src/overtime.js      ថែមម៉ោង
src/image.png        រូបផ្ទៃខាងក្រោយ login
database/schema.sql  database ទាំងមូល (សម្រាប់ DB ថ្មី)
scripts/             create-admin, reset-admin, seed-sample, swap-employee-id
public/              login, checkin (QR), index (admin: js/app.js + js/i18n.js), me (employee), PWA (manifest, sw.js, icons)
uploads/             រូបថត + selfie (កុំ commit)
```

## Deploy (សំខាន់)
- ប្រើ **HTTPS** (GPS ទូរស័ព្ទត្រូវការ) និងដាក់ `NODE_ENV=production`, `PUBLIC_URL=https://...`
- ដាក់ secret/ពាក្យសម្ងាត់ក្នុង **Environment Variables** របស់ host មិនមែនក្នុង git
- ដាក់ volume អចិន្ត្រៃយ៍សម្រាប់ `uploads/` និង backup MySQL ជាប្រចាំ
- ក្រោយ proxy (Railway/Render) ត្រូវ `NODE_ENV=production` ដើម្បីទទួល IP ពិត
- ជំហានលម្អិត: `DEPLOY-GUIDE.md`

## ដែនកំណត់ដែលស្គាល់
- QR ជាប់ថេរ + GPS មកពី phone អាចក្លែងបាន; កាត់បន្ថយដោយឆែក IP, log, selfie និង admin review — មិនមែន anti-fraud ពេញលេញ
- ភ្ជុំបិណ្ឌ និងអុំទូក ប្តូរថ្ងៃរាល់ឆ្នាំ => Admin ត្រូវថែមក្នុង Calendar ខ្លួនឯង
- មិនទាន់មាន: ចេញមុនម៉ោង (early leave), បូកប្រាក់ខែ, upload លិខិតពេទ្យ, UI កំណត់សមតុល្យច្បាប់តាមបុគ្គលិក, គ្រប់គ្រងនាយកដ្ឋាន (ID 1–6 ថេរ)

## ជំនួយ
- `npm test` — unit test ក្បួនយឺត/ថ្ងៃឈប់ (មិនប៉ះ DB)
- `CONFIRM_TEST_DB=yes BASE=http://localhost:3000 npm run test:api` — តេស្ត API ពេញ (**លើ DB តេស្តទទេប៉ុណ្ណោះ**; វាបង្កើត/លុបទិន្នន័យ)
- `node scripts/seed-sample.js <admin> '<password>' http://127.0.0.1:3000` — បន្ថែមបុគ្គលិកគំរូ (server ត្រូវដើរ)
- `node scripts/swap-employee-id.js ១ ២` — បង្ហាញផែនការ; បន្ថែម `--yes` ដើម្បីអនុវត្តពិត (backup DB មុនសិន!)
- `npm run reset-admin` — ដកសោ/កំណត់ពាក្យសម្ងាត់ admin ថ្មី