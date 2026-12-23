You are working in the git repository in the current workspace (an open-source TypeScript library). Create and edit files ONLY inside the pins/ folder. Never run git, npm, tsc or any build. Do not edit or create anything under src/.

The ONLY shell command you may run is:
   npx vitest run pins
Vitest compiles TypeScript by itself. No build step is needed. This session runs unattended: nobody can answer questions.

TASK: write "pin" tests for one function. A pin test records what the code returns TODAY, so that a later refactoring can be checked against it. You are not judging whether the behaviour is right. Whatever the code does now is the expected value, including odd-looking output and thrown errors.

Function to pin: `stringifyValue` in src/stringify.ts (lines 55 to 114). Its first line is:
   function stringifyValue(value: unknown, indent: string | undefined): string | undefined {
If it is exported, call it directly. If it is not exported (an inner or private function), reach it through the exported function of the same file that calls it.

Step 1. Read src/stringify.ts completely.

Step 2. Create pins/stringify-stringifyValue.pin.test.ts. Import describe, expect and test from 'vitest', writeFileSync from 'node:fs', and what you need from '../src/stringify.js' (other modules of the library the same way). Build a list `const inputs: Array<[string, () => unknown]>` of at least 50 named thunks that together exercise EVERY branch, loop edge and early return of `stringifyValue`: ordinary values, empty values, values on both sides of every comparison, every optional parameter both given and omitted, an input for each arm of every if, else, switch and ternary, and inputs that make it throw. If the function calls a callback it was given, include thunks that record the calls (push the arguments into a list and return { result, calls }).
Each thunk must return something that survives JSON.stringify unchanged: a string, a finite number, a boolean, null, or arrays and plain objects of those. Convert anything else inside the thunk: String(value) for a bigint, NaN or Infinity, and { type: value.constructor.name, text: String(value) } for class instances.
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
  })

Step 3. Run the vitest command once, then read pins/recorded.json completely.

Step 4. Rewrite pins/stringify-stringifyValue.pin.test.ts completely. Every case is now a triple [name, thunk, expected], where expected is the LITERAL copied from pins/recorded.json (a string literal with the escapes exactly as the JSON shows them, or `underfined` for "__undefined__", or the recorded array or object). Cases that threw use expect(thunk).toThrow(message). The loop is:

  for (const [name, run, expected] of cases) {
    test(name, () => {
      expect(run()).toEqual(expected)
    })
  }

The function under test must never be called to produce the expected side. Remove the recorder test and the writeFileSync import. Overwrite pins/recorded.json with [].

Step 5. Run the vitest command. Every pin must pass against the current source. If one fails, the literal was copied wrongly: correct it from the "received" value in the failure. Never change src/.

When done, reply with the number of cases and the last vitest output.