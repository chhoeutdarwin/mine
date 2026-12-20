# Staff Tracker

ប្រព័ន្ធគ្រប់គ្រងវត្តមាន និងបុគ្គលិក (Employee Attendance & HR) — Node.js + Express + MySQL

## មុខងារ
- Login/Logout (session ក្នុង MySQL, bcrypt), role **admin** និង **employee**, ចាក់សោ account ក្រោយ login ខុស ៥ ដង (១៥ នាទី)
- Dashboard, Employees (បន្ថែម/កែ/លុប/រូបថត), Teams (តាមនាយកដ្ឋាន), Attendance, Leave, Accounts, Office QR
- QR + GPS check-in សម្រាប់បុគ្គលិក, ការកត់ដោយដៃសម្រាប់ admin
- Employee portal (`/me.html`): មើលវត្តមានថ្ងៃនេះ ស្នើសុំច្បាប់ ប្តូរពាក្យសម្ងាត់
- ភាសាខ្មែរ/English, light/dark, responsive, update ស្វ័យប្រវត្តិរៀងរាល់ ១០ វិនាទី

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
public/              login, checkin (QR), index (admin), me (employee), js/live.js, js/teams.js
uploads/             រូបថតបុគ្គលិក (កុំ commit)
```

## Deploy (សំខាន់)
- ប្រើ **HTTPS** (GPS ទូរស័ព្ទត្រូវការ) និងដាក់ `NODE_ENV=production`, `PUBLIC_URL=https://...`
- ដាក់ volume អចិន្ត្រៃយ៍សម្រាប់ `uploads/` និង backup MySQL ជាប្រចាំ
- កំណត់ទីតាំងការិយាល័យក្នុង tab **Office QR** ហើយបោះពុម្ព QR

## ដែនកំណត់ដែលស្គាល់
- លុបបុគ្គលិក លុបប្រវត្តិវត្តមាន/ច្បាប់របស់គេដែរ (ON DELETE CASCADE)
- មិនទាន់មាន៖ របាយការណ៍ប្រចាំខែ, កំណត់ Absent ស្វ័យប្រវត្តិ, សមតុល្យថ្ងៃច្បាប់, calendar, notifications
