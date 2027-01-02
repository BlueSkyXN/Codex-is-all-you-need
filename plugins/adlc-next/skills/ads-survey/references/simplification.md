# Simplification survey

What could callers or maintainers stop doing without losing a guarantee? Look across the current design, even when each individual change made sense at the time.

## Establish what still matters

Name the revision or working copy you inspected, including relevant local changes. State the paths covered and any gaps. Follow a behavior from its real callers through the code and tests that protect it.

Derive the guarantees from the project's contracts and [decisions in force](../../sdlc-solve/references/conventions.md#design-records). Separate what the code does, what the project promises and what someone has proposed. When a verdict depends on an unconfirmed promise, leave it open and name the evidence that would settle it.

Check the history behind an exception. Has the migration finished? Could an external caller still depend on it? If maintainers already deferred this change, explain what has changed since then before recommending it again.

## Challenge each candidate

- **What would break if it disappeared?** Use the [structural diagnosis](../../ads-architecture/references/structure.md#diagnose-an-existing-structure) to trace special cases to their cause. For example, several callers repairing inconsistent flags may point to a single state that the owning module could represent directly.
- **Who would have less to maintain?** Walk through a [likely future change](../../ads-architecture/references/structure.md#check-with-change-scenarios). Compare what each caller must remember or update today and after the proposal. Account for any complexity transferred to another module or its users.
- **What would expose a mistake?** Name a [distinguishing check](../../sdlc-implement/references/verification.md) with an input, an expected outcome and the point at which to observe it. Describe checks that would require writes without running them.

Before recommending that a test be dropped as redundant, show which remaining assertion would catch the same regression. Checking a default after a reset can miss a wrong initial value. If an assertion only checks an implementation detail, show why the project allows that detail to change.

## Report for a decision

Rank findings by maintenance benefit and risk. Group related symptoms under one cause. Cite the code and callers for each conclusion. Distinguish checks you ran from checks you propose. Use only the groups that apply.

- **Local simplifications** — give the smallest change and the check that protects existing behavior.
- **Design proposals** — explain the trade-off and which boundary, public contract or ownership decision needs review.
- **Correctness issues** — distinguish demonstrated violations from suspicions and give the evidence or missing check.
- **Keep** — explain what a tempting removal would break and what would make it safe to reconsider.

If nothing warrants a change, say so. Leave selection and implementation to a separate request.
