import { describe, expect, test } from 'vitest'
import { compareNumber } from '../src/utils.js'

const cases: Array<[string, () => unknown, unknown]> = [
  ['equal numbers', () => compareNumber('123', '123'), 0],
  ['different numbers', () => compareNumber('123', '456'), -1],
  ['smaller number', () => compareNumber('100', '200'), -1],
  ['larger number', () => compareNumber('200', '100'), 1],
  ['negative equal', () => compareNumber('-123', '-123'), 0],
  ['negative smaller', () => compareNumber('-200', '-100'), -1],
  ['negative larger', () => compareNumber('-100', '-200'), 1],
  ['positive vs negative', () => compareNumber('100', '-100'), 1],
  ['negative vs positive', () => compareNumber('-100', '100'), -1],
  ['zero and zero', () => compareNumber('0', '0'), 0],
  ['zero and negative zero', () => compareNumber('0', '-0'), 0],
  ['negative zero and zero', () => compareNumber('-0', '0'), 0],
  ['large exponents', () => compareNumber('1e10', '1e11'), -1],
  ['large exponents equal', () => compareNumber('1e10', '1e10'), 0],
  ['large exponents larger', () => compareNumber('1e11', '1e10'), 1],
  ['negative large exponents', () => compareNumber('-1e10', '-1e11'), 1],
  ['different digits same exponent', () => compareNumber('123e5', '124e5'), -1],
  ['same digits different exponent', () => compareNumber('123e5', '123e6'), -1],
  ['fractional numbers', () => compareNumber('0.1', '0.2'), -1],
  ['fractional equal', () => compareNumber('0.1', '0.1'), 0],
  ['fractional larger', () => compareNumber('0.2', '0.1'), 1],
  ['mixed format', () => compareNumber('1.23', '12.3e-1'), 0],
  ['large numbers', () => compareNumber('999999999999999999999', '1000000000000000000000'), -1],
  ['very small numbers', () => compareNumber('1e-10', '1e-11'), 1],
  ['very small negative numbers', () => compareNumber('-1e-10', '-1e-11'), -1],
  ['zero in string', () => compareNumber('000', '0'), 0],
  ['zero with exponent', () => compareNumber('0e5', '0'), 0],
  ['scientific notation', () => compareNumber('1.2e2', '120'), 0],
  ['scientific notation capital E', () => compareNumber('1.2E2', '120'), 0],
  ['scientific notation capital E negative', () => compareNumber('1.2E-2', '0.012'), 0],
  ['trailing zeros', () => compareNumber('1.200', '1.2'), 0],
  ['leading zeros', () => compareNumber('001.2', '1.2'), 0],
  ['decimal dot only', () => compareNumber('1.', '1'), 0],
  ['dot and zeros', () => compareNumber('1.000', '1'), 0],
  ['large number comparison', () => compareNumber('12345678901234567890', '12345678901234567891'), -1],
  ['very small fraction', () => compareNumber('0.0000000000000000001', '0.0000000000000000002'), -1],
  ['negative zero', () => compareNumber('-0', '-0'), 0],
  ['positive and negative zero', () => compareNumber('0', '-0'), 0],
  ['scientific notation with sign', () => compareNumber('1e+10', '1e10'), 0],
  ['scientific notation with negative exponent', () => compareNumber('1e-5', '0.00001'), 0],
  ['scientific notation with negative exponent 2', () => compareNumber('1e-5', '0.00002'), -1],
  ['scientific notation with negative exponent 3', () => compareNumber('2e-5', '0.00001'), 1],
  ['equal but different representation', () => compareNumber('10e1', '100'), 0],
  ['equal but different representation 2', () => compareNumber('100.0', '100'), 0],
  ['equal but different representation 3', () => compareNumber('0.1e1', '1'), 0],
  ['compare strings', () => compareNumber('0.1', '0.10000000000000000'), 0],
]

const throwingCases: Array<[string, () => unknown, string]> = [
  ['invalid input a', () => compareNumber('a', '1'), 'Invalid number: a'],
  ['invalid input b', () => compareNumber('1', 'a'), 'Invalid number: a'],
  ['empty input a', () => compareNumber('', '1'), 'Invalid number: '],
  ['empty input b', () => compareNumber('1', ''), 'Invalid number: '],
]

for (const [name, run, expected] of cases) {
  test(name, () => {
    expect(run()).toEqual(expected)
  })
}

for (const [name, run, message] of throwingCases) {
  test(name, () => {
    expect(run).toThrow(SyntaxError)
    expect(run).toThrow(message)
  })
}
