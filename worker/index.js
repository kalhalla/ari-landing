// Ari Tutor API. Static pages are served by the assets layer; this Worker only sees /api/*.
//
// Division of labour:
//   engine.js  decides everything that matters: the questions, the marking, the hint
//              ladder, when to move on and whether the child has mastered the objective.
//   Claude     may re-word a reviewed hint so it sounds like a tutor. Its output is checked
//              here and thrown away in favour of the reviewed hint if it fails any check.
//
// Secrets (set on the Worker, never in this repo):
//   PREVIEW_KEY        lets testers use the tutor without an account
//   STRIPE_WEBHOOK_SECRET  verifies payment events from Stripe (see accounts.js)
//   ANTHROPIC_API_KEY  optional; without it every hint is the reviewed one
import * as E from './engine.js';
import * as A from './accounts.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const londonDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(d);

function keyOk(req, env) {
  const want = env.PREVIEW_KEY || '', got = req.headers.get('x-ari-key') || new URL(req.url).searchParams.get('key') || '';
  if (!want || want.length !== got.length) return false; // closed unless a key is configured
  let diff = 0; for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

async function allowance(env, family) {
  const day = londonDay(), month = day.slice(0, 7);
  const row = await env.DB.prepare(`SELECT SUM(day = ?1) AS today, COUNT(*) AS month FROM sessions WHERE family_id = ?2 AND counted = 1 AND day LIKE ?3`).bind(day, family, month + '%').first();
  const capDay = Number(env.CAP_PER_DAY || 1), capMonth = Number(env.CAP_PER_MONTH || 20);
  const usedToday = row?.today || 0, usedMonth = row?.month || 0;
  return { day, usedToday, capDay, usedMonth, capMonth, capped: usedToday >= capDay || usedMonth >= capMonth };
}

const SYSTEM = `You are Ari, a patient maths tutor for children aged 9 to 11 in England. You are an AI.
You will be given one maths question, the child's wrong answer, what they probably did, and an approved hint.
Re-word the approved hint so it sounds warm and natural. Rules:
- One or two short sentences, at most 40 words, in British English a 9-year-old can read.
- Keep the same idea and the same method as the approved hint. Do not add a different method.
- Never state the final answer, and never do the last step of the calculation for them.
- Do not say a wrong answer is right. You may recognise a correct step.
- Talk only about this question. No emojis, no exclamation marks, no links, no questions about the child.
Reply with JSON only, in the form {"say":"..."}.`;

// Asks Claude to re-word a reviewed hint. Returns { say, usage... } or a fallback marker.
async function aiHint(env, q, ans, h) {
  const model = env.AI_MODEL || 'claude-haiku-5-5';
  const out = { model, in_tokens: 0, out_tokens: 0, latency_ms: 0, fallback: 1, say: null };
  const t0 = Date.now();
  try {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 6000);
    const res = await fetch((env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com') + '/v1/messages', {
      method: 'POST', signal: ctl.signal,
      headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model, max_tokens: 160, system: SYSTEM,
        messages: [{ role: 'user', content: JSON.stringify({ question: q.text, child_answer: ans, likely_mistake: E.labelOf(h.skill, h.kind), hint_strength: h.level === 1 ? 'gentle nudge' : 'explicit next step', reviewed_hint: h.reviewed }) }],
      }),
    });
    clearTimeout(timer);
    out.latency_ms = Date.now() - t0;
    if (!res.ok) return out;
    const data = await res.json();
    out.in_tokens = data.usage?.input_tokens || 0; out.out_tokens = data.usage?.output_tokens || 0;
    const text = (data.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
    const m = text.match(/\{[\s\S]*\}/);
    const say = m ? JSON.parse(m[0]).say : null;
    if (safeHint(say, q, h.reviewed)) { out.say = say.trim(); out.fallback = 0; }
  } catch (e) { out.latency_ms = Date.now() - t0; }
  return out;
}

// Server-side check on anything the model wrote before a child sees it.
// The model may only use numbers that are already in the question or in the ready-made hint
// (small counting numbers aside), and may never introduce the answer.
const numsIn = (t) => (String(t).replace(/(\d),(\d{3})/g, '$1$2').match(/\d+(\.\d+)?/g) || []).map(Number);
export function safeHint(say, q, ready = '') {
  if (typeof say !== 'string') return false;
  const s = say.trim();
  if (s.length < 8 || s.length > 320) return false;
  if (/https?:|www\.|[<>{}]|@/.test(s)) return false;
  const allowed = new Set([...numsIn(q.text), ...numsIn(ready)]), said = numsIn(s);
  if (said.includes(q.answer) && !allowed.has(q.answer)) return false; // gave the answer away
  if (said.some((n) => !allowed.has(n) && (n > 12 || !Number.isInteger(n)))) return false; // invented numbers
  return true;
}

// Who is asking: a signed-in parent account, or a tester holding the preview key.
function familyOf(auth, given) { return auth.account ? auth.account.id : UUID.test(given || '') ? given : null; }

async function bestBySkill(env, family) {
  const { results } = await env.DB.prepare(`SELECT result FROM sessions WHERE family_id = ?1 AND result IS NOT NULL ORDER BY started_at DESC LIMIT 200`).bind(family).all();
  const rank = { developing: 1, nearly: 2, secure: 3 }, best = {};
  for (const r of results) { const x = JSON.parse(r.result); if (!best[x.objective] || rank[x.mastery] > rank[best[x.objective]]) best[x.objective] = x.mastery; }
  return best;
}
async function listSkills(req, env, auth) {
  const family = familyOf(auth, new URL(req.url).searchParams.get('family'));
  if (!family) return json({ error: 'bad_family' }, 400);
  const best = await bestBySkill(env, family);
  return json({ recommended: E.recommend(best), allowance: await allowance(env, family), skills: E.SKILLS.map((s) => ({ id: s.id, title: s.title, short: s.short, curriculum: s.curriculum, best: best[s.id] || null })) });
}

async function startSession(req, env, auth) {
  const body = await req.json().catch(() => ({}));
  const family = familyOf(auth, body.family);
  if (!family) return json({ error: 'bad_family' }, 400);
  body.family = family;
  const skill = E.SKILLS.some((s) => s.id === body.skill) ? body.skill : E.recommend(await bestBySkill(env, family));
  const S = E.skillOf(skill);
  const now = new Date().toISOString();
  await env.DB.prepare(`INSERT OR IGNORE INTO families (id, created_at) VALUES (?1, ?2)`).bind(body.family, now).run();
  const al = await allowance(env, body.family);
  const ai = !!env.ANTHROPIC_API_KEY && !al.capped;
  const { state, step } = E.start(Math.random, skill);
  const id = crypto.randomUUID();
  await env.DB.prepare(`INSERT INTO sessions (id, family_id, day, started_at, counted, ai, state) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`)
    .bind(id, body.family, al.day, now, al.capped ? 0 : 1, ai ? 1 : 0, JSON.stringify(state)).run();
  if (al.capped) step.say = [`You've used today's tutoring session, so this is practice mode. The questions are the same, and the hints are ready-made ones.`, ...step.say.slice(1)];
  return json({ session: id, practiceMode: al.capped, ai, objective: { id: S.id, title: S.title, curriculum: S.curriculum }, allowance: { ...al, usedToday: al.usedToday + (al.capped ? 0 : 1), usedMonth: al.usedMonth + (al.capped ? 0 : 1) }, step });
}

async function answerSession(req, env, auth) {
  const body = await req.json().catch(() => ({}));
  if (!UUID.test(body.session || '')) return json({ error: 'bad_session' }, 400);
  const row = await env.DB.prepare(`SELECT state, ai, ended_at, family_id FROM sessions WHERE id = ?1`).bind(body.session).first();
  if (!row || (auth.account && row.family_id !== auth.account.id)) return json({ error: 'no_session' }, 404);
  if (row.ended_at) return json({ error: 'ended' }, 409);
  let state = JSON.parse(row.state), r;
  const now = new Date().toISOString();

  if (body.proceed) {
    r = E.proceed(state);
  } else {
    const q = state.q, ans = E.parseAnswer(body.answer);
    r = E.answer(state, ans);
    if (r.log) {
      let ai = { model: null, in_tokens: 0, out_tokens: 0, latency_ms: 0, fallback: 0 };
      if (r.feedback.aiHint && row.ai) {
        ai = await aiHint(env, q, r.log.answer, { ...r.feedback.aiHint, skill: state.skill });
        if (ai.say) r.feedback.lines = [ai.say];
      }
      await env.DB.prepare(`INSERT INTO turns (session_id, at, phase, level, qkey, answer, correct, misconception, hint_level, voice, model, in_tokens, out_tokens, latency_ms, fallback) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)`)
        .bind(body.session, now, r.log.phase, r.log.level, r.log.key, r.log.answer, r.log.correct ? 1 : 0, r.log.misconception, r.log.hintLevel, body.voice ? 1 : 0, ai.model, ai.in_tokens, ai.out_tokens, ai.latency_ms, ai.fallback).run();
    }
  }
  state = r.state;
  const done = state.phase === 'done';
  await env.DB.prepare(`UPDATE sessions SET state = ?1, ended_at = ?2, result = ?3 WHERE id = ?4`)
    .bind(JSON.stringify(state), done ? now : null, done ? JSON.stringify(state.result) : null, body.session).run();
  const fb = r.feedback ? { correct: r.feedback.neutral ? null : r.feedback.correct, lines: r.feedback.lines, bar: r.feedback.bar, pause: r.feedback.pause } : null;
  return json({ feedback: fb, step: r.step });
}

async function report(req, env, auth) {
  const family = familyOf(auth, new URL(req.url).searchParams.get('family'));
  if (!family) return json({ error: 'bad_family' }, 400);
  const al = await allowance(env, family);
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.day, s.started_at, s.ended_at, s.counted, s.ai, s.result, s.voice_chars, s.voice_usd,
            COUNT(t.id) AS turns, SUM(t.voice) AS voice_turns, SUM(t.model IS NOT NULL) AS ai_calls, SUM(t.fallback) AS fallbacks,
            SUM(t.in_tokens) AS in_tokens, SUM(t.out_tokens) AS out_tokens, AVG(NULLIF(t.latency_ms, 0)) AS latency
     FROM sessions s LEFT JOIN turns t ON t.session_id = s.id WHERE s.family_id = ?1 AND s.state != '{}' GROUP BY s.id ORDER BY s.started_at DESC LIMIT 30`).bind(family).all();
  const pin = Number(env.PRICE_IN_USD_PER_MTOK || 0), pout = Number(env.PRICE_OUT_USD_PER_MTOK || 0), fx = Number(env.USD_TO_GBP || 0);
  const sessions = results.map((s) => {
    const result = s.result ? JSON.parse(s.result) : null;
    const usd = ((s.in_tokens || 0) * pin + (s.out_tokens || 0) * pout) / 1e6;
    return {
      day: s.day, finished: !!s.ended_at, practiceMode: !s.counted, aiOn: !!s.ai,
      minutes: s.ended_at ? Math.max(1, Math.round((Date.parse(s.ended_at) - Date.parse(s.started_at)) / 60000)) : null,
      result, summary: result ? E.parentSummary(result) : null,
      cost: !auth.preview ? null : { turns: s.turns || 0, voiceTurns: s.voice_turns || 0, aiCalls: s.ai_calls || 0, fallbacks: s.fallbacks || 0, inTokens: s.in_tokens || 0, outTokens: s.out_tokens || 0, avgLatencyMs: Math.round(s.latency || 0), usd, pence: usd * fx * 100, voiceChars: s.voice_chars || 0, voiceUsd: s.voice_usd || 0 },
    };
  });
  return json({ showCosts: !!auth.preview, allowance: al, sessions, pricing: { model: env.AI_MODEL || 'claude-haiku-5-5', inUsdPerMTok: pin, outUsdPerMTok: pout, usdToGbp: fx } });
}

// Public, anonymous counters for the home page. Stores a day, an event name and the tagged
// link the visit came from. No IP address, cookie or identifier is read or stored.
const EVENTS = ['home_view', 'cta_click', 'demo_try', 'demo_done', 'signup'];
async function hit(req, env) {
  try {
    const b = await req.json();
    const source = String(b.source || 'direct').toLowerCase().replace(/[^a-z0-9_/.-]/g, '').slice(0, 40) || 'direct';
    if (EVENTS.includes(b.event)) await env.DB.prepare(`INSERT INTO counters (day, event, source, n) VALUES (?1, ?2, ?3, 1) ON CONFLICT (day, event, source) DO UPDATE SET n = n + 1`).bind(londonDay(), b.event, source).run();
  } catch (e) { /* counting must never break the page */ }
  return new Response(null, { status: 204 });
}

// ---- Voice test (private): compare paid voices against the free browser voice ----
// Only engines that run on this Cloudflare account are wired up. Others need their own keys.
const VOICES = {
  'aura-2': { label: 'Deepgram Aura-2 (via Cloudflare)', model: '@cf/deepgram/aura-2-en', usdPer1kChars: 0.03, speakers: ['pandora', 'draco', 'luna', 'thalia', 'apollo'] },
  'aura-1': { label: 'Deepgram Aura-1 (via Cloudflare)', model: '@cf/deepgram/aura-1', usdPer1kChars: 0.015, speakers: ['athena', 'helios', 'luna', 'angus'] },
};
const WHISPER = { model: '@cf/openai/whisper-large-v3-turbo', usdPerMinute: 0.0005 };

async function toBytes(r) {
  if (r instanceof Response) return new Uint8Array(await r.arrayBuffer());
  if (r instanceof ReadableStream) return new Uint8Array(await new Response(r).arrayBuffer());
  if (r instanceof ArrayBuffer) return new Uint8Array(r);
  if (ArrayBuffer.isView(r)) return new Uint8Array(r.buffer, r.byteOffset, r.byteLength);
  const b64 = r && (r.audio || r.result?.audio);
  if (typeof b64 === 'string') return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  throw new Error('unexpected audio result: ' + JSON.stringify(r).slice(0, 200));
}
function audioType(b) {
  const head = String.fromCharCode(...b.slice(0, 4));
  return head === 'RIFF' ? 'audio/wav' : head === 'OggS' ? 'audio/ogg' : head === 'fLaC' ? 'audio/flac' : 'audio/mpeg';
}
async function synth(env, engine, speaker, text) {
  const v = VOICES[engine];
  if (!v) throw new Error('unknown engine');
  const who = v.speakers.includes(speaker) ? speaker : v.speakers[0];
  const t0 = Date.now();
  const bytes = await toBytes(await env.AI.run(v.model, engine === 'aura-2' ? { text, speaker: who, encoding: 'mp3' } : { text, speaker: who }));
  return { bytes, ms: Date.now() - t0, type: audioType(bytes), usd: (text.length / 1000) * v.usdPer1kChars, speaker: who };
}
async function sha(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// Speaks one line. Clips are cached by voice and exact wording, so a line that has been
// spoken before costs nothing. A cache miss made during a lesson is added to that session's voice cost.
async function voiceSay(req, env, ctx) {
  const body = await req.json().catch(() => ({}));
  const text = String(body.text || '').slice(0, 400).trim();
  if (!text) return json({ error: 'no_text' }, 400);
  const v = VOICES[body.engine];
  if (!v) return json({ error: 'unknown_engine' }, 400);
  const who = v.speakers.includes(body.speaker) ? body.speaker : v.speakers[0];
  const cacheKey = `https://www.learnwithari.co.uk/__voice/${body.engine}/${who}/${await sha(text)}`;
  const base = { 'cache-control': 'no-store', 'x-ari-chars': String(text.length) };
  try {
    const hit = await caches.default.match(cacheKey);
    if (hit) return new Response(hit.body, { headers: { ...base, 'content-type': hit.headers.get('content-type') || 'audio/mpeg', 'x-ari-cache': 'hit', 'x-ari-ms': '0', 'x-ari-usd': '0.000000' } });
    const a = await synth(env, body.engine, who, text);
    ctx.waitUntil(caches.default.put(cacheKey, new Response(a.bytes.slice(), { headers: { 'content-type': a.type, 'cache-control': 'public, max-age=2592000' } })));
    if (UUID.test(body.session || '')) ctx.waitUntil(env.DB.prepare(`UPDATE sessions SET voice_chars = voice_chars + ?1, voice_usd = voice_usd + ?2 WHERE id = ?3`).bind(text.length, a.usd, body.session).run());
    return new Response(a.bytes, { headers: { ...base, 'content-type': a.type, 'x-ari-cache': 'miss', 'x-ari-ms': String(a.ms), 'x-ari-usd': a.usd.toFixed(6) } });
  } catch (e) { console.error('voice say', e); return json({ error: 'engine_failed', detail: String(e && e.message || e).slice(0, 300) }, 502); }
}
// Audio is passed to the speech model and not stored.
async function voiceHear(req, env) {
  const buf = new Uint8Array(await req.arrayBuffer());
  if (!buf.length || buf.length > 1500000) return json({ error: 'bad_audio' }, 400);
  let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  const t0 = Date.now();
  try {
    const r = await env.AI.run(WHISPER.model, { audio: btoa(bin), language: 'en', initial_prompt: 'A child in England says a number as the answer to a maths question.' });
    const secs = Number(new URL(req.url).searchParams.get('secs')) || 0;
    return json({ text: (r.text || '').trim(), ms: Date.now() - t0, usd: (secs / 60) * WHISPER.usdPerMinute });
  } catch (e) { console.error('voice hear', e); return json({ error: 'engine_failed', detail: String(e && e.message || e).slice(0, 300) }, 502); }
}
async function voiceSelfTest(env) {
  const out = {};
  for (const engine of Object.keys(VOICES)) {
    try { const a = await synth(env, engine, null, 'What is three quarters of twenty?'); out[engine] = { ok: a.bytes.length > 1000, bytes: a.bytes.length, ms: a.ms, type: a.type, speaker: a.speaker }; }
    catch (e) { out[engine] = { ok: false, error: String(e && e.message || e).slice(0, 300) }; }
  }
  return json(out);
}

export default {
  async fetch(req, env, ctx) {
    const { pathname } = new URL(req.url);
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    if (pathname === '/api/hit' && req.method === 'POST') return await hit(req, env);
    const preview = keyOk(req, env);
    try {
      // Open routes: accounts and the Stripe webhook guard themselves.
      if (pathname === '/api/stripe/webhook' && req.method === 'POST') return await A.stripeWebhook(req, env);
      if (pathname === '/api/account/me' && req.method === 'GET') return await A.me(req, env);
      if (pathname === '/api/account/signup' && req.method === 'POST') return await A.signup(req, env, preview);
      if (pathname === '/api/account/login' && req.method === 'POST') return await A.login(req, env);
      if (pathname === '/api/account/logout' && req.method === 'POST') return await A.logout(req, env);
      if (pathname === '/api/account/data' && req.method === 'GET') return await A.exportData(req, env);
      if (pathname === '/api/account/delete-records' && req.method === 'POST') return await A.deleteRecords(req, env);
      if (pathname === '/api/account/delete' && req.method === 'POST') return await A.deleteAccount(req, env);
      // The tutor: a paying (or trialling) parent account, or a tester with the preview key.
      const account = preview ? null : await A.currentAccount(req, env);
      const auth = { preview, account: A.hasAccess(account) ? account : null };
      if (!auth.preview && !auth.account) return json({ error: account ? 'no_subscription' : 'locked' }, 401);
      if (pathname === '/api/tutor/skills' && req.method === 'GET') return await listSkills(req, env, auth);
      if (pathname === '/api/tutor/start' && req.method === 'POST') return await startSession(req, env, auth);
      if (pathname === '/api/tutor/answer' && req.method === 'POST') return await answerSession(req, env, auth);
      if (pathname === '/api/tutor/report' && req.method === 'GET') return await report(req, env, auth);
      if (pathname === '/api/voice/say' && req.method === 'POST') return await voiceSay(req, env, ctx);
      // Everything below is for testers only.
      if (!auth.preview) return json({ error: 'locked' }, 401);
      if (pathname === '/api/stats' && req.method === 'GET') return json({ since: '2026-12-11', counts: (await env.DB.prepare(`SELECT day, event, source, n FROM counters ORDER BY day DESC, event, n DESC LIMIT 500`).all()).results });
      if (pathname === '/api/voice/engines' && req.method === 'GET') return json({ engines: VOICES });
      if (pathname === '/api/voice/hear' && req.method === 'POST') return await voiceHear(req, env);
      if (pathname === '/api/voice/selftest' && req.method === 'GET') return await voiceSelfTest(env);
      return json({ error: 'not_found' }, 404);
    } catch (e) {
      console.error('tutor api', e && e.stack || e);
      return json({ error: 'server' }, 500);
    }
  },
};
