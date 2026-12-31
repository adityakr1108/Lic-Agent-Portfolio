import { b64, un64, seal, open, indexKey, indexHash } from './vault.js';

const enc = new TextEncoder();
const one = (db, sql, ...args) => db.prepare(sql).bind(...args).first();
const run = (db, sql, ...args) => db.prepare(sql).bind(...args).run();
const reply = (data, status = 200, headers = {}) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));
const hash = async s => b64(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s))));
const cookie = (name, value, age) => name + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + age;
const readCookie = (r, name) => (r.headers.get('Cookie') || '').split(';').map(s => s.trim()).find(s => s.startsWith(name + '='))?.slice(name.length + 1);
function redirect(location, cookies = []) {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers });
}
export async function appSession(request, env) {
  const sid = readCookie(request, '__Host-app_session');
  if (!sid) return null;
  return (await one(env.DB, 'SELECT email FROM app_sessions WHERE session_hash=? AND expires_at>?', await hash(sid), Date.now()))?.email || null;
}
export async function agentProfile(env, email) {
  if (!email) return null;
  const row = await one(env.DB, 'SELECT profile_cipher FROM registrations WHERE email=?', email);
  if (!row) return null;
  const profile = JSON.parse(await open(env, row.profile_cipher, 'registration:' + email));
  return { name: profile.name || '', mobile: profile.mobile || '', agentCode: profile.agentCode || profile.clientId || '', email };
}
async function limit(env, value, max, period) {
  const key = await indexHash(await indexKey(env), 'auth-limit', value), now = Date.now();
  const row = await one(env.DB, `INSERT INTO auth_limits(key,window_at,count) VALUES (?,?,1)
    ON CONFLICT(key) DO UPDATE SET count=CASE WHEN window_at<? THEN 1 ELSE count+1 END,
    window_at=CASE WHEN window_at<? THEN excluded.window_at ELSE window_at END RETURNING count`, key, now, now - period, now - period);
  return row.count <= max;
}
function ready(env) { return Boolean(env.GMAIL_ENCRYPTION_KEY && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_SIGNIN_REDIRECT_URI); }
async function jsonBody(request) {
  if (Number(request.headers.get('content-length') || 0) > 4096) throw new Error();
  const raw = await request.text();
  if (raw.length > 4096) throw new Error();
  return JSON.parse(raw);
}
export async function authRoute(request, env) {
  const url = new URL(request.url), path = url.pathname, db = env.DB;
  if (path === '/api/auth/status' && request.method === 'GET') {
    const email = await appSession(request, env);
    return reply({ email, configured: ready(env), signupAvailable: Boolean(ready(env) && env.RESEND_API_KEY) });
  }
  if (path === '/api/auth/profile' && request.method === 'GET') {
    const email = await appSession(request, env);
    return email ? reply({ profile: await agentProfile(env, email) }) : reply({ error: 'Sign in first.' }, 401);
  }
  if (path.startsWith('/api/auth/') && request.method === 'POST') {
    if (request.headers.get('Origin') !== url.origin || request.headers.get('X-Requested-With') !== 'LICPortfolio') return reply({ error: 'Invalid origin.' }, 403);
    if (path === '/api/auth/logout') {
      const sid = readCookie(request, '__Host-app_session');
      if (sid) await run(db, 'DELETE FROM app_sessions WHERE session_hash=?', await hash(sid));
      return reply({ ok: true }, 200, { 'Set-Cookie': cookie('__Host-app_session', '', 0) });
    }
    if (!ready(env)) return reply({ error: 'Account services are not configured.' }, 503);
    let input;
    try { input = await jsonBody(request); } catch { return reply({ error: 'Invalid request.' }, 400); }
    if (path === '/api/auth/profile') {
      const email = await appSession(request, env);
      if (!email) return reply({ error: 'Sign in first.' }, 401);
      const name = String(input.name || '').trim(), agentCode = String(input.agentCode || '').trim();
      const mobile = String(input.mobile || '').replace(/[\s()-]/g, '');
      if (!name || name.length > 100 || !agentCode || agentCode.length > 80 || !/^\+?\d{10,15}$/.test(mobile)) {
        return reply({ error: 'Enter a name, agent code and valid mobile number.' }, 400);
      }
      const cipher = await seal(env, JSON.stringify({ name, mobile, clientId: agentCode }), 'registration:' + email);
      await run(db, 'UPDATE registrations SET profile_cipher=? WHERE email=?', cipher, email);
      return reply({ profile: { name, mobile, agentCode, email } });
    }
    const email = String(input.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return reply({ error: 'Enter a valid email.' }, 400);
    if (path === '/api/auth/signup') {
      if (!env.RESEND_API_KEY) return reply({ error: 'Email delivery is not configured.' }, 503);
      const name = String(input.name || '').trim().slice(0, 100), clientId = String(input.clientId || '').trim().slice(0, 80);
      const mobile = String(input.mobile || '').replace(/[\s()-]/g, '');
      if (!name || !clientId || !/^\+?\d{10,15}$/.test(mobile)) return reply({ error: 'Enter your name, agent ID and a valid mobile number.' }, 400);
      const ip = request.headers.get('CF-Connecting-IP') || 'local';
      if (!await limit(env, 'ip:' + ip, 20, 3600000) || !await limit(env, 'email:' + email, 5, 3600000)) return reply({ error: 'Too many requests. Try later.' }, 429);
      if (await one(db, 'SELECT email FROM registrations WHERE email=?', email)) return reply({ error: 'Account already registered. Sign in with Google.' }, 409);
      const bytes = crypto.getRandomValues(new Uint32Array(1));
      const code = String(bytes[0] % 1000000).padStart(6, '0');
      const digest = await indexHash(await indexKey(env), email, 'otp:' + code);
      const profile = await seal(env, JSON.stringify({ name, clientId, mobile }), 'registration:' + email);
      await run(db, `INSERT INTO signup_codes(email,profile_cipher,code_hash,expires_at,sent_at) VALUES (?,?,?,?,?)
        ON CONFLICT(email) DO UPDATE SET profile_cipher=excluded.profile_cipher,code_hash=excluded.code_hash,
        expires_at=excluded.expires_at,attempts=0,sent_at=excluded.sent_at`, email, profile, digest, Date.now() + 600000, Date.now());
      const res = await fetch('https://api.resend.com/emails', { method: 'POST', headers: {
        Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json'
      }, body: JSON.stringify({ from: 'no-reply@adityakr1108.tech', to: [email], subject: 'PolicyMitra verification code',
        text: 'Your verification code is ' + code + '. It expires in 10 minutes.' }), signal: AbortSignal.timeout(15000) });
      if (!res.ok) {
        await run(db, 'DELETE FROM signup_codes WHERE email=? AND code_hash=?', email, digest);
        return reply({ error: 'Verification email could not be delivered.' }, 502);
      }
      return reply({ sent: true });
    }
    if (path === '/api/auth/verify') {
      const row = await one(db, `UPDATE signup_codes SET attempts=attempts+1 WHERE email=? AND expires_at>? AND attempts<5 RETURNING *`, email, Date.now());
      if (!row || !/^\d{6}$/.test(String(input.code || ''))) return reply({ error: 'Code expired or invalid.' }, 400);
      const expected = await indexHash(await indexKey(env), email, 'otp:' + input.code);
      const a = enc.encode(expected), b = enc.encode(row.code_hash);
      let diff = a.length ^ b.length;
      for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
      if (diff) return reply({ error: 'Code expired or invalid.' }, 400);
      await db.batch([
        db.prepare('INSERT OR IGNORE INTO registrations(email,profile_cipher,verified_at) VALUES (?,?,?)').bind(email, row.profile_cipher, Date.now()),
        db.prepare('DELETE FROM signup_codes WHERE email=?').bind(email)
      ]);
      return reply({ verified: true });
    }
  }
  if (path === '/auth/signin' && request.method === 'GET') {
    if (!ready(env) || url.origin !== new URL(env.GOOGLE_SIGNIN_REDIRECT_URI).origin) return redirect('/workspace?auth=setup');
    const state = random(), verifier = random(), id = await hash(state);
    await run(db, 'INSERT INTO gmail_oauth_flows VALUES (?,?,?)', id, await seal(env, verifier, 'flow:' + id), Date.now() + 600000);
    const params = new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, redirect_uri: env.GOOGLE_SIGNIN_REDIRECT_URI,
      response_type: 'code', scope: 'openid email', state, code_challenge: await hash(verifier), code_challenge_method: 'S256' });
    return redirect('https://accounts.google.com/o/oauth2/v2/auth?' + params, [cookie('__Host-signin_flow', state, 600)]);
  }
  if (path === '/auth/signin/callback' && request.method === 'GET') {
    const clear = cookie('__Host-signin_flow', '', 0);
    try {
      const state = url.searchParams.get('state'), code = url.searchParams.get('code');
      if (!ready(env) || url.origin !== new URL(env.GOOGLE_SIGNIN_REDIRECT_URI).origin || !state || !code || state !== readCookie(request, '__Host-signin_flow')) throw new Error();
      const id = await hash(state);
      const flow = await one(db, 'DELETE FROM gmail_oauth_flows WHERE state_hash=? AND expires_at>? RETURNING verifier_cipher', id, Date.now());
      if (!flow) throw new Error();
      const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, code, grant_type: 'authorization_code',
        redirect_uri: env.GOOGLE_SIGNIN_REDIRECT_URI, code_verifier: await open(env, flow.verifier_cipher, 'flow:' + id)
      }), signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error();
      const tokens = await res.json();
      const info = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: 'Bearer ' + tokens.access_token }, signal: AbortSignal.timeout(20000) });
      if (!info.ok) throw new Error();
      const user = await info.json(), email = String(user.email || '').toLowerCase();
      if (user.email_verified !== true || !await one(db, 'SELECT email FROM registrations WHERE email=?', email)) return redirect('/workspace?auth=unregistered', [clear]);
      const sid = random();
      await run(db, 'INSERT INTO app_sessions VALUES (?,?,?)', await hash(sid), email, Date.now() + 7 * 86400000);
      return redirect('/workspace', [clear, cookie('__Host-app_session', sid, 604800)]);
    } catch { return redirect('/workspace?auth=failed', [clear]); }
  }
  return null;
}
