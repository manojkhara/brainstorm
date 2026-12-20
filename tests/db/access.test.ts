import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ALICE, BOB, COURSE, createDatabase, DRAFT, isolated, MCQ, NAT, PAPER, type Role, seed, type Session, TEACHER,
} from "./helpers";

let db: PGlite;
beforeAll(async () => {
  db = await createDatabase();
  await seed(db);
}, 60_000);
afterAll(() => db?.close());

const test = (name: string, fn: (s: Session) => Promise<void>) => it(name, () => isolated(db, fn));

const PRIVATE = [
  "user_roles", "answer_keys", "hints", "solutions", "solution_assets",
  "import_batches", "question_sources", "content_history", "asset_files",
].map((t) => `private.${t}`);
const CATALOGUE = [
  "academic_terms", "course_weeks", "courses", "exam_types", "papers", "question_types", "topics",
];
const LOGGED_IN = [
  "attempts", "error_reports", "profiles", "question_assets", "question_groups",
  "question_options", "question_progress", "question_topics", "questions",
];
const PERSONAL = ["attempts", "question_progress", "error_reports", "profiles"];

describe("permissions", () => {
  test("every table has row level security", async (s) => {
    expect(await s.rows(`select relname from pg_class c join pg_namespace n on n.oid = relnamespace
      where nspname in ('public', 'private') and relkind in ('r', 'p') and not relrowsecurity`)).toEqual([]);
  });

  test("grants are exactly the intended ones", async (s) => {
    const grants = async (role: Role, privilege: string) =>
      (await s.rows<{ t: string }>(
        `select case nspname when 'public' then '' else nspname || '.' end || relname t
         from pg_class c join pg_namespace n on n.oid = relnamespace
         where nspname in ('public', 'private') and relkind in ('r', 'p', 'v', 'm')
           and has_table_privilege($1, c.oid, $2)`, [role, privilege])).map((r) => r.t).sort();
    expect(await grants("anon", "select")).toEqual(CATALOGUE);
    expect(await grants("authenticated", "select")).toEqual([...CATALOGUE, ...LOGGED_IN].sort());
    expect(await grants("service_role", "select")).toEqual([]);
    for (const role of ["anon", "authenticated", "service_role"] as const)
      for (const p of ["insert", "update", "delete", "truncate", "references", "trigger"])
        expect(await grants(role, p), `${role} ${p}`).toEqual([]);
    const columns = await s.rows(`select g.rolname, p.privilege, c.relname, a.attname
      from pg_class c join pg_namespace n on n.oid = relnamespace
      join pg_attribute a on attrelid = c.oid and attnum > 0 and not attisdropped
      cross join (values ('anon'), ('authenticated'), ('service_role')) g(rolname)
      cross join (values ('INSERT'), ('UPDATE')) p(privilege)
      where nspname in ('public', 'private') and relkind = 'r'
        and has_column_privilege(g.rolname, c.oid, attnum, p.privilege)`);
    expect(columns.map((c) => Object.values(c).join(" ")).sort()).toEqual([
      "authenticated INSERT error_reports category",
      "authenticated INSERT error_reports description",
      "authenticated INSERT error_reports question_id",
      "authenticated UPDATE profiles display_name",
    ]);
  });

  test("only the intended functions are callable", async (s) => {
    const callable = async (role: Role) => (await s.rows<{ f: string }>(`select proname f from pg_proc p
      join pg_namespace n on n.oid = pronamespace where nspname in ('public', 'private')
      and has_function_privilege($1, p.oid, 'execute')`, [role])).map((r) => r.f).sort();
    expect(await callable("anon")).toEqual(["get_catalog"]);
    expect(await callable("service_role")).toEqual([]);
    // Every admin function checks the role itself: see api.test.ts.
    expect((await callable("authenticated")).filter((f) => !f.startsWith("admin_"))).toEqual([
      "get_asset", "get_catalog", "get_me", "get_paper_answers", "get_progress", "get_question", "is_instructor",
      "list_questions", "open_paper_answers", "question_act",
      "report_error", "request_reveal", "set_name", "show_hint", "submit_answer",
    ]);
  });

  // Fails when a column is added, so that each new one is checked for leaks.
  test("question columns visible to students are reviewed", async (s) => {
    const rows = await s.rows<{ t: string; c: string }>(`select table_name::text t,
      string_agg(column_name::text, ' ' order by ordinal_position) c from information_schema.columns
      where table_schema = 'public'
        and table_name in ('questions', 'question_options', 'question_assets', 'question_groups')
      group by 1`);
    expect(Object.fromEntries(rows.map((r) => [r.t, r.c]))).toEqual({
      questions:
        "id paper_id group_id position original_number question_type question_text corrected_text issue_note " +
        "excluded_from_scoring marks difficulty week_id status first_verified_at created_at updated_at",
      question_options: "id question_id label content position",
      question_assets: "id question_id group_id storage_path alt_text position",
      question_groups: "id paper_id content",
    });
  });

  for (const [who, role, user] of [
    ["guest", "anon", ""],
    ["student", "authenticated", ALICE],
    ["instructor", "authenticated", TEACHER],
    ["service role", "service_role", ""],
  ] as const)
    test(`${who} cannot read any private table directly`, async (s) => {
      await s.as(role, user);
      for (const table of PRIVATE) expect(await s.error(`select * from ${table}`)).toMatch(/permission denied/);
    });
});

describe("guest", () => {
  test("browses published papers but cannot open questions", async (s) => {
    await s.as("anon");
    expect(await s.count("courses")).toBe(1);
    expect(await s.count("papers")).toBe(1);
    expect(await s.error("select * from questions")).toMatch(/permission denied/);
  });
});

describe("student", () => {
  test("sees only published questions and their parts", async (s) => {
    await s.as("authenticated", ALICE);
    expect((await s.rows("select id from questions order by id")).map((r) => r.id)).toEqual([MCQ, NAT]);
    expect(await s.count("question_options")).toBe(3);
    expect(await s.count("question_groups")).toBe(1);
    expect(await s.rows("select storage_path from question_assets")).toEqual([{ storage_path: "shared.png" }]);
  });

  for (const [what, sql] of [
    ["question", `update questions set status = 'under_review' where id = '${MCQ}'`],
    ["paper", `update papers set status = 'under_review' where id = '${PAPER}'`],
    ["course", `update courses set is_published = false where id = '${COURSE}'`],
  ] as const)
    test(`loses access when the ${what} is withdrawn`, async (s) => {
      await s.as("migrator");
      await s.rows(sql);
      await s.as("authenticated", ALICE);
      expect(await s.count("question_options")).toBe(0);
      expect(await s.rows("select id from questions where id = $1", [MCQ])).toEqual([]);
    });

  for (const [name, me] of [["Alice", ALICE], ["Bob", BOB]] as const)
    test(`${name} sees only their own data`, async (s) => {
      await s.as("authenticated", me);
      for (const table of PERSONAL)
        expect(await s.rows(`select distinct user_id from ${table}`), table).toEqual([{ user_id: me }]);
    });

  test("without an identity sees no personal data", async (s) => {
    await s.as("authenticated");
    for (const table of PERSONAL) expect(await s.count(table), table).toBe(0);
  });

  test("cannot fake attempts, stars, timers or a role", async (s) => {
    await s.as("authenticated", ALICE);
    for (const sql of [
      `insert into attempts (user_id, question_id, submitted_answer, is_correct) values ('${ALICE}', '${NAT}', '{}', true)`,
      "update question_progress set stars = 3, solved_at = now()",
      "update question_progress set reveal_allowed_at = now()",
      "delete from attempts",
      "update questions set question_text = 'x'",
      `insert into private.user_roles (user_id, role) values ('${ALICE}', 'admin')`,
    ])
      expect(await s.error(sql), sql).toMatch(/permission denied/);
  });

  test("edits only their own display name", async (s) => {
    await s.as("authenticated", ALICE);
    expect(await s.rows("update profiles set display_name = 'Al' returning user_id")).toEqual([{ user_id: ALICE }]);
    expect(await s.error(`update profiles set user_id = '${BOB}'`)).toMatch(/permission denied/);
  });

  test("reports errors as themselves, on visible questions only", async (s) => {
    await s.as("authenticated", ALICE);
    const report = (q: string) => `insert into error_reports (question_id, category, description)
      values ('${q}', 'answer', 'wrong') returning user_id, status`;
    expect(await s.rows(report(NAT))).toEqual([{ user_id: ALICE, status: "open" }]);
    expect(await s.error(report(DRAFT))).toMatch(/row-level security/);
    expect(
      await s.error(`insert into error_reports (question_id, category, description, user_id)
        values ('${NAT}', 'answer', 'x', '${BOB}')`),
    ).toMatch(/permission denied/);
  });
});

describe("instructor", () => {
  test("reads drafts and all reports but no personal progress", async (s) => {
    await s.as("authenticated", TEACHER);
    expect(await s.count("questions")).toBe(3);
    expect(await s.count("question_assets")).toBe(2);
    expect(await s.count("error_reports")).toBe(2);
    expect(await s.count("attempts")).toBe(0);
    expect(await s.count("question_progress")).toBe(0);
  });

  test("loses that access when the role is removed", async (s) => {
    await s.as("migrator");
    await s.rows("delete from private.user_roles");
    await s.as("authenticated", TEACHER);
    expect(await s.count("questions")).toBe(2);
  });
});

test("signing up creates a profile without a role", async (s) => {
  const id = "00000000-0000-4000-8000-000000000099";
  await s.as("supabase_auth_admin");
  await s.rows("insert into auth.users values ($1)", [id]);
  await s.as("migrator");
  expect(await s.rows("select 1 from profiles where user_id = $1", [id])).toHaveLength(1);
  expect(await s.rows("select 1 from private.user_roles where user_id = $1", [id])).toHaveLength(0);
});
