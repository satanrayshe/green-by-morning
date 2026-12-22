import fs from 'node:fs';
import path from 'node:path';
import { type Candidate } from './issue.js';

export interface Shift {
  startedAt: string;          // ISO time
  endsAt: string;             // ISO time: the planned end
  finishedAt: string;         // "" until the report is written
  runUrl: string;
  attempted: string[];        // ids of the functions taken up so far, in order
  current: string;            // id of the function being worked on, "" when none
  currentStartedAt: string;   // ISO time the current (or last) function was taken up, "" at first
  backlogStart: number;       // SonarQube findings in scope when the shift opened (-1 until known)
  backlogNow: number;         // (-1 until known)
  skipped: string[];
  handOvers: number;          // how many times a fresh machine picked the shift up
}

export function shiftFile(stateDir: string): string {
  return path.join(stateDir, 'shift.json');
}

export function openShift(now: Date, minutes: number, runUrl: string): Shift {
  const startedAt = now.toISOString();
  const endsAt = new Date(now.getTime() + minutes * 60 * 1000).toISOString();
  return {
    startedAt,
    endsAt,
    finishedAt: '',
    runUrl,
    attempted: [],
    current: '',
    currentStartedAt: '',
    backlogStart: -1,
    backlogNow: -1,
    skipped: [],
    handOvers: 0,
  };
}

export function saveShift(stateDir: string, shift: Shift): void {
  fs.mkdirSync(stateDir, { recursive: true });
  const file = shiftFile(stateDir);
  const tmpFile = file + '.tmp';
  const content = JSON.stringify(shift, null, 2) + '\n';
  fs.writeFileSync(tmpFile, content, 'utf8');
  fs.renameSync(tmpFile, file);
}

export function loadShift(stateDir: string): Shift | undefined {
  const file = shiftFile(stateDir);
  if (!fs.existsSync(file)) {
    return undefined;
  }
  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return undefined;
  }
  const obj = parsed as Record<string, unknown>;
  if (
    typeof obj.startedAt !== 'string' ||
    typeof obj.endsAt !== 'string' ||
    !Array.isArray(obj.attempted)
  ) {
    return undefined;
  }
  return parsed as unknown as Shift;
}

export function nextCandidate(
  candidates: readonly Candidate[],
  attempted: readonly string[],
): Candidate | undefined {
  for (const candidate of candidates) {
    if (!attempted.includes(candidate.id)) {
      return candidate;
    }
  }
  return undefined;
}

export function workDeadline(shift: Shift, reserveMinutes: number): Date {
  const endsAtTime = new Date(shift.endsAt).getTime();
  return new Date(endsAtTime - reserveMinutes * 60 * 1000);
}

export function slotEnd(
  shift: Shift,
  slotMinutes: number,
  reserveMinutes: number,
): Date {
  const deadline = workDeadline(shift, reserveMinutes);
  if (shift.currentStartedAt === '') {
    return deadline;
  }
  const startedTime = new Date(shift.currentStartedAt).getTime();
  const slotEndTime = startedTime + slotMinutes * 60 * 1000;
  if (slotEndTime < deadline.getTime()) {
    return new Date(slotEndTime);
  }
  return deadline;
}

export function stopRequested(stateDir: string): boolean {
  const stopFile = path.join(stateDir, 'STOP');
  return fs.existsSync(stopFile);
}
