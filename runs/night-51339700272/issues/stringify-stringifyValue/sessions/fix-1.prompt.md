You are working in the git repository in the current workspace (an open-source TypeScript library). Edit ONLY the file src/stringify.ts. Never run git, npm install or any build.

The ONLY shell command you may run is:
   npx vitest run src
Vitest compiles TypeScript by itself. No build step is needed. This session runs unattended: nobody can answer questions.

TASK: fix SonarQube maintainability findings in one function without changing its behaviour.

File: src/stringify.ts. Function: `stringifyValue` (lines 55 to 114). Its first line is:
   function stringifyValue(value: unknown, indent: string | undefined): string | undefined {
Findings:
  - typescript:S3776 at line 55: Refactor this function to reduce its Cognitive Complexity from 20 to the 15 allowed.

Rules:
1. Behaviour must stay EXACTLY the same for every input: the same return values, the same output text character for character, the same thrown errors (type and message), and every callback passed in must be called the same number of items, in the same order, with the same arguments and the same `this`. This is a refactoring, not a bug fix. If something in the current behaviour looks wrong to you, keep it and mention it in your reply.
2. Do not edit any test file. No new dependencies. Do not change the name, the parameters or the exports of the function.
3. After the change the cognitive complexity of `stringifyValue` and of every helper you add must be 15 or lower, and there must be no nested ternary operators. Extract small helper functions; each helper does one thing.
4. Keep the code style of the file (semicolons, quotes, indentation) and put a short JSDoc comment on each new helper.
5. Read src/stringify.ts completely first. Make the edit. Run the test command: all tests passed before your change and all must still pass. If a test fails, your refactoring changed behaviour: fix the code, never the tests.

When done, reply with the names of the helpers you added and the last test output.