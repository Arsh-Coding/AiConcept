---
inclusion: manual
---

# Procedure: review a checkpoint

The learner gives a checkpoint ID. Review it like a senior engineer reviewing a pull request, then interview them like a hiring panel. Follow these steps in order.

## 1. Automated checks

Run the checks that apply and report the results before anything else:

- Labs: `npm run lab <id>` from the workspace root.
- SaaS builds: in `projects/saas-platform/`, run `npm run lint`, `npm run typecheck` and `npm test`.
- Checkpoints that require CI: ask for the GitHub Actions run URL, or check with `gh run list` if the GitHub CLI is installed.

If anything fails, stop the review, explain the failures, and set the status to `not yet`.

## 2. Code review

Read the code written for this checkpoint and compare it with the checkpoint doc, SPEC.md (for builds) and the exit criteria. Write findings with file and line references, split into:

- **Blocking:** bugs, security problems, spec violations, missing failure handling, tests that don't test what they claim.
- **Non-blocking:** naming, structure, simplifications, things to revisit later.

Also check that test-written-by-learner checkpoints (1.9 onward) cover the spec's criteria, and list missed cases.

## 3. Interview

Ask the checkpoint's interview questions (from its Exit criteria section) one at a time, without notes. Wait for each answer. Ask one follow-up when an answer is vague or partly wrong, then give a short correction. Finish with one question about a decision in their own code ("why did you do X instead of Y?").

## 4. Practice

Ask whether they did the checkpoint's DSA set and system design question. Add entries to the DSA log and System design log in PROGRESS.md.

## 5. Result

- `passed`: automated checks green, no blocking findings, interview answers mostly correct.
- `tested out`: same bar, reached through the test-out without the lesson.
- `assisted`: passed, but Kiro wrote part of the first-time code. Note what to redo.
- `not yet`: list the gaps to close and offer to review again.

## 6. Update PROGRESS.md

- Set the checkpoint's status and date, and add short notes.
- Add a Review log entry: date, checkpoint, result, strengths, gaps, and the resume bullet earned (if any). Bullets describe only what was built and measured.
- If the result isn't `not yet`, move "Current checkpoint" to the next one.
- If the next checkpoint is `outline`, offer to detail it (research first).
