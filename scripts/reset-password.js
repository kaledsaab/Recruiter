#!/usr/bin/env node
/**
 * Emergency password reset, run on the server:
 *   npm run reset-password -- <email> [new-password]
 * Without a new password, a random one is generated and printed.
 * Works while the portal is running.
 */
const crypto = require('node:crypto');
const path = require('node:path');
const config = require('../src/config');
const { openDb } = require('../src/db');
const { hashPassword, normalizeEmail, isValidPassword, MIN_PASSWORD_LENGTH } = require('../src/auth');

const [emailArg, passwordArg] = process.argv.slice(2);
if (!emailArg) {
  console.error('Usage: npm run reset-password -- <email> [new-password]');
  process.exit(2);
}

// No look-alike characters (l/I/1, O/0) so the password is easy to read and type.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
const password = passwordArg || Array.from(crypto.randomBytes(14), (b) => ALPHABET[b % ALPHABET.length]).join('');
if (!isValidPassword(password)) {
  console.error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  process.exit(2);
}

const db = openDb(path.join(config.dataDir, 'recruiter.db'), {
  adminEmail: config.adminEmail, adminPassword: config.adminPassword, hashPassword,
});
const email = normalizeEmail(emailArg);
const user = db.prepare('SELECT id, name, role, active FROM users WHERE email = ?').get(email);
if (!user) {
  const emails = db.prepare('SELECT email, role FROM users ORDER BY role, email').all();
  console.error(`No account with email ${email}. Existing accounts:`);
  for (const u of emails) console.error(`  ${u.email} (${u.role})`);
  process.exit(1);
}
db.prepare('UPDATE users SET password_hash = ?, active = 1 WHERE id = ?').run(hashPassword(password), user.id);
db.prepare("UPDATE password_resets SET used_at = datetime('now') WHERE user_id = ? AND used_at IS NULL").run(user.id);
console.log(`Password reset for ${email} (${user.role}).`);
console.log(`NEW_PASSWORD=${password}`);
