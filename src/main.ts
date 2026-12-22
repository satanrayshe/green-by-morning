import { makeCrew, numberOf, settingsFromEnv, text, type Crew } from './context.js';
import { nightShift, type NightOptions } from './night.js';
import { makeSaver, type StateRepo } from './state.js';

export function nightOptionsFromEnv(
  env: NodeJS.ProcessEnv,
  save: (message: string) => Promise<void>
): NightOptions {
  return {
    minutes: numberOf(env, 'GBM_MINUTES', 375),
    slotMinutes: numberOf(env, 'GBM_SLOT_MINUTES', 55),
    reserveMinutes: numberOf(env, 'GBM_RESERVE_MINUTES', 12),
    heartbeatMinutes: numberOf(env, 'GBM_HEARTBEAT_MINUTES', 5),
    maxIssues: numberOf(env, 'GBM_MAX_ISSUES', 8),
    runUrl: text(env, 'GBM_RUN_URL', ''),
    save,
  };
}

export function stateRepoFromEnv(env: NodeJS.ProcessEnv): StateRepo | undefined {
  const dir = text(env, 'GBM_STATE_REPO_DIR', '');
  const branch = text(env, 'GBM_STATE_BRANCH', '');
  if (dir === '' || branch === '') {
    return undefined;
  }
  return { dir, branch };
}

export function missingSettings(crew: Crew): string[] {
  const missing: string[] = [];
  if (crew.settings.apiKey === '') {
    missing.push('GEMINI_API_KEY');
  }
  if (!crew.settings.dryRun) {
    if (crew.settings.githubToken === '') {
      missing.push('NIGHT_TOKEN');
    }
    if (crew.settings.sonar.token === '') {
      missing.push('SONAR_TOKEN');
    }
  }
  return missing;
}

export async function main(
  env: NodeJS.ProcessEnv,
  overrides?: Partial<Omit<Crew, 'settings'>>,
  runNight?: typeof nightShift
): Promise<number> {
  const crew = makeCrew(settingsFromEnv(env), overrides);
  const missing = missingSettings(crew);
  if (missing.length > 0) {
    crew.log('foreman', 'cannot start: missing ' + missing.join(', '));
    return 2;
  }
  const save = makeSaver(crew.run, stateRepoFromEnv(env), (error) => {
    crew.log('foreman', 'the state could not be pushed: ' + error);
  });
  try {
    const shift = await (runNight ?? nightShift)(crew, nightOptionsFromEnv(env, save));
    return shift.finishedAt !== '' ? 0 : 1;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    crew.log('foreman', 'the shift stopped on an error: ' + message);
    return 1;
  }
}
