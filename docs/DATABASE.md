# Database

The schema is defined only by `supabase/migrations/`, applied in filename order. Never change
tables in the Supabase dashboard, and never edit a migration after it has been applied to a real
project: add a new one.

| File | Contents |
|---|---|
| `..0100_content.sql` | Courses, terms, exam types, papers, questions, options, weeks, topics, images |
| `..0200_private_content.sql` | Roles, answers, hints, solutions, import records, change history |
| `..0300_student_data.sql` | Profiles, attempts, progress (timer and stars), error reports |
| `..0400_integrity.sql` | Rules enforced by triggers |
| `..0500_access.sql` | Row Level Security and permissions |

## Where answers live

- `public` schema: reachable through the Supabase Data API, filtered by permissions and Row Level
  Security. It must never contain answers, hints or solutions.
- `private` schema: no browser or API role can read it, not even instructors or `service_role`.
  **Never add it to the exposed schemas in the Supabase settings.**

## Who can do what

| | Guest | Student | Instructor |
|---|---|---|---|
| Published courses and papers | Read | Read | Read, drafts too |
| Published questions | No | Read | Read, drafts too |
| Answers, hints, solutions | No | No | No (functions in later phases) |
| Attempts, progress, profile | No | Read own | Read own |
| Display name | No | Change own | Change own |
| Error reports | No | Create, read own | Read all, create |

Roles are rows in `private.user_roles`, added by the project owner. No row means student.

## Rules the database enforces

- New papers and questions are drafts: draft → under_review → verified → published. Anything can be
  archived. Withdrawn or archived content returns to under_review.
- A question can be verified only with marks, suitable options, a valid verified answer, a hint, a
  solution and no unresolved import flags. An excluded question needs an issue note instead.
- Verified, published and archived questions are locked. To correct one, move it to under_review
  (students stop seeing it), set a reason, edit, then verify and publish again. Week, topic and
  difficulty can be changed at any time.
- The original answer is never overwritten. If import misread it on a draft, delete the draft and
  import it again.
- Changes are recorded in `private.content_history`, which cannot be edited. The reason is set in
  the same transaction: `select set_config('app.change_reason', 'why', true);`

## Planned reveal design (Phases 7 and 8)

The web app will hold no database secret key. Logged-in students will call a few database
functions: submit an answer, show a hint, request a reveal. Each function will identify the student
with `auth.uid()`, use the database clock, lock that student's `question_progress` row, and return
only what is allowed at that moment. Grading, the 60-second wait and stars therefore happen where
students cannot alter them.

Every new function is callable by everyone by default, so each migration must revoke that and grant
only the intended role. A test fails if this is forgotten.

## Tests

`npm test` builds an empty in-memory PostgreSQL (PGlite) from the migrations and checks the rules
above. `tests/db/supabase-stub.sql` imitates Supabase's roles and login tables, with deliberately
loose default permissions.

Not covered: a real Supabase project, its REST and GraphQL APIs, real logins, and two people
editing the same question at the same moment (PGlite has a single connection).
