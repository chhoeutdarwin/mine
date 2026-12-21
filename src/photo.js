// រូបថតបុគ្គលិក (ដាក់ក្បែរ server.js). file រក្សាទុកក្នុង uploads/ ដែលត្រូវ login ទើបមើលបាន
const express = require('express');
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

module.exports = (app, db, { wrap, adminOnly, canAct }) => {
  const DIR = path.join(__dirname, '..', 'uploads');
  const find = async id => (await db.query('SELECT photo_path FROM employees WHERE id=?', [id]))[0][0];
  const drop = name => name && fs.unlink(path.join(DIR, path.basename(name))).catch(() => {});

  app.get('/api/v2/photos', adminOnly, wrap(async (req, res) => {
    const [rows] = await db.query('SELECT id, photo_path FROM employees WHERE photo_path IS NOT NULL');
    res.json(rows);
  }));

  app.get('/api/v2/employees/:id/photo', wrap(async (req, res) => {
    if (!canAct(req, req.params.id)) return res.status(403).end(); // admin ឬម្ចាស់រូបខ្លួនឯង
    const e = await find(req.params.id);
    if (!e?.photo_path) return res.status(404).end();
    res.sendFile(path.join(DIR, path.basename(e.photo_path)));
  }));

  app.put('/api/v2/employees/:id/photo', adminOnly, express.raw({ type: ['image/jpeg', 'image/png'], limit: '2mb' }), wrap(async (req, res) => {
    const b = req.body;
    // ពិនិត្យ byte ដើម file មិនជឿលើឈ្មោះ ឬ header ទេ
    const ext = !Buffer.isBuffer(b) ? null : b.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'jpg'
      : b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'png' : null;
    if (!ext) return res.status(400).json({ error: 'JPG or PNG only' });
    const e = await find(req.params.id);
    if (!e) return res.status(404).json({ error: 'Employee not found' });
    const name = `${crypto.randomBytes(12).toString('hex')}.${ext}`;
    await fs.mkdir(DIR, { recursive: true });
    await fs.writeFile(path.join(DIR, name), b);
    await db.query('UPDATE employees SET photo_path=? WHERE id=?', [name, req.params.id]);
    await drop(e.photo_path);
    res.json({ ok: true });
  }));

  app.delete('/api/v2/employees/:id/photo', adminOnly, wrap(async (req, res) => {
    const e = await find(req.params.id);
    await db.query('UPDATE employees SET photo_path=NULL WHERE id=?', [req.params.id]);
    await drop(e?.photo_path);
    res.json({ ok: true });
  }));
};
