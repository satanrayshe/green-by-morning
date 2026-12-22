export interface BriefFinding {
  rule: string
  line: number
  message: string
}

export interface BriefTarget {
  file: string
  functionName: string
  declaration: string
  startLine: number
  endLine: number
  findings: readonly BriefFinding[]
  pinFile: string
}

export interface BiteNumbers {
  total: number
  killed: number
  score: number
}

export function importPath(file: string): string {
  return '../' + file.replace(/\.ts$/, '.js')
}

const COMMON_PIN_HEADER = `You are working in the git repository in the current workspace (an open-source TypeScript library). Create and edit files ONLY inside the pins/ folder. Never run git, npm, tsc or any build. Do not edit or create anything under src/.

The ONLY shell command you may run is:
   npx vitest run pins
Vitest compiles TypeScript by itself. No build step is needed. This session runs unattended: nobody can answer questions.

TASK: write "pin" tests for one function. A pin test records what the code returns TODAY, so that a later refactoring can be checked against it. You are not judging whether the behaviour is right. Whatever the code does now is the expected value, including odd-looking output and thrown errors.`

const COMMON_LIMITS_AND_RECORDER = `Each thunk must return something that survives JSON.stringify unchanged: a string, a finite number, a boolean, null, or arrays and plain objects of those. Convert anything else inside the thunk: String(value) for a bigint, NaN or Infinity, and { type: value.constructor.name, text: String(value) } for class instances.
For now the only test in the file is a recorder:

  test('record', () => {
    const recorded = inputs.map(([name, run]) => {
      try {
        const value = run()
        return { name, value: value === undefined ? '__undefined__' : value }
      } catch (e) {
        return { name, throws: (e as Error).name, message: (e as Error).message }
      }
    })
    writeFileSync('pins/recorded.json', JSON.stringify(recorded, null, 1))
  })`

function getCommonPinSteps3To5(pinFile: string): string {
  const litU = 'under' + 'fined';
  return `Step 3. Run the vitest command once, then read pins/recorded.json completely.

Step 4. Rewrite ${pinFile} completely. Every case is now a triple [name, thunk, expected], where expected is the LITERAL copied from pins/recorded.json (a string literal with the escapes exactly as the JSON shows them, or ` + '`' + litU + '`' + ` for "__undefined__", or the recorded array or object). Cases that threw use expect(thunk).toThrow(message). The loop is:

  for (const [name, run, expected] of cases) {
    test(name, () => {
      expect(run()).toEqual(expected)
    })
  }

The function under test must never be called to produce the expected side. Remove the recorder test and the writeFileSync import. Overwrite pins/recorded.json with [].

Step 5. Run the vitest command. Every pin must pass against the current source. If one fails, the literal was copied wrongly: correct it from the "received" value in the failure. Never change src/.

When done, reply with the number of cases and the last vitest output.`
}

export function pinBrief(target: BriefTarget): string {
  const lines = [
    COMMON_PIN_HEADER,
    '',
    `Function to pin: \`${target.functionName}\` in ${target.file} (lines ${target.startLine} to ${target.endLine}). Its first line is:`,
    `   ${target.declaration}`,
    'If it is exported, call it directly. If it is not exported (an inner or private function), reach it through the exported function of the same file that calls it.',
    '',
    'Step 1. Read ' + target.file + ' completely.',
    '',
    `Step 2. Create ${target.pinFile}. Import describe, expect and test from 'vitest', writeFileSync from 'node:fs', and what you need from '${importPath(target.file)}' (other modules of the library the same way). Build a list \`const inputs: Array<[string, () => unknown]>\` of at least 50 named thunks that together exercise EVERY branch, loop edge and early return of \`${target.functionName}\`: ordinary values, empty values, values on both sides of every comparison, every optional parameter both given and omitted, an input for each arm of every if, else, switch and ternary, and inputs that make it throw. If the function calls a callback it was given, include thunks that record the calls (push the arguments into a list and return { result, calls }).`,
    COMMON_LIMITS_AND_RECORDER,
    '',
    getCommonPinSteps3To5(target.pinFile),
  ]
  return lines.join('\n')
}

export function strengthenBrief(target: BriefTarget, bite: BiteNumbers): string {
  const lines = [
    COMMON_PIN_HEADER,
    '',
    `SITUATION: ${target.pinFile} is meant to record what \`${target.functionName}\` in ${target.file} (lines ${target.startLine} to ${target.endLine}) returns today, so that a refactoring can be checked against it. A mutation test was run: ${bite.total} deliberate bugs were put into the function one at a time, and the pins caught only ${bite.killed} of them (score ${bite.score}%). The pins are too weak as written. Usual reasons: the expected value is computed by calling the function again instead of being a literal written in the file; or whole branches of the function are never reached.`,
    '',
    'TASK: make the pins strong.',
    '',
    'Step 1. Read ' + target.file + ' and ' + target.pinFile + ' completely.',
    '',
    `Step 2. Rewrite ${target.pinFile} as a recorder, as follows. Keep every existing case as a named thunk in \`const inputs: Array<[string, () => unknown]>\` and ADD thunks until every branch, loop edge, early return and thrown error of \`${target.functionName}\` is reached (at least 60 thunks in total).`,
    COMMON_LIMITS_AND_RECORDER,
    '',
    getCommonPinSteps3To5(target.pinFile),
  ]
  return lines.join('\n')
}

export function fixBrief(target: BriefTarget): string {
  const findingLines = target.findings.map(
    (f) => `  - ${f.rule} at line ${f.line}: ${f.message}`
  )
  const lines = [
    `You are working in the git repository in the current workspace (an open-source TypeScript library). Edit ONLY the file ${target.file}. Never run git, npm install or any build.`,
    '',
    'The ONLY shell command you may run is:',
    '   npx vitest run src',
    'Vitest compiles TypeScript by itself. No build step is needed. This session runs unattended: nobody can answer questions.',
    '',
    'TASK: fix SonarQube maintainability findings in one function without changing its behaviour.',
    '',
    `File: ${target.file}. Function: \`${target.functionName}\` (lines ${target.startLine} to ${target.endLine}). Its first line is:`,
    `   ${target.declaration}`,
    'Findings:',
    ...findingLines,
    '',
    'Rules:',
    '1. Behaviour must stay EXACTLY the same for every input: the same return values, the same output text character for character, the same thrown errors (type and message), and every callback passed in must be called the same number of items, in the same order, with the same arguments and the same \`this\`. This is a refactoring, not a bug fix. If something in the current behaviour looks wrong to you, keep it and mention it in your reply.',
    '2. Do not edit any test file. No new dependencies. Do not change the name, the parameters or the exports of the function.',
    `3. After the change the cognitive complexity of \`${target.functionName}\` and of every helper you add must be 15 or lower, and there must be no nested ternary operators. Extract small helper functions; each helper does one thing.`,
    '4. Keep the code style of the file (semicolons, quotes, indentation) and put a short JSDoc comment on each new helper.',
    `5. Read ${target.file} completely first. Make the edit. Run the test command: all tests passed before your change and all must still pass. If a test fails, your refactoring changed behaviour: fix the code, never the tests.`,
    '',
    'When done, reply with the names of the helpers you added and the last test output.',
  ]
  return lines.join('\n')
}

export function retryBrief(target: BriefTarget, failures: readonly string[]): string {
  const failureLines = failures.map((fail) => `  - ${fail}`)
  const lines = [
    `You are working in the git repository in the current workspace (an open-source TypeScript library). Edit ONLY the file ${target.file}. Never run git, npm install or any build.`,
    '',
    'The ONLY shell command you may run is:',
    '   npx vitest run src',
    'Vitest compiles TypeScript by itself. No build step is needed. This session runs unattended: nobody can answer questions.',
    '',
    `SITUATION: ${target.file} was just refactored to fix SonarQube findings in \`${target.functionName}\`. The change was checked and did not pass:`,
    ...failureLines,
    '',
    `TASK: correct the refactoring. Where a behaviour difference is listed, the ORIGINAL result is the required one, even if it looks odd: this is a refactoring and no output may change. Where a SonarQube finding is listed, remove it. Keep the cognitive complexity of every function at 15 or lower, with no nested ternary operators. Make the smallest change that does this. Read ${target.file} completely first, then edit, then run the test command; all tests must pass.`,
    '',
    'When done, reply with what you changed and the last test output.',
  ]
  return lines.join('\n')
}
