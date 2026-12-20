-- Student-visible academic content. Nothing in this file may hold an answer,
-- hint, solution or internal review note: those live in the private schema.

create type public.content_status as enum
  ('draft', 'under_review', 'verified', 'published', 'archived');

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (btrim(code) <> ''),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (btrim(name) <> ''),
  description text,
  is_published boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.academic_terms (
  id uuid primary key default gen_random_uuid(),
  year smallint not null check (year between 1900 and 2200),
  code text not null check (btrim(code) <> ''),
  name text not null check (btrim(name) <> ''),
  sort_order smallint not null default 0,
  unique (year, code)
);

create table public.exam_types (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (btrim(code) <> ''),
  name text not null check (btrim(name) <> ''),
  sort_order smallint not null default 0
);

create table public.papers (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses on delete restrict,
  term_id uuid not null references public.academic_terms on delete restrict,
  exam_type_id uuid not null references public.exam_types on delete restrict,
  set_number smallint not null default 1 check (set_number > 0),
  title text not null check (btrim(title) <> ''),
  status public.content_status not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (course_id, term_id, exam_type_id, set_number)
);
create index on public.papers (term_id);
create index on public.papers (exam_type_id);

create table public.course_weeks (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses on delete restrict,
  week_number smallint not null check (week_number > 0),
  title text,
  unique (course_id, week_number)
);

-- A subtopic is a topic with a parent in the same course.
create table public.topics (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses on delete restrict,
  parent_id uuid,
  name text not null check (btrim(name) <> ''),
  unique (id, course_id),
  unique nulls not distinct (course_id, parent_id, name),
  check (parent_id <> id),
  foreign key (parent_id, course_id) references public.topics (id, course_id) on delete restrict
);
create index on public.topics (parent_id);

-- The grader must understand each type, so types are added by migration.
create table public.question_types (
  code text primary key,
  name text not null
);
insert into public.question_types (code, name) values
  ('MCQ', 'Multiple choice'),
  ('MSQ', 'Multiple select'),
  ('NAT', 'Numerical answer');

-- Information shared by several questions of one paper.
create table public.question_groups (
  id uuid primary key default gen_random_uuid(),
  paper_id uuid not null references public.papers on delete restrict,
  content text not null check (btrim(content) <> ''),
  unique (id, paper_id)
);
create index on public.question_groups (paper_id);

create table public.questions (
  id uuid primary key default gen_random_uuid(),
  paper_id uuid not null references public.papers on delete restrict,
  group_id uuid,
  position integer not null check (position > 0),
  original_number text not null check (btrim(original_number) <> ''),
  question_type text not null references public.question_types,
  question_text text not null check (btrim(question_text) <> ''),
  corrected_text text check (btrim(corrected_text) <> ''),
  issue_note text check (btrim(issue_note) <> ''),
  excluded_from_scoring boolean not null default false,
  marks numeric(6, 2) check (marks >= 0),
  difficulty text check (difficulty in ('easy', 'medium', 'hard')),
  week_id uuid references public.course_weeks on delete restrict,
  status public.content_status not null default 'draft',
  first_verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (paper_id, position),
  unique (paper_id, original_number),
  foreign key (group_id, paper_id) references public.question_groups (id, paper_id) on delete restrict
);
comment on column public.questions.issue_note is 'Warning shown to students.';
create index on public.questions (group_id);
create index on public.questions (week_id);

create table public.question_options (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions on delete cascade,
  label text not null check (label ~ '^[A-Z]$'),
  content text not null check (btrim(content) <> ''),
  position smallint not null check (position > 0),
  unique (question_id, label),
  unique (question_id, position)
);

create table public.question_topics (
  question_id uuid not null references public.questions on delete cascade,
  topic_id uuid not null references public.topics on delete restrict,
  primary key (question_id, topic_id)
);
create index on public.question_topics (topic_id);

-- Images belonging to the question or shared text. Solution images are private.
create table public.question_assets (
  id uuid primary key default gen_random_uuid(),
  question_id uuid references public.questions on delete cascade,
  group_id uuid references public.question_groups on delete cascade,
  storage_path text not null check (btrim(storage_path) <> ''),
  alt_text text,
  position smallint not null default 1 check (position > 0),
  check (num_nonnulls(question_id, group_id) = 1)
);
create index on public.question_assets (question_id);
create index on public.question_assets (group_id);
