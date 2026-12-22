import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Crew } from './context.js';
import type { IssueRecord } from './issue.js';
import { issueDir } from './issue.js';
import { prepareCheckout } from './checkout.js';
import { applyPatch } from './checkout.js';
import { TOOL_PACKAGES } from './scout.js';
import { runTirion, tirionArgs, tirionEnv, readOutcome, type TirionOutcome } from './tirion.js';

export const PIN_GLOB = 'pins/**/*.pin.test.ts';

export interface PinRun {
  ok: boolean;
  passed: number;
  failed: number;
  failures: string[];
}

export function vaultDir(crew: Crew, id: string): string {
  return path.join(crew.settings.workDir, id, 'vault');
}

export function fixDir(crew: Crew, id: string): string {
  return path.join(crew.settings.workDir, id, 'fix');
}

export function pinFile(id: string): string {
  return 'pins/' + id + '.pin.test.ts';
}

export function savedPinFile(crew: Crew, id: string): string {
  return path.join(issueDir(crew.settings.stateDir, id), 'pin.test.ts');
}

export function patchFile(crew: Crew, id: string, attempt: number): string {
  return path.join(issueDir(crew.settings.stateDir, id), 'fix-' + attempt + '.patch');
}

export async function ensureVault(crew: Crew, record: IssueRecord): Promise<{ ok: boolean; error: string }> {
  const dir = vaultDir(crew, record.id);
  const nodeModules = path.join(dir, 'node_modules');
  if (!fs.existsSync(nodeModules)) {
    const res = await prepareCheckout(crew.run, {
      repo: crew.settings.targetRepo,
      sha: record.baseSha,
      dir,
      extraPackages: TOOL_PACKAGES,
    });
    if (!res.ok) {
      return res;
    }
  }

  const saved = savedPinFile(crew, record.id);
  const targetPin = path.join(dir, pinFile(record.id));
  if (fs.existsSync(saved) && !fs.existsSync(targetPin)) {
    fs.mkdirSync(path.dirname(targetPin), { recursive: true });
    fs.copyFileSync(saved, targetPin);
  }

  return { ok: true, error: '' };
}

export async function ensureFix(crew: Crew, record: IssueRecord): Promise<{ ok: boolean; error: string }> {
  const dir = fixDir(crew, record.id);
  const nodeModules = path.join(dir, 'node_modules');
  let prepared = false;
  if (!fs.existsSync(nodeModules)) {
    const res = await prepareCheckout(crew.run, {
      repo: crew.settings.targetRepo,
      sha: record.baseSha,
      dir,
      extraPackages: TOOL_PACKAGES,
    });
    if (!res.ok) {
      return res;
    }
    prepared = true;
  }

  if (prepared && record.attempts.length > 0) {
    const lastAttempt = record.attempts[record.attempts.length - 1];
    if (lastAttempt !== undefined) {
      const patch = patchFile(crew, record.id, lastAttempt.n);
      if (fs.existsSync(patch)) {
        const applied = await applyPatch(crew.run, dir, patch);
        if (!applied) {
          return { ok: false, error: 'the saved patch no longer applies' };
        }
      }
    }
  }

  const pinsFolder = path.join(dir, 'pins');
  if (fs.existsSync(pinsFolder)) {
    fs.rmSync(pinsFolder, { recursive: true, force: true });
    crew.log('fixer', 'removed a pins folder from the fix checkout; it must never be there');
  }

  return { ok: true, error: '' };
}

export function savePin(crew: Crew, record: IssueRecord): boolean {
  const src = path.join(vaultDir(crew, record.id), pinFile(record.id));
  if (!fs.existsSync(src)) {
    return false;
  }
  const dest = savedPinFile(crew, record.id);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  return true;
}

export function parsePinReport(json: string): PinRun {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return {
      ok: false,
      passed: 0,
      failed: 0,
      failures: ['the pin run produced no readable report'],
    };
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return {
      ok: false,
      passed: 0,
      failed: 0,
      failures: ['the pin run produced no readable report'],
    };
  }

  const obj = parsed as Record<string, unknown>;
  const passed = typeof obj['numPassedTests'] === 'number' ? obj['numPassedTests'] : 0;
  const failed = typeof obj['numFailedTests'] === 'number' ? obj['numFailedTests'] : 0;

  const failures: string[] = [];
  const testResults = obj['testResults'];
  if (Array.isArray(testResults)) {
    for (const tr of testResults) {
      if (typeof tr !== 'object' || tr === null || Array.isArray(tr)) {
        continue;
      }
      const trObj = tr as Record<string, unknown>;
      const assertionResults = trObj['assertionResults'];
      if (Array.isArray(assertionResults)) {
        for (const ar of assertionResults) {
          if (typeof ar !== 'object' || ar === null || Array.isArray(ar)) {
            continue;
          }
          const arObj = ar as Record<string, unknown>;
          const status = arObj['status'];
          if (status === 'failed') {
            const fullName = typeof arObj['fullName'] === 'string' ? arObj['fullName'] : '';
            const failureMessages = arObj['failureMessages'];
            let msg = 'no message';
            if (Array.isArray(failureMessages) && failureMessages.length > 0) {
              const firstMsg = failureMessages[0];
              if (typeof firstMsg === 'string' && firstMsg.trim() !== '') {
                const lines = firstMsg.split('\n');
                if (lines.length > 0 && lines[0] !== undefined && lines[0].trim() !== '') {
                  msg = lines[0].trim();
                }
              }
            }
            if (msg.length > 300) {
              msg = msg.slice(0, 300);
            }
            failures.push(`"${fullName}": ${msg}`);
            if (failures.length >= 5) {
              break;
            }
          }
        }
      }
      if (failures.length >= 5) {
        break;
      }
    }
  }

  const ok = failed === 0 && passed > 0;
  return { ok, passed, failed, failures };
}

export async function runPins(crew: Crew, record: IssueRecord): Promise<PinRun> {
  const vDir = vaultDir(crew, record.id);
  const reportsDir = path.join(vDir, 'reports');
  fs.mkdirSync(reportsDir, { recursive: true });
  const report = path.join(reportsDir, 'pins.json');
  if (fs.existsSync(report)) {
    fs.rmSync(report, { force: true });
  }

  await crew.run('npx', ['vitest', 'run', 'pins', '--reporter=json', '--outputFile=' + report], {
    cwd: vDir,
    timeoutMs: 300000,
  });

  let content = '';
  if (fs.existsSync(report)) {
    try {
      content = fs.readFileSync(report, 'utf8');
    } catch {
      content = '';
    }
  }

  return parsePinReport(content);
}

export async function runSession(
  crew: Crew,
  record: IssueRecord,
  kind: string,
  brief: string,
  cwd: string,
  cap: number
): Promise<TirionOutcome> {
  const prefix = path.join(issueDir(crew.settings.stateDir, record.id), 'sessions', kind);
  fs.mkdirSync(path.dirname(prefix), { recursive: true });
  fs.writeFileSync(prefix + '.prompt.md', brief, 'utf8');

  crew.log('tirion', `${record.id}: session ${kind} started (limit ${cap} model requests)`);
  const started = crew.now();

  const req: import('./tirion.js').TirionRequest = {
    promptFile: prefix + '.prompt.md',
    cwd,
    outPrefix: prefix,
    maxRequests: cap,
    timeoutSec: crew.settings.sessionTimeoutSec,
    model: crew.settings.model,
    apiKey: crew.settings.apiKey,
  };

  const args = tirionArgs(req);
  const env = tirionEnv(process.env, crew.settings.apiKey);
  const res = await crew.run('tirion', args, {
    cwd,
    env,
    timeoutMs: (crew.settings.sessionTimeoutSec + 30) * 1000,
  });

  let resultJson: string | undefined = undefined;
  const resFile = prefix + '.result.json';
  if (fs.existsSync(resFile)) {
    try {
      resultJson = fs.readFileSync(resFile, 'utf8');
    } catch {
      resultJson = undefined;
    }
  }

  const outcome = readOutcome(resultJson, res.code);
  const ended = crew.now();
  const seconds = Math.round((ended.getTime() - started.getTime()) / 1000);

  crew.log('tirion', `${record.id}: session ${kind} ended: ${outcome.status}, ${outcome.requests} model requests, ${seconds} s`);

  return outcome;
}
