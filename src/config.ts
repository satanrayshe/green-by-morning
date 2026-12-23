export interface CrewConfig {
  allowedRules: string[];
  maxIssuesPerNight: number;
  maxAttemptsPerIssue: number;
  biteTimeLimitSeconds: number;
  minBiteScore: number;
}

export type FrozenCrewConfig = Readonly<Omit<CrewConfig, "allowedRules">> & { readonly allowedRules: readonly string[] };

export const DEFAULT_CONFIG: FrozenCrewConfig = Object.freeze({
  allowedRules: Object.freeze(['typescript:S3776', 'typescript:S3358']),
  maxIssuesPerNight: 10,
  maxAttemptsPerIssue: 2,
  biteTimeLimitSeconds: 360,
  minBiteScore: 60,
});

function assertPlainObject(value: unknown): asserts value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('overrides must be a plain object');
  }
}

function assertKnownKeys(obj: Record<string, unknown>): void {
  const validKeys = new Set(['allowedRules', 'maxIssuesPerNight', 'maxAttemptsPerIssue', 'biteTimeLimitSeconds', 'minBiteScore']);
  for (const key in obj) {
    if (!validKeys.has(key)) {
      throw new Error(`unknown config key: ${key}`);
    }
  }
}

function readRules(value: unknown): string[] {
  if (value === undefined) return [...DEFAULT_CONFIG.allowedRules];
  if (!Array.isArray(value) || value.length === 0 || value.some(r => typeof r !== 'string' || r === '')) {
    throw new Error('allowedRules must be a non-empty array of non-empty strings');
  }
  return [...value];
}

function readInteger(key: keyof CrewConfig, value: unknown, min: number): number {
  if (value === undefined) return DEFAULT_CONFIG[key] as number;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min) {
    throw new Error(`${key} must be an integer >= ${min}`);
  }
  return value;
}

function readScore(value: unknown): number {
  if (value === undefined) return DEFAULT_CONFIG.minBiteScore;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
    throw new Error('minBiteScore must be a finite number between 0 and 100 inclusive');
  }
  return value;
}

export function resolveConfig(overrides: unknown = {}): CrewConfig {
  assertPlainObject(overrides);
  assertKnownKeys(overrides);

  return {
    allowedRules: readRules(overrides.allowedRules),
    maxIssuesPerNight: readInteger('maxIssuesPerNight', overrides.maxIssuesPerNight, 1),
    maxAttemptsPerIssue: readInteger('maxAttemptsPerIssue', overrides.maxAttemptsPerIssue, 1),
    biteTimeLimitSeconds: readInteger('biteTimeLimitSeconds', overrides.biteTimeLimitSeconds, 1),
    minBiteScore: readScore(overrides.minBiteScore),
  };
}
