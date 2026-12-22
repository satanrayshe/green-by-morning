I have refactored `stringifyArray` to reduce its cognitive complexity by extracting the `stringifyArrayItem` helper function.

Added helper function:
- `stringifyArrayItem(item: unknown, childIndent: string | undefined, isLast: boolean): string`

Last test output:
```
family=vitest total=204 passed=204 failed=0 skipped=0 Test Files  5 passed (5) Duration  330ms (transform 32%, import 32%, tests 28%, worker 7%)
```