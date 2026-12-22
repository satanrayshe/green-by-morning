import { describe, expect, test } from 'vitest'
import { stringify } from '../src/stringify.js'

const cases: Array<[string, () => unknown, unknown]> = [
  ['empty array', () => stringify([]), '[]'],
  ['simple array', () => stringify([1, 2, 3]), '[1,2,3]'],
  ['array with null', () => stringify([1, null, 3]), '[1,null,3]'],
  ['array with undefined', () => stringify([1, undefined, 3]), '[1,null,3]'],
  ['array with function', () => stringify([1, () => {}, 3]), '[1,null,3]'],
  ['array with symbol', () => stringify([1, Symbol('test'), 3]), '[1,null,3]'],
  ['nested arrays', () => stringify([1, [2, 3], 4]), '[1,[2,3],4]'],
  ['array with indent 2', () => stringify([1, 2, 3], null, 2), '[\n  1,\n  2,\n  3\n]'],
  ['array with indent string', () => stringify([1, 2, 3], null, '--'), '[\n--1,\n--2,\n--3\n]'],
  ['array with replacer function', () => stringify([1, 2, 3], (key, value) => (value === 2 ? 20 : value)), '[1,20,3]'],
  ['array with replacer array', () => stringify([{ a: 1 }, { a: 2 }], ['a']), '[{"a":1},{"a":2}]'],
  ['array with BigInt', () => stringify([1n, 2n]), '[1,2]'],
  ['array with complex objects', () => stringify([{ a: 1 }, [2, 3], 'string']), '[{"a":1},[2,3],"string"]'],
  ['empty array with indent', () => stringify([], null, 2), '[]'],
  ['array of mixed types', () => stringify([1, 'a', true, null, undefined, [1], { a: 1 }]), '[1,"a",true,null,null,[1],{"a":1}]'],
  ['long array', () => stringify(Array.from({ length: 15 }, (_, i) => i)), '[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14]'],
  ['array with very long indent', () => stringify([1], null, '01234567890123456789'), '[\n01234567891\n]'],
  ['array with negative indent', () => stringify([1], null, -5), '[1]'],
  ['array with NaN indent', () => stringify([1], null, NaN), '[1]'],
  ['array with function replacer changing index', () => stringify([1, 2], (key, value) => (key === '0' ? 99 : value)), '[99,2]'],
  ['array with replacer returning undefined', () => stringify([1, 2], (key, value) => (key === '0' ? undefined : value)), '[null,2]'],
  ['nested array with indent', () => stringify([1, [2, [3]]], null, 2), '[\n  1,\n  [\n    2,\n    [\n      3\n    ]\n  ]\n]'],
  ['array with symbol and null', () => stringify([Symbol('a'), null]), '[null,null]'],
  ['array with function and undefined', () => stringify([() => {}, undefined]), '[null,null]'],
  ['array with date', () => stringify([new Date(0)]), '["1970-01-01T00:00:00.000Z"]'],
  ['array with custom toJSON', () => stringify([{ toJSON: () => 'custom' }]), '["custom"]'],
  ['array with object', () => stringify([{ a: 1 }]), '[{"a":1}]'],
  ['array with multiple objects', () => stringify([{ a: 1 }, { b: 2 }]), '[{"a":1},{"b":2}]'],
  ['array with multiple identical objects', () => stringify([{ a: 1 }, { a: 1 }]), '[{"a":1},{"a":1}]'],
  ['array of arrays with replacer', () => stringify([[1], [2]], (key, value) => (Array.isArray(value) ? value.map(v => v * 10) : value)), '[10,20]'],
  ['array with non-array replacer', () => stringify([1], (key, value) => value), '[1]'],
  ['array with replacer accessing array', () => stringify([1, 2], function(this: any, key: string, value: unknown) {
      if (Array.isArray(this)) return value;
      return value;
  }), '[1,2]'],
  ['array with large number', () => stringify([12345678901234567890]), '[12345678901234567000]'],
  ['array with infinity', () => stringify([Infinity]), '[null]'],
  ['array with negative infinity', () => stringify([-Infinity]), '[null]'],
  ['array with NaN', () => stringify([NaN]), '[null]'],
  ['array with boolean true', () => stringify([true]), '[true]'],
  ['array with boolean false', () => stringify([false]), '[false]'],
  ['array with empty string', () => stringify(['']), '[""]'],
  ['array with string', () => stringify(['a']), '["a"]'],
  ['array with characters', () => stringify(['\n\t\r']), '["\\n\\t\\r"]'],
  ['array with special characters', () => stringify(['"\\/']), '["\\"\\\\/"]'],
  ['array with Unicode', () => stringify(['\u0000\u001f']), '["\\u0000\\u001f"]'],
  ['array with many items', () => stringify(Array.from({ length: 100 }, (_, i) => i)), '[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,96,97,98,99]'],
  ['array with nested objects and replacer', () => stringify([{ a: 1, b: 2 }], ['a']), '[{"a":1}]'],
  ['array with replacer returning null', () => stringify([1], () => null), 'null'],
  ['array with replacer returning 0', () => stringify([1], () => 0), '0'],
  ['array with replacer returning false', () => stringify([1], () => false), 'false'],
  ['array with replacer returning empty string', () => stringify([1], () => ''), '""'],
  ['array with deeply nested structure', () => stringify([[[[[1]]]]], null, 1), '[\n [\n  [\n   [\n    [\n     1\n    ]\n   ]\n  ]\n ]\n]'],
]

for (const [name, run, expected] of cases) {
  test(name, () => {
    expect(run()).toEqual(expected)
  })
}
