# Staff Tracker — មគ្គុទ្ទេសក៍ដាក់ឲ្យប្រើពិត (ម្តងមួយជំហាន)

## A. ដំឡើងលើកុំព្យូទ័រ (សាកល្បង)
1. Paste ឯកសារទាំងអស់ពី zip ជំនួស project (កុំលុប `.env` និង `src/image.png`)។
2. `npm install` (ដំឡើង mysql2 ថ្មី ដែលជួសជុល npm audit)។
3. កែ `.env` តាម `.env.example` (ដាក់ `OFFICE_IPS` ពេលនៅ Wi-Fi ការិយាល័យ)។
4. `npm test` → ត្រូវ pass 9។
5. `npm start` → បើក http://localhost:3000 → login។
6. លុបឯកសារចាស់ដែលមិនប្រើ: `public/js/live.js`, `public/js/teams.js`, `project_context.txt`។

## B. កំណត់ការិយាល័យ (Admin)
1. ចូល Admin → ទំព័រ QR។
2. ឈរនៅមុខការិយាល័យ ចុច "Use my location" → Save (Radius = 30)។
3. ធីក "Require selfie" បើចង់បាន។
4. Print QR ចុច Print ហើយបិទនៅមុខការិយាល័យ។

## C. Deploy លើអ៊ីនធឺណិត (HTTPS ចាំបាច់ សម្រាប់កាមេរ៉ា និង GPS)
1. ជ្រើស host (Railway / Render / VPS) + MySQL។ 
2. Environment variables: `DB_*`, `SESSION_SECRET` (វែង ចៃដន្យ), `NODE_ENV=production`, `PUBLIC_URL=https://your-domain`, `TZ_OFFSET=+07:00`, `OFFICE_IPS`, `SESSION_HOURS=720`, `ADMIN_SESSION_HOURS=8`, `FALLBACK_MAX_PER_MONTH=3`។
3. Run schema: `database/schema.sql` ម្តង (server ក៏បន្ថែម column ថ្មីដោយស្វ័យប្រវត្តិ)។
4. បង្កើត admin: `npm run create-admin -- boss 'ពាក្យសម្ងាត់-យ៉ាងតិច-10-តួ'`។
5. បើក `https://your-domain/healthz` ត្រូវឃើញ `{"ok":true}`។
6. Backup MySQL ជាប្រចាំ + ថត `uploads/` (រូបបុគ្គលិក និង selfie)។

## D. ដំឡើងជា app លើទូរស័ព្ទ (PWA)
- Android (Chrome): បើកគេហទំព័រ → ម៉ឺនុយ ⋮ → "Install app / Add to Home screen"។
- iPhone (Safari): ប៊ូតុង Share → "Add to Home Screen"។
- ឲ្យបុគ្គលិកចាស់ៗ: ដំឡើង និង login ឲ្យគាត់ម្តង។ បន្ទាប់ពីនោះគាត់ចុចរូបតំណាង → ចុច "ស្កេន QR"។

## E. ប្រតិបត្តិការប្រចាំថ្ងៃ
- ទំព័រ QR → "ត្រូវពិនិត្យ": យល់ព្រម/បដិសេធ ការចុះវត្តមាន pending និង "គ្មាន QR"។
- បុគ្គលិកបាត់ទូរស័ព្ទ: Accounts → Reset password (session ចាស់ត្រូវបិទភ្លាម)។
- Password: យ៉ាងតិច 10 តួ, ហាមពាក្យងាយ, ពិនិត្យ leaked ដោយស្វ័យប្រវត្តិ។
