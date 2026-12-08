import { test } from '@playwright/test';

/**
 * Mark a test as reproducing a confirmed, still-open defect (see BUGS.md).
 *
 * The test keeps asserting the CORRECT behaviour, and is flagged "expected to fail":
 *  - while the bug exists → reported as expected failure, CI stays green;
 *  - once the bug is fixed → the test unexpectedly passes and CI goes red,
 *    telling us to remove this marker and keep the test as a regression guard.
 */
export function knownBug(id: string, summary: string) {
  test.info().annotations.push({ type: 'issue', description: `${id}: ${summary} (BUGS.md#${id.toLowerCase()})` });
  test.fail(true, `${id} — ${summary}`);
}
