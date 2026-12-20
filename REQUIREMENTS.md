# BRAINSTORM requirements

The contract for what the platform must do. Delivery status lives in [docs/PROGRESS.md](docs/PROGRESS.md).
Items marked **(to confirm)** are proposed interpretations that the owner has not approved yet.

## Content (CNT)

| ID | Requirement |
|---|---|
| CNT-1 | Hierarchy: course → year → term → examination type → set → question. |
| CNT-2 | Courses, years, terms, examination types and sets are database records, never code. |
| CNT-3 | Weeks, topics, subtopics and question counts are data too. A question can have several topics. |
| CNT-4 | Question types: MCQ, MSQ, NAT, and groups sharing common information. New types can be added later. |
| CNT-5 | A question stores its original number, text, marks, options, answers, hints, solution, images, tables, difficulty, tags and source reference. |
| CNT-6 | Mathematics is stored as KaTeX-compatible LaTeX. |
| CNT-7 | States: Draft, Under Review, Verified, Published, Archived. Students see Published only. |

## Import (IMP)

| ID | Requirement |
|---|---|
| IMP-1 | Sources: LaTeX, ZIP, Jupyter notebook, JSON, CSV, and PDF where feasible. |
| IMP-2 | Preserve numbering, equations, images and shared information. Never silently change academic content. |
| IMP-3 | Report missing options, answers, hints, solutions, images and metadata, malformed mathematics, invalid types and inconsistent answers. |
| IMP-4 | Detect duplicate papers and questions. Repeating an import creates no duplicates. |
| IMP-5 | Support a dry run. A real import is all-or-nothing. |
| IMP-6 | Imported questions are always unpublished until an instructor approves them. |

## Practice (PRA)

| ID | Requirement |
|---|---|
| PRA-1 | Browse and filter by course, year, term, examination type, set, week, topic, type, difficulty and attempt status. |
| PRA-2 | The question page has Submit, Show Hint, Show Answer, Show Detailed Solution, Re-attempt, Report an Error, Previous and Next. |
| PRA-3 | MCQ compares one option. MSQ compares the complete set, ignoring order. |
| PRA-4 | NAT accepts decimals and negatives, with absolute tolerance, relative tolerance or an accepted range. |
| PRA-5 | Correct is green and incorrect is red, always with an icon and text. A wrong attempt never reveals the answer. |

## Reveal timer (TIM)

| ID | Requirement |
|---|---|
| TIM-1 | Requesting the answer or solution before solving shows a hint and starts a 60-second wait. |
| TIM-2 | The student can attempt the question during the wait. |
| TIM-3 | A correct answer removes the wait immediately. |
| TIM-4 | When the wait ends, access is allowed but nothing is revealed until the student asks. |
| TIM-5 | The wait is per student and question, survives refresh and navigation, and is not restarted while active. |

## Stars (STR)

| ID | Requirement |
|---|---|
| STR-1 | 3 stars: correct with no hint, answer or solution viewed first. |
| STR-2 | 2 stars: correct after viewing a hint only. |
| STR-3 | 1 star: answer or solution revealed before solving. |
| STR-4 | 0 stars: not solved and nothing revealed. |
| STR-5 | **(to confirm, built this way)** The 1 star is given at the reveal. |
| STR-6 | **(to confirm, built this way)** Stars never decrease after they are earned. |
| STR-7 | **(to confirm, built this way)** Wrong attempts alone do not prevent 3 stars. |
| STR-8 | **(to confirm, built this way)** A hint shown by the timer counts as a viewed hint. |
| STR-9 | Repeated submissions earn nothing extra. Attempt history is stored separately from stars. |

## Instructors and corrections (INS)

| ID | Requirement |
|---|---|
| INS-1 | Instructors manage courses, papers, questions, tags, diagrams and publication without editing code or rows. |
| INS-2 | The original examination answer is never overwritten. The verified answer is stored separately and used for grading. |
| INS-3 | Every correction records the previous version, reason, author and date. |
| INS-4 | Show a corrected key as original (red), verified (green) and the reason. |
| INS-5 | Invalid questions show a warning and can be excluded from scoring. |
| INS-6 | Students can report errors. Reports are Open, Under Review, Resolved or Rejected. |

## Progress (PRG)

| ID | Requirement |
|---|---|
| PRG-1 | Show attempts, accuracy, stars, revision list, and progress by course, week, topic and examination. |
| PRG-2 | Students can see only their own progress. |

## Security (SEC)

| ID | Requirement |
|---|---|
| SEC-1 | Answers and solutions never reach the client before the server allows the reveal. This covers HTML, props, bundles, APIs, storage and logs. |
| SEC-2 | Grading runs on the server only. |
| SEC-3 | The 60-second wait is enforced with server timestamps. |
| SEC-4 | Stars are computed on the server only. |
| SEC-5 | Row Level Security is enabled on every table, with least-privilege grants. |
| SEC-6 | Students cannot read unpublished content or other students' data, or give themselves a role. |
| SEC-7 | Secrets and private question banks never enter Git, logs or documentation. |

## Interface (UI)

| ID | Requirement |
|---|---|
| UI-1 | Clean academic design, readable on mobile and desktop, in light and dark mode. |
| UI-2 | Keyboard accessible. Colour is never the only signal. |
| UI-3 | Clear loading, empty and error states. Confirm destructive actions. |
