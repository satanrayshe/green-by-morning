import { describe, expect, test } from 'vitest'
import { compareNumber } from '../src/utils.js'

const cases: Array<[string, () => unknown, unknown]> = [
  ['equal same strings', () => compareNumber('123', '123'), 0],
  ['equal zero strings', () => compareNumber('0', '0'), 0],
  ['equal negative zero', () => compareNumber('-0', '-0'), 0],
  ['equal with exponent', () => compareNumber('1e10', '1e10'), 0],
  ['positive vs negative', () => compareNumber('5', '-5'), 1],
  ['negative vs positive', () => compareNumber('-5', '5'), -1],
  ['zero vs negative zero', () => compareNumber('0', '-0'), 0],
  ['negative zero vs zero', () => compareNumber('-0', '0'), 0],
  ['zero vs positive', () => compareNumber('0', '5'), -1],
  ['zero vs negative', () => compareNumber('0', '-5'), 1],
  ['negative zero vs positive', () => compareNumber('-0', '5'), -1],
  ['zero vs zero digits with exponent', () => compareNumber('0', '0e5'), 0],
  ['positive vs zero', () => compareNumber('5', '0'), 1],
  ['negative vs zero', () => compareNumber('-5', '0'), -1],
  ['positive vs negative zero', () => compareNumber('5', '-0'), 1],
  ['exponent greater positive', () => compareNumber('1e10', '1e5'), 1],
  ['exponent lesser positive', () => compareNumber('1e5', '1e10'), -1],
  ['exponent greater negative', () => compareNumber('-1e5', '-1e10'), 1],
  ['exponent lesser negative', () => compareNumber('-1e10', '-1e5'), -1],
  ['exponent equal compare digits', () => compareNumber('2e10', '1e10'), 1],
  ['digits greater positive', () => compareNumber('2e5', '1e5'), 1],
  ['digits lesser positive', () => compareNumber('1e5', '2e5'), -1],
  ['digits greater negative', () => compareNumber('-1e5', '-2e5'), 1],
  ['digits lesser negative', () => compareNumber('-2e5', '-1e5'), -1],
  ['digits equal same sign', () => compareNumber('123e2', '123e2'), 0],
  ['invalid number a', () => compareNumber('abc', '123'), { throws: 'SyntaxError', message: 'Invalid number: abc' }],
  ['invalid number b', () => compareNumber('123', 'abc'), { throws: 'SyntaxError', message: 'Invalid number: abc' }],
  ['invalid number both', () => compareNumber('foo', 'bar'), { throws: 'SyntaxError', message: 'Invalid number: foo' }],
  ['empty string a', () => compareNumber('', '123'), { throws: 'SyntaxError', message: 'Invalid number: ' }],
  ['empty string b', () => compareNumber('123', ''), { throws: 'SyntaxError', message: 'Invalid number: ' }],
  ['decimal vs integer', () => compareNumber('1.5', '1'), 1],
  ['integer vs decimal', () => compareNumber('1', '1.5'), -1],
  ['scientific notation various', () => compareNumber('1.23e-2', '1.22e-2'), 1],
  ['scientific notation various neg', () => compareNumber('-1.23e-2', '-1.22e-2'), -1],
  ['large exponents', () => compareNumber('9.99e99', '1e100'), -1],
  ['small exponents', () => compareNumber('1e-100', '9.99e-101'), 1],
  ['zeros with different formatting', () => compareNumber('0.00', '0e0'), 0],
  ['negative zeros with different formatting', () => compareNumber('-0.00', '-0e-5'), 0],
  ['leading zeros', () => compareNumber('007', '7'), 0],
  ['trailing zeros in decimal', () => compareNumber('5.000', '5'), 0],
  ['mixed signs with exponents', () => compareNumber('1e-5', '-1e5'), 1],
  ['another mixed signs', () => compareNumber('-1e-5', '1e5'), -1],
  ['equal with different representations', () => compareNumber('10e-1', '1'), 0],
  ['equal with decimals', () => compareNumber('0.1', '1e-1'), 0],
  ['compare strings with dots', () => compareNumber('1.23', '1.24'), -1],
  ['compare strings with dots reverse', () => compareNumber('1.24', '1.23'), 1],
  ['compare complex decimals', () => compareNumber('0.00123', '0.00124'), -1],
  ['compare very long numbers', () => compareNumber('12345678901234567890', '12345678901234567891'), -1],
  ['compare very long numbers neg', () => compareNumber('-12345678901234567890', '-12345678901234567891'), 1],
  ['exponent comparison with equal digits prefix', () => compareNumber('12e5', '12e4'), 1],
  ['exponent comparison with equal digits prefix rev', () => compareNumber('12e4', '12e5'), -1],
]

for (const [name, run, expected] of cases) {
  test(name, () => {
    if (expected && typeof expected === 'object' && 'throws' in expected) {
      const err = expected as { throws: string; message: string }
      expect(run).toThrow(err.message)
    } else {
      expect(run()).toEqual(expected)
    }
  })
}
