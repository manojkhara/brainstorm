# BRAINSTORM

Academic examination practice platform. The full requirements are in
[REQUIREMENTS.md](REQUIREMENTS.md); read them before designing or changing features.
Current status is in [docs/PROGRESS.md](docs/PROGRESS.md). Read [docs/DATABASE.md](docs/DATABASE.md)
before any database work.

Key rules that must never be broken:

- Answers and solutions never reach the client before the server allows the reveal (SEC-1).
- Grading, the 60-second reveal wait and star rewards are computed on the server only (SEC-2..4).
- Original exam answers are never overwritten; corrections go into a history (INS-2, INS-3).
- Courses, years, terms, exam types and sets are data, not code (CNT-2, CNT-3).

## Working rules

- Work in phases. Present a plan and wait for approval before each phase.
- This is a fresh build. Do not copy code from `D:\POD\brain_lot\brain-lot`, and do not modify it.
- The course folders hold private examination material. Read them only; never commit or quote them.
- Do not commit or push without approval. Commits use the repository-local identity and carry no AI
  attribution or co-author lines.
- No destructive database operations without approval. Schema changes are versioned migrations.
- The owner is learning: explain decisions simply and give commands for Bash UCRT64 on Windows.
- Report honestly what was tested and what was not.

## Checks

`npm run typecheck`, `npm run lint`, `npm test`, `npm run test:python`, `npm run build`
