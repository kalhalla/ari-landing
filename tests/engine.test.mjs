import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../worker/engine.js';

function rngFrom(seed) { let s = seed; return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; }
const IDS = E.SKILLS.map((s) => s.id);
const [FRAC, PCT, DEC, MULT, RATIO] = IDS;
const nums = (t) => (t.replace(/(\d),(\d{3})/g, '$1$2').match(/\d+(\.\d+)?/g) || []).map(Number);

test('there are five skills, each with every part a lesson needs', () => {
  assert.equal(E.SKILLS.length, 5);
  for (const s of E.SKILLS) for (const k of ['id', 'title', 'short', 'curriculum', 'make', 'classify', 'labels', 'hint', 'worked', 'bar', 'teach', 'praise', 'offline']) assert.ok(s[k] !== undefined, `${s.id} ${k}`);
});

test('every skill makes valid questions at every level, with no repeats', () => {
  for (const id of IDS) for (let seed = 1; seed < 40; seed++) {
    const rng = rngFrom(seed), used = [];
    for (const level of [1, 2, 3, 1, 2, 3, 2, 3, 2, 2, 3]) {
      const x = E.makeQuestion(id, level, used, rng); used.push(x.key);
      assert.ok(Number.isFinite(x.answer) && x.answer > 0, `${id} ${x.key}`);
      assert.ok(Math.abs(x.answer * 1000 - Math.round(x.answer * 1000)) < 1e-6, `${id} ${x.key} has more than 3 decimal places`);
      assert.ok(x.text.length > 8);
      assert.equal(E.classify(id, x, x.answer), 'correct');
      assert.equal(E.classify(id, x, NaN), 'not_a_number');
    }
    assert.equal(new Set(used).size, used.length);
  }
});

test('whole-number skills always have whole-number answers', () => {
  for (const id of [FRAC, PCT, MULT, RATIO]) for (let seed = 1; seed < 60; seed++) for (const level of [1, 2, 3]) assert.ok(Number.isInteger(E.makeQuestion(id, level, [], rngFrom(seed)).answer), id);
});

test('the answers are right (checked independently of the engine)', () => {
  for (let seed = 1; seed < 80; seed++) for (const level of [1, 2, 3]) {
    const f = E.makeQuestion(FRAC, level, [], rngFrom(seed)); assert.equal(f.answer * f.b, f.n * f.a);
    const p = E.makeQuestion(PCT, level, [], rngFrom(seed)); assert.equal(p.answer * 100, p.N * p.P);
    const m = E.makeQuestion(MULT, level, [], rngFrom(seed)); let sum = 0; for (let i = 0; i < m.b; i++) sum += m.a; assert.equal(m.answer, sum);
    const r = E.makeQuestion(RATIO, level, [], rngFrom(seed)); assert.equal(r.answer + r.unit * r.other, r.N); assert.equal(r.answer * r.other, r.unit * r.other * r.share);
    const d = E.makeQuestion(DEC, level, [], rngFrom(seed)); const p10 = 10 ** d.k;
    assert.ok(Math.abs(d.answer - (d.op === '×' ? Number(d.v) * p10 : Number(d.v) / p10)) < 1e-9, d.key);
    assert.equal(String(d.answer), d.a, d.key);
  }
});

test('common mistakes are recognised in each skill', () => {
  const f = { a: 3, b: 4, n: 20, answer: 15 };
  assert.equal(E.classify(FRAC, f, 5), 'unit_only');
  assert.equal(E.classify(FRAC, { a: 2, b: 5, n: 30, answer: 12 }, 75), 'inverted');
  assert.equal(E.classify(FRAC, f, 60), 'multiplied_only');
  assert.equal(E.classify(FRAC, f, 16), 'slip');
  assert.equal(E.classify(FRAC, f, 999), 'unknown');
  const p = { P: 15, N: 60, answer: 9 };
  assert.equal(E.classify(PCT, p, 6), 'ten_percent_only');
  assert.equal(E.classify(PCT, p, 51), 'found_remainder');
  assert.equal(E.classify(PCT, p, 4), 'divided_by_percent');
  assert.equal(E.classify(PCT, p, 45), 'subtracted_percent');
  assert.equal(E.classify(PCT, p, 900), 'times_percent');
  const d = { m: 37, d: 1, op: '×', k: 2, v: '3.7', a: '370', answer: 370 };
  assert.equal(E.classify(DEC, d, 3.7), 'unchanged');
  assert.equal(E.classify(DEC, d, 0.037), 'wrong_direction');
  assert.equal(E.classify(DEC, d, 37), 'wrong_places');
  assert.equal(E.classify(DEC, d, 3700), 'wrong_places');
  const m = { a: 23, b: 14, answer: 322 };
  assert.equal(E.classify(MULT, m, 37), 'added');
  assert.equal(E.classify(MULT, m, 115), 'forgot_tens_zero');
  assert.equal(E.classify(MULT, m, 92), 'only_ones');
  assert.equal(E.classify(MULT, m, 230), 'only_tens');
  assert.equal(E.classify(MULT, m, 212), 'digit_pairs');
  assert.equal(E.classify(MULT, { a: 34, b: 6, answer: 204 }, 184), 'dropped_carry');
  const r = { a: 2, b: 3, N: 35, T: 5, unit: 7, share: 3, other: 2, who: 'Jo', answer: 21 };
  assert.equal(E.classify(RATIO, r, 7), 'one_part');
  assert.equal(E.classify(RATIO, r, 14), 'other_share');
  assert.equal(E.classify(RATIO, { ...r, N: 30, unit: 6, answer: 18 }, 10), 'divided_by_own_number');
  assert.equal(E.classify(RATIO, { a: 3, b: 5, N: 40, T: 8, unit: 5, share: 5, other: 3, who: 'Jo', answer: 25 }, 20), 'halved');
});

test('every mistake has a plain-English label for the parent report', () => {
  for (const s of E.SKILLS) for (let seed = 1; seed < 30; seed++) for (const level of [1, 2, 3]) {
    const x = E.makeQuestion(s.id, level, [], rngFrom(seed));
    for (const wrong of [x.answer + 1, x.answer * 10, x.answer / 10, 1, 7, 12345]) {
      const kind = E.classify(s.id, x, wrong);
      if (kind !== 'correct') assert.ok(/[a-z] /.test(E.labelOf(s.id, kind)), `${s.id} ${kind}`);
    }
  }
});

test('nudges and bigger hints never give the answer away', () => {
  for (const s of E.SKILLS) for (let seed = 1; seed < 120; seed++) for (const level of [1, 2, 3]) {
    const x = E.makeQuestion(s.id, level, [], rngFrom(seed)), inQuestion = nums(x.text);
    if (inQuestion.includes(x.answer)) continue;
    for (const kind of [...Object.keys(s.labels), 'slip', 'copied_number', 'unknown', 'not_a_number']) for (const h of [1, 2]) {
      const text = E.hint(s.id, x, kind, h);
      assert.ok(text.length > 20 && !/undefined|NaN/.test(text), `${s.id} ${kind} L${h}: ${text}`);
      assert.ok(!nums(text).includes(x.answer), `${s.id} ${x.key} ${kind} L${h}: ${text}`);
    }
  }
});

test('worked examples end on the right answer and contain no broken text', () => {
  for (const s of E.SKILLS) for (let seed = 1; seed < 120; seed++) for (const level of [1, 2, 3]) {
    const x = E.makeQuestion(s.id, level, [], rngFrom(seed)), lines = E.worked(s.id, x);
    assert.ok(!/undefined|NaN/.test(lines.join(' ')), lines.join(' '));
    assert.ok(nums(lines[lines.length - 1]).includes(x.answer), `${s.id} ${x.key}: ${lines[lines.length - 1]}`);
  }
});

test('the browser never receives the answer', () => {
  for (const id of IDS) {
    let { state, step } = E.start(rngFrom(3), id);
    const leak = (s) => { const j = JSON.stringify(s); assert.ok(!j.includes('"answer"') && !j.includes('"key"'), j.slice(0, 200)); };
    leak(step);
    const r = E.answer(state, -1, rngFrom(4)); leak(r.step); leak(r.feedback);
  }
});

function run(id, seed, policy) {
  const rng = rngFrom(seed);
  let { state, step } = E.start(rng, id), guard = 0;
  while (step.type !== 'done' && guard++ < 100) {
    if (step.type === 'teach') { ({ state, step } = E.proceed(state, rng)); continue; }
    const r = E.answer(state, policy(state), rng); state = r.state; step = r.step;
  }
  assert.equal(step.type, 'done');
  return state;
}

test('in every skill, a child who knows it skips teaching and is marked secure', () => {
  for (const id of IDS) for (const seed of [7, 19, 42]) {
    const s = run(id, seed, (st) => st.q.answer);
    assert.equal(s.result.mastery, 'secure'); assert.equal(s.result.objective, id);
    assert.deepEqual(s.result.hints, [0, 0, 0]); assert.equal(s.result.practised, 3);
  }
});

test('in every skill, a child who is always wrong gets hints and worked examples and is not marked secure', () => {
  for (const id of IDS) for (const seed of [11, 23]) {
    const s = run(id, seed, (st) => st.q.answer + 3);
    assert.equal(s.result.mastery, 'developing'); assert.equal(s.result.practised, 6); assert.equal(s.result.hints[2], 6);
    const sum = E.parentSummary(s.result);
    assert.equal(sum.status, 'Still learning this'); assert.ok(sum.offline.length > 20 && sum.next.includes('same skill'));
  }
});

test('a child who slips once then self-corrects can still be secure', () => {
  let first = true;
  const s = run(FRAC, 5, (st) => { if (st.phase === 'practice' && st.attempts === 0 && first) { first = false; return st.q.answer + 1; } return st.q.answer; });
  assert.equal(s.result.mastery, 'secure'); assert.equal(s.result.hints[0], 1);
});

test('the next skill is the first one not yet secure', () => {
  assert.equal(E.recommend({}), FRAC);
  assert.equal(E.recommend({ [FRAC]: 'secure' }), PCT);
  assert.equal(E.recommend({ [FRAC]: 'secure', [PCT]: 'nearly' }), PCT);
  assert.equal(E.recommend(Object.fromEntries(IDS.map((i) => [i, 'secure']))), FRAC);
});

test('answers are parsed strictly', () => {
  assert.equal(E.parseAnswer(' 15 '), 15);
  assert.equal(E.parseAnswer('£1,200'), 1200);
  assert.equal(E.parseAnswer('0.037'), 0.037);
  assert.ok(Number.isNaN(E.parseAnswer('fifteen')));
  assert.ok(Number.isNaN(E.parseAnswer('15; drop table')));
});

import { safeHint } from '../worker/index.js';
import { verifyStripe, hasAccess } from '../worker/accounts.js';
import { createHmac } from 'node:crypto';

test('model output is rejected if it gives the answer, invents numbers or contains links', () => {
  const x = { text: 'What is 3/4 of 20?', answer: 15 }, ready = "You've found one quarter of 20, and you found it correctly. How many quarters does the question ask for?";
  assert.ok(safeHint('You found one quarter correctly. How many quarters does it ask for?', x, ready));
  assert.ok(safeHint('One quarter of 20 is 5. What is 3 lots of 5?', x, 'One quarter of 20 is 5. The question wants 3 quarters. What is 3 lots of 5?'));
  assert.ok(!safeHint('The answer is 15.', x, ready));
  assert.ok(!safeHint('Try 20 divided by 4, which is 50.', x, ready));
  assert.ok(!safeHint('That is 3.75, nearly.', x, ready));
  assert.ok(!safeHint('See https://example.com for help', x, ready));
  assert.ok(!safeHint('', x, ready)); assert.ok(!safeHint(null, x, ready));
  const m = { text: 'What is 23 × 14?', answer: 322 };
  assert.ok(safeHint('You worked out 23 × 4, which is 92. Now find 23 × 10 and add.', m, '23 × 4 = 92. Now work out 23 × 10, and add the two answers.'));
  assert.ok(!safeHint('92 and 230 make 322.', m, '23 × 4 = 92. Now work out 23 × 10, and add the two answers.'));
});

test('Stripe webhooks are accepted only with a valid, recent signature', async () => {
  const secret = 'whsec_test', body = '{"type":"checkout.session.completed"}', t = 1800000000;
  const sig = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  assert.ok(await verifyStripe(body, `t=${t},v1=${sig}`, secret, t + 10));
  assert.ok(await verifyStripe(body, `t=${t},v1=deadbeef,v1=${sig}`, secret, t));
  assert.ok(!(await verifyStripe(body + ' ', `t=${t},v1=${sig}`, secret, t)));
  assert.ok(!(await verifyStripe(body, `t=${t},v1=${sig}`, 'whsec_other', t)));
  assert.ok(!(await verifyStripe(body, `t=${t},v1=${sig}`, secret, t + 301)));
  assert.ok(!(await verifyStripe(body, '', secret, t)));
  assert.ok(!(await verifyStripe(body, `t=${t},v1=${sig}`, '', t)));
});

test('only trialling, active or in-retry subscriptions unlock the tutor', () => {
  for (const s of ['trialing', 'active', 'past_due']) assert.ok(hasAccess({ status: s }));
  for (const s of ['none', 'canceled', undefined]) assert.ok(!hasAccess({ status: s }));
  assert.ok(!hasAccess(null));
});

// ---- Your data: export and deletion, against an in-memory copy of the real schema ----
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import * as Acc from '../worker/accounts.js';

function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => { db.prepare(sql).run(...args); return {}; },
  });
  return { raw: db, prepare: (sql) => stmt(sql), batch: async (list) => { db.exec('BEGIN'); try { for (const s of list) await s.run(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}
const post = (cookie, body) => new Request('https://x.test/api', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('a parent can download their data, delete session records and delete the account', async () => {
  const env = { DB: fakeD1(), SIGNUPS_OPEN: '1' };
  const res = await Acc.signup(post('', { email: 'Parent@Example.com', password: 'correct horse', adult: true }), env, false);
  assert.equal(res.status, 200);
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const id = env.DB.raw.prepare('SELECT id FROM accounts').get().id;
  const thisMonth = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
  const ins = env.DB.raw.prepare(`INSERT INTO sessions (id, family_id, day, started_at, ended_at, counted, ai, state, result) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`);
  ins.run('s-old', id, '2025-01-06', '2025-01-06T16:00:00Z', '2025-01-06T16:15:00Z', 1, '{"a":1}', '{"mastered":true}');
  ins.run('s-now', id, thisMonth, new Date().toISOString(), null, 1, '{"a":1}', null);
  ins.run('s-practice', id, thisMonth, new Date().toISOString(), null, 0, '{"a":1}', null);
  ins.run('s-other', 'someone-else', thisMonth, new Date().toISOString(), null, 1, '{"a":1}', null);
  const turn = env.DB.raw.prepare(`INSERT INTO turns (session_id, at, phase, level, qkey, answer, correct, misconception, hint_level) VALUES (?, ?, 'practice', 2, 'frac:3/4:20', 15, 1, NULL, 1)`);
  for (const s of ['s-old', 's-now', 's-other']) turn.run(s, new Date().toISOString());

  // A copy: this account's sessions and answers, nobody else's, no password hash.
  const copy = await Acc.exportData(new Request('https://x.test/api', { headers: { cookie } }), env);
  const text = await copy.text(), data = JSON.parse(text);
  assert.equal(data.account.email, 'parent@example.com');
  assert.equal(data.sessions.length, 3);
  assert.equal(data.sessions.flatMap((s) => s.answers).length, 2);
  assert.ok(!/pass_hash|pass_salt|someone-else/.test(text));
  assert.equal((await Acc.exportData(new Request('https://x.test/api'), env)).status, 401);

  // Deleting records needs the password, leaves other families alone, and keeps only a bare count for this month.
  assert.equal((await Acc.deleteRecords(post(cookie, { password: 'wrong' }), env)).status, 403);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM turns').get().n, 3);
  assert.equal((await Acc.deleteRecords(post(cookie, { password: 'correct horse' }), env)).status, 200);
  const left = env.DB.raw.prepare('SELECT id, state, result, ended_at FROM sessions WHERE family_id = ?').all(id);
  assert.deepEqual(left.map((s) => s.id), ['s-now']);
  assert.equal(left[0].state, '{}'); assert.equal(left[0].result, null); assert.ok(left[0].ended_at);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM turns').get().n, 1);
  assert.equal(env.DB.raw.prepare(`SELECT COUNT(*) AS n FROM sessions WHERE family_id = 'someone-else'`).get().n, 1);

  // Deleting the account is refused while a subscription is running, then removes everything.
  env.DB.raw.prepare(`UPDATE accounts SET status = 'trialing'`).run();
  assert.equal((await Acc.deleteAccount(post(cookie, { password: 'correct horse' }), env)).status, 409);
  env.DB.raw.prepare(`UPDATE accounts SET status = 'canceled'`).run();
  assert.equal((await Acc.deleteAccount(post(cookie, { password: 'wrong' }), env)).status, 403);
  const gone = await Acc.deleteAccount(post(cookie, { password: 'correct horse' }), env);
  assert.equal(gone.status, 200);
  for (const t of ['accounts', 'logins']) assert.equal(env.DB.raw.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n, 0);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM sessions WHERE family_id = ?').get(id).n, 0);
  assert.equal(env.DB.raw.prepare(`SELECT COUNT(*) AS n FROM sessions`).get().n, 1);
  assert.equal((await Acc.exportData(new Request('https://x.test/api', { headers: { cookie } }), env)).status, 401);
});
