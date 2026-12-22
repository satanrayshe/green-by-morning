The `compareNumber` function was refactored to reduce its cognitive complexity and eliminate nested ternary operators, as requested. The logic was extracted into helper functions `compareComparison` and `compareDigits`. All tests passed.

Helpers added:
- `compareComparison(a: number, b: number, sign: -1 | 1): 1 | 0 | -1`
- `compareDigits(a: string, b: string, sign: -1 | 1): 1 | 0 | -1`

Final test output:
```
family=vitest total=204 passed=204 failed=0 skipped=0 Test Files  5 passed (5) Duration  314ms (import 39%, tests 30%, transform 25%, worker 6%)
```