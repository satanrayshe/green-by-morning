import { describe, test, expect } from 'vitest'
import { parse } from '../src/parse.js'

const cases: Array<[string, () => unknown, unknown]> = [
 [
  "empty string",
  () => parse('""'),
  ""
 ],
 [
  "normal string",
  () => parse('"hello"'),
  "hello"
 ],
 [
  "escapes quote",
  () => parse('"\\""'),
  "\""
 ],
 [
  "escapes backslash",
  () => parse('"\\\\"'),
  "\\"
 ],
 [
  "escapes slash",
  () => parse('"\\/"'),
  "/"
 ],
 [
  "escapes b",
  () => parse('"\\b"'),
  "\b"
 ],
 [
  "escapes f",
  () => parse('"\\f"'),
  "\f"
 ],
 [
  "escapes n",
  () => parse('"\\n"'),
  "\n"
 ],
 [
  "escapes r",
  () => parse('"\\r"'),
  "\r"
 ],
 [
  "escapes t",
  () => parse('"\\t"'),
  "\t"
 ],
 [
  "unicode escape valid uppercase",
  () => parse('"\\u0041"'),
  "A"
 ],
 [
  "unicode escape valid lowercase",
  () => parse('"\\u0041"'.toLowerCase()),
  "A"
 ],
 [
  "unicode escape valid hex digits a-f A-F",
  () => parse('"\\u0aB9"'),
  "હ"
 ],
 [
  "unicode escape invalid non-hex",
  () => parse('"\\u004G"'),
  "Invalid unicode character '\\u004G' at position 1"
 ],
 [
  "unicode escape invalid too short",
  () => parse('"\\u004\"'),
  "Invalid unicode character '\\u004\"' at position 1"
 ],
 [
  "unicode escape incomplete at end",
  () => parse('"\\u00\"'),
  "Invalid unicode character '\\u00\"' at position 1"
 ],
 [
  "invalid escape character",
  () => parse('"\\x"'),
  "Invalid escape character '\\x' at position 1"
 ],
 [
  "invalid escape empty after backslash at end",
  () => parse('"\\"'),
  "End of string '\"' expected but reached end of input at position 3"
 ],
 [
  "control character newline raw",
  () => parse('"\n"'),
  "Invalid character '\n' at position 1"
 ],
 [
  "control character tab raw",
  () => parse('"\t"'),
  "Invalid character '\t' at position 1"
 ],
 [
  "control character null byte",
  () => parse('"\0"'),
  "Invalid character '\u0000' at position 1"
 ],
 [
  "unterminated string",
  () => parse('"abc'),
  "End of string '\"' expected but reached end of input at position 4"
 ],
 [
  "unterminated string with escape",
  () => parse('"abc\\"'),
  "End of string '\"' expected but reached end of input at position 6"
 ],
 [
  "extra chars after string",
  () => parse('"abc" extra'),
  "Expected end of input but got 'e' at position 6"
 ],
 [
  "empty input",
  () => parse(''),
  "JSON value expected but reached end of input at position 0"
 ],
 [
  "whitespace only",
  () => parse('   '),
  "JSON value expected but reached end of input at position 3"
 ],
 [
  "string spaces and symbols",
  () => parse('"hello world !@#$%^&*()-_=+[]{}|;:\',.<>?/~`"'),
  "hello world !@#$%^&*()-_=+[]{}|;:',.<>?/~`"
 ]
]

for (const [name, run, expected] of cases) {
  test(name, () => {
    if (typeof expected === 'string' && (
      name.includes('invalid') ||
      name.includes('unterminated') ||
      name.includes('extra') ||
      name.includes('whitespace') ||
      name.includes('control') ||
      name.includes('empty input') ||
      name.includes('unicode escape incomplete at end')
    )) {
      expect(run).toThrow(expected)
    } else {
      expect(run()).toEqual(expected)
    }
  })
}
