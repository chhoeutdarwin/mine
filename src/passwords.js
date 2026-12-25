// Password policy: length 10-72, no common/weak passwords, not the username, and (optional) leaked-password check
// via Have I Been Pwned k-anonymity (only the first 5 chars of the SHA-1 are sent; fails open if offline).
const crypto = require('crypto');
const COMMON = new Set(`password password1 password12 password123 passw0rd p@ssw0rd p@ssword 12345678 123456789 1234567890 0123456789
11111111 00000000 88888888 12341234 123123123 1q2w3e4r 1q2w3e4r5t qwertyuiop qwerty123 qwertyui asdfghjkl zxcvbnm1 abc12345
abcd1234 admin123 admin1234 administrator welcome1 welcome123 letmein123 iloveyou1 changeme changeme123 staff123 staff1234
tracker123 company123 cambodia123 phnompenh khmer123 internet1 football1 monkey123 dragon123 master123 login123 test1234 default123`.split(/\s+/));

function weakness(password, username = '') {
  const p = String(password || '');
  if (p.length < 10) return 'Password must be at least 10 characters';
  if (p.length > 72) return 'Password must be at most 72 characters';
  const low = p.toLowerCase();
  if (COMMON.has(low)) return 'This password is too common';
  if (new Set(low).size < 4) return 'Password is too repetitive';
  const u = String(username || '').toLowerCase();
  if (u.length >= 3 && low.includes(u)) return 'Password must not contain the username';
  if (/^(?:0123456789|1234567890|abcdefghij|qwertyuiop)/.test(low) || /^\d+$/.test(p) && /(\d)\1{5,}/.test(p)) return 'Password is too easy to guess';
  if (!/[A-Za-z]/.test(p) || !/[0-9\W_]/.test(p)) return 'Use letters and at least one number or symbol';
  return null;
}

async function leaked(password) {
  if (process.env.HIBP_CHECK === '0') return false;
  try {
    const h = crypto.createHash('sha1').update(password).digest('hex').toUpperCase();
    const r = await fetch('https://api.pwnedpasswords.com/range/' + h.slice(0, 5), {
      headers: { 'Add-Padding': 'true' }, signal: AbortSignal.timeout(2500) });
    if (!r.ok) return false;
    const suffix = h.slice(5);
    for (const line of (await r.text()).split('\n')) {
      const [s, n] = line.trim().split(':');
      if (s === suffix && Number(n) > 0) return true;
    }
  } catch { /* offline -> fail open */ }
  return false;
}

module.exports = { weakness, leaked };
