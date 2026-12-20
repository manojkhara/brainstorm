-- Functions for instructors. Every public function here starts by checking the role.

create function private.require_instructor() returns void
language plpgsql stable set search_path = '' as $$
begin
  if not private.is_instructor() then raise exception 'Only instructors can do this'; end if;
end $$;

create function private.slug(value text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(lower(value), '[^a-z0-9]+', '-', 'g'), '-')
$$;

create function private.week_id(c_id uuid, n integer) returns uuid
language plpgsql set search_path = '' as $$
declare
  found_id uuid;
begin
  if n is null then return null; end if;
  insert into public.course_weeks (course_id, week_number) values (c_id, n) on conflict do nothing;
  select id into found_id from public.course_weeks where course_id = c_id and week_number = n;
  return found_id;
end $$;

-- 'Optimisation > Adam' means subtopic Adam of topic Optimisation.
create function private.topic_id(c_id uuid, path text) returns uuid
language plpgsql set search_path = '' as $$
declare
  parent uuid;
  part text;
begin
  foreach part in array string_to_array(path, '>') loop
    insert into public.topics (course_id, parent_id, name) values (c_id, parent, btrim(part)) on conflict do nothing;
    select id into parent from public.topics t
      where t.course_id = c_id and t.parent_id is not distinct from parent and t.name = btrim(part);
  end loop;
  return parent;
end $$;

create function private.set_topics(q_id uuid, paths jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  c_id uuid := (select p.course_id from public.questions q join public.papers p on p.id = q.paper_id where q.id = q_id);
  wanted uuid[] := array(select private.topic_id(c_id, t) from jsonb_array_elements_text(paths) t where btrim(t) <> '');
begin
  delete from public.question_topics where question_id = q_id and topic_id <> all (wanted);
  insert into public.question_topics (question_id, topic_id) select q_id, unnest(wanted) on conflict do nothing;
end $$;

-- Text mentions images as asset:<name>. These rows decide who may download them.
create function private.asset_names(content text) returns text[]
language sql immutable set search_path = '' as $$
  select array(select distinct m[1] from regexp_matches(content, 'asset:([0-9a-f]{16}\.[a-z]+)', 'g') m)
$$;

create function private.link_assets(q_id uuid) returns void
language plpgsql set search_path = '' as $$
declare
  q public.questions;
  used text[];
begin
  select * into q from public.questions where id = q_id;
  used := private.asset_names(concat_ws(' ', q.question_text, q.corrected_text,
    (select string_agg(content, ' ') from public.question_options where question_id = q_id)));
  delete from public.question_assets where question_id = q_id and storage_path <> all (used);
  insert into public.question_assets (question_id, storage_path) select q_id, u from unnest(used) u
    where not exists (select from public.question_assets where question_id = q_id and storage_path = u);

  used := private.asset_names((select content from private.solutions where question_id = q_id));
  delete from private.solution_assets where question_id = q_id and storage_path <> all (used);
  insert into private.solution_assets (question_id, storage_path) select q_id, u from unnest(used) u
    where not exists (select from private.solution_assets where question_id = q_id and storage_path = u);

  if q.group_id is not null then
    used := private.asset_names((select content from public.question_groups where id = q.group_id));
    delete from public.question_assets where group_id = q.group_id and storage_path <> all (used);
    insert into public.question_assets (group_id, storage_path) select q.group_id, u from unnest(used) u
      where not exists (select from public.question_assets where group_id = q.group_id and storage_path = u);
  end if;
end $$;

-- After a corrected key, earlier submissions are graded again. Students can
-- gain from this but never lose stars.
create function private.regrade(q public.questions) returns void
language plpgsql set search_path = '' as $$
begin
  if q.excluded_from_scoring then return; end if;
  update public.attempts a set is_correct = private.grade(q, a.submitted_answer)
    where a.question_id = q.id and a.is_correct is distinct from private.grade(q, a.submitted_answer);
  update public.question_progress p set solved_at = f.at, stars = greatest(p.stars,
    private.star_count(p.first_hint_at, p.answer_revealed_at, p.solution_revealed_at, f.at))
    from (select user_id, min(attempted_at) as at from public.attempts
      where question_id = q.id and is_correct group by 1) f
    where p.question_id = q.id and p.user_id = f.user_id and p.solved_at is null;
end $$;

create function private.next_status(current public.content_status, target public.content_status)
returns public.content_status language sql immutable set search_path = '' as $$
  select case when target not in ('verified', 'published') then target
    when current in ('draft', 'archived') or (current = 'published' and target = 'verified')
      then 'under_review'::public.content_status
    when current = 'under_review' then 'verified'::public.content_status
    else target end
$$;

-- Walks through every review step, so no check can be skipped.
create function private.move_question(q_id uuid, target public.content_status) returns void
language plpgsql set search_path = '' as $$
declare
  q public.questions;
begin
  select * into q from public.questions where id = q_id for update;
  if q.id is null then raise exception 'Question not found'; end if;
  while q.status <> target loop
    update public.questions set status = private.next_status(q.status, target) where id = q_id returning * into q;
  end loop;
  if target = 'published' then perform private.regrade(q); end if;
end $$;

create function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_instructor();
  return jsonb_build_object(
    'courses', (select coalesce(jsonb_agg(to_jsonb(c) order by c.name), '[]') from public.courses c),
    'terms', (select coalesce(jsonb_agg(to_jsonb(t) order by t.year desc, t.sort_order desc, t.code desc), '[]')
      from public.academic_terms t),
    'exams', (select coalesce(jsonb_agg(to_jsonb(e) order by e.sort_order, e.name), '[]') from public.exam_types e),
    'weeks', (select coalesce(jsonb_agg(to_jsonb(w) order by w.week_number), '[]') from public.course_weeks w),
    'topics', (select coalesce(jsonb_agg(to_jsonb(t) || jsonb_build_object('path', concat_ws(' > ', u.name, t.name))
      order by concat_ws(' > ', u.name, t.name)), '[]')
      from public.topics t left join public.topics u on u.id = t.parent_id),
    'papers', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'status', p.status,
        'course', c.code, 'course_published', c.is_published,
        'counts', (select coalesce(jsonb_object_agg(s.status, s.n), '{}') from
          (select status, count(*) n from public.questions where paper_id = p.id group by 1) s),
        'flagged', (select count(*) from public.questions q join private.question_sources s on s.question_id = q.id
          where q.paper_id = p.id and cardinality(s.unresolved_flags) > 0))
        order by c.code, t.year desc, t.sort_order desc, p.title), '[]')
      from public.papers p join public.courses c on c.id = p.course_id
      join public.academic_terms t on t.id = p.term_id),
    'imports', (select coalesce(jsonb_agg(jsonb_build_object('source', b.source_name, 'at', b.imported_at,
      'report', b.report) order by b.imported_at desc), '[]') from private.import_batches b),
    'open_reports', (select count(*) from public.error_reports where status in ('open', 'under_review')));
end $$;

create function public.admin_questions(p_filters jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_instructor();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'number', q.original_number,
      'type', q.question_type, 'status', q.status, 'marks', q.marks, 'difficulty', q.difficulty, 'paper', p.title,
      'week', (select week_number from public.course_weeks w where w.id = q.week_id),
      'excerpt', split_part(q.question_text, E'\n\n', 1), 'excluded', q.excluded_from_scoring,
      'flags', coalesce(to_jsonb(s.unresolved_flags), '[]'),
      'missing', to_jsonb(array_remove(array[
        case when k.verified_answer is null then 'verified answer' end,
        case when q.marks is null then 'marks' end,
        case when not exists (select from private.hints h where h.question_id = q.id) then 'hint' end,
        case when not exists (select from private.solutions x where x.question_id = q.id) then 'solution' end], null)))
      order by p.title, q.position), '[]')
    from public.questions q join public.papers p on p.id = q.paper_id
    left join private.question_sources s on s.question_id = q.id
    left join private.answer_keys k on k.question_id = q.id
    where (p_filters ->> 'paper' is null or q.paper_id::text = p_filters ->> 'paper')
      and (p_filters ->> 'course' is null or p.course_id::text = p_filters ->> 'course')
      and (p_filters ->> 'status' is null or q.status::text = p_filters ->> 'status')
      and (p_filters ->> 'type' is null or q.question_type = p_filters ->> 'type')
      and (p_filters ->> 'flagged' is null or cardinality(s.unresolved_flags) > 0)
      and (p_filters ->> 'search' is null
        or strpos(lower(q.question_text), lower(p_filters ->> 'search')) > 0));
end $$;

create function public.admin_question(p_question uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_instructor();
  return (select to_jsonb(q) || jsonb_build_object(
    'paper', p.title, 'shared', g.content,
    'shared_with', (select coalesce(jsonb_agg(x.original_number order by x.position), '[]')
      from public.questions x where x.group_id = q.group_id and x.id <> q.id),
    'week', (select week_number from public.course_weeks w where w.id = q.week_id),
    'topics', (select coalesce(jsonb_agg(concat_ws(' > ', u.name, t.name) order by t.name), '[]')
      from public.question_topics qt join public.topics t on t.id = qt.topic_id
      left join public.topics u on u.id = t.parent_id where qt.question_id = q.id),
    'options', (select coalesce(jsonb_agg(jsonb_build_object('label', o.label, 'content', o.content)
      order by o.position), '[]') from public.question_options o where o.question_id = q.id),
    'key', (select to_jsonb(k) from private.answer_keys k where k.question_id = q.id),
    'hints', (select coalesce(jsonb_agg(h.content order by h.position), '[]')
      from private.hints h where h.question_id = q.id),
    'solution', (select s.content from private.solutions s where s.question_id = q.id),
    'source', (select jsonb_build_object('reference', s.source_reference, 'raw', s.raw_source,
      'flags', s.unresolved_flags) from private.question_sources s where s.question_id = q.id),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('table', h.table_name, 'operation', h.operation,
      'old', h.old_row, 'new', h.new_row, 'reason', h.reason,
      'by', (select display_name from public.profiles where user_id = h.changed_by),
      'at', h.changed_at) order by h.id desc), '[]') from private.content_history h where h.question_id = q.id),
    'previous', (select x.id from public.questions x where x.paper_id = q.paper_id and x.position < q.position
      order by x.position desc limit 1),
    'next', (select x.id from public.questions x where x.paper_id = q.paper_id and x.position > q.position
      order by x.position limit 1))
    from public.questions q join public.papers p on p.id = q.paper_id
    left join public.question_groups g on g.id = q.group_id where q.id = p_question);
end $$;

-- Only the fields present in p_data change. Unchanged parts are not touched,
-- because touching them would need the question to be unlocked.
create function public.admin_save_question(p_question uuid, p_data jsonb, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  d jsonb;
  q public.questions;
  k private.answer_keys;
  item jsonb;
  n integer := 0;
begin
  perform private.require_instructor();
  perform set_config('app.change_reason', coalesce(p_reason, ''), true);
  select * into q from public.questions where id = p_question for update;
  if q.id is null then raise exception 'Question not found'; end if;
  d := to_jsonb(q) || jsonb_build_object('week',
    (select week_number from public.course_weeks where id = q.week_id)) || p_data;
  update public.questions set
    original_number = d ->> 'original_number', question_type = d ->> 'question_type',
    question_text = d ->> 'question_text', corrected_text = nullif(btrim(d ->> 'corrected_text'), ''),
    issue_note = nullif(btrim(d ->> 'issue_note'), ''),
    excluded_from_scoring = (d ->> 'excluded_from_scoring')::boolean,
    marks = (d ->> 'marks')::numeric, difficulty = d ->> 'difficulty',
    week_id = private.week_id((select course_id from public.papers where id = q.paper_id), (d ->> 'week')::integer)
    where id = q.id;

  if p_data ? 'shared' and q.group_id is not null then
    update public.question_groups set content = p_data ->> 'shared'
      where id = q.group_id and content <> p_data ->> 'shared';
  end if;
  if p_data ? 'topics' then perform private.set_topics(q.id, p_data -> 'topics'); end if;

  if p_data ? 'options' then
    delete from public.question_options where question_id = q.id and not exists (
      select from jsonb_array_elements(p_data -> 'options') o where o ->> 'label' = label);
    for item in select * from jsonb_array_elements(p_data -> 'options') loop
      n := n + 1;
      insert into public.question_options (question_id, label, content, position)
        select q.id, item ->> 'label', item ->> 'content', n where not exists (
          select from public.question_options where question_id = q.id and label = item ->> 'label');
      update public.question_options set content = item ->> 'content'
        where question_id = q.id and label = item ->> 'label' and content <> item ->> 'content';
    end loop;
  end if;

  select * into k from private.answer_keys where question_id = q.id;
  if k.question_id is null then
    insert into private.answer_keys (question_id) values (q.id) returning * into k;
  end if;
  -- JSON null in the form data means "no value".
  d := to_jsonb(k) || p_data;
  if (k.original_answer, k.verified_answer, k.absolute_tolerance, k.relative_tolerance, k.correction_reason)
    is distinct from (nullif(d -> 'original_answer', 'null'), nullif(d -> 'verified_answer', 'null'),
      (d ->> 'absolute_tolerance')::numeric, (d ->> 'relative_tolerance')::numeric,
      nullif(btrim(d ->> 'correction_reason'), '')) then
    update private.answer_keys set original_answer = nullif(d -> 'original_answer', 'null'),
      verified_answer = nullif(d -> 'verified_answer', 'null'),
      absolute_tolerance = (d ->> 'absolute_tolerance')::numeric,
      relative_tolerance = (d ->> 'relative_tolerance')::numeric,
      correction_reason = nullif(btrim(d ->> 'correction_reason'), '') where question_id = q.id;
  end if;

  if p_data ? 'hints' then
    n := 0;
    for item in select * from jsonb_array_elements(p_data -> 'hints') loop
      n := n + 1;
      insert into private.hints (question_id, position, content) select q.id, n, item #>> '{}'
        where not exists (select from private.hints where question_id = q.id and position = n);
      update private.hints set content = item #>> '{}'
        where question_id = q.id and position = n and content <> item #>> '{}';
    end loop;
    delete from private.hints where question_id = q.id and position > n;
  end if;
  if p_data ? 'solution' then
    if btrim(coalesce(p_data ->> 'solution', '')) = '' then
      delete from private.solutions where question_id = q.id;
    elsif exists (select from private.solutions where question_id = q.id) then
      update private.solutions set content = p_data ->> 'solution'
        where question_id = q.id and content <> p_data ->> 'solution';
    else
      insert into private.solutions (question_id, content) values (q.id, p_data ->> 'solution');
    end if;
  end if;
  if p_data ? 'flags' then
    update private.question_sources set unresolved_flags = array(select jsonb_array_elements_text(p_data -> 'flags'))
      where question_id = q.id;
  end if;
  if not private.is_locked(q.status) then perform private.link_assets(q.id); end if;
end $$;

-- Applies one change to many questions and says which ones could not change.
create function public.admin_bulk(p_questions jsonb, p_change jsonb, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  q record;
  failed jsonb := '[]';
  done integer := 0;
begin
  perform private.require_instructor();
  perform set_config('app.change_reason', coalesce(p_reason, ''), true);
  for q in select x.id, x.original_number, p.course_id from public.questions x
    join public.papers p on p.id = x.paper_id
    where p_questions ? x.id::text order by p.title, x.position loop
    begin
      if p_change ? 'week' then
        update public.questions set week_id = private.week_id(q.course_id, (p_change ->> 'week')::integer)
          where id = q.id;
      end if;
      if p_change ? 'difficulty' then
        update public.questions set difficulty = p_change ->> 'difficulty' where id = q.id;
      end if;
      if p_change ? 'topic' then
        insert into public.question_topics (question_id, topic_id)
          values (q.id, private.topic_id(q.course_id, p_change ->> 'topic')) on conflict do nothing;
      end if;
      if p_change ? 'status' then
        perform private.move_question(q.id, (p_change ->> 'status')::public.content_status);
      end if;
      done := done + 1;
    exception when raise_exception then
      failed := failed || jsonb_build_object('number', q.original_number, 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('done', done, 'failed', failed);
end $$;

create function public.admin_set_paper(p_paper uuid, p_title text, p_status public.content_status) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s public.content_status;
begin
  perform private.require_instructor();
  update public.papers set title = coalesce(nullif(btrim(p_title), ''), title) where id = p_paper
    returning status into s;
  if s is null then raise exception 'Paper not found'; end if;
  while s <> p_status loop
    update public.papers set status = private.next_status(s, p_status) where id = p_paper returning status into s;
  end loop;
end $$;

create function public.admin_create_paper(p_course uuid, p_term uuid, p_exam uuid, p_set integer) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid;
begin
  perform private.require_instructor();
  insert into public.papers (course_id, term_id, exam_type_id, set_number, title)
    select c.id, t.id, e.id, p_set,
      concat_ws(' ', c.code, t.year, t.code, e.name, case when p_set > 1 then 'Set ' || p_set end)
    from public.courses c, public.academic_terms t, public.exam_types e
    where c.id = p_course and t.id = p_term and e.id = p_exam returning id into new_id;
  if new_id is null then raise exception 'Choose a course, term and examination type'; end if;
  return new_id;
exception when unique_violation then raise exception 'This paper already exists';
end $$;

create function public.admin_create_question(p_paper uuid, p_number text, p_type text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid;
begin
  perform private.require_instructor();
  insert into public.questions (paper_id, position, original_number, question_type, question_text)
    values (p_paper, coalesce((select max(position) from public.questions where paper_id = p_paper), 0) + 1,
      btrim(p_number), p_type, 'Write the question here') returning id into new_id;
  insert into private.answer_keys (question_id) values (new_id);
  return new_id;
exception when unique_violation then raise exception 'This paper already has a question with that number';
end $$;

-- Drafts only: the question trigger refuses anything else.
create function public.admin_delete(p_kind text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  batches uuid[];
begin
  perform private.require_instructor();
  if p_kind = 'question' then
    delete from public.questions where id = p_id;
  elsif p_kind = 'paper' then
    if (select status from public.papers where id = p_id) <> 'draft' then
      raise exception 'Only draft papers can be deleted';
    end if;
    batches := array(select distinct s.import_batch_id from private.question_sources s
      join public.questions q on q.id = s.question_id
      where q.paper_id = p_id and s.import_batch_id is not null);
    delete from public.questions where paper_id = p_id;
    delete from public.question_groups where paper_id = p_id;
    delete from public.papers where id = p_id;
    delete from private.import_batches b where b.id = any (batches)
      and not exists (select from private.question_sources s where s.import_batch_id = b.id);
  elsif p_kind = 'topic' then delete from public.topics where id = p_id;
  elsif p_kind = 'week' then delete from public.course_weeks where id = p_id;
  else raise exception 'This cannot be deleted';
  end if;
exception when foreign_key_violation then raise exception 'Still in use, so it cannot be deleted';
end $$;

create function public.admin_save_catalog(p_kind text, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  row_id uuid := coalesce((p_data ->> 'id')::uuid, gen_random_uuid());
begin
  perform private.require_instructor();
  if p_kind = 'course' then
    insert into public.courses (id, code, slug, name, description, is_published)
      values (row_id, btrim(p_data ->> 'code'), private.slug(p_data ->> 'name'), btrim(p_data ->> 'name'),
        nullif(btrim(p_data ->> 'description'), ''), coalesce((p_data ->> 'is_published')::boolean, false))
      on conflict (id) do update set code = excluded.code, name = excluded.name,
        description = excluded.description, is_published = excluded.is_published;
  elsif p_kind = 'term' then
    insert into public.academic_terms (id, year, code, name, sort_order)
      values (row_id, (p_data ->> 'year')::smallint, btrim(p_data ->> 'code'), btrim(p_data ->> 'name'),
        coalesce((p_data ->> 'sort_order')::smallint, 0))
      on conflict (id) do update set year = excluded.year, code = excluded.code, name = excluded.name,
        sort_order = excluded.sort_order;
  elsif p_kind = 'exam' then
    insert into public.exam_types (id, code, name, sort_order)
      values (row_id, private.slug(p_data ->> 'name'), btrim(p_data ->> 'name'),
        coalesce((p_data ->> 'sort_order')::smallint, 0))
      on conflict (id) do update set name = excluded.name, sort_order = excluded.sort_order;
  elsif p_kind = 'week' then
    insert into public.course_weeks (id, course_id, week_number, title)
      values (row_id, (p_data ->> 'course_id')::uuid, (p_data ->> 'week_number')::smallint,
        nullif(btrim(p_data ->> 'title'), ''))
      on conflict (id) do update set week_number = excluded.week_number, title = excluded.title;
  elsif p_kind = 'topic' then
    perform private.topic_id((p_data ->> 'course_id')::uuid, p_data ->> 'name');
  else raise exception 'Unknown kind';
  end if;
exception when unique_violation then raise exception 'That already exists';
end $$;

create function public.admin_reports() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_instructor();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'category', r.category,
      'description', r.description, 'status', r.status, 'response', r.instructor_response, 'at', r.created_at,
      'question', q.id, 'number', q.original_number, 'paper', p.title)
      order by r.resolved_at is not null, r.created_at desc), '[]')
    from public.error_reports r join public.questions q on q.id = r.question_id
    join public.papers p on p.id = q.paper_id);
end $$;

create function public.admin_update_report(p_report uuid, p_status text, p_response text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_instructor();
  update public.error_reports set status = p_status, instructor_response = nullif(btrim(p_response), ''),
    resolved_at = case when p_status in ('resolved', 'rejected') then coalesce(resolved_at, now()) end
    where id = p_report;
end $$;

create function public.admin_add_asset(p_name text, p_mime text, p_data text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_instructor();
  insert into private.asset_files (name, mime, data) values (p_name, p_mime, p_data) on conflict do nothing;
end $$;

create function private.import_paper(d jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  c_id uuid; t_id uuid; e_id uuid; p_id uuid; b_id uuid; new_id uuid;
  group_ids uuid[] := '{}';
  item jsonb;
  opt jsonb;
  n integer := 0;
  created jsonb := '[]';
  duplicates jsonb;
  summary jsonb;
begin
  insert into public.courses (code, slug, name)
    values (d ->> 'course', private.slug(coalesce(d ->> 'course_name', d ->> 'course')),
      coalesce(d ->> 'course_name', d ->> 'course'))
    on conflict (code) do nothing returning id into c_id;
  if c_id is not null then created := created || to_jsonb('course ' || (d ->> 'course')); end if;
  insert into public.academic_terms (year, code, name, sort_order)
    values ((d ->> 'year')::smallint, d ->> 'term', regexp_replace(d ->> 'term', '^T(\d+)$', 'Term \1'),
      coalesce(substring(d ->> 'term' from '\d+')::smallint, 0))
    on conflict (year, code) do nothing returning id into t_id;
  if t_id is not null then created := created || to_jsonb('term ' || (d ->> 'year') || ' ' || (d ->> 'term')); end if;
  insert into public.exam_types (code, name, sort_order)
    values (private.slug(d ->> 'exam_type'), d ->> 'exam_type',
      coalesce(substring(d ->> 'exam_type' from '\d+')::smallint, 9))
    on conflict (code) do nothing returning id into e_id;
  if e_id is not null then created := created || to_jsonb('examination type ' || (d ->> 'exam_type')); end if;
  select id into c_id from public.courses where code = d ->> 'course';
  select id into t_id from public.academic_terms where year = (d ->> 'year')::smallint and code = d ->> 'term';
  select id into e_id from public.exam_types where code = private.slug(d ->> 'exam_type');

  p_id := public.admin_create_paper(c_id, t_id, e_id, (d ->> 'set_number')::integer);
  if exists (select from private.import_batches where source_sha256 = d #>> '{source,sha256}') then
    raise exception 'This source file was already imported';
  end if;
  insert into private.import_batches (source_name, source_sha256, imported_by)
    values (concat_ws(' / ', d #>> '{source,archive}', d #>> '{source,inner}', d #>> '{source,file}'),
      d #>> '{source,sha256}', auth.uid()) returning id into b_id;
  insert into private.asset_files (name, mime, data)
    select a ->> 'name', a ->> 'mime', a ->> 'data' from jsonb_array_elements(coalesce(d -> 'assets', '[]')) a
    on conflict do nothing;

  for item in select * from jsonb_array_elements(d -> 'groups') loop
    insert into public.question_groups (paper_id, content) values (p_id, item ->> 'content') returning id into new_id;
    group_ids := group_ids || new_id;
  end loop;

  select coalesce(jsonb_agg(distinct i ->> 'number'), '[]') into duplicates
    from jsonb_array_elements(d -> 'questions') i
    join private.question_sources s on s.content_hash = i ->> 'content_hash';

  for item in select * from jsonb_array_elements(d -> 'questions') loop
    n := n + 1;
    begin
      insert into public.questions (paper_id, group_id, position, original_number, question_type, question_text,
          marks, difficulty, week_id)
        values (p_id, group_ids[(item ->> 'group')::integer + 1], n, item ->> 'number', item ->> 'question_type',
          item ->> 'question_text', (item ->> 'marks')::numeric, item ->> 'difficulty',
          private.week_id(c_id, (item ->> 'week')::integer)) returning id into new_id;
      for opt in select * from jsonb_array_elements(item -> 'options') loop
        insert into public.question_options (question_id, label, content, position)
          values (new_id, opt ->> 'label', opt ->> 'content', ascii(opt ->> 'label') - 64);
      end loop;
      insert into private.answer_keys (question_id, original_answer, verified_answer, correction_reason)
        values (new_id, nullif(item -> 'original_answer', 'null'), nullif(item -> 'verified_answer', 'null'),
          item ->> 'correction_reason');
      if jsonb_typeof(item -> 'original_answer') <> 'null'
        and not private.answer_is_valid(new_id, item ->> 'question_type', item -> 'original_answer') then
        raise exception 'the answer does not fit the question type or options';
      end if;
      insert into private.hints (question_id, position, content)
        select new_id, h.n, h.v
        from jsonb_array_elements_text(coalesce(item -> 'hints', '[]')) with ordinality h(v, n);
      if btrim(coalesce(item ->> 'solution', '')) <> '' then
        insert into private.solutions (question_id, content) values (new_id, item ->> 'solution');
      end if;
      insert into private.question_sources (question_id, import_batch_id, source_reference, raw_source,
          content_hash, unresolved_flags)
        values (new_id, b_id, d #>> '{source,file}', item ->> 'raw_source', item ->> 'content_hash',
          array(select jsonb_array_elements_text(coalesce(item -> 'flags', '[]'))));
      perform private.set_topics(new_id, coalesce(item -> 'topics', '[]'));
      perform private.link_assets(new_id);
    exception when others then
      raise exception 'Question %: %', coalesce(item ->> 'number', n::text), sqlerrm;
    end;
  end loop;
  if n = 0 then raise exception 'The file has no questions'; end if;

  -- Numbers and counts only: no question text or answers.
  summary := jsonb_build_object('paper', p_id, 'title', (select title from public.papers where id = p_id),
    'questions', n, 'groups', cardinality(group_ids), 'created', created, 'possible_duplicates', duplicates,
    'skipped', coalesce(d -> 'skipped', '[]'), 'paper_flags', coalesce(d -> 'flags', '[]'),
    'missing', (select jsonb_build_object(
      'answer', count(*) filter (where coalesce(i -> 'original_answer', 'null') = 'null'),
      'hint', count(*) filter (where jsonb_array_length(coalesce(i -> 'hints', '[]')) = 0),
      'solution', count(*) filter (where btrim(coalesce(i ->> 'solution', '')) = ''),
      'week', count(*) filter (where i ->> 'week' is null)) from jsonb_array_elements(d -> 'questions') i),
    'flags', (select coalesce(jsonb_object_agg(f.flag, f.numbers), '{}') from (
      select flag, jsonb_agg(i ->> 'number') as numbers from jsonb_array_elements(d -> 'questions') i,
        jsonb_array_elements_text(coalesce(i -> 'flags', '[]')) flag group by 1) f));
  update private.import_batches set report = summary where id = b_id;
  return summary;
end $$;

-- A dry run does the whole import and then undoes it, so it finds real problems.
create function public.admin_import(p_paper jsonb, p_dry_run boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  report jsonb;
begin
  perform private.require_instructor();
  if jsonb_typeof(p_paper -> 'questions') is distinct from 'array'
    or jsonb_typeof(p_paper -> 'groups') is distinct from 'array'
    or p_paper #>> '{source,sha256}' is null then
    raise exception 'This is not a prepared BRAINSTORM paper file';
  end if;
  begin
    report := private.import_paper(p_paper);
    if p_dry_run is distinct from false then raise exception using errcode = 'BS001'; end if;
  exception
    when sqlstate 'BS001' then null;
    when others then raise exception 'Nothing was imported. %', sqlerrm;
  end;
  return report || jsonb_build_object('dry_run', p_dry_run is distinct from false);
end $$;

-- Close every new function first (see the student migration), then open these.
revoke all on all functions in schema private from public, anon, authenticated, service_role;
grant execute on function private.is_instructor() to authenticated;
do $$
declare
  f regprocedure;
begin
  for f in select oid::regprocedure from pg_proc
    where pronamespace = 'public'::regnamespace and proname like 'admin\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
