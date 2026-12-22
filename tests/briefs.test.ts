import { describe, it, expect } from 'vitest';
import {
  importPath,
  pinBrief,
  strengthenBrief,
  fixBrief,
  retryBrief,
  BriefTarget,
} from '../src/briefs.js';

describe('briefs module', () => {
  const sampleTarget: BriefTarget = {
    file: 'src/utils.ts',
    functionName: 'compareNumber',
    declaration: 'export function compareNumber(a: string, b: string): 1 | 0 | -1 {',
    startLine: 172,
    endLine: 205,
    findings: [
      { rule: 'sonar:S100', line: 175, message: 'Bad name' },
      { rule: 'sonar:S200', line: 180, message: 'Too complex' },
    ],
    pinFile: 'pins/utils-compareNumber.pin.test.ts',
  };

  it('importPath converts ts paths correctly', () => {
    expect(importPath('src/utils.ts')).toBe('../src/utils.js');
    expect(importPath('src/deep/a.ts')).toBe('../src/deep/a.js');
  });

  it('pinBrief builds expected brief without placeholders', () => {
    const brief = pinBrief(sampleTarget);
    expect(brief).toContain('`compareNumber`');
    expect(brief).toContain('src/utils.ts');
    expect(brief).toContain('lines 172 to 205');
    expect(brief).toContain('export function compareNumber(a: string, b: string): 1 | 0 | -1 {');
    expect(brief).toContain('pins/utils-compareNumber.pin.test.ts');
    expect(brief).toContain('../src/utils.js');
    expect(brief).toContain('npx vitest run pins');
    expect(brief).toContain('pins/recorded.json');
    expect(brief).toContain('at least 50');
    expect(brief).toContain("test('record'");
    expect(brief).not.toContain('<<');
    expect(brief.endsWith('\n')).toBe(false);
  });

  it('strengthenBrief builds expected brief', () => {
    const brief = strengthenBrief(sampleTarget, { total: 10, killed: 7, score: 70 });
    expect(brief).toContain('10');
    expect(brief).toContain('7');
    expect(brief).toContain('70%');
    expect(brief).toContain('at least 60');
    expect(brief).toContain("test('record'");
    expect(brief).not.toContain('<<');
  });

  it('fixBrief builds expected brief without pins mentions', () => {
    const brief = fixBrief(sampleTarget);
    expect(brief).toContain('Edit ONLY the file src/utils.ts');
    expect(brief).toContain('npx vitest run src');
    expect(brief).toContain('sonar:S100 at line 175: Bad name');
    expect(brief).toContain('sonar:S200 at line 180: Too complex');
    expect(brief).not.toContain('pins');
    expect(brief.endsWith('\n')).toBe(false);
    expect(brief).not.toContain('<<');
  });

  it('retryBrief builds expected brief with original and without pins', () => {
    const brief = retryBrief(sampleTarget, ['Return value mismatch on input X', 'sonar:S100']);
    expect(brief).toContain('  - Return value mismatch on input X');
    expect(brief).toContain('  - sonar:S100');
    expect(brief).toContain('ORIGINAL');
    expect(brief.endsWith('\n')).toBe(false);
    expect(brief).not.toContain('pins');
    expect(brief).not.toContain('<<');
  });
});
