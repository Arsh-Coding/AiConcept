# Backend, Cloud and AI Engineering Program

A self-paced program built from your roadmap. You learn each topic, then build, deploy and harden real projects, starting with a multi-tenant SaaS platform. The target: take an application from an empty repository to a monitored, secure, automatically deployed production system, and explain every decision in an interview.

- [ROADMAP.md](ROADMAP.md): every phase and checkpoint, the interview gate, and how this maps to your original plan.
- [PROGRESS.md](PROGRESS.md): where you are, plus review, DSA and system design logs.
- [curriculum/phase-1/README.md](curriculum/phase-1/README.md): the phase you start with.

## Quick start

1. Have Node.js 24 (24.12 or newer) installed; one installation is enough, no version manager needed. [Checkpoint 0.1](curriculum/phase-0/0.1-environment.md) covers the rest of the setup. Nothing else is needed for 0.1–1.3.
2. Install the program's tools and check your machine:

   ```bash
   npm install
   npm run doctor
   ```

3. In Kiro chat, type `/checkpoint-start 0.1`.

## Setup as you go

You install tools when a checkpoint first needs them. `npm run doctor` checks what your current checkpoint (from PROGRESS.md) needs and marks the rest `[later]`; `npm run doctor 1.4` checks for a specific checkpoint. Kiro runs it at every `/checkpoint-start`.

| Tool                 | Needed from | What it's for                                                                             |
| -------------------- | ----------- | ----------------------------------------------------------------------------------------- |
| Node 24, Git, editor | 0.1         | Labs 1.1–1.3                                                                              |
| Docker Desktop       | 1.4         | The SaaS project's databases and labs 1.5, 1.8, 1.9 (about 150 MB of images on first use) |
| Ubuntu on WSL 2      | 2.1         | Linux skills and deployment in Phase 2                                                    |
| AWS account          | 2.6         | Created then, not earlier, so the Free plan's 6 months aren't wasted                      |

## How a checkpoint works

There are no dates or weekly hours. You move on when you pass the current checkpoint.

Every checkpoint doc has the same sections:

| Section               | What it's for                                                                   |
| --------------------- | ------------------------------------------------------------------------------- |
| Why interviewers care | What this skill signals and how it gets tested                                  |
| Test-out              | Pass the exit check without studying and skip the lesson                        |
| Learn                 | **Core** material you need to pass, **Stretch** material if you want depth      |
| Lab and/or Build      | An exercise with tests, and/or the next piece of the SaaS project               |
| Exit criteria         | Tests pass, the demo runs, and you answer the interview questions without notes |
| Practice              | One DSA set (about 5 problems on one pattern) and one system design question    |

To start or finish a checkpoint, type one of these in Kiro chat:

| Command                  | What Kiro does                                                                                             |
| ------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `/checkpoint-start 1.4`  | Checks prerequisites, summarizes the goal, adds the checkpoint's tests to your project, offers a test-out  |
| `/checkpoint-review 1.4` | Runs tests, lint and typecheck, reviews your code, quizzes you one question at a time, updates PROGRESS.md |

If slash commands don't appear, type `#checkpoint-start` (or `#checkpoint-review`) followed by the checkpoint ID, or write: "Follow .kiro/steering/checkpoint-start.md for checkpoint 1.4".

A review ends with one of: `passed`, `tested out`, `assisted` (Kiro wrote part of your first-time code, so you redo that part later), or `not yet` (gaps listed in PROGRESS.md).

## Working with Kiro

- **You write each new concept yourself the first time.** Kiro answers questions, gives hints and reviews your code, but won't write first-time checkpoint code unless you ask. If you ask, the checkpoint is marked `assisted`.
- **After you've done something once, Kiro can generate repeats** (the second CRUD module, the next config file) so your time goes to new material. You review and explain anything generated before you commit it.
- **Kiro generates tooling** you aren't here to learn: config files, test helpers, and the Phase 2 frontend.
- The rules live in [.kiro/steering/tutor.md](.kiro/steering/tutor.md). Edit them if you want a different split.

## Commands

Run these from this folder.

| Command                  | What it does                                                           |
| ------------------------ | ---------------------------------------------------------------------- |
| `npm run doctor [id]`    | Checks the tools your current (or the given) checkpoint needs          |
| `npm run lab 1.1`        | Runs one lab's type checks and tests against your exercise files       |
| `npm run verify`         | Runs every lab against the answer keys (proves each lab can be solved) |
| `npm run acceptance 1.4` | Copies a checkpoint's acceptance tests into the SaaS project           |
| `npm run check`          | Program integrity: links, checkpoint lists, required sections          |
| `npm run lint`           | ESLint with type-aware rules                                           |
| `npm run typecheck`      | TypeScript type check                                                  |
| `npm run format`         | Prettier                                                               |

Labs 1.5, 1.8 and 1.9 start throwaway PostgreSQL or Redis containers with [Testcontainers](https://node.testcontainers.org/), so Docker Desktop must be running for them. Until it is, `npm run lab` says so, and `npm run verify` skips those labs.

## Layout

```text
.
├── README.md, ROADMAP.md, PROGRESS.md
├── .kiro/steering/        Tutor rules and the checkpoint-start / checkpoint-review procedures
├── curriculum/
│   ├── phase-0/           Environment setup
│   ├── phase-1/           Checkpoint docs 1.1–1.12
│   │   └── saas-spec/     SaaS SPEC.md, acceptance tests per checkpoint, fixtures
│   └── phase-2 … phase-7/ Outlines, detailed when you reach them
├── labs/
│   ├── exercises/         Stubs you edit, plus their tests
│   └── answer-keys/       Reference solutions (open them after you pass)
├── interview/             DSA sets and system design questions
├── scripts/               doctor, lab runner, verify, acceptance copier
├── tests/                 Program integrity checks
└── projects/
    └── saas-platform/     Project 1, its own Git repo (push it to GitHub)
```

Each portfolio project under `projects/` is a separate Git repository, so you can push each one to GitHub on its own. This folder isn't a Git repo; if you want to version your lab work, run `git init` here (the `.gitignore` already excludes `projects/`).
