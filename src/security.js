// Security: headers, CSRF, ចាក់សោ account ក្រោយ login ខុស ៥ ដង (ដាក់ក្បែរ server.js)
module.exports = (app, db) => {
  const production = process.env.NODE_ENV === 'production';
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
      // ទីតាំងប្រើបានតែលើគេហទំព័ររបស់យើង (ចាំបាច់សម្រាប់ check-in) កាមេរ៉ា/មីក្រូផូនបិទ
      'Permissions-Policy': 'geolocation=(self), camera=(self), microphone=()',
    });
    res.set('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'");
    if (production) res.set('Strict-Transport-Security', 'max-age=15552000'); // ប្រើ HTTPS ជានិច្ច
    if (/\.backup\.html$/i.test(req.path)) return res.status(404).end();
    const origin = req.get('origin');
    if (origin && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && origin.split('//')[1] !== req.get('host'))
      return res.status(403).json({ error: 'Bad origin' });
    next();
  });

  app.use('/api', async (req, res, next) => {
    try {
      if (req.path !== '/login') { // account ដែលត្រូវចាក់សោ ត្រូវចេញពីប្រព័ន្ធ
        if (req.session.userId) {
          const [[u]] = await db.query('SELECT status FROM users WHERE id=?', [req.session.userId]);
          if (u && u.status === 'locked') return req.session.destroy(() => res.status(401).json({ error: 'Account locked' }));
        }
        return next();
      }
      const [[u]] = await db.query('SELECT id, status FROM users WHERE username=?', [String(req.body?.username || '').trim()]);
      if (!u) return next();
      // login ខុសក្នុង ១៥ នាទីចុងក្រោយ? (ប្រើទាំងសម្រាប់ដោះសោ និងសម្រាប់ចាប់ផ្តើមរាប់ពី ០ ឡើងវិញ)
      const [[last]] = await db.query("SELECT COUNT(*) AS n FROM login_logs WHERE user_id=? AND action='failed' AND created_at > NOW() - INTERVAL 15 MINUTE", [u.id]);
      if (u.status === 'locked') { // ដោះសោដោយស្វ័យប្រវត្តិក្រោយ ១៥ នាទី
        if (last.n) return res.status(423).json({ error: 'Account locked. Try again in 15 minutes.' });
        await db.query("UPDATE users SET status='active', failed_attempts=0 WHERE id=?", [u.id]);
      } else if (!last.n) { // ការព្យាយាមខុសចាស់ៗ (ច្រើនថ្ងៃមុន) មិនត្រូវបូកបន្ថែមទេ
        await db.query('UPDATE users SET failed_attempts=0 WHERE id=? AND failed_attempts>0', [u.id]);
      }
      res.on('finish', () => {
        const ok = res.statusCode === 200;
        if (!ok && res.statusCode !== 401) return;
        const sql = ok ? "UPDATE users SET failed_attempts=0, last_login_at=NOW() WHERE id=?"
          : "UPDATE users SET failed_attempts=LEAST(failed_attempts+1,100), status=IF(failed_attempts>=5,'locked',status) WHERE id=?";
        Promise.all([db.query(sql, [u.id]), db.query('INSERT INTO login_logs (user_id, action, ip, ua) VALUES (?,?,?,?)', [u.id, ok ? 'login' : 'failed', String(req.ip || '').slice(0, 45), String(req.get('user-agent') || '').slice(0, 200)])])
          .catch(e => console.error(e.message));
      });
      next();
    } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
  });
};