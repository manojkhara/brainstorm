-- Answer mode no longer opens answers in Practice. Viewing a paper's answers is recorded on its own:
-- Practice still offers hints, the wait, the answer and the solution, and still grades answers.
-- A question whose answers were viewed earns at most 1 star, and only by being solved.

alter table public.question_progress add column answers_viewed_at timestamptz;

-- Rows opened by answer mode before this change. Practice opens the answer of an unsolved, scored
-- question only after the wait, and never gives several questions the same time; answer mode did
-- both. Mark those papers as viewed, hide the answers answer mode opened in Practice again, and take
-- back the star it gave to questions that were not solved.
with opened as (
  select g.user_id, g.question_id, q.paper_id, g.answer_revealed_at as at
  from public.question_progress g join public.questions q on q.id = g.question_id
  where g.answer_revealed_at is not null and (
    (not q.excluded_from_scoring and (g.solved_at is null or g.solved_at > g.answer_revealed_at)
      and (g.reveal_allowed_at is null or g.reveal_allowed_at > g.answer_revealed_at))
    or exists (select from public.question_progress h join public.questions r on r.id = h.question_id
      where h.user_id = g.user_id and r.paper_id = q.paper_id and h.question_id <> g.question_id
        and h.answer_revealed_at = g.answer_revealed_at))
), viewed as (
  select user_id, paper_id, min(at) as at from opened group by 1, 2
)
update public.question_progress g set answers_viewed_at = v.at,
    answer_revealed_at = case when o.question_id is null then g.answer_revealed_at end,
    stars = case when o.question_id is not null and g.solved_at is null and g.solution_revealed_at is null
      then 0 else g.stars end
  from public.questions q
    join viewed v on v.paper_id = q.paper_id
    left join opened o on o.question_id = q.id and o.user_id = v.user_id
  where q.id = g.question_id and v.user_id = g.user_id;

create function private.answers_open(p_paper uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select from public.papers p join public.courses c on c.id = p.course_id
    where p.id = p_paper and p.status = 'published' and c.is_published and p.answers_released_at is not null)
$$;

create or replace function public.open_paper_answers(p_paper uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.require_user();
  n integer;
begin
  if not private.answers_open(p_paper) then
    raise exception 'The answers to this paper are not available';
  end if;
  insert into public.question_progress (user_id, question_id)
    select u, q.id from public.questions q where q.paper_id = p_paper and q.status = 'published'
    order by q.id
    on conflict do nothing;
  update public.question_progress g set answers_viewed_at = coalesce(g.answers_viewed_at, clock_timestamp())
    from public.questions q
    where g.user_id = u and g.question_id = q.id and q.paper_id = p_paper and q.status = 'published';
  get diagnostics n = row_count;
  return n;
end $$;

-- The answer keys of a released paper, for the questions whose answers this student chose to view.
create function public.get_paper_answers(p_paper uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := private.require_user();
begin
  if not private.answers_open(p_paper) then return '{}'; end if;
  return (select coalesce(jsonb_object_agg(q.id, jsonb_build_object(
      'verified', k.verified_answer,
      'original', case when k.original_answer <> k.verified_answer then k.original_answer end,
      'reason', k.correction_reason)), '{}')
    from public.questions q
    join public.question_progress g on g.question_id = q.id and g.user_id = u and g.answers_viewed_at is not null
    join private.answer_keys k on k.question_id = q.id
    where q.paper_id = p_paper and q.status = 'published');
end $$;

create or replace function private.question_view(q_id uuid, u_id uuid) returns jsonb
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
    'answers_viewed', p.answers_viewed_at is not null,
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

create or replace function public.submit_answer(p_question uuid, p_answer jsonb) returns jsonb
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
      private.star_count(first_hint_at, least(answer_revealed_at, answers_viewed_at),
        solution_revealed_at, 'infinity'))
      where user_id = p.user_id and question_id = q.id;
  end if;
  return jsonb_build_object('correct', correct);
end $$;

create or replace function private.regrade(q public.questions) returns void
language plpgsql set search_path = '' as $$
begin
  if q.excluded_from_scoring then return; end if;
  update public.attempts a set is_correct = private.grade(q, a.submitted_answer)
    where a.question_id = q.id and a.is_correct is distinct from private.grade(q, a.submitted_answer);
  update public.question_progress p set solved_at = f.at, stars = greatest(p.stars,
    private.star_count(p.first_hint_at, least(p.answer_revealed_at, p.answers_viewed_at),
      p.solution_revealed_at, f.at))
    from (select user_id, min(attempted_at) as at from public.attempts
      where question_id = q.id and is_correct group by 1) f
    where p.question_id = q.id and p.user_id = f.user_id and p.solved_at is null;
end $$;

revoke all on function private.answers_open(uuid), public.get_paper_answers(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.get_paper_answers(uuid) to authenticated;
