import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Crew } from './context.js';
import type { Finding } from './sonar.js';
import type { Candidate, IssueFinding } from './issue.js';
import { openFindings } from './sonar.js';
import { functionSpanAt, spanContains } from './target.js';
import { prepareCheckout, headSha } from './checkout.js';
import { scanAndGate } from './gate.js';

export const TOOL_PACKAGES: readonly string[] = [
  '@vitest/coverage-v8@5.1.1',
  '@stryker-mutator/core@10.1.1',
  '@stryker-mutator/vitest-runner@10.1.1',
];

export const SCAN_EXTRA_ARGS: readonly string[] = [
  '-Dsonar.tests=src',
  '-Dsonar.test.inclusions=src/**/*.test.ts',
  '-Dsonar.exclusions=src/**/*.test.ts',
];

export const COVERAGE_ARGS: readonly string[] = [
  'vitest',
  'run',
  'src',
  '--coverage',
  '--coverage.provider=v8',
  '--coverage.reporter=lcov',
];

export const LCOV_PATH = 'coverage/lcov.info';

export interface Queue {
  candidates: Candidate[];
  skipped: string[];
}

export interface ScoutResult extends Queue {
  baseSha: string;
  backlog: number;
  error: string;
}

export function candidateId(file: string, functionName: string): string {
  const baseName = path.basename(file, path.extname(file));
  const raw = `${baseName}-${functionName}`;
  return raw.replace(/[^A-Za-z0-9_-]/g, '-');
}

export function readFindingsFile(file: string): Finding[] {
  try {
    if (!fs.existsSync(file)) {
      return [];
    }
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const findings: Finding[] = [];
    for (const item of parsed) {
      if (typeof item !== 'object' || item === null) {
        continue;
      }
      const record = item as Record<string, unknown>;
      const key = record['key'];
      const rule = record['rule'];
      const fileVal = record['file'];
      const line = record['line'];
      const message = record['message'];

      if (
        typeof key === 'string' &&
        typeof rule === 'string' &&
        typeof fileVal === 'string' &&
        typeof line === 'number' &&
        typeof message === 'string'
      ) {
        findings.push({ key, rule, file: fileVal, line, message });
      }
    }
    return findings;
  } catch {
    return [];
  }
}

function getOrAddCandidate(
  candidatesMap: Map<string, Candidate>,
  id: string,
  f: Finding,
  span: { name: string; startLine: number; endLine: number; declaration: string }
): void {
  if (candidatesMap.has(id)) {
    const existing = candidatesMap.get(id);
    if (existing !== undefined) {
      if (!existing.findings.some((x) => x.rule === f.rule && x.line === f.line)) {
        existing.findings.push({ rule: f.rule, line: f.line, message: f.message });
      }
    }
  } else {
    candidatesMap.set(id, {
      id,
      file: f.file,
      functionName: span.name,
      declaration: span.declaration,
      startLine: span.startLine,
      endLine: span.endLine,
      findings: [{ rule: f.rule, line: f.line, message: f.message }],
    });
  }
}

function processCognitiveFindings(
  findings: readonly Finding[],
  readSource: (file: string) => string | undefined,
  candidatesMap: Map<string, Candidate>,
  skipped: string[],
  idCounts: Map<string, number>
): void {
  for (const f of findings) {
    if (!f.rule.endsWith('S3776')) {
      continue;
    }
    const source = readSource(f.file);
    if (source === undefined) {
      skipped.push(`${f.file}:${f.line} ${f.rule}: no function body found at that line`);
      continue;
    }
    const span = functionSpanAt(source, f.line);
    if (span === undefined) {
      skipped.push(`${f.file}:${f.line} ${f.rule}: no function body found at that line`);
      continue;
    }
    let id = candidateId(f.file, span.name);
    const count = idCounts.get(id) ?? 0;
    if (count > 0) {
      id = `${id}-L${span.startLine}`;
    }
    idCounts.set(id, (idCounts.get(id) ?? 0) + 1);

    getOrAddCandidate(candidatesMap, id, f, span);
  }
}

function findBestCandidate(
  fileCandidates: Candidate[],
  f: Finding
): void {
  let best: Candidate | undefined = fileCandidates.at(0);
  if (best !== undefined) {
    let bestLines = best.endLine - best.startLine;
    for (const c of fileCandidates) {
      const lines = c.endLine - c.startLine;
      if (lines < bestLines) {
        best = c;
        bestLines = lines;
      }
    }

    if (!best.findings.some((x) => x.rule === f.rule && x.line === f.line)) {
      best.findings.push({ rule: f.rule, line: f.line, message: f.message });
    }
  }
}

function processOtherFindings(
  findings: readonly Finding[],
  candidatesMap: Map<string, Candidate>,
  skipped: string[]
): void {
  for (const f of findings) {
    if (f.rule.endsWith('S3776')) {
      continue;
    }
    const fileCandidates: Candidate[] = [];
    for (const c of candidatesMap.values()) {
      if (c.file === f.file && spanContains({ name: c.functionName, startLine: c.startLine, endLine: c.endLine, declaration: c.declaration }, f.line)) {
        fileCandidates.push(c);
      }
    }

    if (fileCandidates.length === 0) {
      skipped.push(`${f.file}:${f.line} ${f.rule}: not inside a function in the queue; left for a person`);
      continue;
    }

    findBestCandidate(fileCandidates, f);
  }
}

export function buildQueue(
  findings: readonly Finding[],
  readSource: (file: string) => string | undefined
): Queue {
  const candidatesMap = new Map<string, Candidate>();
  const skipped: string[] = [];
  const idCounts = new Map<string, number>();

  processCognitiveFindings(findings, readSource, candidatesMap, skipped, idCounts);
  processOtherFindings(findings, candidatesMap, skipped);

  const candidates = Array.from(candidatesMap.values());
  candidates.sort((a, b) => {
    const diff = (a.endLine - a.startLine) - (b.endLine - b.startLine);
    if (diff !== 0) {
      return diff;
    }
    return a.id.localeCompare(b.id);
  });

  return { candidates, skipped };
}

export async function scout(crew: Crew): Promise<ScoutResult> {
  const s = crew.settings;
  const dir = path.join(s.workDir, 'scout');

  const checkoutRes = await prepareCheckout(crew.run, {
    repo: s.targetRepo,
    sha: s.targetBranch,
    dir,
    extraPackages: TOOL_PACKAGES,
  });

  if (!checkoutRes.ok) {
    return {
      candidates: [],
      skipped: [],
      baseSha: '',
      backlog: 0,
      error: checkoutRes.error,
    };
  }

  const baseSha = await headSha(crew.run, dir);

  if (!s.dryRun) {
    await crew.run('npx', COVERAGE_ARGS, { cwd: dir, timeoutMs: 600000 });
    const outcome = await scanAndGate(crew.run, crew.fetchFn, crew.sleep, {
      dir,
      sonar: s.sonar,
      sources: 'src',
      lcov: LCOV_PATH,
      extraArgs: SCAN_EXTRA_ARGS,
    });
    if (outcome.error !== '') {
      return {
        candidates: [],
        skipped: [],
        baseSha,
        backlog: 0,
        error: `scan of ${s.targetBranch} failed: ${outcome.error}`,
      };
    }
    crew.log('scout', `main branch gate status: ${outcome.status}`);
  }

  let findings: Finding[] = [];
  const findingsFileEnv = process.env['GBM_FINDINGS_FILE'];

  if (s.dryRun && findingsFileEnv !== undefined && findingsFileEnv.trim() !== '' && fs.existsSync(findingsFileEnv)) {
    findings = readFindingsFile(findingsFileEnv);
  } else {
    try {
      findings = await openFindings(crew.fetchFn, s.sonar, s.rules, {});
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        candidates: [],
        skipped: [],
        baseSha,
        backlog: 0,
        error: message,
      };
    }
  }

  const queue = buildQueue(findings, (file) => {
    const fullPath = path.join(dir, file);
    if (!fs.existsSync(fullPath)) {
      return undefined;
    }
    try {
      return fs.readFileSync(fullPath, 'utf8');
    } catch {
      return undefined;
    }
  });

  return {
    ...queue,
    baseSha,
    backlog: findings.length,
    error: '',
  };
}
