import { describe, it, expect } from 'vitest';
import {
  apiUrl,
  getJson,
  openFindings,
  gateStatus,
  readTaskId,
  waitForTask,
  scannerArgs,
  SonarConfig,
  FetchLike,
  FetchResponse,
} from '../src/sonar.js';

interface CallRecord {
  url: string;
  headers: Record<string, string>;
}

function fakeFetch(answers: Array<{ ok: boolean; status: number; jsonBody: unknown }>): {
  fetchFn: FetchLike;
  calls: CallRecord[];
} {
  const calls: CallRecord[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, headers: init.headers });
    const next = answers.shift();
    if (!next) {
      throw new Error('Unexpected fetch call');
    }
    const response: FetchResponse = {
      ok: next.ok,
      status: next.status,
      json: async () => next.jsonBody,
    };
    return response;
  };
  return { fetchFn, calls };
}

const config: SonarConfig = {
  host: 'https://sonarcloud.io/',
  token: 'secret-token',
  organization: 'my-org',
  projectKey: 'my-project',
};

describe('sonar module', () => {
  it('apiUrl drops undefined params, encodes values and strips trailing slash', () => {
    const url = apiUrl(config, '/api/test', {
      a: 'hello world',
      b: undefined,
      c: 'foo/bar',
    });
    expect(url).toBe('https://sonarcloud.io/api/test?a=hello+world&c=foo%2Fbar');
  });

  it('getJson sends the Bearer header', async () => {
    const { fetchFn, calls } = fakeFetch([
      { ok: true, status: 200, jsonBody: { success: true } },
    ]);
    const res = await getJson(fetchFn, config, '/api/test', { foo: 'bar' });
    expect(res).toEqual({ success: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.headers['Authorization']).toBe('Bearer secret-token');
    expect(calls[0]?.url).toBe('https://sonarcloud.io/api/test?foo=bar');
  });

  it('getJson throws with the status on a 401', async () => {
    const { fetchFn } = fakeFetch([
      { ok: false, status: 401, jsonBody: {} },
    ]);
    await expect(
      getJson(fetchFn, config, '/api/test', {})
    ).rejects.toThrow('SonarQube API /api/test answered 401');
  });

  it('openFindings builds expected url for branch scope and omits rules when empty', async () => {
    const { fetchFn, calls } = fakeFetch([
      {
        ok: true,
        status: 200,
        jsonBody: {
          issues: [
            {
              key: 'AZ1',
              rule: 'ts:S1',
              component: 'proj:src/foo.ts',
              line: 10,
              message: 'msg',
            },
          ],
        },
      },
    ]);
    const findings = await openFindings(fetchFn, config, [], { branch: 'main' });
    expect(findings).toEqual([
      { key: 'AZ1', rule: 'ts:S1', file: 'src/foo.ts', line: 10, message: 'msg' },
    ]);
    expect(calls[0]?.url).not.toContain('rules=');
    expect(calls[0]?.url).toContain('branch=main');
  });

  it('openFindings builds expected url for pullRequest scope and includes rules when provided', async () => {
    const { fetchFn, calls } = fakeFetch([
      {
        ok: true,
        status: 200,
        jsonBody: { issues: [] },
      },
    ]);
    await openFindings(fetchFn, config, ['ts:S1', 'ts:S2'], {
      pullRequest: '123',
    });
    expect(calls[0]?.url).toContain('rules=ts%3AS1%2Cts%3AS2');
    expect(calls[0]?.url).toContain('pullRequest=123');
  });

  it('openFindings maps component to file and missing line to 0, skips malformed entries', async () => {
    const { fetchFn } = fakeFetch([
      {
        ok: true,
        status: 200,
        jsonBody: {
          issues: [
            null,
            123,
            { key: 'missing-rule' },
            {
              key: 'AZ2',
              rule: 'ts:S2',
              component: 'no-colon-component',
              message: 'msg2',
            }, // missing line should default to 0
          ],
        },
      },
    ]);
    const findings = await openFindings(fetchFn, config, ['ts:S2'], {});
    expect(findings).toEqual([
      {
        key: 'AZ2',
        rule: 'ts:S2',
        file: 'no-colon-component',
        line: 0,
        message: 'msg2',
      },
    ]);
  });

  it('openFindings returns [] for non-object or missing issues', async () => {
    const { fetchFn } = fakeFetch([
      { ok: true, status: 200, jsonBody: 'not-an-object' },
      { ok: true, status: 200, jsonBody: { issues: 'not-an-array' } },
    ]);
    expect(await openFindings(fetchFn, config, [], {})).toEqual([]);
    expect(await openFindings(fetchFn, config, [], {})).toEqual([]);
  });

  it('gateStatus returns OK with no failed', async () => {
    const { fetchFn } = fakeFetch([
      {
        ok: true,
        status: 200,
        jsonBody: {
          projectStatus: {
            status: 'OK',
            conditions: [
              { status: 'OK', metricKey: 'bugs', actualValue: '0', errorThreshold: '1' },
            ],
          },
        },
      },
    ]);
    const res = await gateStatus(fetchFn, config, {});
    expect(res).toEqual({ status: 'OK', failed: [] });
  });

  it('gateStatus lists only ERROR conditions with exact format, including ? for missing values', async () => {
    const { fetchFn } = fakeFetch([
      {
        ok: true,
        status: 200,
        jsonBody: {
          projectStatus: {
            status: 'ERROR',
            conditions: [
              {
                status: 'ERROR',
                metricKey: 'new_coverage',
                actualValue: '61.2',
                errorThreshold: '80',
              },
              {
                status: 'ERROR',
                metricKey: 'new_bugs',
                actualValue: undefined,
                errorThreshold: null,
              },
              {
                status: 'OK',
                metricKey: 'security',
                actualValue: '0',
                errorThreshold: '0',
              },
            ],
          },
        },
      },
    ]);
    const res = await gateStatus(fetchFn, config, {});
    expect(res).toEqual({
      status: 'ERROR',
      failed: [
        'new_coverage 61.2 (threshold 80)',
        'new_bugs ? (threshold ?)',
      ],
    });
  });

  it('gateStatus gives NONE for missing or non-object json', async () => {
    const { fetchFn } = fakeFetch([
      { ok: true, status: 200, jsonBody: {} },
      { ok: true, status: 200, jsonBody: { projectStatus: 'not-obj' } },
      { ok: true, status: 200, jsonBody: { projectStatus: { status: 'OK', conditions: 'not-array' } } },
      { ok: true, status: 200, jsonBody: { projectStatus: { status: 'OK', conditions: [null] } } },
    ]);
    expect(await gateStatus(fetchFn, config, {})).toEqual({
      status: 'NONE',
      failed: [],
    });
    expect(await gateStatus(fetchFn, config, {})).toEqual({
      status: 'NONE',
      failed: [],
    });
    expect(await gateStatus(fetchFn, config, {})).toEqual({
      status: 'OK',
      failed: [],
    });
    expect(await gateStatus(fetchFn, config, {})).toEqual({
      status: 'OK',
      failed: [],
    });
  });

  it('readTaskId finds id among other lines with \r\n and returns undefined when absent', () => {
    const content = 'foo=bar\r\nceTaskId=AX_123\r\nother=val';
    expect(readTaskId(content)).toBe('AX_123');
    expect(readTaskId('no-task-id')).toBeUndefined();
  });

  it('waitForTask returns SUCCESS after PENDING, IN_PROGRESS, SUCCESS and slept twice', async () => {
    const { fetchFn } = fakeFetch([
      { ok: true, status: 200, jsonBody: { task: { status: 'PENDING' } } },
      { ok: true, status: 200, jsonBody: { task: { status: 'IN_PROGRESS' } } },
      { ok: true, status: 200, jsonBody: { task: { status: 'SUCCESS' } } },
    ]);
    const sleeps: number[] = [];
    const fakeSleep = async (ms: number) => {
      sleeps.push(ms);
    };
    const result = await waitForTask(fetchFn, config, 'task-1', 5, fakeSleep);
    expect(result).toBe('SUCCESS');
    expect(sleeps).toEqual([5000, 5000]);
  });

  it('waitForTask returns FAILED at once', async () => {
    const { fetchFn } = fakeFetch([
      { ok: true, status: 200, jsonBody: { task: { status: 'FAILED' } } },
    ]);
    const fakeSleep = async () => {};
    const result = await waitForTask(fetchFn, config, 'task-1', 5, fakeSleep);
    expect(result).toBe('FAILED');
  });

  it('waitForTask returns TIMEOUT after attempts PENDING answers', async () => {
    const { fetchFn } = fakeFetch([
      { ok: true, status: 200, jsonBody: { task: { status: 'PENDING' } } },
      { ok: true, status: 200, jsonBody: { task: { status: 'PENDING' } } },
      { ok: true, status: 200, jsonBody: 'not-object' },
      { ok: true, status: 200, jsonBody: { task: 'not-object' } },
    ]);
    const fakeSleep = async () => {};
    const result1 = await waitForTask(fetchFn, config, 'task-1', 2, fakeSleep);
    expect(result1).toBe('TIMEOUT');
    const result2 = await waitForTask(fetchFn, config, 'task-1', 2, fakeSleep);
    expect(result2).toBe('TIMEOUT');
  });

  it('scannerArgs without and with lcov, exclusions and pullRequest gives expected arrays without token', async () => {
    const baseArgs = scannerArgs(config, { sources: 'src' });
    expect(baseArgs).toEqual([
      '-Dsonar.host.url=https://sonarcloud.io/',
      '-Dsonar.organization=my-org',
      '-Dsonar.projectKey=my-project',
      '-Dsonar.sources=src',
      '-Dsonar.sourceEncoding=UTF-8',
      '-Dsonar.scm.provider=git',
    ]);
    for (const arg of baseArgs) {
      expect(arg).not.toContain('secret-token');
    }

    const fullArgs = scannerArgs(config, {
      sources: 'src',
      lcov: 'coverage/lcov.info',
      exclusions: 'node_modules/**',
      pullRequest: {
        key: '42',
        branch: 'feat',
        base: 'main',
        repository: 'owner/repo',
      },
    });
    expect(fullArgs).toContain('-Dsonar.javascript.lcov.reportPaths=coverage/lcov.info');
    expect(fullArgs).toContain('-Dsonar.exclusions=node_modules/**');
    expect(fullArgs).toContain('-Dsonar.pullrequest.key=42');
    expect(fullArgs).toContain('-Dsonar.pullrequest.branch=feat');
    expect(fullArgs).toContain('-Dsonar.pullrequest.base=main');
    expect(fullArgs).toContain('-Dsonar.pullrequest.provider=github');
    expect(fullArgs).toContain('-Dsonar.pullrequest.github.repository=owner/repo');
    for (const arg of fullArgs) {
      expect(arg).not.toContain('secret-token');
    }
  });
});
