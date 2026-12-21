#!/usr/bin/env node
// Keep an ignored advisory from becoming a permanent one: every entry of `ignore` under
// [advisories] in deny.toml says when it stops being acceptable, and the check goes red that day.
//
//   node scripts/check-advisory-ignores.mjs
//
// The date is written inside the entry's `reason`, as `expires YYYY-MM-DD`, because cargo-deny has
// no field of its own for it and ignores what else is in the string:
//
//   { id = "RUSTSEC-2026-0000", reason = "why it does not apply; remove when X. expires 2027-03-22" }
//
// Three things fail: an entry with no date (including a bare "RUSTSEC-…" string), a date that has
// passed, and a date that is not a real day. An expired entry is dealt with on purpose: remove it
// when the advisory is fixed, or move the date and rewrite the reason when it is not.
//
// Run by scripts/gate.sh and CI's `lint` job; tested by check-advisory-ignores.test.mjs.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const DENY_TOML = 'deny.toml';

const EXPIRES = /\bexpires (\d{4})-(\d{2})-(\d{2})\b/;

// The text of the `ignore = [ … ]` array under [advisories], comments dropped.
export function ignoreArray(toml) {
  const section = toml.match(/^\[advisories\]\s*$([\s\S]*?)(?=^\[|(?![\s\S]))/m);
  if (!section) return '';
  const lines = section[1].split('\n').filter((line) => !line.trim().startsWith('#'));
  const body = lines.join('\n');
  const start = body.match(/^ignore\s*=\s*\[/m);
  if (!start) return '';
  const from = start.index + start[0].length;
  let depth = 1;
  let inString = false;
  for (let i = from; i < body.length; i += 1) {
    const char = body[i];
    if (char === '"' && body[i - 1] !== '\\') inString = !inString;
    if (inString) continue;
    if (char === '[') depth += 1;
    if (char === ']') {
      depth -= 1;
      if (depth === 0) return body.slice(from, i);
    }
  }
  return '';
}

// Each entry as { id, reason }: an inline table, or a bare string (which has no reason to hold a date).
export function entries(toml) {
  const array = ignoreArray(toml);
  const found = [];
  const tables = /\{([^{}]*)\}/g;
  for (const table of array.matchAll(tables)) {
    const id = table[1].match(/\bid\s*=\s*"([^"]+)"/);
    const reason = table[1].match(/\breason\s*=\s*"((?:[^"\\]|\\.)*)"/);
    found.push({ id: id ? id[1] : '(no id)', reason: reason ? reason[1] : '' });
  }
  const rest = array.replace(tables, '');
  for (const bare of rest.matchAll(/"([^"]+)"/g)) {
    found.push({ id: bare[1], reason: '' });
  }
  return found;
}

// The problems with those entries as of `today` (a Date, compared by its UTC day).
export function judge(list, today) {
  const todayKey = today.toISOString().slice(0, 10);
  const problems = [];
  for (const { id, reason } of list) {
    const match = reason.match(EXPIRES);
    if (!match) {
      problems.push(`${id}: no "expires YYYY-MM-DD" in its reason — an ignore needs an end date`);
      continue;
    }
    const [, year, month, day] = match;
    const key = `${year}-${month}-${day}`;
    const real = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    if (Number.isNaN(real.getTime()) || real.toISOString().slice(0, 10) !== key) {
      problems.push(`${id}: "${key}" is not a real date`);
    } else if (key <= todayKey) {
      problems.push(
        `${id}: expired on ${key}. Remove the ignore if the advisory is fixed; otherwise move the date and rewrite the reason on purpose. Reason was: ${reason}`,
      );
    }
  }
  return problems;
}

function main() {
  const list = entries(readFileSync(DENY_TOML, 'utf8'));
  const problems = judge(list, new Date());
  if (problems.length > 0) {
    console.error('advisory ignores in deny.toml:');
    for (const problem of problems) console.error(`  ${problem}`);
    process.exit(1);
  }
  console.log(`advisory ignores: ok (${list.length} ignored, none expired)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
