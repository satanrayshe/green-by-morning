The maintainability findings have been addressed by refactoring the nested ternary operators in `compareNumber` into helper functions.

Added helper functions:
- `compareExponent`: Compares two exponents and returns the relative sign.
- `compareDigits`: Compares two digit strings and returns the relative sign.

The `compareNumber` function now complies with the cognitive complexity and nested ternary constraints. All tests continue to pass.

Last test output:
```
family=vitest total=204 passed=204 failed=0 skipped=0 Test Files  5 passed (5) Duration  273ms
```