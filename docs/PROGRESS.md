# Progress

## Decisions

| Date | Decision |
|---|---|
| 2026-12-20 | Build from scratch in `D:\POD\brain_lot_claude`. No code copied from `D:\POD\brain_lot\brain-lot`. |
| 2026-12-20 | ESLint 9 and TypeScript 6.0 are used because the Next.js 16.5.3 lint plugins do not support ESLint 10 or TypeScript 7 yet. npm reports ESLint 9 as no longer supported, so upgrade when the plugins allow it. |
| 2026-12-20 | Answers live in a private schema that no API role can read. Guests browse papers but cannot open questions (default, easy to change). |

## Phase 2: Database and security (2026-12-20)

Implemented: five migrations covering all planned tables, integrity rules, change history,
permissions and Row Level Security. See [DATABASE.md](DATABASE.md).

Locally tested: 36 database tests on an in-memory PostgreSQL.

Not tested: a real Supabase project, its APIs and real logins. Nothing has been applied to any live
database. Functions for grading, hints, reveals and instructor editing come in later phases.

## Phase 1: Foundation (2026-12-20)

Implemented: Next.js app shell with an empty course list, light and dark colours from the system
setting, basic security headers, Git ignore rules for private material, a local Git repository and
an empty Python virtual environment.

Locally tested: lint, type-check, 14 repository-safety tests, production build, and HTTP requests
to the built app (home 200, unknown page 404, headers present).

Not tested: appearance in a browser. Not started: database, login, import, practice, grading,
timer, stars and dashboards.

## Roadmap

| Phase | Objective |
|---|---|
| 2 | Database schema, Row Level Security, roles and secure reveal design |
| 3 | Question extraction from LaTeX and notebooks |
| 4 | Validation, import and instructor review |
| 5 | Login and secure database integration |
| 6 | Practice interface |
| 7 | Grading, hints, answers and solutions |
| 8 | Reveal timer and stars |
| 9 | Week and topic practice |
| 10 | Student progress |
| 11 | Instructor dashboard |
| 12 | Error reports and corrections |
| 13 | Full testing and security review |
| 14 | Deployment |

## Open decisions

- Before Phase 5: the region of the new Supabase project. The owner reported Ireland, with automatic table
  exposure off. Mumbai is recommended if most students are in India.
- Before Phase 8: the star rules marked "to confirm" in REQUIREMENTS.md.
- Before Phase 7: default tolerance for numerical questions without a stated range.
