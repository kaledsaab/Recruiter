const crypto = require('node:crypto');
const express = require('express');
const {
  verifyPassword, signToken, hashPassword, normalizeEmail, isValidEmail, isValidPassword, MIN_PASSWORD_LENGTH,
} = require('../auth');
const { tx } = require('../db');

const RESET_CODE_MINUTES = 15;
const RESET_RESEND_SECONDS = 60;
const RESET_MAX_ATTEMPTS = 5;
const PROFILE_FIELDS = 'id, name, email, phone, role, company, notify_whatsapp, notify_push';

module.exports = (ctx, auth) => {
  const r = express.Router();
  const { db, config, whatsapp } = ctx;
  const logger = ctx.logger || console;

  r.post('/login', (req, res) => {
    const { email, password } = req.body || {};
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(normalizeEmail(email));
    if (!user || !user.active || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    const token = signToken({ sub: user.id, role: user.role }, config.jwtSecret);
    const { password_hash, ...safe } = user;
    res.json({ token, user: safe });
  });

  r.get('/me', auth, (req, res) => {
    res.json(db.prepare(`SELECT ${PROFILE_FIELDS} FROM users WHERE id = ?`).get(req.user.id));
  });

  // Update own profile. Changing the email or password requires the current password.
  r.put('/me', auth, (req, res) => {
    const { name, phone, password, current_password, notify_whatsapp, notify_push } = req.body || {};
    const cur = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    const email = req.body?.email === undefined ? cur.email : normalizeEmail(req.body.email);
    const emailChanged = email !== cur.email;
    if (emailChanged && !isValidEmail(email)) return res.status(400).json({ error: 'Please enter a valid email address' });
    if (password && !isValidPassword(password)) {
      return res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` });
    }
    if ((emailChanged || password) && !verifyPassword(current_password ?? '', cur.password_hash)) {
      return res.status(403).json({ error: 'Current password is incorrect' });
    }
    try {
      db.prepare('UPDATE users SET name = ?, email = ?, phone = ?, notify_whatsapp = ?, notify_push = ?, password_hash = ? WHERE id = ?').run(
        name || cur.name,
        email,
        phone ?? cur.phone,
        notify_whatsapp === undefined ? cur.notify_whatsapp : notify_whatsapp ? 1 : 0,
        notify_push === undefined ? cur.notify_push : notify_push ? 1 : 0,
        password ? hashPassword(password) : cur.password_hash,
        req.user.id,
      );
    } catch (e) {
      if (String(e.message).includes('UNIQUE')) return res.status(409).json({ error: 'This email is already used by another account' });
      throw e;
    }
    res.json(db.prepare(`SELECT ${PROFILE_FIELDS} FROM users WHERE id = ?`).get(req.user.id));
  });

  /**
   * Forgot password: sends a one-time 6-digit code to the account's WhatsApp number.
   * Always answers the same way so it does not reveal which emails have accounts.
   */
  r.post('/forgot', (req, res) => {
    const email = normalizeEmail(req.body?.email);
    if (!isValidEmail(email)) return res.status(400).json({ error: 'Please enter a valid email address' });
    const answer = { ok: true, message: 'If an account exists for this email, a reset code has been sent to its WhatsApp number.' };

    const user = db.prepare('SELECT id, phone, active FROM users WHERE email = ?').get(email);
    if (!user || !user.active) return res.json(answer);
    const recent = db.prepare("SELECT 1 FROM password_resets WHERE user_id = ? AND created_at > datetime('now', ?)")
      .get(user.id, `-${RESET_RESEND_SECONDS} seconds`);
    if (recent) return res.json(answer);
    if (!String(user.phone || '').replace(/\D/g, '')) {
      logger.warn(`[password-reset] ${email} has no WhatsApp number; an administrator must reset this password`);
      return res.json(answer);
    }

    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    tx(db, () => {
      db.prepare("UPDATE password_resets SET used_at = datetime('now') WHERE user_id = ? AND used_at IS NULL").run(user.id);
      db.prepare("INSERT INTO password_resets (user_id, code_hash, expires_at) VALUES (?, ?, datetime('now', ?))")
        .run(user.id, hashPassword(code), `+${RESET_CODE_MINUTES} minutes`);
    });
    const text = `*Password reset*\nYour code is ${code}. It expires in ${RESET_CODE_MINUTES} minutes.\nIf you did not ask for this, ignore this message.`;
    Promise.resolve()
      .then(() => whatsapp.send(user.phone, text))
      .catch((e) => logger.error(`[password-reset] WhatsApp send failed: ${e.message}`));
    res.json(answer);
  });

  // Reset the password with the code from /forgot.
  r.post('/reset', (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const code = String(req.body?.code ?? '').replace(/\s/g, '');
    const { password } = req.body || {};
    if (!isValidPassword(password)) {
      return res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` });
    }
    const invalid = () => res.status(400).json({ error: 'The code is invalid or has expired. Request a new one.' });
    const user = db.prepare('SELECT id, active FROM users WHERE email = ?').get(email);
    if (!user || !user.active) return invalid();
    const row = db.prepare(`SELECT * FROM password_resets WHERE user_id = ? AND used_at IS NULL
      AND expires_at > datetime('now') ORDER BY id DESC LIMIT 1`).get(user.id);
    if (!row || row.attempts >= RESET_MAX_ATTEMPTS) return invalid();
    if (!/^\d{6}$/.test(code) || !verifyPassword(code, row.code_hash)) {
      db.prepare('UPDATE password_resets SET attempts = attempts + 1 WHERE id = ?').run(row.id);
      return invalid();
    }
    tx(db, () => {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), user.id);
      db.prepare("UPDATE password_resets SET used_at = datetime('now') WHERE user_id = ? AND used_at IS NULL").run(user.id);
    });
    res.json({ ok: true });
  });

  // Register a mobile device token for push notifications
  r.post('/devices', auth, (req, res) => {
    const { token, platform } = req.body || {};
    if (!token) return res.status(400).json({ error: 'token is required' });
    db.prepare(
      'INSERT INTO device_tokens (user_id, token, platform) VALUES (?, ?, ?) ON CONFLICT(token) DO UPDATE SET user_id = excluded.user_id, platform = excluded.platform',
    ).run(req.user.id, token, platform || null);
    res.status(201).json({ ok: true });
  });

  r.delete('/devices/:token', auth, (req, res) => {
    db.prepare('DELETE FROM device_tokens WHERE token = ? AND user_id = ?').run(req.params.token, req.user.id);
    res.json({ ok: true });
  });

  return r;
};
