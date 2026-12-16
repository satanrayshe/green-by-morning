import { existsSync, mkdirSync, appendFileSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

export type LedgerStatus = "started" | "passed" | "failed" | "refused" | "skipped";
export interface LedgerEntry { at: string; issue: string; step: string; status: LedgerStatus; detail?: string; }
export interface NewLedgerEntry { issue: string; step: string; status: LedgerStatus; detail?: string; }

export function appendEntry(file: string, entry: NewLedgerEntry, now: () => Date = () => new Date()): LedgerEntry {
  if (!entry.issue || entry.issue.includes('\n') || entry.issue.includes('\r')) throw new Error("issue must be a non-empty single line");
  if (!entry.step || entry.step.includes('\n') || entry.step.includes('\r')) throw new Error("step must be a non-empty single line");

  const fullEntry: LedgerEntry = {
    at: now().toISOString(),
    ...entry,
  };
  const written: LedgerEntry = entry.detail === undefined ? { at: fullEntry.at, issue: entry.issue, step: entry.step, status: entry.status } : fullEntry;

  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, JSON.stringify(written) + "\n", 'utf8');

  return written;
}

export function isLedgerEntry(value: unknown): value is LedgerEntry {
  if (typeof value !== 'object' || value === null) return false;
  const obj = value as Record<string, unknown>;
  if (typeof obj.at !== 'string' || typeof obj.issue !== 'string' || typeof obj.step !== 'string') return false;
  if (obj.status !== "started" && obj.status !== "passed" && obj.status !== "failed" && obj.status !== "refused" && obj.status !== "skipped") return false;
  if (obj.detail !== undefined && typeof obj.detail !== 'string') return false;
  return true;
}

export function parseLine(line: string): LedgerEntry | undefined {
  try {
    const parsed = JSON.parse(line);
    if (isLedgerEntry(parsed)) {
      return parsed;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function readEntries(file: string): LedgerEntry[] {
  if (!existsSync(file)) return [];

  const content = readFileSync(file, 'utf8');
  const lines = content.split('\n');

  let lastNonEmptyIndex = -1;
  for (const [index, raw] of lines.entries()) {
    if (raw.trim() !== "") {
      lastNonEmptyIndex = index;
    }
  }

  const entries: LedgerEntry[] = [];

  for (const [index, raw] of lines.entries()) {
    if (raw.trim() === "") continue;

    const entry = parseLine(raw);
    if (entry !== undefined) {
      entries.push(entry);
    } else {
      if (index === lastNonEmptyIndex) {
        continue;
      }
      throw new Error(`ledger line ${index + 1} is not a valid entry`);
    }
  }

  return entries;
}

export function lastStatus(entries: readonly LedgerEntry[], issue: string, step: string): LedgerStatus | undefined {
  let status: LedgerStatus | undefined;
  for (const entry of entries) {
    if (entry.issue === issue && entry.step === step) {
      status = entry.status;
    }
  }
  return status;
}
