import { describe, expect, test } from 'vitest'
import { compareNumber } from '../src/utils.js'

const cases: Array<[string, () => unknown, unknown]> = [
  ['equal values', () => compareNumber('123', '123'), 0],
  ['different signs', () => compareNumber('-10', '10'), -1],
  ['both negative', () => compareNumber('-10', '-20'), 1],
  ['both positive', () => compareNumber('10', '20'), -1],
  ['a is zero', () => compareNumber('0', '10'), -1],
  ['b is zero', () => compareNumber('10', '0'), 1],
  ['both zero', () => compareNumber('0', '0'), 0],
  ['a has higher exponent', () => compareNumber('1e10', '1e5'), 1],
  ['b has higher exponent', () => compareNumber('1e5', '1e10'), -1],
  ['same exponent, higher digits', () => compareNumber('20', '10'), 1],
  ['same exponent, lower digits', () => compareNumber('10', '20'), -1],
  ['a is negative with smaller magnitude', () => compareNumber('-5', '-10'), 1],
  ['a is negative with larger magnitude', () => compareNumber('-10', '-5'), -1],
  ['large exponent positive', () => compareNumber('1e+100', '1e+99'), 1],
  ['large exponent negative', () => compareNumber('1e-100', '1e-99'), -1],
  ['decimals equal', () => compareNumber('1.23', '1.23'), 0],
  ['decimals different', () => compareNumber('1.24', '1.23'), 1],
  ['one with decimal, one without', () => compareNumber('10', '10.0'), 0],
  ['leading zeros', () => compareNumber('0010', '10'), 0],
  ['trailing zeros in decimal', () => compareNumber('1.200', '1.2'), 0],
  ['scientific notation with dot', () => compareNumber('1.23e+5', '123000'), 0],
  ['scientific notation with capital E', () => compareNumber('1E5', '100000'), 0],
  ['complex exponent', () => compareNumber('5.5e-2', '5.6e-2'), -1],
  ['zero in various formats', () => compareNumber('0.000', '-0'), 0],
  ['invalid input a', () => compareNumber('abc', '10'), 'SyntaxError'],
  ['invalid input b', () => compareNumber('10', 'def'), 'SyntaxError'],
  ['large number comparison', () => compareNumber('999999999999999999', '1000000000000000000'), -1],
  ['very small negative', () => compareNumber('-0.0000000000000001', '-0.0000000000000002'), 1],
  ['very small positive', () => compareNumber('0.0000000000000002', '0.0000000000000001'), 1],
  ['a sign - b sign +', () => compareNumber('-0', '0'), 0],
  ['a sign + b sign -', () => compareNumber('0', '-0'), 0],
  ['both negative large', () => compareNumber('-1e20', '-1e21'), 1],
  ['a larger exponent, negative signs', () => compareNumber('-1e20', '-1e10'), -1],
  ['a smaller exponent, negative signs', () => compareNumber('-1e10', '-1e20'), 1],
  ['digits length test 1', () => compareNumber('12345', '1234'), 1],
  ['digits length test 2', () => compareNumber('1234', '12345'), -1],
  ['same digits, different exponent', () => compareNumber('123e5', '123e4'), 1],
  ['different sign, same digits, same exponent', () => compareNumber('123', '-123'), 1],
  ['a negative, b positive', () => compareNumber('-100', '100'), -1],
  ['a positive, b negative', () => compareNumber('100', '-100'), 1],
  ['zero and 1', () => compareNumber('0', '1'), -1],
  ['zero and -1', () => compareNumber('0', '-1'), 1],
  ['1 and 0', () => compareNumber('1', '0'), 1],
  ['-1 and 0', () => compareNumber('-1', '0'), -1],
  ['identical strings', () => compareNumber('1.2345e+10', '1.2345e+10'), 0],
  ['different strings, same value', () => compareNumber('1.2345e+10', '12345000000'), 0],
  ['exponent sign +', () => compareNumber('1e+5', '100000'), 0],
  ['exponent sign -', () => compareNumber('1e-5', '0.00001'), 0],
  ['extra zeros in exponent', () => compareNumber('1e005', '100000'), 0],
  ['negative exponent', () => compareNumber('1e-2', '0.01'), 0],
]

for (const [name, run, expected] of cases) {
  test(name, () => {
    if (expected === 'SyntaxError') {
      expect(run).toThrow()
    } else {
      expect(run()).toEqual(expected)
    }
  })
}
