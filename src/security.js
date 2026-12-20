// Security: headers, CSRF, ចាក់សោ account ក្រោយ login ខុស ៥ ដង (ដាក់ក្បែរ server.js)
module.exports = (app, db) => {
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' });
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
      if (u.status === 'locked') { // ដោះសោដោយស្វ័យប្រវត្តិក្រោយ ១៥ នាទី
        const [[last]] = await db.query("SELECT COUNT(*) AS n FROM login_logs WHERE user_id=? AND action='failed' AND created_at > NOW() - INTERVAL 15 MINUTE", [u.id]);
        if (last.n) return res.status(423).json({ error: 'Account locked. Try again in 15 minutes.' });
        await db.query("UPDATE users SET status='active', failed_attempts=0 WHERE id=?", [u.id]);
      }
      res.on('finish', () => {
        const ok = res.statusCode === 200;
        if (!ok && res.statusCode !== 401) return;
        const sql = ok ? "UPDATE users SET failed_attempts=0, last_login_at=NOW() WHERE id=?"
          : "UPDATE users SET failed_attempts=LEAST(failed_attempts+1,100), status=IF(failed_attempts>=5,'locked',status) WHERE id=?";
        Promise.all([db.query(sql, [u.id]), db.query('INSERT INTO login_logs (user_id, action) VALUES (?,?)', [u.id, ok ? 'login' : 'failed'])])
          .catch(e => console.error(e.message));
      });
      next();
    } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
  });
};
