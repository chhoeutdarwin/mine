STAFF TRACKER v2 - ជំហានដំឡើង (មើលសារពេញក្នុង chat)
1. BACKUP database មុនសិន: mysqldump -u root -p ឈ្មោះ_database > backup.sql
2. Extract zip នេះទៅលើ folder project (Replace ឯកសារដែលមានស្រាប់) - កុំលុប .env របស់អ្នក
3. លុបឯកសារចាស់ទាំងពីរនេះ (zip លុបមិនបាន): public/js/live.js និង public/js/teams.js
4. npm install
5. (ជាជម្រើស) បន្ថែមក្នុង .env: WORK_DAYS=1,2,3,4,5  (មើល .env.example)
6. npm start  -> database ត្រូវ migrate ស្វ័យប្រវត្តិ (បន្ថែម column/table ថ្មី មិនលុបទិន្នន័យ)
7. ចូល admin > Office QR កំណត់ទីតាំង; Calendar > បន្ថែមថ្ងៃឈប់ចល័ត
8. git add . && git commit -m "v2" && git push
