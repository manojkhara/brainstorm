-- Functions the website calls for guests and students. Grading, the 60-second
-- wait and stars are decided here, where a browser cannot change them.

-- Images live in the database, so one permission check covers every copy.
create table private.asset_files (
  name text primary key check (name ~ '^[0-9a-f]{16}\.(png|jpg|jpeg|svg|webp)$'),
  mime text not null check (mime in ('image/png', 'image/jpeg', 'image/svg+xml', 'image/webp')),
  data text not null check (length(data) between 1 and 4000000)
);
comment on column private.asset_files.data is 'Base64.';
alter table private.asset_files enable row level security;

create function private.require_user() returns uuid
language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  return auth.uid();
end $$;

create function private.is_visible(q_id uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select from public.questions q
    join public.papers p on p.id = q.paper_id
    join public.courses c on c.id = p.course_id
    where q.id = q_id and q.status = 'published' and p.status = 'published' and c.is_published)
$$;

-- Checks a submission and puts it in the stored format.
create function private.read_submission(q public.questions, answer jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  labels jsonb;
begin
  if q.question_type in ('MCQ', 'MSQ') then
    if jsonb_typeof(answer) is distinct from 'array' then raise exception 'Choose an option first'; end if;
    select jsonb_agg(o.label order by o.label collate "C") into labels
      from public.question_options o where o.question_id = q.id and answer ? o.label;
    if labels is null then raise exception 'Choose an option first'; end if;
    if jsonb_array_length(labels) <> jsonb_array_length(answer)
      or (q.question_type = 'MCQ' and jsonb_array_length(labels) <> 1) then
      raise exception 'That selection is not valid';
    end if;
    return labels;
  end if;
  if jsonb_typeof(answer -> 'value') is distinct from 'number' or length(answer ->> 'value') > 60 then
    raise exception 'Enter a number, for example 2.5 or -3';
  end if;
  return jsonb_build_object('value', answer -> 'value');
end $$;

-- Without a stated range or tolerance, a number must match exactly.
create function private.grade(q public.questions, answer jsonb) returns boolean
language plpgsql stable set search_path = '' as $$
declare
  k private.answer_keys;
  given numeric;
  expected numeric;
begin
  select * into k from private.answer_keys a where a.question_id = q.id;
  if k.verified_answer is null then raise exception 'This question cannot be graded yet'; end if;
  if q.question_type in ('MCQ', 'MSQ') then return answer = k.verified_answer; end if;
  if jsonb_typeof(answer) <> 'object' then return false; end if;
  given := (answer ->> 'value')::numeric;
  if given between (k.verified_answer ->> 'min')::numeric and (k.verified_answer ->> 'max')::numeric then
    return true;
  end if;
  expected := (k.verified_answer ->> 'value')::numeric;
  return coalesce(abs(given - expected)
    <= coalesce(k.absolute_tolerance, k.relative_tolerance * abs(expected), 0), false);
end $$;

create function private.star_count(hint_at timestamptz, answer_at timestamptz, solution_at timestamptz,
  solved timestamptz) returns smallint
language sql immutable set search_path = '' as $$
  select (case when least(answer_at, solution_at) <= solved then 1
    when hint_at <= solved then 2 else 3 end)::smallint
$$;

-- Everything the question page may show right now. Hints, answers and solutions
-- are added only after they were opened.
create function private.question_view(q_id uuid, u_id uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  q public.questions;
  p public.question_progress;
  k private.answer_keys;
  result jsonb;
begin
  select * into q from public.questions where id = q_id;
  select * into p from public.question_progress where question_id = q_id and user_id = u_id;
  select jsonb_build_object(
    'id', q.id, 'number', q.original_number, 'type', q.question_type, 'marks', q.marks,
    'difficulty', q.difficulty, 'text', q.question_text, 'corrected_text', q.corrected_text,
    'issue_note', q.issue_note, 'excluded', q.excluded_from_scoring,
    'week', (select w.week_number from public.course_weeks w where w.id = q.week_id),
    'topics', (select coalesce(jsonb_agg(concat_ws(': ', u.name, t.name) order by u.name, t.name), '[]')
      from public.question_topics qt join public.topics t on t.id = qt.topic_id
      left join public.topics u on u.id = t.parent_id where qt.question_id = q.id),
    'shared', (select g.content from public.question_groups g where g.id = q.group_id),
    'options', (select coalesce(jsonb_agg(jsonb_build_object('label', o.label, 'content', o.content)
      order by o.position), '[]') from public.question_options o where o.question_id = q.id),
    'paper', jsonb_build_object('id', pa.id, 'title', pa.title),
    'course', jsonb_build_object('code', c.code, 'slug', c.slug),
    'attempts', (select count(*) from public.attempts a where a.question_id = q.id and a.user_id = u_id),
    'last_attempt', (select jsonb_build_object('answer', a.submitted_answer, 'correct', a.is_correct)
      from public.attempts a where a.question_id = q.id and a.user_id = u_id
      order by a.attempted_at desc, a.id limit 1),
    'solved', p.solved_at is not null, 'stars', coalesce(p.stars, 0),
    'hint_viewed', p.first_hint_at is not null,
    'wait_ms', case when p.solved_at is null and p.reveal_allowed_at > clock_timestamp()
      then ceil(extract(epoch from p.reveal_allowed_at - clock_timestamp()) * 1000) else 0 end,
    'can_reveal', q.excluded_from_scoring or p.solved_at is not null
      or coalesce(p.reveal_allowed_at <= clock_timestamp(), false))
  into result
  from public.papers pa join public.courses c on c.id = pa.course_id where pa.id = q.paper_id;

  if p.first_hint_at is not null then
    result := result || jsonb_build_object('hints', (select coalesce(jsonb_agg(h.content order by h.position), '[]')
      from private.hints h where h.question_id = q_id));
  end if;
  if p.answer_revealed_at is not null then
    select * into k from private.answer_keys where question_id = q_id;
    result := result || jsonb_build_object('answer', jsonb_build_object(
      'verified', k.verified_answer,
      'original', case when k.original_answer <> k.verified_answer then k.original_answer end,
      'reason', k.correction_reason));
  end if;
  if p.solution_revealed_at is not null then
    result := result || jsonb_build_object('solution',
      (select s.content from private.solutions s where s.question_id = q_id));
  end if;
  return result;
end $$;

-- Locks the student's row, so two requests at once cannot both earn a reward.
create function private.open_progress(q_id uuid) returns public.question_progress
language plpgsql set search_path = '' as $$
declare
  u uuid := private.require_user();
  p public.question_progress;
begin
  if not private.is_visible(q_id) then raise exception 'Question not found'; end if;
  insert into public.question_progress (user_id, question_id) values (u, q_id) on conflict do nothing;
  select * into p from public.question_progress where user_id = u and question_id = q_id for update;
  return p;
end $$;

create function public.get_question(p_question uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := private.require_user();
begin
  if not private.is_visible(p_question) then return null; end if;
  return private.question_view(p_question, u);
end $$;

create function public.submit_answer(p_question uuid, p_answer jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p public.question_progress := private.open_progress(p_question);
  q public.questions;
  answer jsonb;
  correct boolean;
begin
  select * into q from public.questions where id = p_question;
  if q.excluded_from_scoring then raise exception 'This question is not scored'; end if;
  answer := private.read_submission(q, p_answer);
  correct := private.grade(q, answer);
  insert into public.attempts (user_id, question_id, submitted_answer, is_correct, attempted_at)
    values (p.user_id, q.id, answer, correct, clock_timestamp());
  if correct and p.solved_at is null then
    update public.question_progress set solved_at = clock_timestamp(), stars = greatest(stars,
      private.star_count(first_hint_at, answer_revealed_at, solution_revealed_at, 'infinity'))
      where user_id = p.user_id and question_id = q.id;
  end if;
  return jsonb_build_object('correct', correct);
end $$;

create function public.show_hint(p_question uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p public.question_progress := private.open_progress(p_question);
begin
  update public.question_progress set first_hint_at = coalesce(first_hint_at, clock_timestamp())
    where user_id = p.user_id and question_id = p.question_id;
end $$;

-- First request: show the hint and start the wait. After the wait, or once
-- solved, a new request opens the answer or solution.
create function public.request_reveal(p_question uuid, p_what text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p public.question_progress := private.open_progress(p_question);
  t timestamptz := clock_timestamp();
  excluded boolean;
begin
  if p_what is null or p_what not in ('answer', 'solution') then raise exception 'Unknown request'; end if;
  select excluded_from_scoring into excluded from public.questions where id = p_question;
  if p.solved_at is null and not excluded and (p.reveal_allowed_at is null or p.reveal_allowed_at > t) then
    if p.reveal_allowed_at is null then
      update public.question_progress set first_hint_at = coalesce(first_hint_at, t),
        reveal_wait_started_at = t, reveal_allowed_at = t + interval '60 seconds'
        where user_id = p.user_id and question_id = p.question_id;
    end if;
    return;
  end if;
  update public.question_progress set
    first_hint_at = case when p_what = 'solution' then coalesce(first_hint_at, t) else first_hint_at end,
    answer_revealed_at = case when p_what = 'answer' then coalesce(answer_revealed_at, t) else answer_revealed_at end,
    solution_revealed_at = case when p_what = 'solution' then coalesce(solution_revealed_at, t)
      else solution_revealed_at end,
    stars = case when excluded then stars else greatest(stars, 1::smallint) end
    where user_id = p.user_id and question_id = p.question_id;
end $$;

-- Published content only, whoever asks. Also the source of every filter menu.
create function public.get_catalog() returns jsonb
language sql stable security definer set search_path = '' as $$
  with visible as (
    select q.id, q.paper_id, q.week_id, q.marks, p.course_id from public.questions q
    join public.papers p on p.id = q.paper_id and p.status = 'published'
    join public.courses c on c.id = p.course_id and c.is_published
    where q.status = 'published')
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'code', c.code, 'slug', c.slug, 'name', c.name, 'description', c.description,
    'questions', (select count(*) from visible v where v.course_id = c.id),
    'papers', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'set', p.set_number,
        'year', t.year, 'term', t.code, 'term_name', t.name, 'exam', e.code, 'exam_name', e.name,
        'questions', (select count(*) from visible v where v.paper_id = p.id),
        'marks', (select coalesce(sum(v.marks), 0) from visible v where v.paper_id = p.id))
        order by t.year desc, t.sort_order desc, t.code desc, e.sort_order, e.name, p.set_number), '[]')
      from public.papers p join public.academic_terms t on t.id = p.term_id
      join public.exam_types e on e.id = p.exam_type_id where p.course_id = c.id and p.status = 'published'),
    'weeks', (select coalesce(jsonb_agg(jsonb_build_object('number', w.week_number, 'title', w.title,
        'questions', n.n) order by w.week_number), '[]')
      from public.course_weeks w join (select week_id, count(*) n from visible group by 1) n on n.week_id = w.id
      where w.course_id = c.id),
    -- A topic counts the questions of its subtopics too, as the filter does.
    'topics', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'questions', x.n)
        order by x.name), '[]')
      from (select t.id, concat_ws(': ', u.name, t.name) as name, count(distinct v.id) as n
        from public.topics t left join public.topics u on u.id = t.parent_id
        join public.topics s on s.id = t.id or s.parent_id = t.id
        join public.question_topics qt on qt.topic_id = s.id join visible v on v.id = qt.question_id
        where t.course_id = c.id group by t.id, u.name) x)
  ) order by c.name), '[]')
  from public.courses c where c.is_published
$$;

-- Runs with the caller's own rights: Row Level Security applies here too.
create function public.list_questions(p_filters jsonb) returns jsonb
language sql stable set search_path = '' as $$
  with rows as (
    select q.id, q.original_number, q.question_type, q.marks, q.difficulty, q.position, q.excluded_from_scoring,
      split_part(q.question_text, E'\n\n', 1) as excerpt, w.week_number, p.title, c.code,
      t.year, t.sort_order as term_order, t.code as term, e.sort_order as exam_order, e.code as exam, p.set_number,
      coalesce(g.stars, 0) as stars, g.solved_at is not null as solved,
      coalesce(g.answer_revealed_at, g.solution_revealed_at) is not null as revealed,
      exists (select from public.attempts a where a.question_id = q.id and a.user_id = auth.uid()) as attempted
    from public.questions q
    join public.papers p on p.id = q.paper_id and p.status = 'published'
    join public.courses c on c.id = p.course_id and c.is_published
    join public.academic_terms t on t.id = p.term_id
    join public.exam_types e on e.id = p.exam_type_id
    left join public.course_weeks w on w.id = q.week_id
    left join public.question_progress g on g.question_id = q.id and g.user_id = auth.uid()
    where q.status = 'published'
      and (p_filters ->> 'course' is null or c.slug = p_filters ->> 'course')
      and (p_filters ->> 'paper' is null or p.id::text = p_filters ->> 'paper')
      and (p_filters ->> 'year' is null or t.year::text = p_filters ->> 'year')
      and (p_filters ->> 'term' is null or t.code = p_filters ->> 'term')
      and (p_filters ->> 'exam' is null or e.code = p_filters ->> 'exam')
      and (p_filters ->> 'set' is null or p.set_number::text = p_filters ->> 'set')
      and (p_filters ->> 'type' is null or q.question_type = p_filters ->> 'type')
      and (p_filters ->> 'difficulty' is null or q.difficulty = p_filters ->> 'difficulty')
      and (p_filters -> 'week' is null or p_filters -> 'week' ? w.week_number::text)
      and (p_filters -> 'topic' is null or exists (
        select from public.question_topics qt join public.topics tp on tp.id = qt.topic_id
        where qt.question_id = q.id
          and (p_filters -> 'topic' ? tp.id::text or p_filters -> 'topic' ? tp.parent_id::text)))
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'number', original_number, 'type', question_type,
      'marks', marks, 'difficulty', difficulty, 'week', week_number, 'excerpt', excerpt, 'paper', title,
      'course', code, 'stars', stars, 'excluded', excluded_from_scoring,
      'status', case when solved then 'solved' when attempted then 'incorrect' when revealed then 'revealed' else 'new' end)
    order by code, year desc, term_order desc, term desc, exam_order, exam, set_number, position), '[]')
  from rows
  where case coalesce(p_filters ->> 'status', '')
      when 'new' then not attempted
      when 'attempted' then attempted
      when 'incorrect' then attempted and not solved
      when 'solved' then solved
      when 'revise' then (not solved and (attempted or revealed)) or (solved and stars = 1)
      else true end
    -- The open question stays in the list after its status changes.
    or id::text = p_filters ->> 'keep'
$$;

create function public.get_progress() returns jsonb
language sql stable set search_path = '' as $$
  with items as (
    select q.id, q.original_number, p.title, p.id as paper_id, c.code, c.name as course, c.slug, w.week_number,
      coalesce(g.stars, 0) as stars, g.solved_at is not null as solved,
      coalesce(g.answer_revealed_at, g.solution_revealed_at) is not null as revealed,
      exists (select from public.attempts a where a.question_id = q.id and a.user_id = auth.uid()) as attempted
    from public.questions q
    join public.papers p on p.id = q.paper_id and p.status = 'published'
    join public.courses c on c.id = p.course_id and c.is_published
    left join public.course_weeks w on w.id = q.week_id
    left join public.question_progress g on g.question_id = q.id and g.user_id = auth.uid()
    where q.status = 'published' and not q.excluded_from_scoring
  ), groups as (
    select 'course' as kind, course as label, 0 as ord, jsonb_build_object('course', slug) as link, i.* from items i
    union all select 'week', code || ' week ' || week_number, week_number,
      jsonb_build_object('course', slug, 'week', week_number), i.* from items i where week_number is not null
    union all select 'topic', code || ': ' || concat_ws(': ', u.name, t.name), 0, jsonb_build_object('course', slug, 'topic', t.id), i.*
      from items i join public.question_topics qt on qt.question_id = i.id join public.topics t on t.id = qt.topic_id
      left join public.topics u on u.id = t.parent_id
    union all select 'exam', title, 0, jsonb_build_object('paper', paper_id), i.* from items i
  ), tallied as (
    select kind, label, ord, link, count(*) as total, count(*) filter (where attempted) as attempted,
      count(*) filter (where solved) as solved, sum(stars) as stars from groups group by 1, 2, 3, 4
  )
  select jsonb_build_object(
    'total', (select count(*) from items),
    'attempted', (select count(*) from items where attempted),
    'solved', (select count(*) from items where solved),
    'incorrect', (select count(*) from items where attempted and not solved),
    'revise', (select count(*) from items
      where (not solved and (attempted or revealed)) or (solved and stars = 1)),
    'stars', (select coalesce(sum(stars), 0) from items),
    'submissions', (select count(*) from public.attempts a join items i on i.id = a.question_id
      where a.user_id = auth.uid()),
    'correct_submissions', (select count(*) from public.attempts a join items i on i.id = a.question_id
      where a.user_id = auth.uid() and a.is_correct),
    'groups', (select coalesce(jsonb_agg(to_jsonb(t) order by t.ord, t.label), '[]') from tallied t),
    'history', (select coalesce(jsonb_agg(to_jsonb(h) order by h.attempted_at desc), '[]') from (
      select a.attempted_at, a.is_correct as correct, i.id, i.original_number as number, i.title as paper
      from public.attempts a join items i on i.id = a.question_id where a.user_id = auth.uid()
      order by a.attempted_at desc limit 25) h),
    'reports', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc), '[]') from (
      select e.created_at, e.category, e.description, e.status, e.instructor_response as response
      from public.error_reports e where e.user_id = auth.uid()
      order by e.created_at desc limit 25) r))
$$;

create function public.report_error(p_question uuid, p_category text, p_description text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.require_user();
begin
  if not private.is_visible(p_question) then raise exception 'Question not found'; end if;
  if char_length(btrim(coalesce(p_description, ''))) not between 1 and 2000 then
    raise exception 'Describe the problem in up to 2000 characters';
  end if;
  if (select count(*) from public.error_reports
      where user_id = u and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Too many reports. Please try again later';
  end if;
  insert into public.error_reports (user_id, question_id, category, description)
    values (u, p_question, p_category, btrim(p_description));
end $$;

create function public.get_me() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('instructor', private.is_instructor(),
    'name', (select display_name from public.profiles where user_id = auth.uid()))
  where auth.uid() is not null
$$;

create function public.set_name(p_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 80 then
    raise exception 'Enter a name of up to 80 characters';
  end if;
  update public.profiles set display_name = btrim(p_name) where user_id = private.require_user();
end $$;

create function public.get_asset(p_name text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('mime', f.mime, 'data', f.data) from private.asset_files f
  where f.name = p_name and auth.uid() is not null and (
    private.is_instructor()
    or exists (select from public.question_assets a join public.questions q
      on q.id = a.question_id or q.group_id = a.group_id
      where a.storage_path = f.name and private.is_visible(q.id))
    or exists (select from private.solution_assets a join public.question_progress g
      on g.question_id = a.question_id and g.user_id = auth.uid() and g.solution_revealed_at is not null
      where a.storage_path = f.name and private.is_visible(a.question_id)))
$$;

-- Supabase lets every role use new tables and functions by default, so close
-- everything first and open only what is needed.
revoke all on private.asset_files from public, anon, authenticated, service_role;
revoke all on all functions in schema private, public from public, anon, authenticated, service_role;
grant execute on function private.is_instructor() to authenticated;
grant execute on function public.get_catalog() to anon, authenticated;
grant execute on function public.get_question(uuid), public.submit_answer(uuid, jsonb), public.show_hint(uuid),
  public.request_reveal(uuid, text), public.list_questions(jsonb), public.get_progress(),
  public.report_error(uuid, text, text), public.get_me(), public.set_name(text), public.get_asset(text)
  to authenticated;
