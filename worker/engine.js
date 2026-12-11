// Ari Tutor lesson engine. Pure functions, no I/O.
// Each SKILL supplies its own questions, mistake detection, hint ladder, worked example and
// teaching step. The lesson flow (warm-up, teach, practice, independent check, mastery) is
// shared. All marking, sequencing and mastery decisions live here, so the AI layer can only
// re-word a ready-made hint. It can never mark an answer or decide a child has mastered a skill.

const eq = (x, y) => Math.abs(x - y) < 1e-9;
const gcd = (x, y) => (y ? gcd(y, x % y) : x);
const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];
const between = (lo, hi, rng) => lo + Math.floor(rng() * (hi - lo + 1));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

const COMMON_LABELS = {
  slip: 'Right method, small calculation slip',
  copied_number: 'Repeated a number from the question',
  unknown: 'Unclear method (possibly a guess)',
  not_a_number: 'Did not give a number',
};

// ---------------------------------------------------------------- fractions of amounts
const FN = { 2: ['half', 'halves'], 3: ['third', 'thirds'], 4: ['quarter', 'quarters'], 5: ['fifth', 'fifths'], 6: ['sixth', 'sixths'], 7: ['seventh', 'sevenths'], 8: ['eighth', 'eighths'], 9: ['ninth', 'ninths'], 10: ['tenth', 'tenths'], 12: ['twelfth', 'twelfths'] };
const FRAC_LEVELS = { 1: { bs: [2, 3, 4, 5, 10], unit: true, k: [2, 10] }, 2: { bs: [3, 4, 5, 8, 10], unit: false, k: [2, 9] }, 3: { bs: [6, 7, 8, 9, 12], unit: false, k: [4, 12], story: true } };
const FRAC_STORIES = [
  (a, b, n) => `There are ${n} children in a class. ${a}/${b} of them walk to school. How many children walk to school?`,
  (a, b, n) => `A book has ${n} pages. Sam has read ${a}/${b} of it. How many pages has Sam read?`,
  (a, b, n) => `A baker makes ${n} rolls. ${a}/${b} of them are sold by lunchtime. How many rolls are sold?`,
  (a, b, n) => `There are ${n} beads in a jar. ${a}/${b} of them are red. How many beads are red?`,
];
const fractions = {
  id: 'Y56-FRAC-AMOUNT', title: 'Finding a fraction of an amount', short: 'Fractions of amounts', curriculum: 'Years 5 and 6 maths · Fractions',
  make(level, rng) {
    const L = FRAC_LEVELS[level], b = pick(L.bs, rng);
    let a = 1;
    if (!L.unit) { a = between(2, b - 1, rng); if (gcd(a, b) !== 1) return null; }
    const n = b * between(L.k[0], L.k[1], rng), story = !!L.story && rng() < 0.6;
    return { key: `${a}/${b}:${n}`, a, b, n, story, text: story ? pick(FRAC_STORIES, rng)(a, b, n) : `What is ${a}/${b} of ${n}?`, answer: (n / b) * a };
  },
  classify(q, ans) {
    const { a, b, n } = q, unit = n / b, correct = q.answer;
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
  },
  labels: {
    unit_only: 'Found one part but did not multiply by the top number',
    inverted: 'Divided by the top number and multiplied by the bottom',
    divided_by_numerator: 'Divided by the top number, not the bottom',
    multiplied_only: 'Multiplied by the top number without dividing first',
    multiplied_by_denominator: 'Multiplied by the bottom number where a division was needed',
    subtracted: 'Subtracted where sharing into equal parts was needed',
  },
  hint(q, kind, level) {
    const { a, b, n } = q, unit = n / b;
    if (level >= 2) {
      if (kind === 'unit_only' && a > 1) return `One ${FN[b][0]} of ${n} is ${unit}. The question wants ${a} ${FN[b][1]}. What is ${a} lots of ${unit}?`;
      return a > 1 ? `One ${FN[b][0]} of ${n} is ${n} ÷ ${b}. Work that out first, then multiply by ${a}.` : `Count up in ${b}s until you reach ${n}. How many ${b}s did you count?`;
    }
    switch (a === 1 && kind === 'unit_only' ? 'unknown' : kind) {
      case 'unit_only': return `You've found one ${FN[b][0]} of ${n}, and you found it correctly. How many ${FN[b][1]} does the question ask for?`;
      case 'inverted': case 'divided_by_numerator': return `Look at the bottom number first. It tells you how many equal parts to split ${n} into. Which number is on the bottom?`;
      case 'multiplied_only': case 'multiplied_by_denominator': return `That is bigger than ${n}, and a fraction of ${n} has to be smaller than ${n}. What does the bottom number tell you to do first?`;
      case 'subtracted': return `It looks like you took a number away. Finding a fraction means sharing into equal parts. How many equal parts does the bottom number ask for?`;
      case 'copied_number': return `That number is in the question, but there is something to work out. Try splitting ${n} into ${b} equal parts first.`;
      case 'slip': return `Very close, and your method looks right. Check your working: what is ${n} ÷ ${b}?`;
      default: return `Not quite. Take it in two steps. First, split ${n} into ${b} equal parts. How many are in each part?`;
    }
  },
  worked(q) {
    const { a, b, n } = q, unit = n / b;
    return [`Let's do this one together.`, `The bottom number is ${b}, so split ${n} into ${b} equal parts: ${n} ÷ ${b} = ${unit}.`,
      a > 1 ? `The top number is ${a}, so take ${a} of those parts: ${a} × ${unit} = ${a * unit}.` : `The top number is 1, so we want just one of those parts.`, `So ${a}/${b} of ${n} is ${a * unit}.`];
  },
  bar: (q) => (q.story ? null : { a: q.a, b: q.b, n: q.n }),
  teach: { bar: { a: 3, b: 4, n: 12 }, lines: [`Here is how I think about it. Let's find 3/4 of 12.`, `The bottom number says how many equal parts to make. So split 12 into 4 equal parts: 12 ÷ 4 = 3 in each part.`, `The top number says how many parts we want. We want 3 parts: 3 × 3 = 9.`, `So 3/4 of 12 is 9. Divide by the bottom, then multiply by the top.`] },
  praise: [`Yes. You split it into equal parts, then took the parts you needed.`, `Correct, first time.`, `That's right. Divide by the bottom, multiply by the top.`],
  offline: ['Ask: "What is 5/8 of 40, and how do you know?" Listen for "divide by the bottom, multiply by the top".', 'Share out 12 or 20 small things (pasta, coins) into equal groups. Ask for one quarter, then three quarters.'],
};

// ---------------------------------------------------------------- percentages of amounts
function pctParts(P, N) { const ten = N / 10, tens = Math.floor(P / 10), five = P % 10 === 5; return { ten, tens, five, half: ten / 2 }; }
const PCT_STORIES = [
  (P, N) => `A coat costs £${N}. It is ${P}% off in a sale. How many pounds are taken off?`,
  (P, N) => `There are ${N} children in a year group. ${P}% of them have school dinners. How many children is that?`,
  (P, N) => `A phone battery holds ${N} minutes of video. It has ${P}% left. How many minutes are left?`,
];
const percentages = {
  id: 'Y56-PERCENT-AMOUNT', title: 'Finding a percentage of an amount', short: 'Percentages of amounts', curriculum: 'Years 5 and 6 maths · Percentages',
  make(level, rng) {
    const P = pick(level === 1 ? [10, 50, 25] : level === 2 ? [20, 30, 5, 75, 40, 60] : [15, 35, 45, 65, 85], rng);
    const N = 20 * between(level === 3 ? 2 : 1, level === 1 ? 10 : 12, rng), story = level === 3 && rng() < 0.5;
    return { key: `${P}%:${N}`, P, N, story, text: story ? pick(PCT_STORIES, rng)(P, N) : `What is ${P}% of ${N}?`, answer: (N * P) / 100 };
  },
  classify(q, ans) {
    const { P, N } = q, c = q.answer;
    if (P !== 10 && ans === N / 10) return 'ten_percent_only';
    if (Math.abs(ans - c) <= 1) return 'slip';
    if (ans === N - c) return 'found_remainder';
    if (ans === N / P) return 'divided_by_percent';
    if (ans === N - P) return 'subtracted_percent';
    if (ans === N * P) return 'times_percent';
    if (ans === P || ans === N) return 'copied_number';
    if (Math.abs(ans - c) <= 2) return 'slip';
    return 'unknown';
  },
  labels: {
    ten_percent_only: 'Found 10% and stopped there',
    found_remainder: 'Found the amount left over, not the percentage asked for',
    divided_by_percent: 'Divided the amount by the percentage number',
    subtracted_percent: 'Subtracted the percentage number from the amount',
    times_percent: 'Multiplied the amount by the percentage number',
  },
  hint(q, kind, level) {
    const { P, N } = q, { ten, tens, five, half } = pctParts(P, N);
    if (level >= 2) {
      if (P === 10) return `Dividing by 10 moves every digit one place to the right. What does ${N} become?`;
      if (P === 50) return `50% means half. Split ${N} into two equal groups. How many are in each?`;
      if (P === 25) return `25% is a quarter. Half of ${N} is ${N / 2}. Now halve that.`;
      if (P === 75) return `50% of ${N} is ${N / 2} and 25% of ${N} is ${N / 4}. Add them together.`;
      if (P === 5) return `10% of ${N} is ${ten}. 5% is half of 10%. What is half of ${ten}?`;
      if (!five) return `10% of ${N} is ${ten}. ${P}% is ${tens} lots of 10%. What is ${tens} × ${ten}?`;
      return tens === 1 ? `10% of ${N} is ${ten}, and 5% is half of that. Work out the 5%, then add the two.` : `10% of ${N} is ${ten}, so ${tens * 10}% is ${tens * ten} and 5% is ${half}. Add them together.`;
    }
    switch (P === 10 && kind === 'ten_percent_only' ? 'unknown' : kind) {
      case 'ten_percent_only': return `You've found 10% of ${N}, and you found it correctly. The question asks for ${P}%. How can you get from 10% to ${P}%?`;
      case 'found_remainder': return `That is what would be left over. The question asks for the ${P}% itself. What is ${P}% of ${N}?`;
      case 'times_percent': return `That is far bigger than ${N}, and ${P}% of ${N} has to be smaller than ${N}. Percent means "out of 100". Where could you start?`;
      case 'subtracted_percent': case 'divided_by_percent': return `Percent means "out of 100", so ${P}% is a part of ${N}, not a number to take away or divide by. What is 10% of ${N}?`;
      case 'slip': return `Very close, and your method looks right. Check your working: what is 10% of ${N}?`;
      default: return P === 50 ? `50% means half. What is half of ${N}?` : P === 25 ? `25% is the same as a quarter. What is half of ${N}, to start with?` : `Start with 10%. To find 10% of ${N}, divide by 10. What do you get?`;
    }
  },
  worked(q) {
    const { P, N } = q, { ten, tens, five, half } = pctParts(P, N), lines = [`Let's do this one together.`];
    if (P === 50) lines.push(`50% means half. Half of ${N} is ${N / 2}.`);
    else if (P === 25) lines.push(`25% is a quarter. Half of ${N} is ${N / 2}, and half of that is ${N / 4}.`);
    else if (P === 75) lines.push(`50% of ${N} is ${N / 2}. 25% of ${N} is ${N / 4}.`, `75% is those two together: ${N / 2} + ${N / 4} = ${(N * 3) / 4}.`);
    else {
      lines.push(`Start with 10%: ${N} ÷ 10 = ${ten}.`);
      if (P === 5) lines.push(`5% is half of 10%: half of ${ten} is ${half}.`);
      else if (P !== 10 && !five) lines.push(`${P}% is ${tens} lots of 10%: ${tens} × ${ten} = ${tens * ten}.`);
      else if (five) lines.push(tens === 1 ? `5% is half of 10%: half of ${ten} is ${half}.` : `${tens * 10}% is ${tens} lots of 10%: ${tens} × ${ten} = ${tens * ten}. 5% is half of 10%: ${half}.`, `Add them: ${tens * ten} + ${half} = ${q.answer}.`);
    }
    lines.push(`So ${P}% of ${N} is ${q.answer}.`);
    return lines;
  },
  bar: () => null,
  teach: { bar: null, lines: [`Here is how I think about it. Let's find 15% of 60.`, `Percent means "out of 100". The easiest one to find is 10%: just divide by 10. So 10% of 60 is 6.`, `5% is half of 10%. Half of 6 is 3.`, `15% is 10% and 5% together: 6 + 3 = 9. Find 10% first, then build the rest from it.`] },
  praise: [`Yes. You built it up from a percentage you could find easily.`, `Correct, first time.`, `That's right. Find 10% first, then build from it.`],
  offline: ['Ask: "What is 35% of 80, and how did you build it?" Listen for "10% first".', 'Look at a sale label or a battery percentage together. Ask: "What is 10% of that? So what is 20%?"'],
};

// ---------------------------------------------------------------- decimals x and / 10, 100, 1000
function dec(m, e) { // the number m x 10^e as an exact string, for whole-number m
  if (e >= 0) return String(m) + '0'.repeat(e);
  const s = String(m).padStart(-e + 1, '0');
  return (s.slice(0, s.length + e) + '.' + s.slice(s.length + e)).replace(/\.?0+$/, (z) => (z.includes('.') ? '' : z));
}
const decimals = {
  id: 'Y56-DECIMAL-POWERS', title: 'Multiplying and dividing decimals by 10, 100 and 1,000', short: 'Decimals × and ÷ 10, 100, 1,000', curriculum: 'Years 5 and 6 maths · Decimals',
  make(level, rng) {
    let m, d, op, k;
    if (level === 1) { m = between(11, 99, rng); d = between(0, 1, rng); op = '×'; k = between(1, 2, rng); }
    else if (level === 2) { if (rng() < 0.6) { op = '÷'; k = between(1, 2, rng); d = between(0, 1, rng); } else { op = '×'; k = 3; d = between(1, 2, rng); } m = between(11, 99, rng); }
    else { m = between(2, 999, rng); d = between(1, 2, rng); op = rng() < 0.5 ? '×' : '÷'; k = between(1, 3, rng); }
    if (m % 10 === 0 || (op === '÷' && d + k > 3)) return null;
    const e = op === '×' ? k - d : -k - d, p = 10 ** k, v = dec(m, -d), a = dec(m, e);
    return { key: `${v}${op}${p}`, m, d, op, k, v, a, text: `What is ${v} ${op} ${p.toLocaleString('en-GB')}?`, answer: Number(a) };
  },
  classify(q, ans) {
    const { m, d, op, k } = q, sign = op === '×' ? 1 : -1;
    if (eq(ans, Number(q.v))) return 'unchanged';
    if (eq(ans, Number(dec(m, -sign * k - d)))) return 'wrong_direction';
    for (const j of [1, 2, 3, 4]) if (j !== k && eq(ans, m * 10 ** (sign * j - d))) return 'wrong_places';
    for (const j of [1, 2, 3]) if (eq(ans, m * 10 ** (-sign * j - d))) return 'wrong_direction';
    return 'unknown';
  },
  labels: {
    unchanged: 'Wrote a zero on the end of a decimal, which leaves it unchanged',
    wrong_direction: 'Moved the digits the wrong way (made it smaller when multiplying, or bigger when dividing)',
    wrong_places: 'Moved the digits the right way but the wrong number of places',
  },
  hint(q, kind, level) {
    const { op, k, v } = q, p = (10 ** k).toLocaleString('en-GB'), dir = op === '×' ? 'left' : 'right', verb = op === '×' ? 'Multiplying' : 'Dividing';
    if (level >= 2) return `Picture ${v} in a place-value grid. ${verb} by ${p} moves every digit ${plural(k, 'place')} to the ${dir}. Where does each digit land? Fill any empty places with zeros.`;
    switch (kind) {
      case 'unchanged': return `Writing a zero on the end of a decimal doesn't change it. ${verb} by ${p} moves every digit to the ${dir}. Which way should the digits in ${v} move, and how far?`;
      case 'wrong_direction': return `${verb} by ${p} makes a number ${op === '×' ? 'bigger' : 'smaller'}. Yours went the other way. Which way should the digits move?`;
      case 'wrong_places': return `You moved the digits the right way. Now check how far. How many zeros are there in ${p}?`;
      default: return `${verb} by ${p} doesn't change the digits. It moves them. Which way do they move, and how many places?`;
    }
  },
  worked(q) {
    const { op, k, v, a } = q, p = (10 ** k).toLocaleString('en-GB');
    return [`Let's do this one together.`, `${p} has ${plural(k, 'zero')}, so every digit moves ${plural(k, 'place')} to the ${op === '×' ? 'left' : 'right'}.`, `The digits stay in the same order. Only their places change, and empty places are filled with zeros.`, `So ${v} ${op} ${p} is ${a}.`];
  },
  bar: () => null,
  teach: { bar: null, lines: [`Here is how I think about it. Let's work out 2.5 × 10 and 2.5 ÷ 10.`, `Multiplying by 10 moves every digit one place to the left. The 2 moves from ones to tens, and the 5 from tenths to ones. So 2.5 × 10 = 25.`, `Dividing by 10 moves every digit one place to the right. So 2.5 ÷ 10 = 0.25.`, `For 100, move two places. For 1,000, move three. Count the zeros.`] },
  praise: [`Yes. You moved every digit the right way and the right distance.`, `Correct, first time.`, `That's right. Count the zeros, then move the digits.`],
  offline: ['Ask: "What is 0.36 × 100? And 4.8 ÷ 100?" Listen for "the digits move", not "add a zero".', 'Write 3.4 on paper with place-value headings (tens, ones, tenths). Slide the digits one column left for × 10 and one column right for ÷ 10.'],
};

// ---------------------------------------------------------------- long multiplication
const multiplication = {
  id: 'Y56-LONG-MULT', title: 'Long multiplication', short: 'Long multiplication', curriculum: 'Years 5 and 6 maths · Multiplication',
  make(level, rng) {
    const a = level === 1 ? between(12, 99, rng) : level === 2 ? between(12, 39, rng) : between(23, 89, rng);
    const b = level === 1 ? between(3, 9, rng) : level === 2 ? between(11, 19, rng) : between(21, 79, rng);
    if (a % 10 === 0 || b % 10 < 2 || a % 10 < 2) return null; // avoid trivial × 0 and × 1 steps
    return { key: `${a}x${b}`, a, b, text: `What is ${a} × ${b}?`, answer: a * b };
  },
  classify(q, ans) {
    const { a, b } = q, t = Math.floor(a / 10), u = a % 10, s = Math.floor(b / 10), v = b % 10, c = q.answer;
    if (ans === a + b) return 'added';
    if (s > 0) {
      if (ans === a * v + a * s) return 'forgot_tens_zero';
      if (ans === a * v) return 'only_ones';
      if (ans === a * s * 10) return 'only_tens';
      if (ans === t * s * 100 + u * v) return 'digit_pairs';
    } else if (ans === t * v * 10 + ((u * v) % 10) && ans !== c) return 'dropped_carry';
    if (ans === a || ans === b) return 'copied_number';
    const diff = Math.abs(ans - c);
    if (diff <= 10 || (diff % 10 === 0 && diff <= 100) || (diff % 100 === 0 && diff <= 300)) return 'slip';
    return 'unknown';
  },
  labels: {
    added: 'Added the two numbers where a multiplication was needed',
    forgot_tens_zero: 'Multiplied by the tens digit as if it were ones (missed the place-holder zero)',
    only_ones: 'Multiplied by the ones digit only and stopped',
    only_tens: 'Multiplied by the tens only and left out the ones',
    digit_pairs: 'Multiplied tens by tens and ones by ones, and missed the other two products',
    dropped_carry: 'Forgot to add a carried digit',
  },
  hint(q, kind, level) {
    const { a, b } = q, t = Math.floor(a / 10) * 10, u = a % 10, s = Math.floor(b / 10) * 10, v = b % 10, two = s > 0;
    if (level >= 2) return two ? `${a} × ${v} = ${a * v}. Now work out ${a} × ${s}, and add the two answers.` : `${t} × ${b} = ${t * b}. Now work out ${u} × ${b}, and add the two answers.`;
    switch (kind) {
      case 'added': return `That is ${a} and ${b} added together. The × sign means ${b} lots of ${a}. How could you split that into easier pieces?`;
      case 'forgot_tens_zero': return `Look at the ${s / 10} in ${b}. It stands for ${s}, not ${s / 10}. What is ${a} × ${s}?`;
      case 'only_ones': return `You've worked out ${a} × ${v} correctly. But ${b} is ${s} and ${v}. What about the ${s}?`;
      case 'only_tens': return `You've worked out ${a} × ${s} correctly. But ${b} is ${s} and ${v}. What about the ${v}?`;
      case 'digit_pairs': return `You multiplied the tens together and the ones together. Every part of ${a} has to be multiplied by every part of ${b}. Which products are missing?`;
      case 'dropped_carry': return `Check the digit you carried. When ${u} × ${b} goes over 9, the tens have to be added on to the next column.`;
      case 'slip': return `Very close, and your method looks right. Check each step of your working, especially any digits you carried.`;
      default: return two ? `Split ${b} into ${s} and ${v}. Work out ${a} × ${v} first. What do you get?` : `Split ${a} into ${t} and ${u}. Work out ${u} × ${b} first. What do you get?`;
    }
  },
  worked(q) {
    const { a, b } = q, t = Math.floor(a / 10) * 10, u = a % 10, s = Math.floor(b / 10) * 10, v = b % 10;
    return s > 0
      ? [`Let's do this one together.`, `Split ${b} into ${s} and ${v}.`, `${a} × ${v} = ${a * v}.`, `${a} × ${s} = ${a * s}. That is ${a} × ${s / 10}, with a zero to hold the place.`, `Add them: ${a * v} + ${a * s} = ${a * b}. So ${a} × ${b} is ${a * b}.`]
      : [`Let's do this one together.`, `Split ${a} into ${t} and ${u}.`, `${t} × ${b} = ${t * b}.`, `${u} × ${b} = ${u * b}.`, `Add them: ${t * b} + ${u * b} = ${a * b}. So ${a} × ${b} is ${a * b}.`];
  },
  bar: () => null,
  teach: { bar: null, lines: [`Here is how I think about it. Let's work out 23 × 14.`, `14 is 10 and 4. So 23 × 14 is 23 × 4 and 23 × 10, added together.`, `23 × 4 = 92. And 23 × 10 = 230.`, `92 + 230 = 322. Split the number, multiply each part, then add.`] },
  praise: [`Yes. You multiplied each part and added them up.`, `Correct, first time.`, `That's right. Split it, multiply each part, then add.`],
  offline: ['Ask: "What is 36 × 24, and what are the two parts you added?"', 'Pick a real one: 12 eggs in a box, 15 boxes. Work out 12 × 10 and 12 × 5 separately, then add.'],
};

// ---------------------------------------------------------------- sharing in a ratio
const PAIRS = [['Sam', 'Jo'], ['Ali', 'Mia'], ['Tom', 'Priya'], ['Zara', 'Ben']];
const ratio = {
  id: 'Y6-RATIO-SHARE', title: 'Sharing an amount in a ratio', short: 'Ratio: sharing an amount', curriculum: 'Year 6 maths · Ratio and proportion',
  make(level, rng) {
    let a, b, unit;
    if (level === 1) { a = 1; b = between(2, 4, rng); if (rng() < 0.5) [a, b] = [b, a]; unit = between(2, 6, rng); }
    else if (level === 2) { a = between(2, 5, rng); b = between(2, 5, rng); unit = between(2, 9, rng); }
    else { a = between(1, 7, rng); b = between(2, 7, rng); unit = between(5, 12, rng); }
    if (a === b || gcd(a, b) !== 1 || a + b > 12) return null;
    const T = a + b, N = T * unit, first = rng() < 0.5, share = first ? a : b, other = first ? b : a;
    if (unit * share === T || unit === T) return null; // keep the answer distinct from the number of parts
    let text, who;
    if (level === 3 && rng() < 0.5) { who = first ? 'blue' : 'white'; text = `A paint mix uses blue and white paint in the ratio ${a}:${b}. There are ${N} litres altogether. How many litres are ${who}?`; }
    else { const [p1, p2] = pick(PAIRS, rng); who = first ? p1 : p2; text = `${p1} and ${p2} share £${N} in the ratio ${a}:${b}. How many pounds does ${who} get?`; }
    return { key: `${a}:${b}:${N}:${first ? 1 : 2}`, a, b, N, T, unit, share, other, who, text, answer: unit * share };
  },
  classify(q, ans) {
    const { N, T, unit, share, other, a, b } = q, c = q.answer;
    if (share > 1 && ans === unit) return 'one_part';
    if (ans === unit * other) return 'other_share';
    if (ans === N / share) return 'divided_by_own_number';
    if (ans === N / other) return 'divided_by_own_number';
    if (ans === N / 2) return 'halved';
    if (ans === N - share || ans === N - other) return 'subtracted';
    if (ans === a || ans === b || ans === N || ans === T) return 'copied_number';
    if (Math.abs(ans - c) <= 2) return 'slip';
    return 'unknown';
  },
  labels: {
    one_part: 'Found the value of one part but did not multiply by the number of parts',
    other_share: "Worked out the other share, not the one asked for",
    divided_by_own_number: 'Divided by one number in the ratio, not by the total number of parts',
    halved: 'Shared equally, ignoring the ratio',
    subtracted: 'Subtracted a ratio number from the amount',
  },
  hint(q, kind, level) {
    const { N, T, share, who, a, b } = q, subj = /^[A-Z]/.test(who) ? who : `the ${who} paint`;
    if (level >= 2) return `There are ${T} equal parts and ${N} to share, so one part is ${N} ÷ ${T}. ${subj[0].toUpperCase() + subj.slice(1)} gets ${plural(share, 'part')}.`;
    switch (kind) {
      case 'one_part': return `You've found what one part is worth, and you found it correctly. How many parts does ${subj} get?`;
      case 'other_share': return `Your working is right, but that is the other share. Read the question again: which one does it ask for?`;
      case 'divided_by_own_number': return `Before dividing, count all the parts. The ratio ${a}:${b} means ${plural(a, 'part')} and ${plural(b, 'part')}. How many parts is that altogether?`;
      case 'halved': return `That would be a fair half each. But the ratio ${a}:${b} is not equal shares. How many parts are there altogether?`;
      case 'slip': return `Very close, and your method looks right. Check your working: what is ${N} ÷ ${T}?`;
      default: return `Start by counting the parts. The ratio ${a}:${b} means ${plural(a, 'part')} and ${plural(b, 'part')}. How many parts altogether?`;
    }
  },
  worked(q) {
    const { N, T, unit, share, who, a, b } = q, subj = /^[A-Z]/.test(who) ? who : `The ${who} paint`;
    return [`Let's do this one together.`, `The ratio ${a}:${b} means ${plural(a, 'part')} and ${plural(b, 'part')}. That is ${a} + ${b} = ${T} parts altogether.`, `One part is ${N} ÷ ${T} = ${unit}.`, `${subj} gets ${plural(share, 'part')}: ${share} × ${unit} = ${share * unit}.`];
  },
  bar: (q) => ({ a: q.share, b: q.T, n: q.N }),
  teach: { bar: { a: 3, b: 4, n: 20 }, lines: [`Here is how I think about it. Sam and Jo share £20 in the ratio 1:3. How much does Jo get?`, `1:3 means Sam gets 1 part and Jo gets 3 parts. That is 4 parts altogether.`, `One part is £20 ÷ 4 = £5.`, `Jo gets 3 parts: 3 × 5 = 15. Count the parts, find one part, then multiply.`] },
  praise: [`Yes. You counted the parts, found one part, then multiplied.`, `Correct, first time.`, `That's right. Count the parts first.`],
  offline: ['Ask: "Share £45 in the ratio 4:5. What is one part worth?"', 'Share 20 sweets or coins "1 for you, 3 for me" until they run out. Count the two piles, then ask how many parts there were.'],
};

export const SKILLS = [fractions, percentages, decimals, multiplication, ratio];
const BY_ID = Object.fromEntries(SKILLS.map((s) => [s.id, s]));
export const skillOf = (id) => BY_ID[id] || fractions;
export const OBJECTIVE = { id: fractions.id, title: fractions.title, curriculum: fractions.curriculum };
export const labelOf = (skillId, kind) => skillOf(skillId).labels[kind] || COMMON_LABELS[kind] || kind;

export function makeQuestion(skillId, level, used, rng = Math.random) {
  const S = skillOf(skillId);
  for (let i = 0; i < 400; i++) {
    const q = S.make(level, rng);
    if (!q || used.includes(q.key) || !Number.isFinite(q.answer)) continue;
    return { ...q, level };
  }
  throw new Error('could not make a question');
}
export const answerOf = (q) => q.answer;

// What the child most likely did, judged from the number alone.
export function classify(skillId, q, ans) {
  if (!Number.isFinite(ans)) return 'not_a_number';
  if (eq(ans, q.answer)) return 'correct';
  return skillOf(skillId).classify(q, ans) || 'unknown';
}
export const hint = (skillId, q, kind, level) => skillOf(skillId).hint(q, kind, level);
export const worked = (skillId, q) => skillOf(skillId).worked(q);

const PRAISE_FIXED = `That's it. You went back, found the mistake and fixed it yourself.`;
const CHECK_LEVELS = [2, 2, 3];
const MAX_PRACTICE = 6;

function publicQ(q) { return { text: q.text, bar: null }; } // never the answer
function next(state, level, rng) {
  const q = makeQuestion(state.skill, level, state.used, rng);
  state.used.push(q.key); state.q = q; state.attempts = 0;
  return q;
}
function progress(state) {
  const p = { phase: state.phase };
  if (state.phase === 'diagnostic') Object.assign(p, { at: state.diag.length + 1, of: 3 });
  if (state.phase === 'practice') Object.assign(p, { at: state.practice.length + 1, of: MAX_PRACTICE });
  if (state.phase === 'check') Object.assign(p, { at: state.check.length + 1, of: 3 });
  return p;
}
export function stepOf(state, say = []) {
  const S = skillOf(state.skill);
  if (state.phase === 'teach') return { phase: 'teach', type: 'teach', say: S.teach.lines, bar: S.teach.bar ? { ...S.teach.bar, reveal: true } : null, progress: progress(state) };
  if (state.phase === 'done') return { phase: 'done', type: 'done', say, result: state.result, progress: progress(state) };
  return { phase: state.phase, type: 'question', say, question: publicQ(state.q), progress: progress(state) };
}

export function start(rng = Math.random, skillId = fractions.id) {
  const S = skillOf(skillId);
  const state = { skill: S.id, phase: 'diagnostic', level: 1, used: [], diag: [], practice: [], check: [], attempts: 0, hints: [0, 0, 0], seen: {}, q: null, result: null };
  next(state, 1, rng);
  return { state, step: stepOf(state, [`Hi, I'm Ari. I'm an AI maths tutor, not a person.`, `Today: ${S.title[0].toLowerCase() + S.title.slice(1)}.`, `Three warm-up questions first, so I can see where to start. No hints on these, so just have a go.`]) };
}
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
  const score = state.check.filter(Boolean).length, S = skillOf(state.skill);
  const mastery = score === 3 ? 'secure' : score === 2 ? 'nearly' : 'developing';
  state.phase = 'done'; state.q = null;
  state.result = { objective: S.id, diagnostic: state.diag.filter(Boolean).length, check: score, mastery, practised: state.practice.length, firstTry: state.practice.filter((r) => r.firstTry).length, hints: state.hints, misconceptions: state.seen };
  return score === 3 ? [`Three out of three, with no help. You can do this on your own.`]
    : score === 2 ? [`Two out of three on your own. Nearly there, and one more session should do it.`]
    : [`This one needs more practice, and that's fine. We'll come back to it next time.`];
}

// Marks one answer and moves the lesson on. `aiHint` is set when the ready-made hint may be
// re-worded by the AI layer.
export function answer(state, ans, rng = Math.random) {
  const q = state.q, S = skillOf(state.skill);
  if (!q || state.phase === 'teach' || state.phase === 'done') return { state, feedback: null, step: stepOf(state) };
  const kind = classify(state.skill, q, ans), correct = kind === 'correct';
  const log = { phase: state.phase, level: q.level, key: q.key, answer: Number.isFinite(ans) ? ans : null, correct, misconception: correct ? null : kind, hintLevel: 0 };
  const fb = { correct, lines: [], bar: null, pause: false, aiHint: null, neutral: false };
  if (!correct) state.seen[kind] = (state.seen[kind] || 0) + 1;

  if (state.phase === 'diagnostic') {
    state.diag.push(correct); fb.neutral = true; fb.lines = [`Thanks.`];
    if (state.diag.length < 3) { next(state, state.diag.length + 1, rng); return { state, feedback: fb, log, step: stepOf(state) }; }
    if (state.diag.every(Boolean)) {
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
  if (correct) {
    const firstTry = state.attempts === 0;
    fb.lines = [firstTry ? pick(S.praise, rng) : PRAISE_FIXED];
    state.practice.push({ firstTry, worked: false, level: q.level });
    const last2 = state.practice.slice(-2);
    if (firstTry && last2.length === 2 && last2.every((r) => r.firstTry) && state.level < 3) state.level++;
  } else {
    state.attempts++;
    if (state.attempts <= 2) {
      state.hints[state.attempts - 1]++; log.hintLevel = state.attempts;
      const ready = S.hint(q, kind, state.attempts);
      fb.lines = [ready]; fb.aiHint = { reviewed: ready, kind, level: state.attempts };
      const bar = state.attempts === 2 ? S.bar(q) : null;
      if (bar) fb.bar = { ...bar, reveal: false };
      return { state, feedback: fb, log, step: stepOf(state) };
    }
    state.hints[2]++; log.hintLevel = 3;
    fb.lines = S.worked(q); fb.pause = true;
    const bar = S.bar(q); if (bar) fb.bar = { ...bar, reveal: true };
    state.practice.push({ firstTry: false, worked: true, level: q.level });
    if (state.level > 1) state.level--;
  }
  const last3 = state.practice.slice(-3);
  const fluent = last3.length === 3 && last3.every((r) => r.firstTry) && state.level >= 2;
  let say = [];
  if (fluent || state.practice.length >= MAX_PRACTICE) say = toCheck(state, rng); else next(state, state.level, rng);
  return { state, feedback: fb, log, step: stepOf(state, say) };
}

export function parseAnswer(raw) {
  const s = String(raw ?? '').replace(/[£,\s]/g, '');
  return /^-?\d{1,7}(\.\d{1,3})?$/.test(s) ? Number(s) : NaN;
}

// What a parent is told, in plain words. Built from evidence, not from the AI.
export function parentSummary(r) {
  const S = skillOf(r.objective);
  const status = { secure: 'Can do this independently', nearly: 'Nearly there', developing: 'Still learning this' }[r.mastery];
  const help = r.hints[2] ? 'Needed a worked example at least once.' : r.hints[0] + r.hints[1] ? 'Needed a hint or two, then got there.' : 'Needed no hints.';
  const top = Object.entries(r.misconceptions).sort((x, y) => y[1] - x[1]).map(([k]) => labelOf(r.objective, k)).slice(0, 2);
  const i = SKILLS.indexOf(S), nxt = SKILLS[i + 1];
  const next = r.mastery === 'secure' ? (nxt ? `Next: ${nxt.short}.` : 'Next: revisit an earlier skill to keep it fresh.') : 'Next: another session on this same skill.';
  return { skill: S.short, title: S.title, curriculum: S.curriculum, status, help, top, offline: S.offline[r.mastery === 'secure' ? 0 : 1], next };
}

// The skill to suggest next: the first one not yet secure, in teaching order.
export function recommend(bestBySkill) {
  return (SKILLS.find((s) => bestBySkill[s.id] !== 'secure') || SKILLS[0]).id;
}
