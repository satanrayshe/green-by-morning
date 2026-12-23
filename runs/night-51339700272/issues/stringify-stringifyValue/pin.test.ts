import { describe, test, expect } from 'vitest'
import { stringify } from '../src/stringify.js'
import { LosslessNumber } from '../src/LosslessNumber.js'

const cases: Array<[string, () => unknown, any]> = [
 [
  "numberStringifiers match valid string",
  () => stringify(10, null, undefined, [{
    test: (v) => v === 10,
    stringify: (v) => '10'
  }]),
  "10"
 ],
 [
  "numberStringifiers non-string output throws",
  () => stringify(10, null, undefined, [{
    test: (v) => v === 10,
    stringify: (v) => 10 as any
  }]),
  {
   throws: "Error",
   message: "Invalid JSON number: output of a number stringifier must be a string containing a JSON number (output: 10)"
  }
 ],
 [
  "numberStringifiers invalid number string throws",
  () => stringify(10, null, undefined, [{
    test: (v) => v === 10,
    stringify: (v) => 'abc'
  }]),
  {
   throws: "Error",
   message: "Invalid JSON number: output of a number stringifier must be a string containing a JSON number (output: abc)"
  }
 ],
 [
  "numberStringifiers no match falls through",
  () => stringify(10, null, undefined, [{
    test: (v) => v === 99,
    stringify: (v) => '99'
  }]),
  "10"
 ],
 [
  "string primitive",
  () => stringify('hello'),
  "\"hello\""
 ],
 [
  "number finite",
  () => stringify(42),
  "42"
 ],
 [
  "number NaN",
  () => stringify(NaN),
  "null"
 ],
 [
  "number Infinity",
  () => stringify(Infinity),
  "null"
 ],
 [
  "boolean true",
  () => stringify(true),
  "true"
 ],
 [
  "boolean false",
  () => stringify(false),
  "false"
 ],
 [
  "null value",
  () => stringify(null),
  "null"
 ],
 [
  "instance of Date",
  () => stringify(new Date(0)),
  "\"1970-01-01T00:00:00.000Z\""
 ],
 [
  "instance of Boolean",
  () => stringify(new Boolean(true)),
  "true"
 ],
 [
  "instance of Number",
  () => stringify(new Number(123)),
  "123"
 ],
 [
  "instance of String",
  () => stringify(new String('test')),
  "\"test\""
 ],
 [
  "lossless number",
  () => stringify(new LosslessNumber('12345678901234567890')),
  "12345678901234567890"
 ],
 [
  "bigint value",
  () => stringify(10n),
  "10"
 ],
 [
  "empty array",
  () => stringify([]),
  "[]"
 ],
 [
  "non-empty array",
  () => stringify([1, 2]),
  "[1,2]"
 ],
 [
  "plain object",
  () => stringify({ a: 1 }),
  "{\"a\":1}"
 ],
 [
  "undefined primitive",
  () => stringify(undefined),
  undefined
 ],
 [
  "function value",
  () => stringify(() => {}),
  undefined
 ],
 [
  "array with space",
  () => stringify([1, 2], null, 2),
  "[\n  1,\n  2\n]"
 ],
 [
  "object with space",
  () => stringify({ a: 1 }, null, 2),
  "{\n  \"a\": 1\n}"
 ],
 [
  "replacer function",
  () => stringify({ a: 1, b: 2 }, (k, v) => (k === 'a' ? 10 : v)),
  "{\"a\":10,\"b\":2}"
 ],
 [
  "replacer function returns undefined (omits property)",
  () => stringify({ a: 1, b: 2 }, (k, v) => (k === 'a' ? undefined : v)),
  "{\"b\":2}"
 ],
 [
  "replacer function called on root",
  () => stringify(42, (k, v) => (k === '' ? 100 : v)),
  "100"
 ],
 [
  "array replacer filtering",
  () => stringify({ a: 1, b: 2 }, ['a']),
  "{\"a\":1}"
 ],
 [
  "array replacer with array value",
  () => stringify([1, 2], ['0']),
  "[1,2]"
 ],
 [
  "object with undefined property value",
  () => stringify({ a: undefined }),
  "{}"
 ],
 [
  "object with symbol property",
  () => stringify({ [Symbol('sym')]: 1 }),
  "{}"
 ],
 [
  "nested objects and arrays",
  () => stringify({ arr: [ { x: 1 } ] }),
  "{\"arr\":[{\"x\":1}]}"
 ],
 [
  "space as string",
  () => stringify([1], null, '\t'),
  "[\n\t1\n]"
 ],
 [
  "space number capped at 10",
  () => stringify([1], null, 15),
  "[\n          1\n]"
 ],
 [
  "space number less than 1",
  () => stringify([1], null, 0),
  "[1]"
 ],
 [
  "object toJSON method present and returns value",
  () => stringify({ toJSON: () => 'custom' }),
  "\"custom\""
 ],
 [
  "object toJSON method returns object",
  () => stringify({ toJSON: () => ({ x: 1 }) }),
  "{\"x\":1}"
 ],
 [
  "cyclic object structure throws",
  () => {
    const obj: any = {}
    obj.self = obj
    return stringify(obj)
  },
  {
   throws: "RangeError",
   message: "Maximum call stack size exceeded"
  }
 ],
 [
  "stringified undefined inside array becomes null",
  () => stringify([undefined]),
  "[null]"
 ],
 [
  "stringified function inside array becomes null",
  () => stringify([() => {}]),
  "[null]"
 ],
 [
  "stringified symbol inside array becomes null",
  () => stringify([Symbol('sym')]),
  "[null]"
 ],
 [
  "object with null prototype",
  () => stringify(Object.assign(Object.create(null), { a: 1 })),
  "{\"a\":1}"
 ],
 [
  "number stringifier matching object or array",
  () => stringify([10], null, undefined, [{
    test: (v) => Array.isArray(v),
    stringify: () => '[100]'
  }]),
  {
   throws: "Error",
   message: "Invalid JSON number: output of a number stringifier must be a string containing a JSON number (output: [100])"
  }
 ],
 [
  "replacer array as Number/String instances",
  () => stringify({ '1': 'a', '2': 'b' }, [new Number(1) as any]),
  "{\"1\":\"a\"}"
 ],
 [
  "replacer function returning NaN or Infinity",
  () => stringify({ a: 1 }, () => NaN),
  "null"
 ],
 [
  "string value with special characters",
  () => stringify('hello\nworld\t\"\\'),
  "\"hello\\nworld\\t\\\"\\\\\""
 ],
 [
  "boolean boxed false",
  () => stringify(new Boolean(false)),
  "false"
 ],
 [
  "number boxed zero",
  () => stringify(new Number(0)),
  "0"
 ],
 [
  "string boxed empty",
  () => stringify(new String('')),
  "\"\""
 ],
 [
  "date invalid",
  () => stringify(new Date(NaN)),
  "null"
 ]
]

for (const [name, run, expected] of cases) {
  test(name, () => {
    if (expected && typeof expected === 'object' && 'throws' in expected) {
      expect(run).toThrow(expected.message)
    } else {
      expect(run()).toEqual(expected === '__undefined__' ? undefined : expected)
    }
  })
}
