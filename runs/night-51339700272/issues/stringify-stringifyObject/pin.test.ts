import { describe, expect, test } from 'vitest'
import { stringify } from '../src/stringify.js'

const cases: Array<[string, () => unknown, unknown]> = [
  ['basic object', () => stringify({ a: 1 }), "{\"a\":1}"],
  ['empty object', () => stringify({}), "{}"],
  ['object with toJSON', () => stringify({ toJSON: () => ({ b: 2 }) }), "{\"b\":2}"],
  ['object with toJSON returning undefined', () => stringify({ toJSON: () => undefined }), "__undefined__"],
  ['object with replacer array whitelist', () => stringify({ a: 1, b: 2, c: 3 }, ['b', 'a', 'a']), "{\"b\":2,\"a\":1}"],
  ['object with replacer array empty', () => stringify({ a: 1 }, []), "{}"],
  ['object with replacer function', () => stringify({ a: 1, b: 2 }, (key, val) => (key === 'a' ? 99 : val)), "{\"a\":99,\"b\":2}"],
  ['object with space indentation', () => stringify({ a: 1 }, null, 2), "{\n  \"a\": 1\n}"],
  ['object with string space indentation', () => stringify({ a: 1 }, null, '\t'), "{\n\t\"a\": 1\n}"],
  ['object with multiple properties and space', () => stringify({ a: 1, b: 2 }, null, 2), "{\n  \"a\": 1,\n  \"b\": 2\n}"],
  ['object with undefined property value', () => stringify({ a: undefined, b: 2 }), "{\"b\":2}"],
  ['object with function property value', () => stringify({ a: () => {}, b: 2 }), "{\"b\":2}"],
  ['object with symbol property value', () => stringify({ a: Symbol('sym'), b: 2 }), "{\"b\":2}"],
  ['object property serializing to undefined', () => stringify({ a: { toJSON: () => undefined }, b: 2 }), "{\"b\":2}"],
  ['object with first property serialized to undefined', () => stringify({ a: undefined, b: 2 }), "{\"b\":2}"],
  ['object with multiple properties where first skipped', () => stringify({ a: undefined, b: 2 }, null, 2), "{\n  \"b\": 2\n}"],
  ['object with numberStringifiers throwing error if output invalid', () => stringify({ a: 123 }, null, undefined, [{ test: () => true, stringify: () => 123 as any }]), "Error"],
  ['object with numberStringifiers returning valid string', () => stringify({ a: 123 }, null, undefined, [{ test: () => true, stringify: () => '123' }]), "123"],
]

for (const [name, run, expected] of cases) {
  test(name, () => {
    if (expected === "Error") {
      expect(run).toThrow("Invalid JSON number: output of a number stringifier must be a string containing a JSON number (output: 123)")
    } else if (expected === "__undefined__") {
      expect(run()).toBeUndefined()
    } else {
      expect(run()).toEqual(expected)
    }
  })
}
