import { type IssueRecord } from './issue.js';
import { istParts } from './runLog.js';

export interface ShiftSummary {
  startedAt: string;
  endsAt: string;
  finishedAt: string;
  runUrl: string;
  targetRepo: string;
  backlogStart: number;
  backlogEnd: number;
  skipped: string[];
  handOvers: number;
  dryRun: boolean;
}

export interface ShadowRow {
  id: string;
  attempt: number;
  tests: string;
  gate: string;
  pins: string;
  testsAndGateOnly: boolean;
  withPins: boolean;
}

export interface ShadowTotals {
  attempts: number;
  testsAndGateOnly: number;
  withPins: number;
  caught: number;
}

export function shadowRows(records: readonly IssueRecord[]): ShadowRow[] {
  const rows: ShadowRow[] = [];
  for (const record of records) {
    for (const attempt of record.attempts) {
      const v = {
        testsAndGateOnly: attempt.tests === 'pass' && attempt.gate === 'OK',
        withPins: attempt.tests === 'pass' && attempt.gate === 'OK' && attempt.pins === 'pass',
      };
      rows.push({
        id: record.id,
        attempt: attempt.n,
        tests: attempt.tests,
        gate: attempt.gate,
        pins: attempt.pins,
        testsAndGateOnly: v.testsAndGateOnly,
        withPins: v.withPins,
      });
    }
  }
  return rows;
}

export function shadowTotals(rows: readonly ShadowRow[]): ShadowTotals {
  let attempts = rows.length;
  let testsAndGateOnly = 0;
  let withPins = 0;
  for (const row of rows) {
    if (row.testsAndGateOnly) {
      testsAndGateOnly++;
    }
    if (row.withPins) {
      withPins++;
    }
  }
  const caught = Math.max(0, testsAndGateOnly - withPins);
  return { attempts, testsAndGateOnly, withPins, caught };
}

export function istStamp(iso: string): string {
  const d = new Date(iso);
  const { date, time } = istParts(d);
  return `${date} ${time} IST`;
}

function renderHeader(summary: ShiftSummary): string {
  const parts = [
    `Target: ${summary.targetRepo}. Shift ${istStamp(summary.startedAt)} to ${istStamp(summary.finishedAt)} (planned end ${istStamp(summary.endsAt)}).`,
  ];
  if (summary.runUrl !== '') {
    parts.push(`Run: ${summary.runUrl}`);
  }
  parts.push(`The work moved to a fresh machine ${summary.handOvers} time(s) and carried on from its saved checkpoint.`);
  return parts.join('\n');
}

function renderInOneMinute(summary: ShiftSummary, records: readonly IssueRecord[]): string {
  let handled = records.length;
  let merged = 0;
  let refused = 0;
  let open = 0;
  let totalReqs = 0;

  for (const rec of records) {
    if (rec.verdict === 'merged') {
      merged++;
    } else if (rec.verdict === 'refused') {
      refused++;
    } else if (rec.verdict === '') {
      open++;
    }
    const attemptSum = rec.attempts.reduce((sum, a) => sum + a.requests, 0);
    totalReqs += rec.pinRequests + attemptSum;
  }

  const lines = [
    '## In one minute',
    `- Functions handled: ${handled}`,
    `- Merged: ${merged}`,
    `- Refused and waiting for a person: ${refused}`,
    `- Still open: ${open}`,
    `- SonarQube findings in scope: ${summary.backlogStart} at the start, ${summary.backlogEnd} at the end`,
    `- Total model requests: ${totalReqs}`,
  ];
  return lines.join('\n');
}

function flattenFailure(msg: string): string {
  return msg.replace(/[\r\n]+/g, ' ');
}

function renderNeedsYou(records: readonly IssueRecord[]): string {
  const refusedRecs = records.filter((r) => r.verdict === 'refused');
  if (refusedRecs.length === 0) {
    return '## Needs you\nNothing was refused.';
  }

  const lines = ['## Needs you'];
  for (const rec of refusedRecs) {
    lines.push(`### ${rec.functionName} (${rec.file})`);
    lines.push(`Refused: ${rec.reason}`);
    if (rec.pullRequest !== undefined) {
      lines.push(rec.pullRequest.url);
    }
    if (rec.attempts.length > 0) {
      lines.push('What differed:');
      const lastAttempt = rec.attempts.at(-1);
      if (lastAttempt !== undefined) {
        for (const failure of lastAttempt.failures) {
          lines.push(`- ${flattenFailure(failure)}`);
        }
      }
    }
  }
  return lines.join('\n');
}

function renderMerged(records: readonly IssueRecord[]): string {
  const mergedRecs = records.filter((r) => r.verdict === 'merged');
  const lines = ['## Merged'];
  if (mergedRecs.length === 0) {
    lines.push('Nothing was merged.');
    return lines.join('\n');
  }

  lines.push('| Function | File | Findings | Pins | Bite score | Attempts | Pull request |');
  lines.push('|---|---|---|---|---|---|---|');
  for (const rec of mergedRecs) {
    const fn = rec.functionName;
    const file = rec.file;
    const findings = rec.findings.map((f) => f.rule).join(', ');
    const pins = String(rec.pinCases);
    const biteScore = rec.bite !== undefined ? `${rec.bite.score}%` : 'n/a';
    const attempts = String(rec.attempts.length);
    const pr = rec.pullRequest !== undefined ? rec.pullRequest.url : '';
    lines.push(`| ${fn} | ${file} | ${findings} | ${pins} | ${biteScore} | ${attempts} | ${pr} |`);
  }
  return lines.join('\n');
}

function renderShadowTable(rows: readonly ShadowRow[], totals: ShadowTotals): string {
  const lines = [
    '## Shadow table',
    "Every attempt was judged twice: as a crew that trusts the project's tests and the SonarQube quality gate would judge it, and as this crew judges it, with the recorded behaviour (pins) on top.",
    '| Function | Attempt | Tests | Quality gate | Pins | Tests + gate only would merge | With pins merges |',
    '|---|---|---|---|---|---|---|',
  ];
  for (const row of rows) {
    lines.push(
      `| ${row.id} | ${row.attempt} | ${row.tests} | ${row.gate} | ${row.pins} | ${row.testsAndGateOnly ? 'yes' : 'no'} | ${row.withPins ? 'yes' : 'no'} |`
    );
  }
  lines.push(
    `Of ${totals.attempts} attempt(s), tests and the quality gate alone would have merged ${totals.testsAndGateOnly}; the pins stopped ${totals.caught} of those.`
  );
  if (totals.caught === 0) {
    lines.push('The pins caught nothing this night. That is the measured result.');
  }
  return lines.join('\n');
}

function renderWhatWentWrong(summary: ShiftSummary, records: readonly IssueRecord[]): string {
  const flaggedLines: string[] = [];
  for (const rec of records) {
    if (rec.reason.startsWith('crew error')) {
      flaggedLines.push(`- ${rec.reason}`);
    }
    const hasBadAttempt = rec.attempts.some((a) =>
      a.failures.some(
        (f) =>
          f.startsWith('the session changed nothing') ||
          f.startsWith('the branch could not be pushed') ||
          f.startsWith('the pull request could not be opened') ||
          f.startsWith('behaviour check could not run')
      )
    );
    if (hasBadAttempt) {
      for (const a of rec.attempts) {
        for (const f of a.failures) {
          if (
            f.startsWith('the session changed nothing') ||
            f.startsWith('the branch could not be pushed') ||
            f.startsWith('the pull request could not be opened') ||
            f.startsWith('behaviour check could not run')
          ) {
            flaggedLines.push(`- ${f}`);
          }
        }
      }
    }
  }

  for (const skippedItem of summary.skipped) {
    flaggedLines.push(`- Skipped: ${skippedItem}`);
  }

  const lines = ['## What went wrong'];
  if (flaggedLines.length === 0) {
    lines.push('Nothing to report.');
  } else {
    lines.push(...flaggedLines);
  }
  return lines.join('\n');
}

function renderLimits(): string {
  return [
    '## Limits',
    '- One night, one target repository, one model family. Treat the numbers as one sample.',
    '- Passing pins are evidence that behaviour held on the recorded cases, not a proof.',
    '- Only two rules are in scope: cognitive complexity (S3776) and nested ternaries (S3358).',
  ].join('\n');
}

export function morningReport(summary: ShiftSummary, records: readonly IssueRecord[]): string {
  const rows = shadowRows(records);
  const totals = shadowTotals(rows);

  const sections = [
    '# Morning report',
    renderHeader(summary),
    ...(summary.dryRun
      ? [
          '**DRY RUN.** Nothing was pushed, nothing was scanned by SonarQube and nothing was merged. Where this report says "merged", read "passed the project\'s tests and the pins, and would have gone on to the quality gate".',
        ]
      : []),
    renderInOneMinute(summary, records),
    renderNeedsYou(records),
    renderMerged(records),
    renderShadowTable(rows, totals),
    renderWhatWentWrong(summary, records),
    renderLimits(),
  ];

  return sections.join('\n\n') + '\n';
}
