# Choosing a check

Derive the expected outcome from the current requirement or a caller's contract, independently of the implementation. Find the smallest input or sequence for which a plausible mistake would give a different result.

For example, rejecting an oversized order and shipping as much as possible both keep stock nonnegative. With three units in stock and five requested, an all-or-nothing sale must leave three. If partial fulfillment is an open decision, flag it before treating either outcome as a defect.

## Match the check to the risk

Choose the smallest check that addresses the risk. Use existing fixtures or an isolated test environment within the task's permissions. In a read-only review, inspect the evidence and run only permitted checks. Describe any additional experiment that would require edits or external writes.

| Risk | Check |
|---|---|
| A rule fails at a boundary | **Property test.** If every order that fits must be filled in full, vary the request below, at and above available stock. Check the decision and the exact stock change, including a sale of the last unit. |
| A refactor changes behavior | **Differential test.** Give both versions the same inputs and starting state. Compare promised outputs and side effects, allowing only agreed differences. Check the contract too, since both versions can share a bug. |
| Several outputs are valid | **Metamorphic test.** Change one input with a known effect. If a filter allows any order, shuffling the input must preserve the matching IDs. Removing one unique match should remove only that ID. |
| A retry duplicates work | **Stateful test.** For an operation that promises idempotency, retry the same request after a lost response. Compare the resulting records and side effects with a single success. |

## Check the test

If the check's ability to detect the mistake is uncertain, try it against a known failure and a valid alternative. Reuse the original failing case or introduce one deliberate error in a disposable fixture.

Confirm that the intended assertion catches the error and accepts the valid case. A setup failure proves neither. Keep the smallest reproducer when practical and report any part you could not exercise.
