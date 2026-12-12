// Parent accounts and the Stripe subscription link for Ari Tutor.
//
// - A parent signs up with an email address and a password. No child details are collected.
// - Passwords are stored only as salted PBKDF2 hashes. Sign-in is a random token in an
//   HttpOnly cookie; only the token's hash is stored.
// - Stripe tells us about payment through a signed webhook. The Worker never holds a Stripe
//   API key and never sees card details.
//
// Config (wrangler vars):  SIGNUPS_OPEN ("1" to let the public sign up), TUTOR_CHECKOUT_URL,
//                          TUTOR_PAYMENT_LINK_ID, STRIPE_PORTAL_URL
// Secret:                  STRIPE_WEBHOOK_SECRET
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const enc = new TextEncoder();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
function same(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }

async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return b64u(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 100000 }, key, 256));
}
const COOKIE = 'ari_s', DAYS = 60;
const setCookie = (token, maxAge) => `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
function tokenFrom(req) { const m = (req.headers.get('cookie') || '').match(/(?:^|;\s*)ari_s=([A-Za-z0-9_-]{20,80})/); return m ? m[1] : null; }

export const hasAccess = (acc) => !!acc && ['trialing', 'active', 'past_due'].includes(acc.status);

export async function currentAccount(req, env) {
  const token = tokenFrom(req);
  if (!token) return null;
  return await env.DB.prepare(`SELECT a.id, a.email, a.status, a.founding, a.period_end FROM logins l JOIN accounts a ON a.id = l.account_id WHERE l.token_hash = ?1 AND l.expires_at > ?2`).bind(await sha256(token), new Date().toISOString()).first();
}
async function signIn(env, accountId) {
  const token = b64u(crypto.getRandomValues(new Uint8Array(32))), now = Date.now();
  await env.DB.prepare(`INSERT INTO logins (token_hash, account_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)`).bind(await sha256(token), accountId, new Date(now).toISOString(), new Date(now + DAYS * 86400000).toISOString()).run();
  return { 'set-cookie': setCookie(token, DAYS * 86400) };
}
function view(acc, env) {
  const open = env.SIGNUPS_OPEN === '1';
  if (!acc) return { signedIn: false, signupsOpen: open };
  const access = hasAccess(acc), link = env.TUTOR_CHECKOUT_URL || '';
  return {
    signedIn: true, signupsOpen: open, email: acc.email, status: acc.status, access, founding: !!acc.founding, periodEnd: acc.period_end || null,
    checkoutUrl: !access && link ? `${link}?client_reference_id=${acc.id}&prefilled_email=${encodeURIComponent(acc.email)}` : null,
    portalUrl: acc.status !== 'none' && env.STRIPE_PORTAL_URL ? `${env.STRIPE_PORTAL_URL}?prefilled_email=${encodeURIComponent(acc.email)}` : null,
  };
}

export async function signup(req, env, previewOk) {
  if (env.SIGNUPS_OPEN !== '1' && !previewOk) return json({ error: 'closed' }, 403);
  const b = await req.json().catch(() => ({}));
  const email = String(b.email || '').trim().toLowerCase(), password = String(b.password || '');
  if (!EMAIL.test(email) || email.length > 254) return json({ error: 'bad_email' }, 400);
  if (password.length < 8 || password.length > 200) return json({ error: 'bad_password' }, 400);
  if (b.adult !== true) return json({ error: 'adult_required' }, 400);
  if (await env.DB.prepare(`SELECT 1 FROM accounts WHERE email = ?1`).bind(email).first()) return json({ error: 'exists' }, 409);
  const id = crypto.randomUUID(), salt = b64u(crypto.getRandomValues(new Uint8Array(16)));
  await env.DB.prepare(`INSERT INTO accounts (id, email, pass_hash, pass_salt, created_at, status) VALUES (?1, ?2, ?3, ?4, ?5, 'none')`).bind(id, email, await hashPassword(password, salt), salt, new Date().toISOString()).run();
  const acc = { id, email, status: 'none', founding: 0 };
  return json(view(acc, env), 200, await signIn(env, id));
}

export async function login(req, env) {
  const b = await req.json().catch(() => ({}));
  const email = String(b.email || '').trim().toLowerCase(), password = String(b.password || '');
  if (!EMAIL.test(email) || !password) return json({ error: 'bad_login' }, 401);
  const since = new Date(Date.now() - 15 * 60000).toISOString();
  const fails = await env.DB.prepare(`SELECT COUNT(*) AS n FROM login_fails WHERE email = ?1 AND at > ?2`).bind(email, since).first();
  if ((fails?.n || 0) >= 8) return json({ error: 'too_many' }, 429);
  const row = await env.DB.prepare(`SELECT id, email, pass_hash, pass_salt, status, founding, period_end FROM accounts WHERE email = ?1`).bind(email).first();
  const got = await hashPassword(password.slice(0, 200), row ? row.pass_salt : 'no-such-account-salt');
  if (!row || !same(got, row.pass_hash)) {
    await env.DB.prepare(`INSERT INTO login_fails (email, at) VALUES (?1, ?2)`).bind(email, new Date().toISOString()).run();
    // The privacy policy says these are kept for no more than a day.
    await env.DB.prepare(`DELETE FROM login_fails WHERE at < ?1`).bind(new Date(Date.now() - 86400000).toISOString()).run();
    return json({ error: 'bad_login' }, 401);
  }
  return json(view(row, env), 200, await signIn(env, row.id));
}

export async function logout(req, env) {
  const token = tokenFrom(req);
  if (token) await env.DB.prepare(`DELETE FROM logins WHERE token_hash = ?1`).bind(await sha256(token)).run();
  return json({ signedIn: false }, 200, { 'set-cookie': setCookie('x', 0) });
}

// ---- Your data: a copy, and deletion ----
async function passwordOk(env, accountId, password) {
  const row = await env.DB.prepare(`SELECT pass_hash, pass_salt FROM accounts WHERE id = ?1`).bind(accountId).first();
  return !!row && !!password && same(await hashPassword(String(password).slice(0, 200), row.pass_salt), row.pass_hash);
}

// Everything we hold about the account and the learner's sessions, as a file the parent can keep.
export async function exportData(req, env) {
  const acc = await currentAccount(req, env);
  if (!acc) return json({ error: 'locked' }, 401);
  const full = await env.DB.prepare(`SELECT email, created_at, status, founding, period_end FROM accounts WHERE id = ?1`).bind(acc.id).first();
  const { results: sessions } = await env.DB.prepare(`SELECT id, day, started_at, ended_at, counted, ai, result, voice_chars FROM sessions WHERE family_id = ?1 ORDER BY started_at`).bind(acc.id).all();
  const { results: turns } = await env.DB.prepare(`SELECT t.session_id, t.at, t.phase, t.level, t.qkey, t.answer, t.correct, t.misconception, t.hint_level FROM turns t JOIN sessions s ON s.id = t.session_id WHERE s.family_id = ?1 ORDER BY t.id`).bind(acc.id).all();
  const bySession = new Map();
  for (const t of turns) { if (!bySession.has(t.session_id)) bySession.set(t.session_id, []); bySession.get(t.session_id).push({ at: t.at, part: t.phase, level: t.level, question: t.qkey, answer: t.answer, correct: t.correct === null ? null : !!t.correct, mistake: t.misconception, hintsShown: t.hint_level }); }
  let parse = (x) => { try { return x ? JSON.parse(x) : null; } catch (e) { return null; } };
  const body = {
    about: 'A copy of what Ari holds for this account. Payment details are held by Stripe, not by Ari.',
    exportedAt: new Date().toISOString(),
    account: { email: full.email, opened: full.created_at, subscription: full.status, foundingFamily: !!full.founding, currentPeriodEnds: full.period_end || null },
    sessions: sessions.map((x) => ({ day: x.day, started: x.started_at, finished: x.ended_at, tutored: !!x.counted, aiHints: !!x.ai, ariVoiceCharacters: x.voice_chars || 0, result: parse(x.result), answers: bySession.get(x.id) || [] })),
  };
  return new Response(JSON.stringify(body, null, 2), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-disposition': 'attachment; filename="ari-tutor-data.json"' } });
}

// Delete the learner's session records. This month's sessions are kept as bare counts (no answers,
// no results) so the monthly allowance still works; they go the next time records are deleted.
export async function deleteRecords(req, env) {
  const acc = await currentAccount(req, env);
  if (!acc) return json({ error: 'locked' }, 401);
  const b = await req.json().catch(() => ({}));
  if (!(await passwordOk(env, acc.id, b.password))) return json({ error: 'bad_password' }, 403);
  const now = new Date(), month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(now).slice(0, 7);
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM turns WHERE session_id IN (SELECT id FROM sessions WHERE family_id = ?1)`).bind(acc.id),
    env.DB.prepare(`DELETE FROM sessions WHERE family_id = ?1 AND (day NOT LIKE ?2 OR counted = 0)`).bind(acc.id, month + '%'),
    env.DB.prepare(`UPDATE sessions SET state = '{}', result = NULL, voice_chars = 0, voice_usd = 0, ended_at = COALESCE(ended_at, ?2) WHERE family_id = ?1`).bind(acc.id, now.toISOString()),
  ]);
  return json({ deleted: true });
}

// Delete the account and everything linked to it. Refused while a subscription is running,
// because the site cannot cancel a subscription at Stripe and the parent would keep being charged.
export async function deleteAccount(req, env) {
  const acc = await currentAccount(req, env);
  if (!acc) return json({ error: 'locked' }, 401);
  const b = await req.json().catch(() => ({}));
  if (!(await passwordOk(env, acc.id, b.password))) return json({ error: 'bad_password' }, 403);
  if (hasAccess(acc)) return json({ error: 'subscription_live' }, 409);
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM turns WHERE session_id IN (SELECT id FROM sessions WHERE family_id = ?1)`).bind(acc.id),
    env.DB.prepare(`DELETE FROM sessions WHERE family_id = ?1`).bind(acc.id),
    env.DB.prepare(`DELETE FROM logins WHERE account_id = ?1`).bind(acc.id),
    env.DB.prepare(`DELETE FROM login_fails WHERE email = ?1`).bind(acc.email),
    env.DB.prepare(`DELETE FROM accounts WHERE id = ?1`).bind(acc.id),
  ]);
  return json({ deleted: true, signedIn: false }, 200, { 'set-cookie': setCookie('x', 0) });
}

export async function me(req, env) { return json(view(await currentAccount(req, env), env)); }

// ---- Stripe webhook ----
export async function verifyStripe(raw, header, secret, nowSec = Math.floor(Date.now() / 1000)) {
  const parts = Object.create(null), v1 = [];
  for (const p of String(header || '').split(',')) { const i = p.indexOf('='); if (i < 0) continue; const k = p.slice(0, i).trim(), v = p.slice(i + 1).trim(); if (k === 'v1') v1.push(v); else parts[k] = v; }
  const t = Number(parts.t);
  if (!secret || !t || !v1.length || Math.abs(nowSec - t) > 300) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const want = hex(await crypto.subtle.sign('HMAC', key, enc.encode(`${t}.${raw}`)));
  return v1.some((sig) => same(sig, want));
}
const STATUS = { trialing: 'trialing', active: 'active', past_due: 'past_due', canceled: 'canceled', unpaid: 'canceled', incomplete_expired: 'canceled', paused: 'canceled' };

export async function stripeWebhook(req, env) {
  if (!env.STRIPE_WEBHOOK_SECRET) return json({ error: 'not_configured' }, 503);
  const raw = await req.text();
  if (!(await verifyStripe(raw, req.headers.get('stripe-signature'), env.STRIPE_WEBHOOK_SECRET))) return json({ error: 'bad_signature' }, 400);
  let ev; try { ev = JSON.parse(raw); } catch (e) { return json({ error: 'bad_json' }, 400); }
  const o = ev.data?.object || {};
  if (ev.type === 'checkout.session.completed') {
    // Only checkouts that came from the Ari Tutor payment link, for an account we created.
    const ours = env.TUTOR_PAYMENT_LINK_ID && o.payment_link === env.TUTOR_PAYMENT_LINK_ID;
    if (ours && o.mode === 'subscription' && UUID.test(o.client_reference_id || '')) {
      await env.DB.prepare(`UPDATE accounts SET stripe_customer = ?1, stripe_sub = ?2, founding = 1, status = CASE WHEN status IN ('active', 'past_due') THEN status ELSE 'trialing' END WHERE id = ?3`).bind(String(o.customer || ''), String(o.subscription || ''), o.client_reference_id).run();
    }
  } else if (ev.type === 'customer.subscription.updated' || ev.type === 'customer.subscription.created' || ev.type === 'customer.subscription.deleted') {
    const status = ev.type.endsWith('deleted') ? 'canceled' : STATUS[o.status];
    const end = o.current_period_end || o.items?.data?.[0]?.current_period_end;
    if (status && o.id) await env.DB.prepare(`UPDATE accounts SET status = ?1, period_end = ?2 WHERE stripe_sub = ?3`).bind(status, end ? new Date(end * 1000).toISOString() : null, String(o.id)).run();
  }
  return json({ received: true });
}
