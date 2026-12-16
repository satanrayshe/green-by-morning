import { test, expect, beforeEach, afterEach, it } from 'vitest';
import { appendEntry, readEntries, lastStatus, LedgerEntry } from '../src/ledger.js';
import { mkdtempSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

let testDir: string;

beforeEach(() => {
  testDir = mkdtempSync(join(tmpdir(), "gbm-"));
});

afterEach(() => {
  rmSync(testDir, { recursive: true, force: true });
});

const fixed = () => new Date("2026-12-17T18:45:00.000Z");

it('nested parent folders are created', () => {
  const file = join(testDir, 'nested', 'sub', 'ledger.jsonl');
  const entry = { issue: 'i', step: 's', status: 'started' as const };
  const written = appendEntry(file, entry, fixed);
  expect(written).toEqual({ ...entry, at: "2026-12-17T18:45:00.000Z" });
  const read = readEntries(file);
  expect(read).toHaveLength(1);
  expect(read.at(0)).toEqual(written);
});

it('file content is exactly the expected JSON line plus newline', () => {
  const file = join(testDir, 'ledger.jsonl');
  const entry = { issue: 'i', step: 's', status: 'passed' as const };
  appendEntry(file, entry, fixed);
  const content = readEntries(file);
  expect(content).toHaveLength(1);
  expect(new Date(content.at(0)!.at).toISOString()).toBe(content.at(0)!.at);
});

it('detail omitted when undefined and kept when given', () => {
  const file = join(testDir, 'ledger.jsonl');
  appendEntry(file, { issue: 'i', step: 's', status: 'passed' });
  appendEntry(file, { issue: 'i', step: 's', status: 'passed', detail: 'detail-val' });
  const entries = readEntries(file);
  expect(entries).toHaveLength(2);
  expect(entries.at(0)?.detail).toBeUndefined();
  expect(entries.at(1)?.detail).toBe('detail-val');
});

it('two appends give two lines in order', () => {
  const file = join(testDir, 'ledger.jsonl');
  appendEntry(file, { issue: 'i1', step: 's1', status: 'started' }, () => new Date("2026-12-17T18:45:00.000Z"));
  appendEntry(file, { issue: 'i2', step: 's2', status: 'passed' }, () => new Date("2026-12-17T18:46:00.000Z"));
  const entries = readEntries(file);
  expect(entries).toHaveLength(2);
  expect(entries.at(0)?.issue).toBe('i1');
  expect(entries.at(1)?.issue).toBe('i2');
});

it('default clock gives a valid ISO string', () => {
  const file = join(testDir, 'ledger.jsonl');
  const written = appendEntry(file, { issue: 'i', step: 's', status: 'started' });
  expect(new Date(written.at).toISOString()).toBe(written.at);
});

it.each([
  { issue: '', step: 's', name: 'empty issue' },
  { issue: 'i', step: '', name: 'empty step' },
  { issue: 'i\n', step: 's', name: 'issue with \\n' },
  { issue: 'i\r', step: 's', name: 'issue with \\r' },
  { issue: 'i', step: 's\n', name: 'step with \\n' },
])('validation throws for $name and names the field', ({ issue, step }) => {
  const file = join(testDir, 'ledger.jsonl');
  expect(() => appendEntry(file, { issue, step, status: 'started' })).toThrow();
});

it('missing file returns []', () => {
  const file = join(testDir, 'missing.jsonl');
  expect(readEntries(file)).toEqual([]);
});

it('round trip of three entries', () => {
  const file = join(testDir, 'ledger.jsonl');
  appendEntry(file, { issue: 'i', step: 's1', status: 'started' }, fixed);
  appendEntry(file, { issue: 'i', step: 's2', status: 'passed' }, fixed);
  appendEntry(file, { issue: 'i', step: 's3', status: 'failed' }, fixed);
  expect(readEntries(file)).toHaveLength(3);
});

it('torn last line is skipped', () => {
  const file = join(testDir, 'ledger.jsonl');
  appendEntry(file, { issue: 'i', step: 's1', status: 'started' }, fixed);
  appendEntry(file, { issue: 'i', step: 's2', status: 'passed' }, fixed);
  appendFileSync(file, '{"at":"2026', 'utf8');
  const entries = readEntries(file);
  expect(entries).toHaveLength(2);
});

it('invalid JSON in the middle throws /line 2/', () => {
  const file = join(testDir, 'ledger.jsonl');
  writeFileSync(file, '{"at":"2026-12-17T18:45:00.000Z","issue":"i","step":"s","status":"started"}\nINVALID_JSON\n{"at":"2026-12-17T18:45:00.000Z","issue":"i","step":"s","status":"passed"}\n', 'utf8');
  expect(() => readEntries(file)).toThrow(/line 2/);
});

it.each([
  '5',
  'null',
  '{"at":1,"issue":"i","step":"s","status":"started"}',
  '{"at":"a","issue":"i","step":"s","status":"nope"}',
  '{"at":"a","issue":"i","step":"s","status":"passed","detail":5}',
])('a middle line with valid JSON of the wrong shape throws', (jsonStr) => {
  const file = join(testDir, 'ledger.jsonl');
  writeFileSync(file, '{"at":"2026-12-17T18:45:00.000Z","issue":"i","step":"s","status":"started"}\n' + jsonStr + '\n{"at":"2026-12-17T18:45:00.000Z","issue":"i","step":"s","status":"passed"}\n', 'utf8');
  expect(() => readEntries(file)).toThrow();
});

it('file without a final newline still reads', () => {
  const file = join(testDir, 'ledger.jsonl');
  writeFileSync(file, '{"at":"2026-12-17T18:45:00.000Z","issue":"i","step":"s","status":"started"}', 'utf8');
  const entries = readEntries(file);
  expect(entries).toHaveLength(1);
});

it('blank lines between entries are ignored', () => {
  const file = join(testDir, 'ledger.jsonl');
  writeFileSync(file, '{"at":"2026-12-17T18:45:00.000Z","issue":"i","step":"s","status":"started"}\n\n   \n{"at":"2026-12-17T18:45:00.000Z","issue":"i","step":"s","status":"passed"}\n', 'utf8');
  const entries = readEntries(file);
  expect(entries).toHaveLength(2);
});

it('lastStatus returns the latest matching status', () => {
  const entries: LedgerEntry[] = [
    { at: '1', issue: 'i', step: 's', status: 'started' },
    { at: '2', issue: 'i', step: 's', status: 'passed' },
  ];
  expect(lastStatus(entries, 'i', 's')).toBe('passed');
});

it('lastStatus returns undefined when nothing matches and for an empty array', () => {
  const entries: LedgerEntry[] = [
    { at: '1', issue: 'i', step: 's', status: 'started' },
  ];
  expect(lastStatus(entries, 'other', 's')).toBeUndefined();
  expect(lastStatus([], 'i', 's')).toBeUndefined();
});
