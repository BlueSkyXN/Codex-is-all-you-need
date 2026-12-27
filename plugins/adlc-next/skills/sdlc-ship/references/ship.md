# Shipping method

Shared by `sdlc-ship` and `sdlc-solve`. Each stage runs only when it is
requested and authorized as described in
[the shared conventions](../../sdlc-solve/references/conventions.md), and each
stage needs its own evidence.

## Before any stage

- Confirm local verification still applies using the
  [change procedure](../../sdlc-solve/references/conventions.md#change-procedure).
- After an interruption or an uncertain write, read back the target before
  retrying. Reuse a matching commit, PR, release or deployment. If the
  outcome remains unknown, report the gap and hold that action.
- Read the project's contribution, branching, commit, PR, release, and
  deployment rules. They decide naming, message language, and process.

## Commit

- Stage only this task's files, path by path. Leave the user's other changes,
  the task file, and local evidence out.
- Check the staged diff for whitespace errors, secrets, and debug leftovers.
- Write the message in the project's convention: what changed and why.

## Pull request

- When on the default branch, create a branch first.
- Push the branch and open the PR against the intended base.
- Write the title and body in the project's convention: purpose, what
  changed, how it was verified with the actual results, what is not verified,
  risks, and the linked issue or task.
- Reviewers, labels, and draft status follow the project's rules.

## CI

Wait for the required checks on the intended revision. Confirm the relevant
jobs and tests ran and passed. Report skipped checks separately and exclude
results for other revisions. Return failures caused by this change to
implementation. Report pre-existing or flaky failures with evidence and
avoid blind retries.

## Merge

Merge only when authorized, respecting required reviews, checks, and the
project's merge method. Confirm the merge landed on the base branch.

## Release or deployment

Follow the project's documented process. Record the version, artifact, or
image identifier, and read the deployed state back from the target
environment.

## Verification in the real environment

Check that the user's original problem is gone where it occurred: the
scenario itself, health checks, logs, or metrics. A successful deployment
alone does not show this.

## Report

For each stage reached, what was done and its evidence. Name the stage where
work stopped and why.
