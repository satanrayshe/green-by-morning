import { spawn, type ChildProcess } from 'node:child_process';
import { Buffer } from 'node:buffer';

export interface RunOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  input?: string;
}

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export type Run = (command: string, args: readonly string[], options?: RunOptions) => Promise<RunResult>;

export const run: Run = (command, args, options) => {
  return new Promise((resolve) => {
    let timedOut = false;
    let child: ChildProcess;

    try {
      child = spawn(command, args, {
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe'],
        cwd: options?.cwd,
        env: options?.env ?? process.env,
        windowsHide: true,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      resolve({
        code: 127,
        stdout: '',
        stderr: message,
        timedOut: false,
      });
      return;
    }

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];

    child.stdout?.on('data', (chunk: Buffer) => {
      stdoutChunks.push(chunk);
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      stderrChunks.push(chunk);
    });

    child.stdin?.on('error', () => {
      // Ignore 'error' events on stdin
    });

    if (options?.input !== undefined) {
      child.stdin?.write(options.input, () => {
        child.stdin?.end();
      });
    } else {
      child.stdin?.end();
    }

    let timer: NodeJS.Timeout | undefined;
    if (options?.timeoutMs !== undefined && options.timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, options.timeoutMs);
    }

    child.on('error', (err: Error) => {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      resolve({
        code: 127,
        stdout: Buffer.concat(stdoutChunks).toString('utf-8'),
        stderr: err.message,
        timedOut: false,
      });
    });

    child.on('close', (code, signal) => {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      let finalCode = code ?? 0;
      if (code === null && !timedOut && signal !== null) {
        finalCode = 1;
      }
      if (timedOut) {
        finalCode = 124;
      }
      resolve({
        code: finalCode,
        stdout: Buffer.concat(stdoutChunks).toString('utf-8'),
        stderr: Buffer.concat(stderrChunks).toString('utf-8'),
        timedOut,
      });
    });
  });
};

export function tail(text: string, maxLines: number): string {
  if (maxLines <= 0) {
    return '';
  }
  const cleaned = text.replace(/\s+$/, '');
  if (cleaned === '') {
    return '';
  }
  const lines = cleaned.split('\n');
  if (lines.length <= maxLines) {
    return cleaned;
  }
  return lines.slice(lines.length - maxLines).join('\n');
}

export function firstLine(text: string): string {
  const lines = text.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed !== '') {
      return trimmed;
    }
  }
  return '';
}
