-- Two layers: grants decide which tables a role can touch, Row Level Security
-- decides which rows. Start from nothing and add only what is needed.

do $$
declare
  t record;
begin
  for t in select schemaname, tablename from pg_tables where schemaname in ('public', 'private') loop
    execute format('alter table %I.%I enable row level security', t.schemaname, t.tablename);
  end loop;
end $$;

revoke all on all tables in schema public, private from public, anon, authenticated, service_role;
revoke all on all sequences in schema public, private from public, anon, authenticated, service_role;
revoke all on all functions in schema private from public, anon, authenticated, service_role;
revoke all on schema private from public, anon, authenticated, service_role;

-- Runs with the owner's rights because users cannot read user_roles.
create function private.is_instructor() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select from private.user_roles r where r.user_id = (select auth.uid()))
$$;
revoke all on function private.is_instructor() from public, anon, service_role;
grant execute on function private.is_instructor() to authenticated;

-- Guests may browse the catalogue but not open questions.
grant select on public.courses, public.academic_terms, public.exam_types, public.papers,
  public.course_weeks, public.topics, public.question_types to anon, authenticated;
grant select on public.questions, public.question_groups, public.question_options,
  public.question_topics, public.question_assets, public.profiles, public.attempts,
  public.question_progress, public.error_reports to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant insert (question_id, category, description) on public.error_reports to authenticated;

create policy "everyone reads terms" on public.academic_terms
  for select to anon, authenticated using (true);
create policy "everyone reads exam types" on public.exam_types
  for select to anon, authenticated using (true);
create policy "everyone reads question types" on public.question_types
  for select to anon, authenticated using (true);

-- Each nested lookup below is itself filtered by the policies of the parent table.
create policy "published courses" on public.courses
  for select to anon, authenticated using (is_published);
create policy "published papers" on public.papers
  for select to anon, authenticated using (
    status = 'published' and exists (select from public.courses c where c.id = course_id));
create policy "weeks of visible courses" on public.course_weeks
  for select to anon, authenticated using (
    exists (select from public.courses c where c.id = course_id));
create policy "topics of visible courses" on public.topics
  for select to anon, authenticated using (
    exists (select from public.courses c where c.id = course_id));

create policy "published questions" on public.questions
  for select to authenticated using (
    status = 'published' and exists (
      select from public.papers p where p.id = paper_id and p.status = 'published'));
create policy "groups of visible questions" on public.question_groups
  for select to authenticated using (
    exists (select from public.questions q where q.group_id = question_groups.id));
create policy "options of visible questions" on public.question_options
  for select to authenticated using (
    exists (select from public.questions q where q.id = question_id));
create policy "topics of visible questions" on public.question_topics
  for select to authenticated using (
    exists (select from public.questions q where q.id = question_id));
create policy "assets of visible questions" on public.question_assets
  for select to authenticated using (
    exists (select from public.questions q
      where q.id = question_assets.question_id or q.group_id = question_assets.group_id));

create policy "instructors read courses" on public.courses
  for select to authenticated using ((select private.is_instructor()));
create policy "instructors read papers" on public.papers
  for select to authenticated using ((select private.is_instructor()));
create policy "instructors read questions" on public.questions
  for select to authenticated using ((select private.is_instructor()));
create policy "instructors read groups" on public.question_groups
  for select to authenticated using ((select private.is_instructor()));
create policy "instructors read group assets" on public.question_assets
  for select to authenticated using ((select private.is_instructor()));
create policy "instructors read reports" on public.error_reports
  for select to authenticated using ((select private.is_instructor()));

create policy "own profile" on public.profiles
  for select to authenticated using (user_id = (select auth.uid()));
create policy "edit own profile" on public.profiles
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own attempts" on public.attempts
  for select to authenticated using (user_id = (select auth.uid()));
create policy "own question progress" on public.question_progress
  for select to authenticated using (user_id = (select auth.uid()));
create policy "own reports" on public.error_reports
  for select to authenticated using (user_id = (select auth.uid()));
create policy "report visible questions" on public.error_reports
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and exists (select from public.questions q where q.id = question_id));
