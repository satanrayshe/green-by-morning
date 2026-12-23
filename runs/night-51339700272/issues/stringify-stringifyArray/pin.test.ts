import { describe, test, expect } from 'vitest'
import { stringify } from '../src/stringify.js'

const cases: Array<[string, () => unknown, unknown]> = [
  [
   "empty array, no space",
   () => stringify([]),
   "[]"
  ],
  [
   "empty array, with space",
   () => stringify([], null, 2),
   "[]"
  ],
  [
   "array with numbers, no space",
   () => stringify([1, 2, 3]),
   "[1,2,3]"
  ],
  [
   "array with numbers, with space",
   () => stringify([1, 2, 3], null, 2),
   "[\n  1,\n  2,\n  3\n]"
  ],
  [
   "array with undefined and function",
   () => stringify([undefined, function() {}, Symbol('test')]),
   "[null,null,null]"
  ],
  [
   "array with replacer function",
   () => stringify([10, 20], (key, val) => typeof val === 'number' ? val * 2 : val),
   "[20,40]"
  ],
  [
   "array with toJSON returning undefined",
   () => stringify([{ toJSON: () => undefined }]),
   "[null]"
  ],
  [
   "nested array",
   () => stringify([[1, 2], [3, 4]], null, 2),
   "[\n  [\n    1,\n    2\n  ],\n  [\n    3,\n    4\n  ]\n]"
  ],
  [
   "mixed array primitives",
   () => stringify(['hello', true, false, null], null, '  '),
   "[\n  \"hello\",\n  true,\n  false,\n  null\n]"
  ],
  [
   "array with infinity",
   () => stringify([Infinity, -Infinity, NaN]),
   "[null,null,null]"
  ],
  [
   "array with number stringifier",
   () => stringify([123], null, undefined, [{ test: (v) => typeof v === 'number', stringify: (v) => String(v) }]),
   "[123]"
  ],
  [
   "array with replacer calls recording",
   () => {
    const calls: Array<any> = []
    const res = stringify([10], function(key, val) {
      calls.push({ thisIsArray: Array.isArray(this), key, val })
      return val
    })
    return { res, calls }
  },
   {
    "res": "[10]",
    "calls": [
     {
      "thisIsArray": false,
      "key": "",
      "val": [
       10
      ]
     },
     {
      "thisIsArray": true,
      "key": "0",
      "val": 10
     }
    ]
   }
  ],
  [
   "single element array no space",
   () => stringify([42]),
   "[42]"
  ],
  [
   "single element array with space",
   () => stringify([42], null, 2),
   "[\n  42\n]"
  ],
  [
   "multiple elements space trailing newline",
   () => stringify([1, 2], null, 2),
   "[\n  1,\n  2\n]"
  ],
  [
   "array with objects",
   () => stringify([{ a: 1 }, { b: 2 }], null, 2),
   "[\n  {\n    \"a\": 1\n  },\n  {\n    \"b\": 2\n  }\n]"
  ],
  [
   "array with undefined items",
   () => stringify([undefined]),
   "[null]"
  ],
  [
   "array replacer doubles values",
   () => stringify([1, 2, 3], (k, v) => typeof v === 'number' ? v * 10 : v),
   "[10,20,30]"
  ],
  [
   "array containing Date",
   () => stringify([new Date('2020-01-01T00:00:00.000Z')]),
   "[\"2020-01-01T00:00:00.000Z\"]"
  ],
  [
   "array containing bigint",
   () => stringify([123n]),
   "[123]"
  ],
  [
   "array with falsy values",
   () => stringify([0, false, null, '', NaN]),
   "[0,false,null,\"\",null]"
  ],
  [
   "array with space length 15",
   () => stringify([1], null, '123456789012345'),
   "[\n12345678901\n]"
  ],
  [
   "array with negative space",
   () => stringify([1], null, -5),
   "[1]"
  ],
  [
   "array with null replacer",
   () => stringify([1, 2], null, 2),
   "[\n  1,\n  2\n]"
  ],
  [
   "array with undefined replacer",
   () => stringify([1, 2], undefined, 2),
   "[\n  1,\n  2\n]"
  ],
  [
   "array with boxed boolean",
   () => stringify([new Boolean(true)]),
   "[true]"
  ],
  [
   "array with boxed number",
   () => stringify([new Number(10)]),
   "[10]"
  ],
  [
   "array with boxed string",
   () => stringify([new String('abc')]),
   "[\"abc\"]"
  ],
  [
   "array replacer returning undefined",
   () => stringify([1, 2], (k, v) => v === 1 ? undefined : v),
   "[null,2]"
  ],
  [
   "array containing empty object",
   () => stringify([{}]),
   "[{}]"
  ],
  [
   "array containing empty array",
   () => stringify([[]]),
   "[[]]"
  ],
  [
   "deeply nested arrays with space",
   () => stringify([[[1]]], null, 1),
   "[\n [\n  [\n   1\n  ]\n ]\n]"
  ],
  [
   "array mixed null and undefined",
   () => stringify([null, undefined]),
   "[null,null]"
  ],
  [
   "array replacer context check",
   () => {
    let contextVal: any
    stringify([5], function(k, v) {
      contextVal = this
      return v
    })
    return { contextIsArray: Array.isArray(contextVal) }
  },
   {
    "contextIsArray": true
   }
  ],
  [
   "array replacer index check",
   () => {
    const keys: string[] = []
    stringify([10, 20], (k, v) => {
      keys.push(k)
      return v
    })
    return keys
  },
   [
    "",
    "0",
    "1"
   ]
  ],
  [
   "array space 1 multi items",
   () => stringify([1, 2], null, 1),
   "[\n 1,\n 2\n]"
  ],
  [
   "array 5 items no space",
   () => stringify([1, 2, 3, 4, 5]),
   "[1,2,3,4,5]"
  ],
  [
   "array 5 items with space",
   () => stringify([1, 2, 3, 4, 5], null, 2),
   "[\n  1,\n  2,\n  3,\n  4,\n  5\n]"
  ],
  [
   "array with object containing null",
   () => stringify([{ a: null }]),
   "[{\"a\":null}]"
  ],
  [
   "number stringifiers non-matching",
   () => stringify([123], null, undefined, [{ test: (v) => typeof v === 'string', stringify: (v) => '1' }]),
   "[123]"
  ],
  [
   "array containing false",
   () => stringify([false], null, 2),
   "[\n  false\n]"
  ],
  [
   "array containing zero",
   () => stringify([0], null, 2),
   "[\n  0\n]"
  ],
  [
   "array containing empty string",
   () => stringify([''], null, 2),
   "[\n  \"\"\n]"
  ],
  [
   "array replacer returning object",
   () => stringify([1], (k, v) => k === '0' ? { x: 1 } : v),
   "[{\"x\":1}]"
  ],
  [
   "array with object toJSON string",
   () => stringify([{ toJSON: () => 'custom' }]),
   "[\"custom\"]"
  ],
  [
   "array with object toJSON number",
   () => stringify([{ toJSON: () => 123 }]),
   "[123]"
  ],
  [
   "array with object toJSON null",
   () => stringify([{ toJSON: () => null }]),
   "[null]"
  ],
  [
   "array with object toJSON array",
   () => stringify([{ toJSON: () => [1, 2] }]),
   "[[1,2]]"
  ],
  [
   "array with object toJSON object",
   () => stringify([{ toJSON: () => ({ a: 1 }) }]),
   "[{\"a\":1}]"
  ],
  [
   "nested array with replacer",
   () => stringify([[1, 2]], (k, v) => typeof v === 'number' ? v + 1 : v, 2),
   "[\n  [\n    2,\n    3\n  ]\n]"
  ]
]

describe('stringifyArray pins', () => {
  for (const [name, run, expected] of cases) {
    test(name, () => {
      expect(run()).toEqual(expected)
    })
  }

  test('number stringifier invalid return throws', () => {
    expect(() => stringify([123], null, undefined, [{ test: () => true, stringify: () => 123 as any }])).toThrow(
      "Invalid JSON number: output of a number stringifier must be a string containing a JSON number (output: 123)"
    )
  })

  test('number stringifier invalid number string throws', () => {
    expect(() => stringify([123], null, undefined, [{ test: () => true, stringify: () => 'abc' }])).toThrow(
      "Invalid JSON number: output of a number stringifier must be a string containing a JSON number (output: abc)"
    )
  })
})
