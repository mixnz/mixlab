// Tests for scripts/check-advisory-ignores.mjs:  node --test scripts/check-advisory-ignores.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DENY_TOML, entries, judge } from './check-advisory-ignores.mjs';

// A date-only ISO string is read as midnight UTC, which is the day `judge` compares.
const day = (text) => new Date(text);

const toml = (ignore) => `[graph]\nall-features = true\n\n[advisories]\nversion = 2\n${ignore}\nyanked = "deny"\n\n[licenses]\nallow = ["MIT"]\n`;

test('an empty ignore list has nothing to judge', () => {
  assert.deepEqual(entries(toml('ignore = []')), []);
});

test('inline tables are read with their id and reason', () => {
  const list = entries(toml('ignore = [\n  { id = "RUSTSEC-1", reason = "a. expires 2027-03-22" },\n  { id = "RUSTSEC-2", reason = "b" },\n]'));
  assert.deepEqual(list, [
    { id: 'RUSTSEC-1', reason: 'a. expires 2027-03-22' },
    { id: 'RUSTSEC-2', reason: 'b' },
  ]);
});

test('comments inside the array are not entries', () => {
  const list = entries(toml('ignore = [\n  # { id = "RUSTSEC-9", reason = "old" },\n  { id = "RUSTSEC-1", reason = "x expires 2027-01-01" },\n]'));
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'RUSTSEC-1');
});

test('a bare string has no date and is a problem', () => {
  const list = entries(toml('ignore = ["RUSTSEC-3"]'));
  assert.deepEqual(list, [{ id: 'RUSTSEC-3', reason: '' }]);
  assert.equal(judge(list, day('2026-12-22')).length, 1);
});

test('a date in the future passes; the day itself and the past fail', () => {
  const list = [{ id: 'RUSTSEC-1', reason: 'why. expires 2027-03-22' }];
  assert.deepEqual(judge(list, day('2027-03-21')), []);
  assert.equal(judge(list, day('2027-03-22')).length, 1);
  assert.equal(judge(list, day('2027-04-01')).length, 1);
});

test('an entry without a date, or with an impossible one, fails', () => {
  assert.equal(judge([{ id: 'A', reason: 'no date here' }], day('2026-12-22')).length, 1);
  assert.equal(judge([{ id: 'A', reason: 'expires 2027-02-30' }], day('2026-12-22')).length, 1);
});

test('the real deny.toml parses, and every entry in it is current', () => {
  const list = entries(readFileSync(DENY_TOML, 'utf8'));
  assert.deepEqual(judge(list, day('2026-12-22')), []);
});
