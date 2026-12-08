// Ari Tutor lesson engine: one objective, "find a fraction of an amount" (Years 5-6).
// Pure functions, no I/O. All marking, sequencing and mastery decisions live here,
// so the AI layer can only re-word a reviewed hint. It can never mark an answer or
// decide that a child has mastered something.

export const OBJECTIVE = {
  id: 'Y56-FRAC-AMOUNT',
  title: 'Finding a fraction of an amount',
  curriculum: 'Years 5 and 6 maths · Fractions',
};

const NAMES = { 2: ['half', 'halves'], 3: ['third', 'thirds'], 4: ['quarter', 'quarters'], 5: ['fifth', 'fifths'], 6: ['sixth', 'sixths'], 7: ['seventh', 'sevenths'], 8: ['eighth', 'eighths'], 9: ['ninth', 'ninths'], 10: ['tenth', 'tenths'], 12: ['twelfth', 'twelfths'] };
const one = (b) => NAMES[b][0];
const many = (b) => NAMES[b][1];

const LEVELS = {
  1: { bs: [2, 3, 4, 5, 10], unit: true, k: [2, 10] },
  2: { bs: [3, 4, 5, 8, 10], unit: false, k: [2, 9] },
  3: { bs: [6, 7, 8, 9, 12], unit: false, k: [4, 12], story: true },
};
const STORIES = [
  (a, b, n) => `There are ${n} children in a class. ${a}/${b} of them walk to school. How many children walk to school?`,
  (a, b, n) => `A book has ${n} pages. Sam has read ${a}/${b} of it. How many pages has Sam read?`,
  (a, b, n) => `A baker makes ${n} rolls. ${a}/${b} of them are sold by lunchtime. How many rolls are sold?`,
  (a, b, n) => `There are ${n} beads in a jar. ${a}/${b} of them are red. How many beads are red?`,
];

const gcd = (x, y) => (y ? gcd(y, x % y) : x);
const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];
const between = (lo, hi, rng) => lo + Math.floor(rng() * (hi - lo + 1));

export function makeQuestion(level, used, rng = Math.random) {
  const L = LEVELS[level];
  for (let i = 0; i < 200; i++) {
    const b = pick(L.bs, rng);
    let a = 1;
    if (!L.unit) { a = between(2, b - 1, rng); if (gcd(a, b) !== 1) continue; }
    const n = b * between(L.k[0], L.k[1], rng);
    const key = `${a}/${b}:${n}`;
    if (used.includes(key)) continue;
    const story = L.story && rng() < 0.6;
    const text = story ? pick(STORIES, rng)(a, b, n) : `What is ${a}/${b} of ${n}?`;
    return { key, a, b, n, level, text, story };
  }
  throw new Error('could not make a question');
}

export const answerOf = (q) => (q.n / q.b) * q.a;

// Works out, from the number alone, what the child most likely did.
export function classify(q, ans) {
  const { a, b, n } = q, unit = n / b, correct = unit * a;
  if (!Number.isFinite(ans)) return 'not_a_number';
  if (ans === correct) return 'correct';
  if (a > 1 && ans === unit) return 'unit_only';
  if (Math.abs(ans - correct) === 1) return 'slip';
  if (a > 1 && ans === (n / a) * b) return 'inverted';
  if (a > 1 && ans === n / a) return 'divided_by_numerator';
  if (ans === n * a && a > 1) return 'multiplied_only';
  if (ans === n * b || (a > 1 && ans === (n * b) / a)) return 'multiplied_by_denominator';
  if (ans === n - a || ans === n - b || ans === n - unit) return 'subtracted';
  if (ans === a || ans === b || ans === n) return 'copied_number';
  if (Math.abs(ans - correct) <= 2 || Math.abs(ans - correct) === a) return 'slip';
  return 'unknown';
}

export const MISCONCEPTIONS = {
  unit_only: 'Found one part but did not multiply by the top number',
  inverted: 'Divided by the top number and multiplied by the bottom',
  divided_by_numerator: 'Divided by the top number, not the bottom',
  multiplied_only: 'Multiplied by the top number without dividing first',
  multiplied_by_denominator: 'Multiplied by the bottom number where a division was needed',
  subtracted: 'Subtracted where sharing into equal parts was needed',
  copied_number: 'Repeated a number from the question',
  slip: 'Right method, small calculation slip',
  unknown: 'Unclear method (possibly a guess)',
  not_a_number: 'Did not give a number',
};

// Reviewed hint ladder. Level 1 is a nudge, level 2 is explicit. Neither gives the answer.
export function hint(q, kind, level) {
  const { a, b, n } = q, unit = n / b;
  const steps = a > 1
    ? `One ${one(b)} of ${n} is ${n} ÷ ${b}. Work that out first, then multiply by ${a}.`
    : `Count up in ${b}s until you reach ${n}. How many ${b}s did you count?`;
  if (level >= 2) {
    if (kind === 'unit_only') return `One ${one(b)} of ${n} is ${unit}. The question wants ${a} ${many(b)}. What is ${a} lots of ${unit}?`;
    return steps;
  }
  switch (kind) {
    case 'unit_only': return `You've found one ${one(b)} of ${n}, and you found it correctly. How many ${many(b)} does the question ask for?`;
    case 'inverted':
    case 'divided_by_numerator': return `Look at the bottom number first. It tells you how many equal parts to split ${n} into. Which number is on the bottom?`;
    case 'multiplied_only':
    case 'multiplied_by_denominator': return `That is bigger than ${n}, and a fraction of ${n} has to be smaller than ${n}. What does the bottom number tell you to do first?`;
    case 'subtracted': return `It looks like you took a number away. Finding a fraction means sharing into equal parts. How many equal parts does the bottom number ask for?`;
    case 'copied_number': return `That number is in the question, but there is something to work out. Try splitting ${n} into ${b} equal parts first.`;
    case 'slip': return `Very close, and your method looks right. Check your working: what is ${n} ÷ ${b}?`;
    default: return `Not quite. Take it in two steps. First, split ${n} into ${b} equal parts. How many are in each part?`;
  }
}

export function worked(q) {
  const { a, b, n } = q, unit = n / b;
  const lines = [`Let's do this one together.`, `The bottom number is ${b}, so split ${n} into ${b} equal parts: ${n} ÷ ${b} = ${unit}.`];
  lines.push(a > 1 ? `The top number is ${a}, so take ${a} of those parts: ${a} × ${unit} = ${a * unit}.` : `The top number is 1, so we want just one of those parts.`);
  lines.push(`So ${a}/${b} of ${n} is ${a * unit}.`);
  return lines;
}

const TEACH = {
  bar: { a: 3, b: 4, n: 12 },
  lines: [
    `Here is how I think about it. Let's find 3/4 of 12.`,
    `The bottom number says how many equal parts to make. So split 12 into 4 equal parts: 12 ÷ 4 = 3 in each part.`,
    `The top number says how many parts we want. We want 3 parts: 3 × 3 = 9.`,
    `So 3/4 of 12 is 9. Divide by the bottom, then multiply by the top.`,
  ],
};
const PRAISE_FIRST = [`Yes. You split it into equal parts, then took the parts you needed.`, `Correct, first time.`, `That's right. Divide by the bottom, multiply by the top.`];
const PRAISE_FIXED = `That's it. You went back, found the mistake and fixed it yourself.`;
const CHECK_LEVELS = [2, 2, 3];
const MAX_PRACTICE = 6;

// What the browser is allowed to see: never the answer.
function publicQ(q, showBar) {
  return { text: q.text, a: q.a, b: q.b, n: q.n, bar: !!showBar && !q.story ? { a: q.a, b: q.b, n: q.n, reveal: false } : null };
}
function next(state, level, rng) {
  const q = makeQuestion(level, state.used, rng);
  state.used.push(q.key); state.q = q; state.attempts = 0;
  return q;
}
export function stepOf(state, say = []) {
  if (state.phase === 'teach') return { phase: 'teach', type: 'teach', say: TEACH.lines, bar: { ...TEACH.bar, reveal: true }, progress: progress(state) };
  if (state.phase === 'done') return { phase: 'done', type: 'done', say, result: state.result, progress: progress(state) };
  return { phase: state.phase, type: 'question', say, question: publicQ(state.q, false), progress: progress(state) };
}
function progress(state) {
  const p = { phase: state.phase };
  if (state.phase === 'diagnostic') Object.assign(p, { at: state.diag.length + 1, of: 3 });
  if (state.phase === 'practice') Object.assign(p, { at: state.practice.length + 1, of: MAX_PRACTICE });
  if (state.phase === 'check') Object.assign(p, { at: state.check.length + 1, of: 3 });
  return p;
}

export function start(rng = Math.random) {
  const state = { phase: 'diagnostic', level: 1, used: [], diag: [], practice: [], check: [], attempts: 0, hints: [0, 0, 0], seen: {}, q: null, result: null };
  next(state, 1, rng);
  return { state, step: stepOf(state, [`Hi, I'm Ari. I'm an AI maths tutor, not a person.`, `Today we're finding a fraction of an amount.`, `Three warm-up questions first, so I can see where to start. No hints on these, so just have a go.`]) };
}

// Teaching step acknowledged ("I'm ready").
export function proceed(state, rng = Math.random) {
  if (state.phase !== 'teach') return { state, step: stepOf(state) };
  state.phase = 'practice';
  next(state, state.level, rng);
  return { state, step: stepOf(state, [`Your turn. I'll help if you get stuck.`]) };
}

function toCheck(state, rng) {
  state.phase = 'check';
  next(state, CHECK_LEVELS[0], rng);
  return [`Now show me what you know. Three questions on your own, with no hints this time.`];
}
function finish(state) {
  const score = state.check.filter(Boolean).length;
  const mastery = score === 3 ? 'secure' : score === 2 ? 'nearly' : 'developing';
  const firstTry = state.practice.filter((r) => r.firstTry).length;
  state.phase = 'done'; state.q = null;
  state.result = {
    objective: OBJECTIVE.id, diagnostic: state.diag.filter(Boolean).length, check: score, mastery,
    practised: state.practice.length, firstTry, hints: state.hints, misconceptions: state.seen,
  };
  return score === 3 ? [`Three out of three, with no help. You can find a fraction of an amount.`]
    : score === 2 ? [`Two out of three on your own. Nearly there, and one more session should do it.`]
    : [`This one needs more practice, and that's fine. We'll come back to it next time.`];
}

// Marks one answer and moves the lesson on. Returns reviewed feedback lines; `aiHint`
// is set when the reviewed hint may be re-worded by the AI layer.
export function answer(state, ans, rng = Math.random) {
  const q = state.q;
  if (!q || state.phase === 'teach' || state.phase === 'done') return { state, feedback: null, step: stepOf(state) };
  const kind = classify(q, ans), correct = kind === 'correct';
  const log = { phase: state.phase, level: q.level, key: q.key, answer: Number.isFinite(ans) ? ans : null, correct, misconception: correct ? null : kind, hintLevel: 0 };
  const fb = { correct, lines: [], bar: null, pause: false, aiHint: null, neutral: false };
  if (!correct) state.seen[kind] = (state.seen[kind] || 0) + 1;

  if (state.phase === 'diagnostic') {
    state.diag.push(correct); fb.neutral = true; fb.lines = [`Thanks.`];
    if (state.diag.length < 3) { next(state, state.diag.length + 1, rng); return { state, feedback: fb, log, step: stepOf(state) }; }
    const score = state.diag.filter(Boolean).length;
    if (score === 3) {
      state.level = 3; state.phase = 'practice'; next(state, 3, rng);
      return { state, feedback: fb, log, step: stepOf(state, [`You know this well, so let's try some trickier ones.`]) };
    }
    state.level = state.diag[0] ? 2 : 1; state.phase = 'teach'; state.q = null;
    return { state, feedback: fb, log, step: stepOf(state) };
  }

  if (state.phase === 'check') {
    state.check.push(correct); fb.neutral = true; fb.lines = [`Thanks.`];
    let say = [];
    if (state.check.length < 3) next(state, CHECK_LEVELS[state.check.length], rng); else say = finish(state);
    return { state, feedback: fb, log, step: stepOf(state, say) };
  }

  // practice
  let moveOn = false;
  if (correct) {
    const firstTry = state.attempts === 0;
    fb.lines = [firstTry ? pick(PRAISE_FIRST, rng) : PRAISE_FIXED];
    state.practice.push({ firstTry, worked: false, level: q.level });
    const last2 = state.practice.slice(-2);
    if (firstTry && last2.length === 2 && last2.every((r) => r.firstTry) && state.level < 3) state.level++;
    moveOn = true;
  } else {
    state.attempts++;
    if (state.attempts <= 2) {
      state.hints[state.attempts - 1]++; log.hintLevel = state.attempts;
      const reviewed = hint(q, kind, state.attempts);
      fb.lines = [reviewed];
      fb.aiHint = { reviewed, kind, level: state.attempts };
      if (state.attempts === 2 && !q.story) fb.bar = { a: q.a, b: q.b, n: q.n, reveal: false };
      return { state, feedback: fb, log, step: stepOf(state) };
    }
    state.hints[2]++; log.hintLevel = 3;
    fb.lines = worked(q); fb.bar = { a: q.a, b: q.b, n: q.n, reveal: true }; fb.pause = true;
    state.practice.push({ firstTry: false, worked: true, level: q.level });
    if (state.level > 1) state.level--;
    moveOn = true;
  }
  let say = [];
  if (moveOn) {
    const last3 = state.practice.slice(-3);
    const fluent = last3.length === 3 && last3.every((r) => r.firstTry) && state.level >= 2;
    if (fluent || state.practice.length >= MAX_PRACTICE) say = toCheck(state, rng); else next(state, state.level, rng);
  }
  return { state, feedback: fb, log, step: stepOf(state, say) };
}

export function parseAnswer(raw) {
  const s = String(raw ?? '').replace(/[£,\s]/g, '');
  return /^-?\d{1,6}(\.\d{1,3})?$/.test(s) ? Number(s) : NaN;
}

// What a parent is told, in plain words. Built from evidence, not from the AI.
export function parentSummary(r) {
  const status = { secure: 'Can do this independently', nearly: 'Nearly there', developing: 'Still learning this' }[r.mastery];
  const help = r.hints[2] ? 'Needed a worked example at least once.' : r.hints[0] + r.hints[1] ? 'Needed a hint or two, then got there.' : 'Needed no hints.';
  const top = Object.entries(r.misconceptions).sort((x, y) => y[1] - x[1]).map(([k]) => MISCONCEPTIONS[k]).slice(0, 2);
  const offline = r.mastery === 'secure'
    ? 'Ask: "What is 5/8 of 40, and how do you know?" Listen for "divide by the bottom, multiply by the top".'
    : 'Share out 12 or 20 small things (pasta, coins) into equal groups. Ask for one quarter, then three quarters.';
  const next = r.mastery === 'secure' ? 'Next: fractions of larger amounts and word problems.' : 'Next: another session on this same skill.';
  return { status, help, top, offline, next };
}
