import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../worker/engine.js';

function rngFrom(seed) { let s = seed; return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; }
const q = (a, b, n) => ({ a, b, n, level: 2, key: 'k', text: '', story: false });

test('questions always have whole-number answers, simplest-form fractions and no repeats', () => {
  for (let seed = 1; seed < 40; seed++) {
    const rng = rngFrom(seed), used = [];
    for (const level of [1, 2, 3, 1, 2, 3, 2, 3]) {
      const x = E.makeQuestion(level, used, rng); used.push(x.key);
      assert.ok(Number.isInteger(E.answerOf(x)));
      assert.ok(x.a < x.b);
      if (level === 1) assert.equal(x.a, 1);
    }
    assert.equal(new Set(used).size, used.length);
  }
});

test('classify recognises the common mistakes', () => {
  assert.equal(E.classify(q(3, 4, 20), 15), 'correct');
  assert.equal(E.classify(q(3, 4, 20), 5), 'unit_only');
  assert.equal(E.classify(q(2, 5, 30), 75), 'inverted');
  assert.equal(E.classify(q(2, 5, 30), 15), 'divided_by_numerator');
  assert.equal(E.classify(q(3, 4, 20), 60), 'multiplied_only');
  assert.equal(E.classify(q(1, 4, 20), 80), 'multiplied_by_denominator');
  assert.equal(E.classify(q(3, 8, 40), 37), 'subtracted');
  assert.equal(E.classify(q(3, 8, 40), 40), 'copied_number');
  assert.equal(E.classify(q(3, 8, 40), 16), 'slip');
  assert.equal(E.classify(q(3, 8, 40), 999), 'unknown');
  assert.equal(E.classify(q(3, 8, 40), NaN), 'not_a_number');
});

test('hints at levels 1 and 2 never contain the answer', () => {
  for (let seed = 1; seed < 60; seed++) {
    const rng = rngFrom(seed);
    for (const level of [1, 2, 3]) {
      const x = E.makeQuestion(level, [], rng), ans = E.answerOf(x);
      for (const kind of Object.keys(E.MISCONCEPTIONS)) for (const h of [1, 2]) {
        const nums = (E.hint(x, kind, h).match(/\d+/g) || []).map(Number);
        const given = [x.a, x.b, x.n, x.n / x.b];
        if (!given.includes(ans)) assert.ok(!nums.includes(ans), `${x.key} ${kind} L${h}`);
      }
    }
  }
});

test('the browser never receives the answer', () => {
  const { step } = E.start(rngFrom(3));
  assert.ok(!JSON.stringify(step).includes('"answer"'));
  assert.equal(step.question.bar, null);
});

function run(seed, policy) {
  const rng = rngFrom(seed);
  let { state, step } = E.start(rng), guard = 0, logs = [];
  while (step.type !== 'done' && guard++ < 100) {
    if (step.type === 'teach') { ({ state, step } = E.proceed(state, rng)); continue; }
    const r = E.answer(state, policy(state), rng); state = r.state; step = r.step; logs.push(r.log);
  }
  assert.equal(step.type, 'done');
  return { state, logs };
}

test('a child who knows it skips teaching and is marked secure', () => {
  const { state, logs } = run(7, (s) => E.answerOf(s.q));
  assert.equal(state.result.mastery, 'secure');
  assert.equal(state.result.diagnostic, 3);
  assert.deepEqual(state.result.hints, [0, 0, 0]);
  assert.ok(!logs.some((l) => l.phase === 'teach'));
  assert.equal(state.result.practised, 3);
});

test('a child who always finds only one part gets hints, worked examples and is not marked secure', () => {
  const { state } = run(11, (s) => s.q.n / s.q.b + (s.q.a === 1 ? 1 : 0));
  assert.equal(state.result.mastery, 'developing');
  assert.equal(state.result.practised, 6);
  assert.ok(state.result.hints[2] >= 1);
  assert.ok(state.result.misconceptions.unit_only >= 1);
});

test('a child who slips once then self-corrects is praised honestly and can still be secure', () => {
  let first = true;
  const { state } = run(5, (s) => { if (s.phase === 'practice' && s.attempts === 0 && first) { first = false; return E.answerOf(s.q) + 1; } return E.answerOf(s.q); });
  assert.equal(state.result.mastery, 'secure');
  assert.equal(state.result.hints[0], 1);
});

test('answers are parsed strictly', () => {
  assert.equal(E.parseAnswer(' 15 '), 15);
  assert.equal(E.parseAnswer('£1,200'), 1200);
  assert.ok(Number.isNaN(E.parseAnswer('fifteen')));
  assert.ok(Number.isNaN(E.parseAnswer('15; drop table')));
});

import { safeHint } from '../worker/index.js';
test('model output is rejected if it gives the answer, invents numbers or contains links', () => {
  const x = q(3, 4, 20);
  assert.ok(safeHint('You found one quarter correctly. How many quarters does it ask for?', x));
  assert.ok(safeHint('One quarter of 20 is 5. What is 3 lots of 5?', x));
  assert.ok(!safeHint('The answer is 15.', x));
  assert.ok(!safeHint('Try 20 divided by 4, which is 50.', x));
  assert.ok(!safeHint('See https://example.com for help', x));
  assert.ok(!safeHint('', x));
  assert.ok(!safeHint(null, x));
});
