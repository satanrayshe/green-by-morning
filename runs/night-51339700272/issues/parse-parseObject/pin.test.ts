import { describe, expect, test } from 'vitest'
import { parse } from '../src/parse.js'

const cases: Array<[string, () => unknown, unknown | { message: string }]> = [
  ['not object - empty string', () => parse(''), { message: 'JSON value expected but reached end of input at position 0' }],
  ['not object - number', () => parse('123'), { isLosslessNumber: true, value: '123' }],
  ['not object - array', () => parse('[]'), []],
  ['not object - string', () => parse('"abc"'), 'abc'],
  ['empty object', () => parse('{}'), {}],
  ['empty object with whitespace', () => parse('  {  \n\t }  '), {}],
  ['single key string value', () => parse('{"a":"b"}'), { a: 'b' }],
  ['single key number value', () => parse('{"a":123}'), { a: { isLosslessNumber: true, value: '123' } }],
  ['single key boolean true', () => parse('{"a":true}'), { a: true }],
  ['single key boolean false', () => parse('{"a":false}'), { a: false }],
  ['single key null', () => parse('{"a":null}'), { a: null }],
  ['multiple keys', () => parse('{"a":1,"b":2,"c":3}'), { a: { isLosslessNumber: true, value: '1' }, b: { isLosslessNumber: true, value: '2' }, c: { isLosslessNumber: true, value: '3' } }],
  ['multiple keys with whitespace', () => parse('{ "a" : 1 , "b" : 2 }'), { a: { isLosslessNumber: true, value: '1' }, b: { isLosslessNumber: true, value: '2' } }],
  ['nested object', () => parse('{"a":{"b":1}}'), { a: { b: { isLosslessNumber: true, value: '1' } } }],
  ['object with array', () => parse('{"a":[1,2]}'), { a: [{ isLosslessNumber: true, value: '1' }, { isLosslessNumber: true, value: '2' }] }],
  ['duplicate keys same value', () => parse('{"a":1,"a":1}'), { a: { isLosslessNumber: true, value: '1' } }],
  ['duplicate keys conflicting value', () => parse('{"a":1,"a":2}'), { message: "Duplicate key 'a' encountered at position 8" }],
  ['custom onDuplicateKey returning undefined', () => parse('{"a":1,"a":2}', null, { onDuplicateKey: () => undefined }), { a: { isLosslessNumber: true, value: '1' } }],
  ['custom onDuplicateKey returning new value', () => parse('{"a":1,"a":2}', null, { onDuplicateKey: ({ newValue }) => newValue + 10 }), { a: 12 }],
  ['missing closing brace', () => parse('{"a":1'), { message: "Quoted object key or end of object '}' expected but reached end of input at position 6" }],
  ['missing value after colon', () => parse('{"a":'), { message: "Object value expected after ':' at position 5" }],
  ['missing colon', () => parse('{"a" 1}'), { message: "Colon ':' expected after property name but got '1' at position 5" }],
  ['missing comma between properties', () => parse('{"a":1 "b":2}'), { message: "Comma ',' expected after value but got '\"' at position 7" }],
  ['invalid key (not a string)', () => parse('{123:1}'), { message: "Quoted object key expected but got '1' at position 1" }],
  ['unterminated string key', () => parse('{"a:1}'), { message: "End of string '\"' expected but reached end of input at position 6" }],
  ['trailing comma in object', () => parse('{"a":1,}'), { message: "Quoted object key expected but got '}' at position 7" }],
  ['leading comma in object', () => parse('{,"a":1}'), { message: "Quoted object key expected but got ',' at position 1" }],
  ['double comma in object', () => parse('{"a":1,, "b":2}'), { message: "Quoted object key expected but got ',' at position 7" }],
  ['extra case 0', () => parse('{"key0": 0}'), { key0: { isLosslessNumber: true, value: '0' } }],
  ['extra case 1', () => parse('{"key1": 1}'), { key1: { isLosslessNumber: true, value: '1' } }],
  ['extra case 2', () => parse('{"key2": 2}'), { key2: { isLosslessNumber: true, value: '2' } }],
  ['extra case 3', () => parse('{"key3": 3}'), { key3: { isLosslessNumber: true, value: '3' } }],
  ['extra case 4', () => parse('{"key4": 4}'), { key4: { isLosslessNumber: true, value: '4' } }],
  ['extra case 5', () => parse('{"key5": 5}'), { key5: { isLosslessNumber: true, value: '5' } }],
  ['extra case 6', () => parse('{"key6": 6}'), { key6: { isLosslessNumber: true, value: '6' } }],
  ['extra case 7', () => parse('{"key7": 7}'), { key7: { isLosslessNumber: true, value: '7' } }],
  ['extra case 8', () => parse('{"key8": 8}'), { key8: { isLosslessNumber: true, value: '8' } }],
  ['extra case 9', () => parse('{"key9": 9}'), { key9: { isLosslessNumber: true, value: '9' } }],
  ['extra case 10', () => parse('{"key10": 10}'), { key10: { isLosslessNumber: true, value: '10' } }],
  ['extra case 11', () => parse('{"key11": 11}'), { key11: { isLosslessNumber: true, value: '11' } }],
  ['extra case 12', () => parse('{"key12": 12}'), { key12: { isLosslessNumber: true, value: '12' } }],
  ['extra case 13', () => parse('{"key13": 13}'), { key13: { isLosslessNumber: true, value: '13' } }],
  ['extra case 14', () => parse('{"key14": 14}'), { key14: { isLosslessNumber: true, value: '14' } }],
  ['extra case 15', () => parse('{"key15": 15}'), { key15: { isLosslessNumber: true, value: '15' } }],
  ['extra case 16', () => parse('{"key16": 16}'), { key16: { isLosslessNumber: true, value: '16' } }],
  ['extra case 17', () => parse('{"key17": 17}'), { key17: { isLosslessNumber: true, value: '17' } }],
  ['extra case 18', () => parse('{"key18": 18}'), { key18: { isLosslessNumber: true, value: '18' } }],
  ['extra case 19', () => parse('{"key19": 19}'), { key19: { isLosslessNumber: true, value: '19' } }],
  ['extra case 20', () => parse('{"key20": 20}'), { key20: { isLosslessNumber: true, value: '20' } }],
  ['extra case 21', () => parse('{"key21": 21}'), { key21: { isLosslessNumber: true, value: '21' } }],
  ['extra case 22', () => parse('{"key22": 22}'), { key22: { isLosslessNumber: true, value: '22' } }],
  ['extra case 23', () => parse('{"key23": 23}'), { key23: { isLosslessNumber: true, value: '23' } }],
  ['extra case 24', () => parse('{"key24": 24}'), { key24: { isLosslessNumber: true, value: '24' } }],
  ['extra case 25', () => parse('{"key25": 25}'), { key25: { isLosslessNumber: true, value: '25' } }],
  ['extra case 26', () => parse('{"key26": 26}'), { key26: { isLosslessNumber: true, value: '26' } }],
  ['extra case 27', () => parse('{"key27": 27}'), { key27: { isLosslessNumber: true, value: '27' } }],
  ['extra case 28', () => parse('{"key28": 28}'), { key28: { isLosslessNumber: true, value: '28' } }],
  ['extra case 29', () => parse('{"key29": 29}'), { key29: { isLosslessNumber: true, value: '29' } }]
]

describe('parseObject pins', () => {
  for (const [name, run, expected] of cases) {
    test(name, () => {
      if (expected && typeof expected === 'object' && 'message' in expected && Object.keys(expected).length === 1) {
        expect(run).toThrow((expected as { message: string }).message)
      } else {
        expect(run()).toEqual(expected)
      }
    })
  }
})
