# Staff Tracker

ប្រព័ន្ធគ្រប់គ្រងវត្តមាន និងបុគ្គលិក (Employee Attendance & HR) — Node.js + Express + MySQL

## មុខងារ
- Login/Logout (session ក្នុង MySQL, bcrypt), role **admin** និង **employee**, ចាក់សោ account ក្រោយ login ខុស ៥ ដង (១៥ នាទី)
- Dashboard, Employees (បន្ថែម/កែ/លុប/រូបថត), Teams (តាមនាយកដ្ឋាន), Attendance, Leave, Accounts, Office QR
- QR + GPS check-in សម្រាប់បុគ្គលិក, ការកត់ដោយដៃសម្រាប់ admin
- Employee portal (`/me.html`): វត្តមានថ្ងៃនេះ + ប្រតិទិនខែ, ថ្ងៃឈប់ខាងមុខ, ស្នើ/បោះបង់ច្បាប់, ប្តូរពាក្យសម្ងាត់ (បង្ខំប្តូរពេល login ដំបូង)
- **v2៖** របាយការណ៍ប្រចាំខែ (CSV), ថ្ងៃឈប់សម្រាក/ប្រតិទិនពិត (DB), Absent ស្វ័យប្រវត្តិ, ម៉ោងយឺតតាម schedule បុគ្គលិកម្នាក់ៗ, លុបបុគ្គលិក = ទុកប្រវត្តិ (Former employees + Restore), Attendance: ថ្ងៃណាក៏មើលបាន/Mark absent/Undo, Activity feed
- ភាសាខ្មែរ/English, light/dark, responsive

## ដំឡើង
1. ដំឡើង Node.js 18+ និង MySQL 8
2. `npm install`
3. បង្កើត database ដោយ run `database/schema.sql` (ក្នុង MySQL Workbench ឬ `mysql < database/schema.sql`)
4. `cp .env.example .env` (Windows: `copy .env.example .env`) រួចបំពេញ DB_* និង SESSION_SECRET (random ≥ 32 តួ)
5. បង្កើត admin ដំបូង: `npm run create-admin -- boss 'ពាក្យសម្ងាត់ខ្លាំង'`
6. `npm start` → http://localhost:3000

## រចនាសម្ព័ន្ធ
```
server.js            API + login + សិទ្ធិ
src/security.js      headers, CSRF origin check, account lockout
src/employees.js     API បុគ្គលិកពេញលេញ + users
src/photo.js         upload រូបថត (uploads/, ត្រូវ login ទើបមើលបាន)
database/schema.sql  database ទាំងមូល
scripts/             create-admin, reset-admin
public/              login, checkin (QR), index (admin: js/app.js + js/i18n.js), me (employee)
src/rules.js         ក្បួនយឺត/ថ្ងៃឈប់ (មាន unit test: npm test)
src/reports.js       attendance/dashboard/monthly report
src/calendar.js      ថ្ងៃឈប់ និងព្រឹត្តិការណ៍
uploads/             រូបថតបុគ្គលិក (កុំ commit)
```

## Deploy (សំខាន់)
- ប្រើ **HTTPS** (GPS ទូរស័ព្ទត្រូវការ) និងដាក់ `NODE_ENV=production`, `PUBLIC_URL=https://...`
- ដាក់ volume អចិន្ត្រៃយ៍សម្រាប់ `uploads/` និង backup MySQL ជាប្រចាំ
- កំណត់ទីតាំងការិយាល័យក្នុង tab **Office QR** ហើយបោះពុម្ព QR

## ដែនកំណត់ដែលស្គាល់
- QR + GPS អាចក្លែងបាន (QR ជាប់ថេរ, GPS មកពី phone) — សម្រាប់ការិយាល័យតូចគ្រប់គ្រាន់ តែមិនមែន anti-fraud ពេញលេញ
- ថ្ងៃឈប់ចល័ត (Khmer New Year, Pchum Ben...) Admin ត្រូវបន្ថែមខ្លួនឯងក្នុង Calendar រៀងរាល់ឆ្នាំ
- មិនទាន់មាន៖ សមតុល្យថ្ងៃច្បាប់, notifications, គ្រប់គ្រងនាយកដ្ឋាន (ID 1–6 ថេរ)

## ជំនួយ
- `npm test` — unit test ក្បួនយឺត/ថ្ងៃឈប់ (មិនប៉ះ DB)
- `CONFIRM_TEST_DB=yes BASE=http://localhost:3000 npm run test:api` — តេស្ត API ពេញ (ប្រើលើ DB តេស្តទទេ ប៉ុណ្ណោះ! វាបង្កើត/លុបទិន្នន័យ)
- `node scripts/swap-employee-id.js ១ ២` — បង្ហាញផែនការ; បន្ថែម `--yes` ដើម្បីអនុវត្តពិត (backup DB មុនសិន!)
- `node scripts/reset-admin.js` — ដកសោ/កំណត់ពាក្យសម្ងាត់ admin ថ្មី
