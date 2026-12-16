import { describe, it, expect } from 'vitest';
import { DEFAULT_CONFIG, resolveConfig } from '../src/config.js';

describe('resolveConfig', () => {
  it('returns defaults with no arguments or empty object', () => {
    expect(resolveConfig()).toEqual(DEFAULT_CONFIG);
    expect(resolveConfig({})).toEqual(DEFAULT_CONFIG);
  });

  it('overrides each key with valid value', () => {
    expect(resolveConfig({ allowedRules: ['r1'] }).allowedRules).toEqual(['r1']);
    expect(resolveConfig({ maxIssuesPerNight: 5 }).maxIssuesPerNight).toBe(5);
    expect(resolveConfig({ maxAttemptsPerIssue: 5 }).maxAttemptsPerIssue).toBe(5);
    expect(resolveConfig({ biteTimeLimitSeconds: 5 }).biteTimeLimitSeconds).toBe(5);
    expect(resolveConfig({ minBiteScore: 59.5 }).minBiteScore).toBe(59.5);
  });

  it('returns a fresh object and fresh array', () => {
    const result = resolveConfig({ allowedRules: ['new'] });
    expect(result).not.toBe(DEFAULT_CONFIG);
    expect(result.allowedRules).not.toBe(DEFAULT_CONFIG.allowedRules);
    
    const callerArray = ['c1'];
    const result2 = resolveConfig({ allowedRules: callerArray });
    expect(result2.allowedRules).not.toBe(callerArray);
  });

  it('keeps DEFAULT_CONFIG frozen', () => {
    expect(Object.isFrozen(DEFAULT_CONFIG)).toBe(true);
    expect(Object.isFrozen(DEFAULT_CONFIG.allowedRules)).toBe(true);
  });

  it('keeps default if value is undefined', () => {
    expect(resolveConfig({ maxIssuesPerNight: undefined })).toEqual(DEFAULT_CONFIG);
  });

  it('throws on invalid types', () => {
    expect(() => resolveConfig(null as any)).toThrow(/plain object/);
    expect(() => resolveConfig([])).toThrow(/plain object/);
    expect(() => resolveConfig("x" as any)).toThrow(/plain object/);
    expect(() => resolveConfig(5 as any)).toThrow(/plain object/);
  });

  it('throws on unknown key', () => {
    expect(() => resolveConfig({ unknownKey: 1 } as any)).toThrow(/unknown config key: unknownKey/);
  });

  it('validates allowedRules', () => {
    expect(() => resolveConfig({ allowedRules: [] })).toThrow(/allowedRules/);
    expect(() => resolveConfig({ allowedRules: [""] })).toThrow(/allowedRules/);
    expect(() => resolveConfig({ allowedRules: ["ok", 5] as any })).toThrow(/allowedRules/);
    expect(() => resolveConfig({ allowedRules: "x" as any })).toThrow(/allowedRules/);
    expect(() => resolveConfig({ allowedRules: 5 as any })).toThrow(/allowedRules/);
  });

  it('validates integer keys', () => {
    const keys = ['maxIssuesPerNight', 'maxAttemptsPerIssue', 'biteTimeLimitSeconds'] as const;
    for (const key of keys) {
      expect(resolveConfig({ [key]: 1 })[key]).toBe(1);
      expect(() => resolveConfig({ [key]: 0 })).toThrow(new RegExp(key));
      expect(() => resolveConfig({ [key]: -1 })).toThrow(new RegExp(key));
      expect(() => resolveConfig({ [key]: 1.5 })).toThrow(new RegExp(key));
      expect(() => resolveConfig({ [key]: "5" })).toThrow(new RegExp(key));
      expect(() => resolveConfig({ [key]: NaN })).toThrow(new RegExp(key));
    }
  });

  it('validates minBiteScore', () => {
    expect(resolveConfig({ minBiteScore: 0 }).minBiteScore).toBe(0);
    expect(resolveConfig({ minBiteScore: 100 }).minBiteScore).toBe(100);
    expect(resolveConfig({ minBiteScore: 59.5 }).minBiteScore).toBe(59.5);
    expect(() => resolveConfig({ minBiteScore: -1 })).toThrow(/minBiteScore/);
    expect(() => resolveConfig({ minBiteScore: 101 })).toThrow(/minBiteScore/);
    expect(() => resolveConfig({ minBiteScore: NaN })).toThrow(/minBiteScore/);
    expect(() => resolveConfig({ minBiteScore: Infinity })).toThrow(/minBiteScore/);
    expect(() => resolveConfig({ minBiteScore: "60" as any })).toThrow(/minBiteScore/);
  });
});
