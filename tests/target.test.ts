import { describe, it, expect } from 'vitest'
import { maskSource, functionSpanAt, spanContains } from '../src/target.js'

describe('target', () => {
  it('maskSource keeps length and newlines for all five comment/string kinds', () => {
    const src = `// line comment\n/* block comment */\n'single' + "double" + \`template\``
    const masked = maskSource(src)
    expect(masked).toHaveLength(src.length)
    const srcLines = src.split('\n')
    const maskedLines = masked.split('\n')
    expect(maskedLines).toHaveLength(srcLines.length)
    for (let i = 0; i < srcLines.length; i++) {
      expect(maskedLines[i]).toHaveLength(srcLines[i]?.length ?? 0)
    }
  })

  it('braces inside line comment, block comment, single, double, template string are blanked', () => {
    const src = `// {\n/* { */\nconst s1 = '{';\nconst s2 = "}";\nconst s3 = \`{\`;`
    const masked = maskSource(src)
    expect(masked).not.toContain('{')
    expect(masked).not.toContain('}')
  })

  it('block comments, strings, template strings spanning multiple lines or with newlines/escapes/asterisks', () => {
    const src = `/* \n multi \n * / */\n'line\\\ncont'\n"line\\\ncont"\`line\\\ncont\``
    const masked = maskSource(src)
    expect(masked).toHaveLength(src.length)
  })

  it('escaped quote inside string does not end string', () => {
    const src = `const s = 'it\\'s { }';\nfunction foo() {}`
    const masked = maskSource(src)
    expect(masked).toContain('function')
    const span = functionSpanAt(src, 2)
    expect(span?.name).toBe('foo')
  })

  it('plain function over 3 lines gives name add and right start and end lines', () => {
    const src = `function add(\n  a: number,\n  b: number\n) {\n  return a + b;\n}`
    const span = functionSpanAt(src, 1)
    expect(span).toEqual({
      name: 'add',
      startLine: 1,
      endLine: 6,
      declaration: 'function add(',
    })
  })

  it('exported function with nested inner function covers outer and inner separately', () => {
    const src = `export function outer() {\n  function inner() {\n    return 1;\n  }\n  return inner();\n}`
    const outerSpan = functionSpanAt(src, 1)
    const innerSpan = functionSpanAt(src, 2)
    expect(outerSpan?.name).toBe('outer')
    expect(outerSpan?.startLine).toBe(1)
    expect(outerSpan?.endLine).toBe(6)

    expect(innerSpan?.name).toBe('inner')
    expect(innerSpan?.startLine).toBe(2)
    expect(innerSpan?.endLine).toBe(4)

    expect(spanContains(outerSpan!, 3)).toBe(true)
    expect(spanContains(innerSpan!, 3)).toBe(true)
  })

  it('parameters with default object and nested parentheses do not misinterpret internal braces as body', () => {
    const src = `function f(a = { x: (1 + 2) }, b: Array<(n: number) => void> = []) {\n  return a;\n}`
    const span = functionSpanAt(src, 1)
    expect(span?.name).toBe('f')
    expect(span?.startLine).toBe(1)
    expect(span?.endLine).toBe(3)
  })

  it('body containing strings with braces and comment with brace still ends on right line', () => {
    const src = `function g() {\n  const s = "{";\n  // }\n  return "}";\n}`
    const span = functionSpanAt(src, 1)
    expect(span?.endLine).toBe(5)
  })

  it('const arrow function gives name mul', () => {
    const src = `const mul = (a: number, b: number) => {\n  return a * b;\n};`
    const span = functionSpanAt(src, 1)
    expect(span?.name).toBe('mul')
  })

  it('let and var arrow functions and anonymous function assignment naming', () => {
    const src = `let letFn = () => {};\nvar varFn = () => {};\nconst anon = function() {};`
    expect(functionSpanAt(src, 1)?.name).toBe('letFn')
    expect(functionSpanAt(src, 2)?.name).toBe('varFn')
    expect(functionSpanAt(src, 3)?.name).toBe('anon')
  })

  it('class-style method line gives name parse', () => {
    const src = `class A {\n  parse(text: string) {\n    return text;\n  }\n}`
    const span = functionSpanAt(src, 2)
    expect(span?.name).toBe('parse')
  })

  it('generator function gives name gen', () => {
    const src = `export function* gen() {\n  yield 1;\n}`
    const span = functionSpanAt(src, 1)
    expect(span?.name).toBe('gen')
  })

  it('arrow function without block body gives undefined', () => {
    const src = `const f = (a: number) => a + 1;`
    const span = functionSpanAt(src, 1)
    expect(span).toBeUndefined()
  })

  it('declaration only gives undefined', () => {
    const src = `declare function x(a: number): void;`
    const span = functionSpanAt(src, 1)
    expect(span).toBeUndefined()
  })

  it('unclosed body, out of bounds line, 0, negative line give undefined', () => {
    const src = `function unclosed() {\n  return 1;`
    expect(functionSpanAt(src, 1)).toBeUndefined()
    expect(functionSpanAt(src, 0)).toBeUndefined()
    expect(functionSpanAt(src, -1)).toBeUndefined()
    expect(functionSpanAt(src, 10)).toBeUndefined()
  })

  it('line with no parenthesis after it gives undefined', () => {
    const src = `const x = 10;\nfunction noParen\n{}`
    expect(functionSpanAt(src, 2)).toBeUndefined()
  })

  it('semicolon before body open returns undefined', () => {
    const src = `function foo(a: number); {}`
    expect(functionSpanAt(src, 1)).toBeUndefined()
  })

  it('unclosed parenthesis or brace returns undefined', () => {
    const src = `function foo(a: number {\n  return 1;\n}`
    expect(functionSpanAt(src, 1)).toBeUndefined()

    const src2 = `function foo(a: number) {\n  return 1;`
    expect(functionSpanAt(src2, 1)).toBeUndefined()

    const src3 = `function foo(a: number) {`
    expect(functionSpanAt(src3, 1)).toBeUndefined()
  })

  it('unclosed comments or strings inside maskSource', () => {
    const src = `// unclosed line comment\n/* unclosed block\n'unclosed single\n"unclosed double\n\`unclosed template`
    const masked = maskSource(src)
    expect(masked).toHaveLength(src.length)
  })

  it('spanContains is true on both edges and false just outside', () => {
    const span = { name: 'test', startLine: 2, endLine: 4, declaration: 'function test() {' }
    expect(spanContains(span, 1)).toBe(false)
    expect(spanContains(span, 2)).toBe(true)
    expect(spanContains(span, 3)).toBe(true)
    expect(spanContains(span, 4)).toBe(true)
    expect(spanContains(span, 5)).toBe(false)
  })
})
