Staff Tracker - ការណែនាំដំឡើង (ជំហានម្ដងមួយៗ)

!! មុនគេ: BACKUP DATABASE
   mysqldump -u root -p mytrackerapp > backup.sql

1. Unzip staff-tracker-update.zip រួច copy ឯកសារទាំងនេះទៅលើ project របស់អ្នក (ឱ្យ path ដូចគ្នា):
   server.js
   src/rules.js            (ថ្មី)
   src/employees.js
   database/schema.sql
   scripts/create-admin.js
   public/index.html
   public/js/live.js
   public/me.html

2. ក្នុង .env (ហើយក្នុង env var នៅពេល deploy) ត្រូវមាន:
   LATE_AFTER=08:15
   (ចូលម៉ោង 08:15:00 = ទាន់ម៉ោង, ចាប់ពី 08:15:01 = យឺត)

3. Restart server:  npm start
   ពេលចាប់ផ្ដើម migrate() នឹងបន្ថែមខ្លួនឯង (មិនបាត់ទិន្នន័យ):
   - columns employees.active, employees.left_date
   - index លើ attendance.work_date
   - ថ្ងៃឈប់សម្រាកកម្ពុជា (ឆ្នាំនេះ និងឆ្នាំក្រោយ)

4. បើ boss មិនទាន់មាន Employee ID (ST-0001): បង្កើត admin ថ្មីដោយ
   node scripts/create-admin.js <username> '<password>'
   (script ថ្មីបង្កើត employee ភ្ជាប់ជាមួយ)

5. ស្ដារនិយោជិតដែលបាន archive:
   UPDATE employees SET active = 1, left_date = NULL WHERE id = <id>;
   រួចបង្កើតគណនីថ្មីឱ្យគាត់។

6. រួច git add / commit / push ដោយខ្លួនឯង។