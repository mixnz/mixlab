// Tests for scripts/check-advisory-ignores.mjs:  node --test scripts/check-advisory-ignores.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AUDIT_TOML, DENY_TOML, datedAuditEntries, entries, judge } from './check-advisory-ignores.mjs';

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

test('an audit.toml entry is dated by the comment on its line; an undated one is left alone', () => {
  const list = datedAuditEntries('ignore = [\n  # expires 2020-01-01\n  "RUSTSEC-1",\n  "RUSTSEC-2", # expires 2027-03-22\n]\n');
  assert.deepEqual(list, [{ id: 'RUSTSEC-2', reason: 'expires 2027-03-22' }]);
  assert.equal(judge(list, day('2027-03-22')).length, 1);
});

test('a malformed date in audit.toml fails', () => {
  assert.equal(judge(datedAuditEntries('  "A", # expires soon\n'), day('2026-12-22')).length, 1);
});

test('the real audit.toml dates its libsqlite3-sys ignore, and it is current', () => {
  const list = datedAuditEntries(readFileSync(AUDIT_TOML, 'utf8'));
  assert.ok(list.some((entry) => entry.id === 'RUSTSEC-2026-0459'));
  assert.deepEqual(judge(list, day('2026-12-22')), []);
});
