---
name: rubric-workflow
description: Drive a software feature from a user story through acceptance criteria, planning, design, test-first implementation, review, integration, and delivery. Use when asked to build a feature or change that benefits from a deliberate end-to-end workflow, especially larger or multi-step work.
---

# Rubric Workflow

Use this self-contained workflow to take a requested software change from intent to verified result. Work in the current repository and use its existing tools, conventions, and tests. This skill does not require the Rubric Python package, an LLM provider configuration, or other supporting files.

Treat the roles below as distinct responsibilities and review lenses. Perform them yourself unless the user explicitly asks for delegation and suitable subagent tools are available. Do not claim multiple agents worked when they did not.

## 1. Inception: establish the outcome

- Restate the user-visible outcome in concrete terms.
- Inspect the relevant project files, existing behavior, conventions, and tests before deciding how to implement it.
- Write down concise acceptance criteria that can be checked. Preserve the user's constraints and avoid adding unrelated scope.
- If a missing decision would materially change the solution or risk destructive work, ask before proceeding. Otherwise make a reasonable assumption and state it briefly.

## 2. Planning: decompose the work

- For substantial work, give the user a short plan before editing.
- Break the change into small, ordered tasks. Identify dependencies, likely files, and how each task will be verified.
- Keep the plan proportional: skip formal planning overhead for a small, obvious fix.

## 3. Design: fit the existing system

- Trace relevant behavior end to end before changing it.
- Prefer existing abstractions and patterns; avoid introducing new dependencies or parallel mechanisms without a need.
- Consider failure cases, compatibility, persisted state, and affected callers. Keep the design focused on the requested outcome.

## 4. Implementation: Red → Green → Refactor

For each independently testable behavior:

1. **Red:** Add or update a focused test first, run it, and confirm it fails for the intended reason. If the repository has no practical automated test path, state that and use the best available verification instead.
2. **Green:** Make the smallest implementation change that satisfies the test. Preserve existing behavior outside the scope.
3. **Refactor:** Improve clarity or remove duplication only when useful; rerun the relevant tests and keep them green.

Use the repository's own test, lint, and formatting commands. Do not fabricate test results. If a test cannot be run, report why and what remains unverified. Follow existing project rules for comments, formatting, and generated files.

## 5. Review: inspect the change critically

Before calling the work complete, review the diff and changed behavior as a skeptical maintainer:

- Check acceptance criteria against the actual code and tests.
- Look for edge cases, regressions, unsafe assumptions, error handling gaps, and accidental unrelated edits.
- Check that tests would catch the original failure and that no relevant test or caller was skipped.
- Fix issues found, then rerun appropriate checks.

## 6. Acceptance: verify from the user's perspective

- Verify each acceptance criterion with an observable check: tests, CLI invocation, UI flow, or other project-appropriate evidence.
- Prefer exercising the full path over testing only an internal helper.
- Distinguish what passed from what was not tested.

## 7. Integration and delivery

- Run the appropriate focused test suite and any relevant broader checks that are practical.
- Inspect `git diff` and `git status` to ensure the final changes are intentional; do not revert pre-existing user changes.
- Summarize the outcome, key files or behavior changed, verification performed and its result, and any remaining limitations. Be concise and do not claim deployment or release unless actually performed.

## Working rules

- Keep user data and existing changes safe; inspect before overwriting or deleting.
- Do not silently skip a failed stage. Explain blockers and leave the state truthful.
- Keep code changes scoped to the acceptance criteria. Do not add speculative features.
- If the user changes direction, update the criteria and plan to match.
