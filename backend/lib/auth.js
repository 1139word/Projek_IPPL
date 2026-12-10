// Logika akun, sesi, dan logout (UC-09, UC-10)

const crypto = require('node:crypto');

const SESSION_MS = 30 * 24 * 60 * 60 * 1000;

class AuthError extends Error {
  constructor(code, message, status) { super(message); this.code = code; this.status = status; }
}

// Credit awal akun baru
function starterCredit() {
  const n = Number(process.env.CREDIT_AWAL);
  return Number.isInteger(n) && n >= 0 ? n : 10;
}

// Hash token sesi
function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// Data akun untuk extension
function publicUser(user) {
  return {
    email: user.email,
    picture: user.picture_url,
    credit: { left: user.credit_left }
  };
}

// Login Google dan registrasi otomatis (UC-09, UC-10)
async function loginWithGoogle(accessToken, deps) {
  const { store, verifyGoogleToken, now = () => new Date() } = deps;
  if (!accessToken || typeof accessToken !== 'string') throw new AuthError('BAD_REQUEST', 'Token Google tidak dikirim', 400);

  const profile = await verifyGoogleToken(accessToken);
  let user = await store.findUserByGoogleSub(profile.sub);
  if (!user) {
    user = await store.insertUser({
      googleSub: profile.sub,
      email: profile.email,
      pictureUrl: profile.picture || null,
      creditLeft: starterCredit()
    });
  } else if (user.email !== profile.email || user.picture_url !== (profile.picture || null)) {
    await store.updateProfile(user.id, { email: profile.email, pictureUrl: profile.picture || null });
    user = { ...user, email: profile.email, picture_url: profile.picture || null };
  }

  const token = crypto.randomBytes(32).toString('base64url');
  await store.insertSession({ tokenHash: hashToken(token), userId: user.id, expiresAt: new Date(now().getTime() + SESSION_MS) });
  return { token, user: publicUser(user) };
}

// Ambil pengguna dari token sesi
async function userFromSession(token, deps) {
  const { store, now = () => new Date() } = deps;
  if (!token) return null;
  const tokenHash = hashToken(token);
  const row = await store.findSession(tokenHash);
  if (!row) return null;
  if (now() >= new Date(row.session_expires_at)) {
    await store.deleteSession(tokenHash);
    return null;
  }
  return row;
}

// Logout
async function logout(token, { store }) {
  if (token) await store.deleteSession(hashToken(token));
}

module.exports = { loginWithGoogle, userFromSession, logout, publicUser, hashToken, starterCredit, AuthError, SESSION_MS };
