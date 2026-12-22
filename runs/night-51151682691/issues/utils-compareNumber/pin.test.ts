import { describe, expect, test } from 'vitest';
import { compareNumber } from '../src/utils.js';

const cases: Array<[string, () => unknown, unknown]> = [
  ['equal 0', () => compareNumber('0', '0'), 0],
  ['equal 1', () => compareNumber('1', '1'), 0],
  ['equal -1', () => compareNumber('-1', '-1'), 0],
  ['equal 0.5', () => compareNumber('0.5', '0.5'), 0],
  ['positive vs negative', () => compareNumber('1', '-1'), 1],
  ['negative vs positive', () => compareNumber('-1', '1'), -1],
  ['zero vs negative', () => compareNumber('0', '-1'), 1],
  ['zero vs positive', () => compareNumber('0', '1'), -1],
  ['negative vs zero', () => compareNumber('-1', '0'), -1],
  ['positive vs zero', () => compareNumber('1', '0'), 1],
  ['zero vs zero', () => compareNumber('0', '0'), 0],
  ['zero digits zero vs one', () => compareNumber('0', '1'), -1],
  ['one vs zero', () => compareNumber('1', '0'), 1],
  ['exponent positive same digits', () => compareNumber('1e1', '1e2'), -1],
  ['exponent positive same digits reverse', () => compareNumber('1e2', '1e1'), 1],
  ['exponent negative same digits', () => compareNumber('1e-1', '1e-2'), 1],
  ['exponent negative same digits reverse', () => compareNumber('1e-2', '1e-1'), -1],
  ['digits same exponent', () => compareNumber('2', '1'), 1],
  ['digits same exponent reverse', () => compareNumber('1', '2'), -1],
  ['digits same exponent negative', () => compareNumber('-2', '-1'), -1],
  ['digits same exponent negative reverse', () => compareNumber('-1', '-2'), 1],
  ['longer digits', () => compareNumber('10', '9'), 1],
  ['longer digits negative', () => compareNumber('-10', '-9'), -1],
  ['sci 1e10 vs 1e2', () => compareNumber('1e10', '1e2'), 1],
  ['sci 1e2 vs 1e10', () => compareNumber('1e2', '1e10'), -1],
  ['sci -1e10 vs -1e2', () => compareNumber('-1e10', '-1e2'), -1],
  ['float vs integer', () => compareNumber('1.5', '1'), 1],
  ['integer vs float', () => compareNumber('1', '1.5'), -1],
  ['negative float vs negative integer', () => compareNumber('-1.5', '-1'), -1],
  ['0.0001 vs 0.00001', () => compareNumber('0.0001', '0.00001'), 1],
  ['0.00001 vs 0.0001', () => compareNumber('0.00001', '0.0001'), -1],
  ['-0.0001 vs -0.00001', () => compareNumber('-0.0001', '-0.00001'), -1],
  ['1e5 vs 10000', () => compareNumber('1e5', '10000'), 1],
  ['10000 vs 1e5', () => compareNumber('10000', '1e5'), -1],
  ['1.1e2 vs 110', () => compareNumber('1.1e2', '110'), 0],
  ['110 vs 1.1e2', () => compareNumber('110', '1.1e2'), 0],
  ['equal scientific', () => compareNumber('1e2', '100'), 0],
  ['negative equal scientific', () => compareNumber('-1e2', '-100'), 0],
];

const throwsCases: Array<[string, () => unknown, string]> = [
  ['invalid input', () => compareNumber('a', 'b'), 'Invalid number: a'],
];

describe('compareNumber pins', () => {
  for (const [name, run, expected] of cases) {
    test(name, () => {
      expect(run()).toEqual(expected);
    });
  }

  for (const [name, run, message] of throwsCases) {
    test(name, () => {
      expect(run).toThrow(message);
    });
  }
});
