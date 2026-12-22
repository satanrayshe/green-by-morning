import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeCrew, settingsFromEnv, type Crew } from '../src/context.js';
import { newRecord, saveRecord, loadRecord, type AttemptRecord, type IssueRecord } from '../src/issue.js';
import {
  NEEDS_HUMAN_LABEL,
  failedChecks,
  evidenceComment,
  refusalComment,
  decideStep,
} from '../src/decideStep.js';
import * as github from '../src/github.js';

vi.mock('../src/github.js', async () => ({
  ...(await vi.importActual<typeof import('../src/github.js')>('../src/github.js')),
  commentPullRequest: vi.fn(),
  labelPullRequest: vi.fn(),
  mergePullRequest: vi.fn(),
}));

function makeTestRecord(id = 'issue-1'): IssueRecord {
  const record = newRecord(
    {
      id,
      file: 'src/parse.ts',
      functionName: 'parseValue',
      declaration: 'function parseValue()',
      startLine: 10,
      endLine: 45,
      findings: [{ rule: 'typescript:S3776', line: 10, message: 'Too complex' }],
    },
    'base-sha-1'
  );
  record.pinCases = 12;
  return record;
}

function makeAttempt(overrides: Partial<AttemptRecord> = {}): AttemptRecord {
  return {
    n: 1,
    requests: 3,
    tests: 'pass',
    pins: 'pass',
    gate: 'OK',
    failures: [],
    ...overrides,
  };
}

describe('decideStep', () => {
  let tmpDir: string;
  let stateDir: string;
  let workDir: string;
  let logs: string[];

  function createCrew(extraEnv: Record<string, string> = {}): Crew {
    const settings = settingsFromEnv({
      GBM_STATE_DIR: stateDir,
      GBM_WORK_DIR: workDir,
      NIGHT_TOKEN: 't',
      SONAR_TOKEN: 's',
      ...extraEnv,
    });
    return makeCrew(settings, {
      log: (actor, message) => {
        logs.push(`${actor}: ${message}`);
      },
      note: () => {},
    });
  }

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gbm-'));
    stateDir = path.join(tmpDir, 'state');
    workDir = path.join(tmpDir, 'work');
    fs.mkdirSync(stateDir, { recursive: true });
    fs.mkdirSync(workDir, { recursive: true });
    logs = [];

    vi.resetAllMocks();
    vi.mocked(github.commentPullRequest).mockResolvedValue(true);
    vi.mocked(github.labelPullRequest).mockResolvedValue(true);
    vi.mocked(github.mergePullRequest).mockResolvedValue(true);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('failedChecks lists appropriate error texts', () => {
    expect(failedChecks(makeAttempt())).toEqual([]);
    expect(failedChecks(makeAttempt({ tests: 'fail', gate: 'NOT RUN', pins: 'not run' }))).toEqual([
      "the project's tests fail",
      'the SonarQube quality gate was not run',
      'the pins were not run',
    ]);
    expect(failedChecks(makeAttempt({ tests: 'not run' }))).toEqual(["the project's tests were not run"]);
  });

  it('evidenceComment includes function name, pin count, bite info and disclaimer', () => {
    const record = makeTestRecord();
    record.bite = { total: 10, killed: 7, survived: 2, timedOut: 1, noCoverage: 0, score: 80 };
    record.attempts.push(makeAttempt());

    const body = evidenceComment(record);
    expect(body).toContain('parseValue');
    expect(body).toContain('12 pins');
    expect(body).toContain('8 of 10 deliberate changes');
    expect(body).toContain('It is not a proof.');

    record.bite = undefined;
    expect(evidenceComment(record)).toContain('- Bite: not run');
  });

  it('refusalComment includes reason and flattens failure lines', () => {
    const record = makeTestRecord();
    record.reason = 'attempt 1 of 2: the project\'s tests fail';
    record.attempts.push(
      makeAttempt({
        tests: 'fail',
        failures: ['first line\nsecond line'],
      })
    );

    const body = refusalComment(record);
    expect(body).toContain(`Reason: ${record.reason}`);
    expect(body).toContain('- first line second line');
  });

  it('decideStep throws without a record', async () => {
    const crew = createCrew();
    await expect(decideStep(crew, 'missing')).rejects.toThrow('no record for missing');
  });

  it('decideStep skips a closed record', async () => {
    const crew = createCrew();
    const record = makeTestRecord('closed-1');
    record.closed = true;
    saveRecord(stateDir, record);

    const result = await decideStep(crew, 'closed-1');
    expect(result).toBe('skipped: already closed');
    expect(github.mergePullRequest).not.toHaveBeenCalled();
  });

  it('closes an already refused record with no GitHub call', async () => {
    const crew = createCrew();
    const record = makeTestRecord('refused-1');
    record.verdict = 'refused';
    record.reason = 'bite too low';
    saveRecord(stateDir, record);

    const result = await decideStep(crew, 'refused-1');
    expect(result).toBe('refused: bite too low');
    expect(loadRecord(stateDir, 'refused-1')?.closed).toBe(true);
    expect(github.commentPullRequest).not.toHaveBeenCalled();
    expect(github.labelPullRequest).not.toHaveBeenCalled();
    expect(github.mergePullRequest).not.toHaveBeenCalled();
  });

  it('comments, merges, closes and logs MERGED on a passing attempt with a PR', async () => {
    const crew = createCrew();
    const record = makeTestRecord('merge-1');
    record.pullRequest = { number: 42, url: 'https://github.com/o/r/pull/42' };
    record.attempts.push(makeAttempt());
    saveRecord(stateDir, record);

    const result = await decideStep(crew, 'merge-1');
    expect(result).toContain('merged:');
    const saved = loadRecord(stateDir, 'merge-1');
    expect(saved?.verdict).toBe('merged');
    expect(saved?.closed).toBe(true);
    expect(github.commentPullRequest).toHaveBeenCalledWith(
      crew.run,
      { repo: crew.settings.targetRepo, token: 't' },
      42,
      expect.stringContaining('**Night crew: merging.**')
    );
    expect(github.mergePullRequest).toHaveBeenCalledWith(
      crew.run,
      { repo: crew.settings.targetRepo, token: 't' },
      42
    );
    expect(logs.some((line) => line.includes('MERGED'))).toBe(true);
  });

  it('refuses a failing attempt with custom reason when tests not run', async () => {
    const crew = createCrew();
    const record = makeTestRecord('fail-1');
    record.pullRequest = { number: 7, url: 'https://github.com/o/r/pull/7' };
    record.attempts.push(
      makeAttempt({
        tests: 'not run',
        failures: ['compilation error'],
      })
    );
    saveRecord(stateDir, record);

    const result = await decideStep(crew, 'fail-1');
    expect(result).toBe('refused: attempt 1 of 2: compilation error');
  });

  it('refuses when mergePullRequest resolves false', async () => {
    vi.mocked(github.mergePullRequest).mockResolvedValue(false);
    const crew = createCrew();
    const record = makeTestRecord('reject-1');
    record.pullRequest = { number: 9, url: 'https://github.com/o/r/pull/9' };
    record.attempts.push(makeAttempt());
    saveRecord(stateDir, record);

    const result = await decideStep(crew, 'reject-1');
    expect(result).toBe('refused: all checks passed but the merge was rejected by GitHub');
    expect(github.labelPullRequest).toHaveBeenCalledWith(
      crew.run,
      { repo: crew.settings.targetRepo, token: 't' },
      9,
      NEEDS_HUMAN_LABEL
    );
  });
});
