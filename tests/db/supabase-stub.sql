-- Imitates the parts of Supabase the migrations rely on. Defaults here are more
-- permissive than the real project, to prove the migrations do the protecting.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role supabase_auth_admin nologin;
create role migrator nologin;

create schema auth authorization supabase_auth_admin;
grant usage on schema auth to public;
create table auth.users (id uuid primary key);
alter table auth.users owner to supabase_auth_admin;
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

grant references, trigger on auth.users to migrator;
grant usage, create on schema public to migrator;
grant usage on schema public to anon, authenticated, service_role;
do $$ begin execute format('grant create on database %I to migrator', current_database()); end $$;
alter default privileges for role migrator grant all on tables to anon, authenticated, service_role;
alter default privileges for role migrator grant all on sequences to anon, authenticated, service_role;
alter default privileges for role migrator grant all on functions to anon, authenticated, service_role;
