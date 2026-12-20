-- Answer mode. An instructor releases the answers of a published paper. A student who then opens
-- them sees every answer key of that paper at once, without hints or solutions, and each of those
-- questions counts as "answer opened": it can earn at most one star. Stars already earned stay.

alter table public.papers add column answers_released_at timestamptz;

create function public.admin_release_answers(p_paper uuid, p_released boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_instructor();
  update public.papers set answers_released_at =
      case when p_released then coalesce(answers_released_at, now()) end
    where id = p_paper;
  if not found then raise exception 'Paper not found'; end if;
end $$;

create function public.open_paper_answers(p_paper uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.require_user();
  t timestamptz := clock_timestamp();
  n integer;
begin
  if p_paper is null or not exists (select from public.papers p join public.courses c on c.id = p.course_id
      where p.id = p_paper and p.status = 'published' and c.is_published and p.answers_released_at is not null) then
    raise exception 'The answers to this paper are not available';
  end if;
  insert into public.question_progress (user_id, question_id)
    select u, q.id from public.questions q where q.paper_id = p_paper and q.status = 'published'
    order by q.id
    on conflict do nothing;
  update public.question_progress g set answer_revealed_at = coalesce(g.answer_revealed_at, t),
      stars = case when q.excluded_from_scoring then g.stars else greatest(g.stars, 1::smallint) end
    from public.questions q
    where g.user_id = u and g.question_id = q.id and q.paper_id = p_paper and q.status = 'published';
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.get_catalog() returns jsonb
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
        'marks', (select coalesce(sum(v.marks), 0) from visible v where v.paper_id = p.id),
        'answers_released', p.answers_released_at is not null)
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

revoke all on function public.admin_release_answers(uuid, boolean), public.open_paper_answers(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_release_answers(uuid, boolean), public.open_paper_answers(uuid)
  to authenticated;
