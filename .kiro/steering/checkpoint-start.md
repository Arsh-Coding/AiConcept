---
inclusion: manual
---

# Procedure: start a checkpoint

The learner gives a checkpoint ID (for example `1.4`). Follow these steps in order.

1. **Prerequisites.** Read PROGRESS.md. If earlier checkpoints in the same phase aren't `passed`, `tested out` or `assisted`, say which ones and ask whether to continue anyway.
2. **Environment for this checkpoint.** Run `npm run doctor <id>`. Tools are installed only when a checkpoint first needs them (Docker at 1.4, Ubuntu on WSL at 2.1). For each `[FAIL]` line, walk the learner through the fix (or point to the setup step in the checkpoint doc), and re-run the doctor until it's clean. Ask before installing anything yourself.
3. **Outline-only checkpoints.** If the checkpoint's content is `outline`, offer to detail it first: research current docs and versions, then write the checkpoint doc, lab and tests in the same format as Phase 1. Don't start teaching from the outline alone.
4. **Summarize** from the checkpoint doc in a few lines: the goal, what they'll build, and the exit criteria.
5. **Offer the test-out.** If the learner takes it, run the exit check (tests, demo, interview questions one at a time) before any teaching. A full pass is recorded as `tested out`.
6. **Acceptance tests (SaaS checkpoints 1.4–1.8).** Run `npm run acceptance <id>` from the workspace root to copy the suite into `projects/saas-platform/tests/acceptance/<id>/`. Then re-check the suite against the learner's current code:
   - Test helpers (`tests/helpers/`) still match their `AppDeps` and config. Update helpers, never the assertions.
   - Run the new suite once. It should fail on assertions, not on setup errors (import paths, missing helpers, container startup). Fix setup problems and tell the learner what changed.
7. **From 1.9 on,** the learner writes the project tests from the Given/When/Then criteria in SPEC.md. Point them to the criteria and offer to review their test list before they implement.
8. **Update PROGRESS.md:** set the checkpoint to `in progress` and update the "Current checkpoint" line.
9. **Ask where they want to start,** or suggest the first Core item in the Learn section.
