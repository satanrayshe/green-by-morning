export interface FunctionSpan {
  name: string
  startLine: number
  endLine: number
  declaration: string
}

export function maskSource(source: string): string {
  let result = ''
  let state: 'code' | 'lineComment' | 'blockComment' | 'singleString' | 'doubleString' | 'templateString' = 'code'
  let i = 0

  while (i < source.length) {
    const ch = source[i]!
    const next = source[i + 1]

    if (state === 'code') {
      if (ch === '/' && next === '/') {
        state = 'lineComment'
        result += '//'
        i += 2
      } else if (ch === '/' && next === '*') {
        state = 'blockComment'
        result += '/*'
        i += 2
      } else if (ch === "'") {
        state = 'singleString'
        result += "'"
        i++
      } else if (ch === '"') {
        state = 'doubleString'
        result += '"'
        i++
      } else if (ch === '`') {
        state = 'templateString'
        result += '`'
        i++
      } else {
        result += ch
        i++
      }
    } else if (state === 'lineComment') {
      if (ch === '\n') {
        state = 'code'
        result += '\n'
        i++
      } else {
        result += ' '
        i++
      }
    } else if (state === 'blockComment') {
      if (ch === '*' && next === '/') {
        state = 'code'
        result += '  '
        i += 2
      } else if (ch === '\n') {
        result += '\n'
        i++
      } else {
        result += ' '
        i++
      }
    } else if (state === 'singleString') {
      if (ch === '\\') {
        result += '  '
        i += 2
      } else if (ch === "'") {
        state = 'code'
        result += "'"
        i++
      } else if (ch === '\n') {
        result += '\n'
        i++
      } else {
        result += ' '
        i++
      }
    } else if (state === 'doubleString') {
      if (ch === '\\') {
        result += '  '
        i += 2
      } else if (ch === '"') {
        state = 'code'
        result += '"'
        i++
      } else if (ch === '\n') {
        result += '\n'
        i++
      } else {
        result += ' '
        i++
      }
    } else if (state === 'templateString') {
      if (ch === '\\') {
        result += '  '
        i += 2
      } else if (ch === '`') {
        state = 'code'
        result += '`'
        i++
      } else if (ch === '\n') {
        result += '\n'
        i++
      } else {
        result += ' '
        i++
      }
    }
  }

  return result
}

function findMatchingParen(masked: string, openIndex: number): number {
  let depth = 0
  for (let i = openIndex; i < masked.length; i++) {
    const ch = masked[i]!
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
    const ch = masked[i]!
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
    const ch = masked[i]!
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

function extractFunctionName(decl: string): string {
  // function [ * ] identifier
  const fnMatch = decl.match(/\bfunction\s*\*?\s*([A-Za-z_$][A-Za-z0-9_$]*)/)
  if (fnMatch && fnMatch[1]) {
    return fnMatch[1]
  }

  // const / let / var identifier
  const varMatch = decl.match(/\b(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/)
  if (varMatch && varMatch[1]) {
    return varMatch[1]
  }

  // identifier directly before "("
  const idParenMatch = decl.match(/([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/)
  if (idParenMatch && idParenMatch[1]) {
    const name = idParenMatch[1]
    if (name !== 'function' && name !== 'if' && name !== 'for' && name !== 'while' && name !== 'switch' && name !== 'catch') {
      return name
    }
  }

  return 'anonymous'
}

export function functionSpanAt(source: string, line: number): FunctionSpan | undefined {
  if (line < 1) {
    return undefined
  }
  const lines = source.split('\n')
  if (line > lines.length) {
    return undefined
  }

  const masked = maskSource(source)
  const maskedLines = masked.split('\n')
  const targetMaskedLine = maskedLines[line - 1]
  if (targetMaskedLine === undefined) {
    return undefined
  }

  // Find offset in masked where line starts
  let offset = 0
  for (let l = 0; l < line - 1; l++) {
    offset += (maskedLines[l]?.length ?? 0) + 1
  }

  const lineSub = masked.slice(offset, offset + targetMaskedLine.length)
  const parenIdx = lineSub.indexOf('(')
  if (parenIdx === -1) {
    return undefined
  }

  const absParenIdx = offset + parenIdx
  const closingParenIdx = findMatchingParen(masked, absParenIdx)
  if (closingParenIdx === -1) {
    return undefined
  }

  const bodyOpenIdx = findBodyOpen(masked, closingParenIdx)
  if (bodyOpenIdx === -1) {
    return undefined
  }

  const closingBraceIdx = findMatchingBrace(masked, bodyOpenIdx)
  if (closingBraceIdx === -1) {
    return undefined
  }

  // Find endLine of closingBraceIdx
  let endLine = 1
  for (let i = 0; i < closingBraceIdx; i++) {
    if (masked[i] === '\n') {
      endLine++
    }
  }

  const originalLines = source.split('\n')
  const declaration = (originalLines[line - 1] ?? '').trim()
  const name = extractFunctionName(declaration)

  return {
    name,
    startLine: line,
    endLine,
    declaration,
  }
}

export function spanContains(span: FunctionSpan, line: number): boolean {
  return line >= span.startLine && line <= span.endLine
}
