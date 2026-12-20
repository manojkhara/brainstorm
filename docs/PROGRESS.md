# Progress

## Decisions

| Date | Decision |
|---|---|
| 2026-12-20 | Build from scratch in `D:\POD\brain_lot_claude`. No code copied from `D:\POD\brain_lot\brain-lot`. |
| 2026-12-20 | ESLint 9 and TypeScript 6.0 are used because the Next.js 16.5.3 lint plugins do not support ESLint 10 or TypeScript 7 yet. npm reports ESLint 9 as no longer supported, so upgrade when the plugins allow it. |
| 2026-12-20 | Answers live in a private schema that no API role can read. Guests browse papers but cannot open questions (default, easy to change). |
| 2026-12-20 | Supabase project `brainstorm-dev` in Tokyo (`ap-northeast-1`). The region is final. Host the web server in Tokyo too, and keep database calls per page few. |

| 2026-12-20 | The owner asked for the finished website without a pause between phases. Open decisions were settled with the defaults below. |
| 2026-12-20 | A numerical question without a stated range needs the exact value. Text-answer questions are left out. |
| 2026-12-20 | Star rules STR-5 to STR-8 are built as written in REQUIREMENTS.md and still need the owner's confirmation. |
| 2026-12-20 | A corrected answer key regrades earlier attempts when the question is published again. Students can only gain from it. |
| 2026-12-21 | "Buttons refresh the page": measured in the owner's browser on Supabase, the page did not reload; each click waited about 1 s for two Supabase calls in a row, while the question faded. Now one call (`question_act`), the clicked button says "Opening…" at once, and the question no longer fades. |
| 2026-12-21 | Practice stays complete after answer mode (owner's request): viewing answers is recorded in `answers_viewed_at`, Practice still hides the answer and offers hints, the wait, reveals and grading. A viewed question earns at most 1 star, and only when solved. Migration 0900 moves answer views made under 0800 out of Practice. |
| 2026-12-21 | Answer mode: an instructor releases a published paper's answers. A student who opens them sees every answer key (corrected key green, wrong original red), no hints or solutions, and each question counts as "answer opened": at most 1 star, earned stars stay. Chosen by the owner. |
| 2026-12-20 | The website runs on a private local database until the owner connects Supabase. Connected on 2026-12-21. |

## Answer mode (2026-12-21)

Implemented: migration `0800_answer_mode.sql`, a release switch on the instructor's Papers page, a
Practice / Answers switch on released papers, and an answers page that asks before opening.

Tested locally: database tests for release, refusal to students and visitors, opening, the star
limit and another student's progress; a drawing test for green and red keys; the whole flow in a
browser on the local database. Not applied to Supabase yet.

## Whole-paper page and new look (2026-12-21)

A paper opens as one page with every question, the course's papers on the left with progress, and
live star totals. Checking an answer, a hint or a reveal updates only that question; the database
still grades, times and decides what is shown. New look: white paper and black ink, a dark band on
top, lettered option tiles and yellow highlighted hints, in light and dark. The font (Hanken
Grotesk) is downloaded at build time and served by the site.

Tested on the local database in Chrome: wrong and right answers, hint, the full wait, reveal, stars
and totals, invalid input, shared-information groups, diagrams. Light and dark at phone width on
every page; no page is wider than the screen. Not tested on Supabase yet.

Not done yet: search, hints shown one at a time, and loading a paper with one database call
instead of one per question.

## Supabase connected (2026-12-21)

The seven migrations are applied to `brainstorm-dev`. The website runs on Supabase from this
computer. The owner has an instructor account, imported the five papers (81 questions, 7 images)
and published only DL 2026 T1 Quiz 1. The other papers stay drafts until their AI-written hints and
solutions are reviewed.

Tested on Supabase: as a visitor, only the course list is readable and the private schema is not
exposed. As a signed-in student (`scripts/check-student.mts`, 11 checks passed): every instructor
function refuses, only published content is visible, progress cannot be changed directly, and the
60-second wait and the 1-star reveal work.

Not tested on Supabase: password reset email, error reports, the student pages in a browser by
someone other than the owner, several people at once. Not deployed.

## Phases 4 to 12: The website (2026-12-20)

Implemented: login, courses, practice with filters, grading, hints, 60-second reveal wait, stars,
progress, error reports, and instructor pages for review, editing, publishing, import, reports and
courses. See the README to run it.

Loaded locally: five papers, 81 questions, of which 79 are published. Two drafts wait because the
source answer looks wrong. Two text-answer questions are left out.

**Needs review by a person who knows the subject:** the hints, solutions, topics, difficulty levels
and redrawn diagrams were written by an AI assistant, not taken from the papers.

Tested locally: automated tests for the database rules, student and instructor functions, input
checks and extraction. In Chrome: sign-up, login, filters, wrong and right answers, the full wait,
stars, reveal, progress, error report, instructor editing, publishing and import. All questions
were loaded once to look for broken formulas and images.

Not tested: a real Supabase project (nothing has been applied to it), confirmation and password
emails, two people acting at the same moment, many users, other browsers, real phones, screen
readers. Not deployed.

Other papers: 11 more were tried with the extractor. Several need more layout work, so none is loaded.

## Before connecting to Supabase

Confirmed by the owner on 2026-12-20, not independently checked: the exposed secret key is deleted,
automatic table exposure is off, and the project has no tables. The app does not need a secret key.

## Phase 3: Question extraction (2026-12-20)

Implemented: readers for LaTeX `exam` papers and Jupyter notebooks, a source list
(`scripts/sources.json`), draft JSON with images, and a report of counts and flags. Archives are only
read. Anything doubtful is flagged, not guessed. Nothing is imported or published.

Extracted: five papers (DL 2026 T1 Quiz 1, Quiz 2, End Term Sets 1 and 2; LLM 2026 T3 Quiz 1), 59
questions with 83 answerable items.

Locally tested: 19 Python tests with invented questions; source and extracted counts agree for all
five papers; all 425 formulas render in KaTeX 0.19.1 (one-off check, KaTeX is not a dependency yet).

Not tested: comparison with the printed papers, and appearance in a browser.

Known limits: TikZ drawings need images; hints are absent from the sources; DL papers have no
solutions or single week numbers; text answers do not fit MCQ, MSQ or NAT; older papers use other
layouts that need more work before they are added.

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

| Phase | Objective | Status |
|---|---|---|
| 1 to 3 | Foundation, database, extraction | Done |
| 4 to 12 | Import, login, practice, grading, stars, progress, instructor pages, reports | Done on the local database |
| 13 | Full testing and security review on Supabase | Main security checks done, see above |
| 14 | Deployment | Not started |

## Open decisions

- Confirm star rules STR-5 to STR-8.
- Decide the correct answers of the two drafts in DL 2026 T1 End Term Set 1: questions 3(c) and 9(c).
- Whether to support text answers.
