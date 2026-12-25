// Service worker តូច: ធ្វើឲ្យអាចដំឡើង (Add to Home Screen) ហើយមិន cache ទិន្នន័យ/JS ដើម្បីកុំឲ្យចាស់
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate') return; // API និង asset ទៅ network ធម្មតា
  e.respondWith(fetch(e.request).catch(() => new Response(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:system-ui;background:#0b1424;color:#e8edf6;display:grid;place-items:center;min-height:100vh;text-align:center;padding:24px"><div><h2>Staff Tracker</h2><p>No internet connection. Connect and try again.<br>គ្មានអ៊ីនធឺណិត។ សូមភ្ជាប់ ហើយព្យាយាមម្តងទៀត។</p></div>',
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});
