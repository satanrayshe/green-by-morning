import { describe, it, expect, vi, afterEach } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import {
  settingsFromEnv,
  logFile,
  ledgerFile,
  makeLog,
  makeCrew,
} from '../src/context.js';
import { run } from '../src/exec.js';

describe('context', () => {
  const tmpDirs: string[] = [];

  afterEach(() => {
    vi.restoreAllMocks();
    for (const d of tmpDirs) {
      try {
        fs.rmSync(d, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
    tmpDirs.length = 0;
  });

  function createTempDir(): string {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gbm-test-'));
    tmpDirs.push(d);
    return d;
  }

  it('settingsFromEnv({}) gives every default', () => {
    const settings = settingsFromEnv({});
    expect(settings).toEqual({
      targetRepo: 'satanrayshe/lossless-json',
      targetBranch: 'main',
      stateDir: '.shift',
      workDir: path.join(os.tmpdir(), 'gbm-work'),
      model: 'gemini-3.5-flash-lite',
      apiKey: '',
      githubToken: '',
      sonar: {
        host: 'https://sonarcloud.io',
        token: '',
        organization: 'satanrayshe',
        projectKey: 'satanrayshe_lossless-json',
      },
      dryRun: false,
      rules: ['typescript:S3776', 'typescript:S3358'],
      minBiteScore: 60,
      maxAttempts: 2,
      pinRequestCap: 30,
      fixRequestCap: 25,
      sessionTimeoutSec: 600,
    });
  });

  it('every variable is honoured when set', () => {
    const env: NodeJS.ProcessEnv = {
      GBM_TARGET_REPO: 'foo/bar',
      GBM_TARGET_BRANCH: 'dev',
      GBM_STATE_DIR: 'custom-state',
      GBM_WORK_DIR: 'custom-work',
      GBM_MODEL: 'custom-model',
      GEMINI_API_KEY: 'key-123',
      NIGHT_TOKEN: 'token-456',
      GBM_DRY_RUN: 'true',
      SONAR_HOST_URL: 'https://sonar.example.com',
      SONAR_TOKEN: 'sonar-tok',
      SONAR_ORGANIZATION: 'my-org',
      SONAR_PROJECT_KEY: 'my-proj',
      GBM_MIN_BITE_SCORE: '70',
      GBM_MAX_ATTEMPTS: '3',
      GBM_PIN_REQUEST_CAP: '10',
      GBM_FIX_REQUEST_CAP: '15',
      GBM_SESSION_TIMEOUT_SEC: '120',
    };
    const settings = settingsFromEnv(env);
    expect(settings.targetRepo).toBe('foo/bar');
    expect(settings.targetBranch).toBe('dev');
    expect(settings.stateDir).toBe('custom-state');
    expect(settings.workDir).toBe('custom-work');
    expect(settings.model).toBe('custom-model');
    expect(settings.apiKey).toBe('key-123');
    expect(settings.githubToken).toBe('token-456');
    expect(settings.dryRun).toBe(true);
    expect(settings.sonar.host).toBe('https://sonar.example.com');
    expect(settings.sonar.token).toBe('sonar-tok');
    expect(settings.sonar.organization).toBe('my-org');
    expect(settings.sonar.projectKey).toBe('my-proj');
    expect(settings.minBiteScore).toBe(70);
    expect(settings.maxAttempts).toBe(3);
    expect(settings.pinRequestCap).toBe(10);
    expect(settings.fixRequestCap).toBe(15);
    expect(settings.sessionTimeoutSec).toBe(120);
  });

  it('an empty string falls back to the default', () => {
    const settings = settingsFromEnv({
      GBM_TARGET_REPO: '',
      GBM_MIN_BITE_SCORE: '',
    });
    expect(settings.targetRepo).toBe('satanrayshe/lossless-json');
    expect(settings.minBiteScore).toBe(60);
  });

  it('GBM_DRY_RUN "1" and "true" give true, "0" and "yes" give false', () => {
    expect(settingsFromEnv({ GBM_DRY_RUN: '1' }).dryRun).toBe(true);
    expect(settingsFromEnv({ GBM_DRY_RUN: 'true' }).dryRun).toBe(true);
    expect(settingsFromEnv({ GBM_DRY_RUN: '0' }).dryRun).toBe(false);
    expect(settingsFromEnv({ GBM_DRY_RUN: 'yes' }).dryRun).toBe(false);
  });

  it('a non-numeric GBM_MIN_BITE_SCORE falls back to 60', () => {
    expect(settingsFromEnv({ GBM_MIN_BITE_SCORE: 'abc' }).minBiteScore).toBe(60);
  });

  it('SONAR_ORGANIZATION and SONAR_PROJECT_KEY follow a custom GBM_TARGET_REPO "acme/widget"', () => {
    const settings = settingsFromEnv({ GBM_TARGET_REPO: 'acme/widget' });
    expect(settings.sonar.organization).toBe('acme');
    expect(settings.sonar.projectKey).toBe('acme_widget');

    const settingsNoSlash = settingsFromEnv({ GBM_TARGET_REPO: 'acme' });
    expect(settingsNoSlash.sonar.organization).toBe('acme');
    expect(settingsNoSlash.sonar.projectKey).toBe('acme');
  });

  it('logFile and ledgerFile', () => {
    const stateDir = '.shift';
    expect(logFile(stateDir)).toBe(path.join(stateDir, 'night-shift.log'));
    expect(ledgerFile(stateDir)).toBe(path.join(stateDir, 'ledger.jsonl'));
  });

  it('makeLog writes the formatted line to the file and echoes it', () => {
    const dir = createTempDir();
    const fixedNow = () => new Date('2026-12-22T18:45:00Z');
    const echoes: string[] = [];
    const log = makeLog(dir, fixedNow, (line) => {
      echoes.push(line);
    });

    log('scout', 'hello world');

    expect(echoes).toHaveLength(1);
    expect(echoes[0]).toMatch(/^00:15 IST \(18:45 UTC\)\s+scout\s+hello world$/);

    const logPath = logFile(dir);
    const content = fs.readFileSync(logPath, 'utf8');
    expect(content).toContain(echoes[0]);
  });

  it('makeCrew with overrides uses them', () => {
    const base = settingsFromEnv({});
    const fakeRun = run;
    const fakeFetch: typeof fetch = async () => new Response();
    const fakeSleep = async () => {};
    const fakeNow = () => new Date();

    const crew = makeCrew(base, {
      run: fakeRun,
      fetchFn: fakeFetch,
      sleep: fakeSleep,
      now: fakeNow,
    });

    expect(crew.run).toBe(fakeRun);
    expect(crew.fetchFn).toBe(fakeFetch);
    expect(crew.sleep).toBe(fakeSleep);
    expect(crew.now).toBe(fakeNow);
  });

  it("makeCrew's default log writes to the state folder", () => {
    const dir = createTempDir();
    const base = settingsFromEnv({ GBM_STATE_DIR: dir });
    const spy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

    const crew = makeCrew(base, {
      now: () => new Date('2026-12-22T18:45:00Z'),
    });

    crew.log('builder', 'building');

    expect(spy).toHaveBeenCalled();
    const logContent = fs.readFileSync(logFile(dir), 'utf8');
    expect(logContent).toContain('builder');
  });

  it("makeCrew's note appends a ledger line with and without detail", () => {
    const dir = createTempDir();
    const base = settingsFromEnv({ GBM_STATE_DIR: dir });
    const crew = makeCrew(base);

    crew.note('issue-1', 'step-1', 'started');
    crew.note('issue-1', 'step-1', 'passed', 'all good');

    const lFile = ledgerFile(dir);
    const lines = fs.readFileSync(lFile, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(2);

    const entry1 = JSON.parse(lines[0]!);
    const entry2 = JSON.parse(lines[1]!);

    expect(entry1).not.toHaveProperty('detail');
    expect(entry1.issue).toBe('issue-1');
    expect(entry1.step).toBe('step-1');
    expect(entry1.status).toBe('started');

    expect(entry2.detail).toBe('all good');
    expect(entry2.issue).toBe('issue-1');
    expect(entry2.step).toBe('step-1');
    expect(entry2.status).toBe('passed');
  });

  it('the default sleep resolves', async () => {
    const base = settingsFromEnv({});
    const crew = makeCrew(base);
    await expect(crew.sleep(1)).resolves.toBeUndefined();
  });

  it('the default fetchFn calls the global fetch', async () => {
    const base = settingsFromEnv({});
    const crew = makeCrew(base);

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({}),
    });
    vi.stubGlobal('fetch', mockFetch);

    const res = await crew.fetchFn('https://example.com', { headers: {} });
    expect(mockFetch).toHaveBeenCalledWith('https://example.com', { headers: {} });
    expect(res.status).toBe(200);
  });
});
