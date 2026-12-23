export interface FunctionSpan {
  name: string
  startLine: number
  endLine: number
  declaration: string
}

type StringMaskState = 'singleString' | 'doubleString' | 'templateString'
type MaskState = 'code' | 'lineComment' | 'blockComment' | StringMaskState

interface MaskStep {
  text: string
  nextState: MaskState
  advance: number
}

const QUOTE_TO_STATE: Record<string, StringMaskState> = {
  "'": 'singleString',
  '"': 'doubleString',
  '`': 'templateString',
}

const IGNORED_PAREN_NAMES = new Set(['function', 'if', 'for', 'while', 'switch', 'catch'])

function stepCode(ch: string, next: string | undefined): MaskStep {
  if (ch === '/' && next === '/') {
    return { text: '//', nextState: 'lineComment', advance: 2 }
  }
  if (ch === '/' && next === '*') {
    return { text: '/*', nextState: 'blockComment', advance: 2 }
  }
  const quoteState = QUOTE_TO_STATE[ch]
  if (quoteState !== undefined) {
    return { text: ch, nextState: quoteState, advance: 1 }
  }
  return { text: ch, nextState: 'code', advance: 1 }
}

function stepLineComment(ch: string): MaskStep {
  if (ch === '\n') {
    return { text: '\n', nextState: 'code', advance: 1 }
  }
  return { text: ' ', nextState: 'lineComment', advance: 1 }
}

function stepBlockComment(ch: string, next: string | undefined): MaskStep {
  if (ch === '*' && next === '/') {
    return { text: '  ', nextState: 'code', advance: 2 }
  }
  if (ch === '\n') {
    return { text: '\n', nextState: 'blockComment', advance: 1 }
  }
  return { text: ' ', nextState: 'blockComment', advance: 1 }
}

function stepString(ch: string, state: StringMaskState, quote: string): MaskStep {
  if (ch === '\\') {
    return { text: '  ', nextState: state, advance: 2 }
  }
  if (ch === quote) {
    return { text: quote, nextState: 'code', advance: 1 }
  }
  if (ch === '\n') {
    return { text: '\n', nextState: state, advance: 1 }
  }
  return { text: ' ', nextState: state, advance: 1 }
}

function stepMask(state: MaskState, ch: string, next: string | undefined): MaskStep {
  switch (state) {
    case 'code':
      return stepCode(ch, next)
    case 'lineComment':
      return stepLineComment(ch)
    case 'blockComment':
      return stepBlockComment(ch, next)
    case 'singleString':
      return stepString(ch, state, "'")
    case 'doubleString':
      return stepString(ch, state, '"')
    case 'templateString':
      return stepString(ch, state, '`')
  }
}

export function maskSource(source: string): string {
  let result = ''
  let state: MaskState = 'code'
  let i = 0

  while (i < source.length) {
    const ch = source.charAt(i)
    const next = source[i + 1]
    const step = stepMask(state, ch, next)
    result += step.text
    state = step.nextState
    i += step.advance
  }

  return result
}

function findMatchingParen(masked: string, openIndex: number): number {
  let depth = 0
  for (let i = openIndex; i < masked.length; i++) {
    const ch = masked.charAt(i)
    if (ch === '(') {
      depth++
    } else if (ch === ')') {
      depth--
      if (depth === 0) {
        return i
      }
    }
  }
  return -1
}

function findBodyOpen(masked: string, afterParenIndex: number): number {
  for (let i = afterParenIndex + 1; i < masked.length; i++) {
    const ch = masked.charAt(i)
    if (ch === ';') {
      return -1
    }
    if (ch === '{') {
      return i
    }
  }
  return -1
}

function findMatchingBrace(masked: string, openBraceIndex: number): number {
  let depth = 0
  for (let i = openBraceIndex; i < masked.length; i++) {
    const ch = masked.charAt(i)
    if (ch === '{') {
      depth++
    } else if (ch === '}') {
      depth--
      if (depth === 0) {
        return i
      }
    }
  }
  return -1
}

function identifierBeforeParen(decl: string, parenIdx: number): string | undefined {
  let end = parenIdx
  while (end > 0 && /\s/.test(decl.charAt(end - 1))) {
    end--
  }
  let start = end
  while (start > 0 && /[A-Za-z0-9_$]/.test(decl.charAt(start - 1))) {
    start--
  }
  while (start < end && /[0-9]/.test(decl.charAt(start))) {
    start++
  }
  if (start >= end) {
    return undefined
  }
  return decl.slice(start, end)
}

function extractParenName(decl: string): string | undefined {
  let pos = 0
  while (pos < decl.length) {
    const parenIdx = decl.indexOf('(', pos)
    if (parenIdx === -1) {
      return undefined
    }
    const name = identifierBeforeParen(decl, parenIdx)
    if (name !== undefined) {
      return IGNORED_PAREN_NAMES.has(name) ? undefined : name
    }
    pos = parenIdx + 1
  }
  return undefined
}

function extractFunctionName(decl: string): string {
  const fnMatch =
    /\bfunction\s*\*\s*([A-Za-z_$][A-Za-z0-9_$]*)/.exec(decl) ??
    /\bfunction\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(decl)
  if (fnMatch?.[1] !== undefined) {
    return fnMatch[1]
  }

  const varMatch = /\b(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/.exec(decl)
  if (varMatch?.[1] !== undefined) {
    return varMatch[1]
  }

  return extractParenName(decl) ?? 'anonymous'
}

function lineStartOffset(lines: string[], line: number): number {
  let offset = 0
  for (let l = 0; l < line - 1; l++) {
    offset += (lines[l]?.length ?? 0) + 1
  }
  return offset
}

function findBodyEndIndex(masked: string, openParenIdx: number): number {
  const closingParenIdx = findMatchingParen(masked, openParenIdx)
  if (closingParenIdx === -1) {
    return -1
  }
  const bodyOpenIdx = findBodyOpen(masked, closingParenIdx)
  if (bodyOpenIdx === -1) {
    return -1
  }
  return findMatchingBrace(masked, bodyOpenIdx)
}

function lineNumberAtIndex(text: string, index: number): number {
  let line = 1
  for (let i = 0; i < index; i++) {
    if (text.charAt(i) === '\n') {
      line++
    }
  }
  return line
}

export function functionSpanAt(source: string, line: number): FunctionSpan | undefined {
  if (line < 1) {
    return undefined
  }
  const lines = source.split('\n')
  const rawLine = lines[line - 1]
  if (rawLine === undefined) {
    return undefined
  }

  const masked = maskSource(source)
  const maskedLines = masked.split('\n')
  const targetMaskedLine = maskedLines[line - 1]
  if (targetMaskedLine === undefined) {
    return undefined
  }

  const parenIdx = targetMaskedLine.indexOf('(')
  if (parenIdx === -1) {
    return undefined
  }

  const offset = lineStartOffset(maskedLines, line)
  const closingBraceIdx = findBodyEndIndex(masked, offset + parenIdx)
  if (closingBraceIdx === -1) {
    return undefined
  }

  const declaration = rawLine.trim()
  return {
    name: extractFunctionName(declaration),
    startLine: line,
    endLine: lineNumberAtIndex(masked, closingBraceIdx),
    declaration,
  }
}

export function spanContains(span: FunctionSpan, line: number): boolean {
  return line >= span.startLine && line <= span.endLine
}
