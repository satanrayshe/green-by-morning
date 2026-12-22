I have refactored the `compareNumber` function in `src/utils.ts` to reduce its cognitive complexity and eliminate the nested ternary operators.

I added two helper functions:
- `compareExponent`: Compares two numeric exponents given the sign of the numbers.
- `compareDigits`: Compares two digit strings given the sign of the numbers.

All 204 tests passed successfully.

```
family=vitest total=204 passed=204 failed=0 skipped=0 Test Files  5 passed (5) Duration  547ms (transform 54%, import 26%, tests 17%, worker 4%)
```