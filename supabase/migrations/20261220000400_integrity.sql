-- Rules that hold no matter which code writes to the tables.

create function private.require_reason() returns void
language plpgsql set search_path = '' as $$
begin
  if coalesce(btrim(current_setting('app.change_reason', true)), '') = '' then
    raise exception 'Changing previously verified content needs a reason (app.change_reason)';
  end if;
end $$;

create function private.is_locked(s public.content_status) returns boolean
language sql immutable set search_path = '' as $$
  select s in ('verified', 'published', 'archived')
$$;

create function private.check_transition(old_status public.content_status, new_status public.content_status)
returns void language plpgsql set search_path = '' as $$
begin
  -- The parentheses matter: PL/pgSQL would end the condition at the first bare THEN.
  if not (case old_status
    when 'draft' then new_status in ('under_review', 'archived')
    when 'under_review' then new_status in ('draft', 'verified', 'archived')
    when 'verified' then new_status in ('under_review', 'published', 'archived')
    when 'published' then new_status in ('under_review', 'archived')
    when 'archived' then new_status = 'under_review'
  end) then
    raise exception 'Status cannot change from % to %', old_status, new_status;
  end if;
end $$;

create function private.answer_is_valid(q_id uuid, q_type text, answer jsonb) returns boolean
language plpgsql stable set search_path = '' as $$
declare
  labels text[];
begin
  if answer is null then return false; end if;
  if q_type in ('MCQ', 'MSQ') then
    if jsonb_typeof(answer) <> 'array' then return false; end if;
    if jsonb_array_length(answer) = 0
      or (q_type = 'MCQ' and jsonb_array_length(answer) <> 1) then return false; end if;
    select array_agg(o.label order by o.label collate "C") into labels
      from public.question_options o
      where o.question_id = q_id and answer ? o.label;
    -- Equal only when every label exists, is unique and is in sorted order.
    return answer = to_jsonb(coalesce(labels, '{}'));
  elsif q_type = 'NAT' then
    if jsonb_typeof(answer) <> 'object' then return false; end if;
    if answer - array['value', 'min', 'max'] <> '{}'
      or exists (select from jsonb_each(answer) e where jsonb_typeof(e.value) <> 'number')
      or (answer ? 'min') <> (answer ? 'max')
      or not (answer ? 'value' or answer ? 'min') then return false; end if;
    return not (answer ? 'min') or (
      (answer ->> 'min')::numeric <= (answer ->> 'max')::numeric
      and coalesce((answer ->> 'value')::numeric
        between (answer ->> 'min')::numeric and (answer ->> 'max')::numeric, true));
  end if;
  raise exception 'No answer rule for question type %', q_type;
end $$;

create function private.assert_ready(q public.questions) returns void
language plpgsql set search_path = '' as $$
declare
  k private.answer_keys;
  option_count integer;
begin
  if exists (select from private.question_sources s
             where s.question_id = q.id and cardinality(s.unresolved_flags) > 0) then
    raise exception 'Question has unresolved import flags';
  end if;
  -- An invalid question may have no correct answer, but students must be told why.
  if q.excluded_from_scoring then
    if q.issue_note is null then raise exception 'An excluded question needs an issue note'; end if;
    return;
  end if;
  select count(*) into option_count from public.question_options o where o.question_id = q.id;
  if (q.question_type in ('MCQ', 'MSQ') and option_count < 2)
    or (q.question_type = 'NAT' and option_count > 0) then
    raise exception 'Wrong number of options for %', q.question_type;
  end if;
  if q.marks is null then raise exception 'Question has no marks'; end if;
  select * into k from private.answer_keys a where a.question_id = q.id;
  if not private.answer_is_valid(q.id, q.question_type, k.verified_answer) then
    raise exception 'Question has no valid verified answer';
  end if;
  if k.original_answer <> k.verified_answer and k.correction_reason is null then
    raise exception 'A corrected answer needs a correction reason';
  end if;
  if not exists (select from private.hints h where h.question_id = q.id) then
    raise exception 'Question has no hint';
  end if;
  if not exists (select from private.solutions s where s.question_id = q.id) then
    raise exception 'Question has no detailed solution';
  end if;
end $$;

create function private.guard_question() returns trigger
language plpgsql set search_path = '' as $$
declare
  managed constant text[] := array['status', 'updated_at', 'first_verified_at'];
  tags constant text[] := array['week_id', 'difficulty'];
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'Only draft questions can be deleted'; end if;
    return old;
  end if;

  if new.week_id is not null and not exists (
    select from public.course_weeks w join public.papers p on p.course_id = w.course_id
    where w.id = new.week_id and p.id = new.paper_id) then
    raise exception 'Week belongs to another course';
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'draft' or new.first_verified_at is not null then
      raise exception 'New questions must be drafts';
    end if;
    return new;
  end if;

  if new.id <> old.id or new.first_verified_at is distinct from old.first_verified_at then
    raise exception 'Question id and first_verified_at cannot be edited';
  end if;
  if to_jsonb(new) - managed - tags <> to_jsonb(old) - managed - tags then
    if private.is_locked(old.status) then
      raise exception 'Question is locked. Move it to under_review first';
    end if;
    if old.first_verified_at is not null then
      if (new.question_text, new.original_number) is distinct from (old.question_text, old.original_number) then
        raise exception 'Original question is preserved. Use corrected_text';
      end if;
      perform private.require_reason();
    end if;
  end if;
  if new.status <> old.status then
    perform private.check_transition(old.status, new.status);
    if new.status = 'draft' and old.first_verified_at is not null then
      raise exception 'A previously verified question cannot become a draft';
    end if;
    if new.status = 'verified' then
      perform private.assert_ready(new);
      new.first_verified_at := coalesce(old.first_verified_at, now());
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger guard before insert or update or delete on public.questions
  for each row execute function private.guard_question();

create function private.guard_paper() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then raise exception 'New papers must be drafts'; end if;
    return new;
  end if;
  if new.course_id <> old.course_id then raise exception 'A paper cannot change course'; end if;
  if new.status <> old.status then perform private.check_transition(old.status, new.status); end if;
  new.updated_at := now();
  return new;
end $$;
create trigger guard before insert or update on public.papers
  for each row execute function private.guard_paper();

-- The row locks stop an edit from slipping in while a question is being verified.
create function private.assert_group_editable(g_id uuid) returns void
language plpgsql set search_path = '' as $$
declare
  q record;
begin
  for q in select status, first_verified_at from public.questions where group_id = g_id for share loop
    if private.is_locked(q.status) then
      raise exception 'Shared information is locked by a verified question';
    end if;
    if q.first_verified_at is not null then perform private.require_reason(); end if;
  end loop;
end $$;

create function private.guard_group() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform private.assert_group_editable(old.id);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger guard before update or delete on public.question_groups
  for each row execute function private.guard_group();

-- For every table whose rows are part of a question.
create function private.guard_part() returns trigger
language plpgsql set search_path = '' as $$
declare
  r jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  q record;
begin
  if tg_op = 'UPDATE' and (to_jsonb(old) -> 'question_id' is distinct from r -> 'question_id'
    or to_jsonb(old) -> 'group_id' is distinct from r -> 'group_id') then
    raise exception 'Content cannot move to another question';
  end if;
  if r ->> 'question_id' is null then
    perform private.assert_group_editable((r ->> 'group_id')::uuid);
  else
    select status, first_verified_at into q from public.questions
      where id = (r ->> 'question_id')::uuid for share;
    -- Not found while a draft question is deleting its own parts.
    if found then
      if private.is_locked(q.status) then
        raise exception 'Question is locked. Move it to under_review first';
      end if;
      if q.first_verified_at is not null then perform private.require_reason(); end if;
      if tg_table_name = 'answer_keys' and tg_op = 'DELETE' then
        raise exception 'Answer keys cannot be deleted';
      end if;
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

create function private.preserve_original_answer() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.original_answer is not null and new.original_answer is distinct from old.original_answer then
    raise exception 'Original answer is never overwritten. Use verified_answer';
  end if;
  return new;
end $$;
create trigger preserve_original before update on private.answer_keys
  for each row execute function private.preserve_original_answer();

create function private.record_history() returns trigger
language plpgsql set search_path = '' as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  q_id uuid := (coalesce(n, o) ->> case tg_table_name
    when 'questions' then 'id' else 'question_id' end)::uuid;
begin
  if tg_op = 'UPDATE' and o - 'updated_at' = n - 'updated_at' then return null; end if;
  -- First-time entry is not a correction, and neither is clearing out a deleted draft.
  if tg_op = 'INSERT' and q_id is not null and not exists (select from public.questions q
    where q.id = q_id and q.first_verified_at is not null) then return null; end if;
  if tg_op = 'DELETE' and q_id is not null and tg_table_name <> 'questions'
    and not exists (select from public.questions q where q.id = q_id) then return null; end if;
  insert into private.content_history (question_id, table_name, operation, old_row, new_row, reason, changed_by)
  values (q_id, tg_table_name, tg_op, o, n,
    nullif(btrim(current_setting('app.change_reason', true)), ''), auth.uid());
  return null;
end $$;

do $$
declare
  t text;
begin
  foreach t in array array['public.question_options', 'public.question_assets', 'private.answer_keys',
    'private.hints', 'private.solutions', 'private.solution_assets'] loop
    execute format('create trigger guard before insert or update or delete on %s
      for each row execute function private.guard_part()', t);
    execute format('create trigger history after insert or update or delete on %s
      for each row execute function private.record_history()', t);
  end loop;
end $$;
create trigger history after update or delete on public.questions
  for each row execute function private.record_history();
create trigger history after update or delete on public.question_groups
  for each row execute function private.record_history();

create function private.append_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Content history cannot be changed';
end $$;
create trigger append_only before update or delete or truncate on private.content_history
  for each statement execute function private.append_only();

create function private.fixed_course() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.course_id <> old.course_id then raise exception 'Course cannot be changed'; end if;
  return new;
end $$;
create trigger fixed_course before update on public.course_weeks
  for each row execute function private.fixed_course();
create trigger fixed_course before update on public.topics
  for each row execute function private.fixed_course();

create function private.check_topic_course() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (
    select from public.questions q
    join public.papers p on p.id = q.paper_id
    join public.topics t on t.course_id = p.course_id
    where q.id = new.question_id and t.id = new.topic_id) then
    raise exception 'Topic belongs to another course';
  end if;
  return new;
end $$;
create trigger check_course before insert or update on public.question_topics
  for each row execute function private.check_topic_course();

-- Runs with the owner's rights because the sign-up service cannot write to profiles.
create function private.create_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger create_profile after insert on auth.users
  for each row execute function private.create_profile();
