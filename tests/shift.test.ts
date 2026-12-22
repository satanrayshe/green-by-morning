import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  shiftFile,
  openShift,
  saveShift,
  loadShift,
  nextCandidate,
  workDeadline,
  slotEnd,
  stopRequested,
  type Shift,
} from '../src/shift.js';
import { type Candidate } from '../src/issue.js';

describe('shift', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gbm-shift-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('shiftFile', () => {
    expect(shiftFile(tmpDir)).toBe(path.join(tmpDir, 'shift.json'));
  });

  it('openShift', () => {
    const now = new Date('2025-01-01T00:00:00.000Z');
    const shift = openShift(now, 375, 'https://run.url');
    expect(shift).toEqual({
      startedAt: '2025-01-01T00:00:00.000Z',
      endsAt: '2025-01-01T06:15:00.000Z',
      finishedAt: '',
      runUrl: 'https://run.url',
      attempted: [],
      current: '',
      currentStartedAt: '',
      backlogStart: -1,
      backlogNow: -1,
      skipped: [],
      handOvers: 0,
    });
  });

  it('save then load round-trips and leaves no .tmp', () => {
    const now = new Date('2025-01-01T00:00:00.000Z');
    const shift = openShift(now, 60, 'https://test');
    saveShift(tmpDir, shift);

    const loaded = loadShift(tmpDir);
    expect(loaded).toEqual(shift);

    const tmpFile = shiftFile(tmpDir) + '.tmp';
    expect(fs.existsSync(tmpFile)).toBe(false);
  });

  it('loadShift returns undefined for missing file, invalid json, non-object, and missing required fields', () => {
    expect(loadShift(tmpDir)).toBeUndefined();

    const file = shiftFile(tmpDir);
    fs.mkdirSync(tmpDir, { recursive: true });

    // Invalid JSON
    fs.writeFileSync(file, 'nope', 'utf8');
    expect(loadShift(tmpDir)).toBeUndefined();

    // Non-object (number)
    fs.writeFileSync(file, '5', 'utf8');
    expect(loadShift(tmpDir)).toBeUndefined();

    // Empty object
    fs.writeFileSync(file, '{}', 'utf8');
    expect(loadShift(tmpDir)).toBeUndefined();

    // Object without attempted array
    fs.writeFileSync(
      file,
      JSON.stringify({
        startedAt: '2025-01-01T00:00:00.000Z',
        endsAt: '2025-01-01T01:00:00.000Z',
      }),
      'utf8',
    );
    expect(loadShift(tmpDir)).toBeUndefined();
  });

  it('nextCandidate skips attempted ids, returns undefined when all are attempted or list is empty', () => {
    const candidates: Candidate[] = [
      {
        id: 'c1',
        file: 'a.ts',
        functionName: 'f1',
        declaration: '',
        startLine: 1,
        endLine: 5,
        findings: [],
      },
      {
        id: 'c2',
        file: 'b.ts',
        functionName: 'f2',
        declaration: '',
        startLine: 1,
        endLine: 5,
        findings: [],
      },
    ];

    expect(nextCandidate(candidates, [])).toBe(candidates[0]);
    expect(nextCandidate(candidates, ['c1'])).toBe(candidates[1]);
    expect(nextCandidate(candidates, ['c1', 'c2'])).toBeUndefined();
    expect(nextCandidate([], [])).toBeUndefined();
  });

  it('workDeadline', () => {
    const now = new Date('2025-01-01T00:00:00.000Z');
    const shift = openShift(now, 100, '');
    const deadline = workDeadline(shift, 15);
    expect(deadline.toISOString()).toBe('2025-01-01T01:25:00.000Z');
  });

  it('slotEnd inside the shift', () => {
    const now = new Date('2025-01-01T00:00:00.000Z');
    const shift: Shift = {
      ...openShift(now, 100, ''),
      currentStartedAt: '2025-01-01T00:10:00.000Z',
    };
    const end = slotEnd(shift, 30, 15);
    expect(end.toISOString()).toBe('2025-01-01T00:40:00.000Z');
  });

  it('slotEnd capped by the work deadline', () => {
    const now = new Date('2025-01-01T00:00:00.000Z');
    // endsAt: 01:40, deadline: 01:25
    const shift: Shift = {
      ...openShift(now, 100, ''),
      currentStartedAt: '2025-01-01T01:10:00.000Z',
    };
    const end = slotEnd(shift, 30, 15);
    expect(end.toISOString()).toBe('2025-01-01T01:25:00.000Z');
  });

  it('slotEnd with no current start', () => {
    const now = new Date('2025-01-01T00:00:00.000Z');
    const shift = openShift(now, 100, '');
    const end = slotEnd(shift, 30, 15);
    expect(end.toISOString()).toBe('2025-01-01T01:25:00.000Z');
  });

  it('stopRequested false then true after writing the STOP file', () => {
    expect(stopRequested(tmpDir)).toBe(false);
    fs.writeFileSync(path.join(tmpDir, 'STOP'), '', 'utf8');
    expect(stopRequested(tmpDir)).toBe(true);
  });
});
