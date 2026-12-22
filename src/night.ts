import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Crew } from './context.js';
import {
  type Shift,
  loadShift,
  nextCandidate,
  openShift,
  saveShift,
  slotEnd,
  stopRequested,
  workDeadline,
} from './shift.js';
import {
  issueDir,
  listRecords,
  loadRecord,
  newRecord,
  refuse,
  saveRecord,
} from './issue.js';
import { type ScoutResult, scout } from './scout.js';
import { type CrewStep, runIssue } from './crew.js';
import { biteStep, pinStep } from './pinStep.js';
import { fixStep } from './fixStep.js';
import { checkStep } from './checkStep.js';
import { decideStep } from './decideStep.js';
import { type ShiftSummary, istStamp, morningReport } from './report.js';

export interface NightOptions {
  minutes: number;
  slotMinutes: number;
  reserveMinutes: number;
  heartbeatMinutes: number;
  maxIssues: number;
  runUrl: string;
  save: (message: string) => Promise<void>;
  scoutFn?: (crew: Crew) => Promise<ScoutResult>;
  steps?: readonly CrewStep[];
}

export type Worked = 'worked' | 'idle' | 'retry';

export function crewSteps(crew: Crew): CrewStep[] {
  return [
    { id: 'pin', run: (id) => pinStep(crew, id) },
    { id: 'bite', run: (id) => biteStep(crew, id) },
    { id: 'fix', run: (id) => fixStep(crew, id) },
    { id: 'check', run: (id) => checkStep(crew, id) },
    { id: 'decide', run: (id) => decideStep(crew, id) },
  ];
}

export async function beginShift(crew: Crew, options: NightOptions): Promise<Shift> {
  const s = crew.settings;
  const stateDir = s.stateDir;
  const existing = loadShift(stateDir);
  let shift: Shift;

  if (existing === undefined) {
    shift = openShift(crew.now(), options.minutes, options.runUrl);
    const runPart = options.runUrl ? `; run ${options.runUrl}` : '';
    crew.log(
      'foreman',
      `shift opened on ${s.targetRepo}; planned end ${istStamp(shift.endsAt)}${runPart}`
    );
  } else {
    shift = existing;
    shift.handOvers += 1;
    const resumePart = shift.current
      ? `; resuming ${shift.current} from its last checkpoint`
      : '';
    crew.log(
      'foreman',
      `picked up on a fresh machine (hand-over ${shift.handOvers}); the shift opened ${istStamp(shift.startedAt)}; ${shift.attempted.length} function(s) taken up so far${resumePart}`
    );
  }

  saveShift(stateDir, shift);
  await options.save('shift ' + (existing !== undefined ? 'resumed' : 'opened'));
  return shift;
}

export async function takeNext(
  crew: Crew,
  shift: Shift,
  options: NightOptions
): Promise<Worked> {
  const stateDir = crew.settings.stateDir;
  if (shift.attempted.length >= options.maxIssues) {
    crew.log('foreman', `the cap of ${options.maxIssues} function(s) per night is reached`);
    return 'idle';
  }

  const result = await (options.scoutFn ?? scout)(crew);
  if (result.error) {
    crew.log('scout', 'could not build the queue: ' + result.error);
    return 'retry';
  }

  shift.backlogNow = result.backlog;
  if (shift.backlogStart < 0) {
    shift.backlogStart = result.backlog;
  }
  shift.skipped = result.skipped;

  const next = nextCandidate(result.candidates, shift.attempted);
  if (next === undefined) {
    crew.log(
      'scout',
      `nothing left to take up: ${result.backlog} finding(s) open, ${shift.attempted.length} function(s) already taken up tonight`
    );
    saveShift(stateDir, shift);
    return 'idle';
  }

  saveRecord(stateDir, newRecord(next, result.baseSha));
  shift.current = next.id;
  shift.currentStartedAt = crew.now().toISOString();
  shift.attempted.push(next.id);
  saveShift(stateDir, shift);

  crew.log(
    'scout',
    `${result.backlog} finding(s) open in ${result.candidates.length} function(s); taking ${next.id} (${next.file} lines ${next.startLine}-${next.endLine}, ${next.findings.length} finding(s)); smallest function first`
  );
  crew.note(next.id, 'scout', 'started', `base ${result.baseSha}`);
  return 'worked';
}

export async function workCurrent(
  crew: Crew,
  shift: Shift,
  options: NightOptions
): Promise<void> {
  const stateDir = crew.settings.stateDir;
  const id = shift.current;
  const checkpoint = path.join(issueDir(stateDir, id), 'checkpoint.json');
  const steps = options.steps ?? crewSteps(crew);

  const result = await runIssue(steps, id, checkpoint, async (stepId, issue) => {
    crew.log('foreman', `${issue}: starting step ${stepId}`);
    await options.save(`${issue}: before ${stepId}`);
  });

  if (result.resumed) {
    crew.log('foreman', `${id}: resumed from its checkpoint; finished steps were not repeated`);
  }

  if (result.status !== 'completed') {
    const record = loadRecord(stateDir, id);
    if (record !== undefined && !record.closed) {
      refuse(record, 'crew error: ' + result.error);
      record.closed = true;
      saveRecord(stateDir, record);
    }
    crew.log('foreman', `${id}: stopped by a crew error: ${result.error}`);
    crew.note(id, 'crew', 'failed', result.error);
  }

  shift.current = '';
  saveShift(stateDir, shift);
  await options.save(`${id}: closed`);
}

export async function patrol(
  crew: Crew,
  shift: Shift,
  until: Date,
  options: NightOptions
): Promise<void> {
  const s = crew.settings;
  const stateDir = s.stateDir;

  while (crew.now() < until && !stopRequested(stateDir)) {
    const remaining = until.getTime() - crew.now().getTime();
    const wait = Math.min(options.heartbeatMinutes * 60000, remaining);
    await crew.sleep(wait);

    const head = await crew.run(
      'git',
      ['ls-remote', `https://github.com/${s.targetRepo}.git`, `refs/heads/${s.targetBranch}`],
      { timeoutMs: 60000 }
    );
    const trimmed = head.code === 0 ? head.stdout.trim() : '';
    const sha = trimmed !== '' ? trimmed.slice(0, 7) : 'unknown';
    const closed = listRecords(stateDir).filter((r) => r.closed).length;

    crew.log(
      'patrol',
      `on watch: ${s.targetBranch} is at ${sha}; ${closed} function(s) closed tonight; ${shift.backlogNow} finding(s) open at the last scan; next work no earlier than ${istStamp(until.toISOString())}`
    );
    await options.save('patrol');
  }
}

export async function finishShift(
  crew: Crew,
  shift: Shift,
  options: NightOptions
): Promise<string> {
  const s = crew.settings;
  const stateDir = s.stateDir;

  const final = await (options.scoutFn ?? scout)(crew);
  if (!final.error) {
    shift.backlogNow = final.backlog;
  }

  shift.finishedAt = crew.now().toISOString();
  const records = listRecords(stateDir);

  const summary: ShiftSummary = {
    startedAt: shift.startedAt,
    endsAt: shift.endsAt,
    finishedAt: shift.finishedAt,
    runUrl: shift.runUrl,
    targetRepo: s.targetRepo,
    backlogStart: shift.backlogStart,
    backlogEnd: shift.backlogNow,
    skipped: shift.skipped,
    handOvers: shift.handOvers,
    dryRun: shift.dryRun,
  };

  const text = morningReport(summary, records);
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(path.join(stateDir, 'morning-report.md'), text, 'utf8');
  saveShift(stateDir, shift);

  const merged = records.filter((r) => r.verdict === 'merged').length;
  const refused = records.filter((r) => r.verdict === 'refused').length;
  const drySuffix = shift.dryRun ? ' (dry run: nothing was pushed, scanned or merged)' : '';
  crew.log(
    'reporter',
    `morning report written: ${merged} merged, ${refused} refused, findings ${shift.backlogStart} -> ${shift.backlogNow}${drySuffix}`
  );
  await options.save('morning report');
  return text;
}

export async function nightShift(crew: Crew, options: NightOptions): Promise<Shift> {
  const stateDir = crew.settings.stateDir;
  const shift = await beginShift(crew, options);

  if (shift.finishedAt !== '') {
    crew.log('foreman', 'this shift is already finished');
    return shift;
  }

  const deadline = workDeadline(shift, options.reserveMinutes);

  while (crew.now() < deadline && !stopRequested(stateDir)) {
    const state = shift.current !== '' ? 'worked' : await takeNext(crew, shift, options);
    if (state === 'worked') {
      await workCurrent(crew, shift, options);
      await patrol(crew, shift, slotEnd(shift, options.slotMinutes, options.reserveMinutes), options);
    } else if (state === 'idle') {
      await patrol(crew, shift, deadline, options);
    } else {
      const retryUntil = new Date(
        Math.min(deadline.getTime(), crew.now().getTime() + options.heartbeatMinutes * 60000)
      );
      await patrol(crew, shift, retryUntil, options);
    }
  }

  if (stopRequested(stateDir)) {
    crew.log('foreman', 'STOP file found: no new work; writing the report');
  }

  await finishShift(crew, shift, options);
  return shift;
}
