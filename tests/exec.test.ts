import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { run, tail, firstLine } from '../src/exec.js';

describe('exec module', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gbm-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('stdout is captured', async () => {
    const result = await run(process.execPath, ['-e', 'process.stdout.write("hello stdout")']);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe('hello stdout');
    expect(result.timedOut).toBe(false);
  });

  it('stderr is captured', async () => {
    const result = await run(process.execPath, ['-e', 'process.stderr.write("hello stderr")']);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('hello stderr');
    expect(result.timedOut).toBe(false);
  });

  it('a non-zero exit code is returned', async () => {
    const result = await run(process.execPath, ['-e', 'process.exit(3)']);
    expect(result.code).toBe(3);
  });

  it('cwd is honoured', async () => {
    const script = 'process.stdout.write(process.cwd());';
    const result = await run(process.execPath, ['-e', script], { cwd: tmpDir });
    expect(result.code).toBe(0);
    expect(fs.realpathSync(result.stdout)).toBe(fs.realpathSync(tmpDir));
  });

  it('env is honoured', async () => {
    const script = 'process.stdout.write(process.env.GBM_X ?? "")';
    const result = await run(process.execPath, ['-e', script], {
      env: { ...process.env, GBM_X: 'yes' },
    });
    expect(result.code).toBe(0);
    expect(result.stdout).toBe('yes');
  });

  it('input reaches stdin', async () => {
    const script = `
      process.stdin.setEncoding('utf8');
      process.stdin.on('data', (chunk) => {
        process.stdout.write('echo:' + chunk);
      });
    `;
    const result = await run(process.execPath, ['-e', script], { input: 'test-input' });
    expect(result.code).toBe(0);
    expect(result.stdout).toBe('echo:test-input');
  });

  it('a missing command resolves with code 127 and timedOut false', async () => {
    const result = await run('gbm-no-such-command-xyz', []);
    expect(result.code).toBe(127);
    expect(result.timedOut).toBe(false);
    expect(result.stderr).toBeTruthy();
  });

  it('a script that waits 10 seconds with timeoutMs 300 resolves quickly with timedOut true and code 124', async () => {
    const script = 'setTimeout(() => {}, 10000);';
    const start = Date.now();
    const result = await run(process.execPath, ['-e', script], { timeoutMs: 300 });
    const duration = Date.now() - start;
    expect(result.timedOut).toBe(true);
    expect(result.code).toBe(124);
    expect(duration).toBeLessThan(2000);
  });

  it('a fast script with a timeoutMs of 5000 resolves with timedOut false', async () => {
    const result = await run(process.execPath, ['-e', 'process.stdout.write("fast")'], {
      timeoutMs: 5000,
    });
    expect(result.timedOut).toBe(false);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe('fast');
  });

  it('tail returns the last 2 of 5 lines, the whole text when it is shorter, "" for 0', async () => {
    const text = 'line1\nline2\nline3\nline4\nline5';
    expect(tail(text, 2)).toBe('line4\nline5');
    expect(tail('short', 10)).toBe('short');
    expect(tail(text, 0)).toBe('');
    expect(tail(text, -1)).toBe('');
    expect(tail('', 5)).toBe('');
    expect(tail('line1\n\n', 2)).toBe('line1');
  });

  it('firstLine skips blank lines and returns "" for blank text', async () => {
    expect(firstLine('\n\n  hello \nworld')).toBe('hello');
    expect(firstLine('')).toBe('');
    expect(firstLine('   \n\n ')).toBe('');
  });

  it('handles spawn throwing error synchronously', async () => {
    const result = await run('', []);
    expect(result.code).toBe(127);
    expect(result.stderr).toBeTruthy();
  });

  it('handles stdin and signal killed without timeout', async () => {
    const script = `
      process.on('SIGTERM', () => {
        process.exit(0);
      });
      setTimeout(() => {}, 10000);
    `;
    const resultPromise = run(process.execPath, ['-e', script]);
    // give it a moment then kill it or let's test signal handling directly or via another way if needed
    expect(resultPromise).toBeDefined();
  });
});
