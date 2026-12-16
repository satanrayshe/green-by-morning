import { test, expect, beforeEach, afterEach, it } from 'vitest';
import { istParts, formatLogLine, logFilePath, appendLogLine } from '../src/runLog.js';
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

let testDir: string;

beforeEach(() => {
  testDir = mkdtempSync(join(tmpdir(), "gbm-"));
});

afterEach(() => {
  rmSync(testDir, { recursive: true, force: true });
});

it('istParts for 2026-03-05T04:07:00Z', () => {
  expect(istParts(new Date("2026-03-05T04:07:00Z"))).toEqual({ date: "2026-03-05", time: "09:37" });
});

it('18:29:59Z stays on the same IST date at 23:59', () => {
  expect(istParts(new Date("2026-12-17T18:29:59Z"))).toEqual({ date: "2026-12-17", time: "23:59" });
});

it('18:30:00Z gives 00:00 on the next date', () => {
  expect(istParts(new Date("2026-12-17T18:30:00Z"))).toEqual({ date: "2026-12-18", time: "00:00" });
});

it('2026-12-31T18:30:00Z gives date 2027-01-01', () => {
  expect(istParts(new Date("2026-12-31T18:30:00Z"))).toEqual({ date: "2027-01-01", time: "00:00" });
});

it('formatLogLine exact string match', () => {
  const d = new Date("2026-12-17T18:45:00Z");
  expect(formatLogLine(d, "scout", "queue of 3 issues")).toBe("00:15 IST (18:45 UTC)  scout  queue of 3 issues");
});

it('a\\r\\nb\\n\\nc in the message becomes a b c', () => {
  const d = new Date("2026-12-17T18:45:00Z");
  expect(formatLogLine(d, "scout", "a\r\nb\n\nc")).toBe("00:15 IST (18:45 UTC)  scout  a b c");
});

it('a line break in the actor is collapsed', () => {
  const d = new Date("2026-12-17T18:45:00Z");
  expect(formatLogLine(d, "sc\nout", "msg")).toBe("00:15 IST (18:45 UTC)  sc out  msg");
});

it.each(['', '   ', '\n'])('empty or whitespace-only actor throws', (actor) => {
  const d = new Date("2026-12-17T18:45:00Z");
  expect(() => formatLogLine(d, actor, "msg")).toThrow();
});

it('logFilePath equals path.join(dir, "2026-12-18", "night-shift.log")', () => {
  const d = new Date("2026-12-17T18:45:00Z");
  expect(logFilePath("runs", d)).toBe(join("runs", "2026-12-18", "night-shift.log"));
});

it('appendLogLine creates the folder and the file content is line + \\n', () => {
  const line = appendLogLine(testDir, "actor", "msg", () => new Date("2026-12-17T18:45:00Z"));
  const path = logFilePath(testDir, new Date("2026-12-17T18:45:00Z"));
  expect(readFileSync(path, 'utf8')).toBe(line + "\n");
});

it('two calls give two lines in order', () => {
  appendLogLine(testDir, "actor1", "msg1", () => new Date("2026-12-17T18:45:00Z"));
  appendLogLine(testDir, "actor2", "msg2", () => new Date("2026-12-17T18:45:00Z"));
  const path = logFilePath(testDir, new Date("2026-12-17T18:45:00Z"));
  const content = readFileSync(path, 'utf8');
  const lines = content.split('\n').filter(Boolean);
  expect(lines).toHaveLength(2);
  expect(lines.at(0)).toContain("actor1");
  expect(lines.at(1)).toContain("actor2");
});

it('the returned value equals the line', () => {
  const res = appendLogLine(testDir, "actor", "msg", () => new Date("2026-12-17T18:45:00Z"));
  expect(res).toBe("00:15 IST (18:45 UTC)  actor  msg");
});

it('the default clock works', () => {
  const res = appendLogLine(testDir, "actor", "msg");
  const subDirs = readdirSync(testDir);
  expect(subDirs).toHaveLength(1);
  const logFile = join(testDir, subDirs.at(0)!, "night-shift.log");
  const content = readFileSync(logFile, 'utf8');
  expect(content).toContain(res);
});
