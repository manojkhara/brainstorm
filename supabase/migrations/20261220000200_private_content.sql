-- Answers, hints, solutions and internal records. The private schema must never
-- be added to the exposed schemas of the Supabase Data API.

create schema private;
revoke all on schema private from public;

-- Having no row means student. Rows are added by the project owner only.
create table private.user_roles (
  user_id uuid primary key references auth.users on delete cascade,
  role text not null check (role in ('instructor', 'admin')),
  granted_at timestamptz not null default now()
);

-- Answer formats:
--   MCQ, MSQ  ["A", "C"]            sorted option labels
--   NAT       {"value": 2.5}, {"min": 2.4, "max": 2.6}, or all three
create table private.answer_keys (
  question_id uuid primary key references public.questions on delete cascade,
  original_answer jsonb,
  verified_answer jsonb,
  absolute_tolerance numeric check (absolute_tolerance >= 0),
  relative_tolerance numeric check (relative_tolerance >= 0),
  correction_reason text check (btrim(correction_reason) <> ''),
  check (num_nonnulls(absolute_tolerance, relative_tolerance) <= 1)
);

create table private.hints (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions on delete cascade,
  position smallint not null default 1 check (position > 0),
  content text not null check (btrim(content) <> ''),
  unique (question_id, position)
);

create table private.solutions (
  question_id uuid primary key references public.questions on delete cascade,
  content text not null check (btrim(content) <> '')
);

create table private.solution_assets (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions on delete cascade,
  storage_path text not null check (btrim(storage_path) <> ''),
  alt_text text,
  position smallint not null default 1 check (position > 0)
);
create index on private.solution_assets (question_id);

create table private.import_batches (
  id uuid primary key default gen_random_uuid(),
  source_name text not null check (btrim(source_name) <> ''),
  source_sha256 text not null unique check (source_sha256 ~ '^[a-f0-9]{64}$'),
  report jsonb not null default '{}',
  imported_by uuid,
  imported_at timestamptz not null default now()
);

create table private.question_sources (
  question_id uuid primary key references public.questions on delete cascade,
  import_batch_id uuid references private.import_batches on delete restrict,
  source_reference text,
  raw_source text,
  content_hash text,
  unresolved_flags text[] not null default '{}'
);
comment on column private.question_sources.content_hash is
  'Finds possible duplicates. Not unique: sets of one exam may share questions.';
comment on column private.question_sources.unresolved_flags is
  'Import warnings, such as a possible answer in the question. Blocks verification until empty.';
create index on private.question_sources (import_batch_id);
create index on private.question_sources (content_hash);

-- Append-only. No foreign keys, so history outlives what it describes.
create table private.content_history (
  id bigint generated always as identity primary key,
  question_id uuid,
  table_name text not null,
  operation text not null,
  old_row jsonb,
  new_row jsonb,
  reason text,
  changed_by uuid,
  changed_by_role text not null default session_user,
  changed_at timestamptz not null default now()
);
create index on private.content_history (question_id, id);
