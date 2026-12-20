-- Data belonging to one student. Attempts, timers and stars are read-only for
-- students; trusted database functions will write them in later phases.

create table public.profiles (
  user_id uuid primary key references auth.users on delete cascade,
  display_name text check (char_length(btrim(display_name)) between 1 and 80),
  created_at timestamptz not null default now()
);

create table public.attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  question_id uuid not null references public.questions on delete restrict,
  submitted_answer jsonb not null,
  is_correct boolean not null,
  attempted_at timestamptz not null default now()
);
create index on public.attempts (user_id, question_id, attempted_at desc);
create index on public.attempts (question_id);

-- One row per student and question: assistance used, reveal timer and stars.
create table public.question_progress (
  user_id uuid not null references auth.users on delete cascade,
  question_id uuid not null references public.questions on delete restrict,
  first_hint_at timestamptz,
  reveal_wait_started_at timestamptz,
  reveal_allowed_at timestamptz,
  answer_revealed_at timestamptz,
  solution_revealed_at timestamptz,
  solved_at timestamptz,
  stars smallint not null default 0 check (stars between 0 and 3),
  primary key (user_id, question_id),
  check ((reveal_wait_started_at is null) = (reveal_allowed_at is null)),
  check (reveal_allowed_at > reveal_wait_started_at),
  check (stars < 2 or solved_at is not null)
);
create index on public.question_progress (question_id);

create table public.error_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  question_id uuid not null references public.questions on delete restrict,
  category text not null check (category in (
    'question', 'answer', 'solution', 'hint', 'missing_information',
    'math_rendering', 'diagram', 'ambiguous_options', 'other')),
  description text not null check (char_length(btrim(description)) between 1 and 2000),
  status text not null default 'open'
    check (status in ('open', 'under_review', 'resolved', 'rejected')),
  instructor_response text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  check ((status in ('resolved', 'rejected')) = (resolved_at is not null))
);
create index on public.error_reports (user_id);
create index on public.error_reports (question_id);
create index on public.error_reports (status, created_at);
