import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ALICE, BOB, createDatabase, DRAFT, isolated, MCQ, NAT, PAPER, seed, type Session, TEACHER } from "./helpers";

let db: PGlite;
beforeAll(async () => {
  db = await createDatabase();
  await seed(db);
  // Start without the progress that the access tests use.
  await db.exec("delete from public.attempts; delete from public.question_progress; delete from public.error_reports;");
}, 60_000);
afterAll(() => db?.close());

const test = (name: string, fn: (s: Session) => Promise<void>) => it(name, () => isolated(db, fn));

type View = {
  stars: number; solved: boolean; wait_ms: number; can_reveal: boolean; attempts: number; answers_viewed: boolean;
  hints?: string[]; answer?: { verified: unknown; original: unknown; reason: string | null }; solution?: string;
};
const view = async (s: Session, q = MCQ) =>
  (await s.rows<{ v: View | null }>("select get_question($1) v", [q]))[0]!.v!;
const submit = async (s: Session, answer: unknown, q = MCQ) =>
  (await s.rows<{ v: { correct: boolean } }>("select submit_answer($1, $2::text::jsonb) v", [q, JSON.stringify(answer)]))[0]!.v.correct;
const reveal = (s: Session, what: string, q = MCQ) => s.rows("select request_reveal($1, $2)", [q, what]);
const student = (s: Session, id = ALICE) => s.as("authenticated", id);
const teacher = (s: Session) => s.as("authenticated", TEACHER);
/** Moves the clock back on the stored wait, as if a minute had passed. */
async function waitOver(s: Session, q = MCQ) {
  await s.as("migrator");
  await s.rows(`update question_progress set reveal_wait_started_at = reveal_wait_started_at - interval '61 seconds',
    reveal_allowed_at = reveal_allowed_at - interval '61 seconds' where question_id = $1`, [q]);
  await student(s);
}

describe("grading", () => {
  test("MCQ compares one option", async (s) => {
    await student(s);
    expect(await submit(s, ["A"])).toBe(false);
    expect(await submit(s, ["B"])).toBe(true);
    for (const bad of [[], ["A", "B"], ["Z"], "B", { value: 1 }, null])
      expect(await s.error("select submit_answer($1, $2::text::jsonb)", [MCQ, JSON.stringify(bad)])).toMatch(/option|selection/);
  });

  test("MSQ compares the whole set in any order", async (s) => {
    await teacher(s);
    await s.rows("select admin_bulk($1, $2, 'fix')", [JSON.stringify([MCQ]), JSON.stringify({ status: "under_review" })]);
    await s.rows("select admin_save_question($1, $2, 'two are right')", [MCQ, JSON.stringify({
      question_type: "MSQ", verified_answer: ["A", "C"], correction_reason: "two are right" })]);
    await s.rows("select admin_bulk($1, $2, 'fix')", [JSON.stringify([MCQ]), JSON.stringify({ status: "published" })]);
    await student(s);
    expect(await submit(s, ["A"])).toBe(false);
    expect(await submit(s, ["A", "B", "C"])).toBe(false);
    expect(await submit(s, ["C", "A"])).toBe(true);
  });

  for (const [name, key, right, wrong] of [
    ["exact", { verified_answer: { value: 2.5 } }, [2.5, 2.50], [2.51, -2.5]],
    ["range", { verified_answer: { value: 2.5, min: 2.4, max: 2.6 } }, [2.4, 2.6, 2.5], [2.39, 2.61]],
    ["absolute tolerance", { absolute_tolerance: 0.1 }, [2.4, 2.6], [2.39, 2.61]],
    ["relative tolerance", { relative_tolerance: 0.1 }, [2.25, 2.75], [2.24, 2.76]],
    ["negative", { verified_answer: { value: -3 } }, [-3], [3]],
  ] as const)
    test(`NAT with ${name}`, async (s) => {
      await teacher(s);
      await s.rows("select admin_bulk($1, '{\"status\": \"under_review\"}', 'x')", [JSON.stringify([NAT])]);
      await s.rows("select admin_save_question($1, $2, 'x')", [NAT, JSON.stringify({ ...key, correction_reason: "x" })]);
      await s.rows("select admin_bulk($1, '{\"status\": \"published\"}', 'x')", [JSON.stringify([NAT])]);
      await student(s);
      for (const value of wrong) expect(await submit(s, { value }, NAT), `${value}`).toBe(false);
      for (const value of right) expect(await submit(s, { value }, NAT), `${value}`).toBe(true);
    });

  test("NAT rejects text", async (s) => {
    await student(s);
    for (const bad of [{ value: "2.5" }, {}, [2.5], null])
      expect(await s.error("select submit_answer($1, $2::text::jsonb)", [NAT, JSON.stringify(bad)])).toMatch(/Enter a number/);
  });
});

describe("reveal timer", () => {
  test("nothing secret is in the first view or after a wrong attempt", async (s) => {
    await student(s);
    for (const step of [async () => {}, () => submit(s, ["A"])]) {
      await step();
      const v = await view(s);
      for (const key of ["hints", "answer", "solution"]) expect(v).not.toHaveProperty(key);
      expect(JSON.stringify(v)).not.toMatch(/worked|hint"?:? ?"hint/);
    }
  });

  test("the first request shows a hint and waits, repeated requests do not restart or bypass it", async (s) => {
    await student(s);
    await reveal(s, "solution");
    const first = await view(s);
    expect(first.hints).toEqual(["hint"]);
    expect(first.wait_ms).toBeGreaterThan(55_000);
    expect(first.wait_ms).toBeLessThanOrEqual(60_000);
    for (const what of ["answer", "solution", "answer"]) await reveal(s, what);
    const later = await view(s);
    expect(later.wait_ms).toBeLessThanOrEqual(first.wait_ms);
    expect(later).not.toHaveProperty("answer");
    expect(later).not.toHaveProperty("solution");
    expect(later.stars).toBe(0);
  });

  test("after the wait nothing opens until asked, and each part opens separately", async (s) => {
    await student(s);
    await reveal(s, "answer");
    await waitOver(s);
    let v = await view(s);
    expect([v.can_reveal, v.wait_ms, v.stars]).toEqual([true, 0, 0]);
    expect(v).not.toHaveProperty("answer");
    await reveal(s, "answer");
    v = await view(s);
    expect(v.answer).toEqual({ verified: ["B"], original: null, reason: null });
    expect(v).not.toHaveProperty("solution");
    await reveal(s, "solution");
    expect((await view(s)).solution).toBe("worked");
  });

  test("a correct answer removes the wait", async (s) => {
    await student(s);
    await reveal(s, "answer");
    await submit(s, ["B"]);
    expect(await view(s)).toMatchObject({ solved: true, wait_ms: 0, can_reveal: true, stars: 2 });
    await reveal(s, "answer");
    expect(await view(s)).toHaveProperty("answer");
  });

  test("the wait belongs to one student and one question", async (s) => {
    await student(s);
    await reveal(s, "answer");
    expect((await view(s, NAT)).wait_ms).toBe(0);
    await student(s, BOB);
    expect(await view(s)).toMatchObject({ wait_ms: 0, can_reveal: false, hint_viewed: false });
  });
});

describe("stars", () => {
  test("3 without help, even after wrong attempts, and never reduced", async (s) => {
    await student(s);
    await submit(s, ["A"]);
    expect((await view(s)).stars).toBe(0);
    await submit(s, ["B"]);
    await s.rows("select show_hint($1)", [MCQ]);
    await reveal(s, "solution");
    await submit(s, ["A"]);
    await submit(s, ["B"]);
    expect(await view(s)).toMatchObject({ stars: 3, attempts: 4, solved: true });
  });
  test("2 after a hint", async (s) => {
    await student(s);
    await s.rows("select show_hint($1)", [MCQ]);
    await submit(s, ["B"]);
    expect((await view(s)).stars).toBe(2);
  });
  test("1 after a reveal, and solving later adds nothing", async (s) => {
    await student(s);
    await reveal(s, "solution");
    await waitOver(s);
    await reveal(s, "solution");
    expect(await view(s)).toMatchObject({ stars: 1, solved: false });
    await submit(s, ["B"]);
    expect(await view(s)).toMatchObject({ stars: 1, solved: true });
  });
});

describe("access", () => {
  test("guests get the catalogue only", async (s) => {
    await s.as("anon");
    const [row] = await s.rows<{ v: { questions: number }[] }>("select get_catalog() v");
    expect(row!.v[0]!.questions).toBe(2);
    for (const call of [`get_question('${MCQ}')`, `submit_answer('${MCQ}', '["B"]')`, "list_questions('{}')", "get_asset('x')"])
      expect(await s.error(`select ${call}`)).toMatch(/permission denied/);
  });

  test("hidden questions cannot be opened, answered or revealed", async (s) => {
    await student(s);
    expect(await view(s, DRAFT)).toBeNull();
    for (const call of [`submit_answer('${DRAFT}', '{"value": 1}')`, `show_hint('${DRAFT}')`,
      `request_reveal('${DRAFT}', 'answer')`, `report_error('${DRAFT}', 'other', 'x')`])
      expect(await s.error(`select ${call}`)).toMatch(/not found/);
  });

  test("students cannot call any instructor function", async (s) => {
    await student(s);
    const zero = "00000000-0000-4000-8000-000000000000";
    const names = (await s.rows<{ f: string; n: number }>(`select proname f, pronargs::int n from pg_proc
      where pronamespace = 'public'::regnamespace and proname like 'admin%'`)).map((r) => r.f).sort();
    const calls: Record<string, string> = {
      admin_add_asset: "'a', 'b', 'c'", admin_bulk: "'[]', '{}', ''", admin_create_paper: `'${zero}', '${zero}', '${zero}', 1`,
      admin_create_question: `'${PAPER}', '9', 'NAT'`, admin_delete: `'question', '${DRAFT}'`, admin_import: "'{}', true",
      admin_overview: "", admin_question: `'${MCQ}'`, admin_questions: "'{}'", admin_release_answers: `'${PAPER}', true`, admin_reports: "",
      admin_save_catalog: "'course', '{}'", admin_save_question: `'${MCQ}', '{}', ''`,
      admin_set_paper: `'${PAPER}', '', 'draft'`, admin_update_report: `'${zero}', 'open', ''`,
    };
    expect(names).toEqual(Object.keys(calls));
    for (const name of names)
      expect(await s.error(`select ${name}(${calls[name]})`), name).toMatch(/Only instructors/);
  });

  test("images follow the question they belong to", async (s) => {
    const [shared, draft, solution] = ["a", "b", "c"].map((c) => c.repeat(16) + ".png");
    await s.as("migrator");
    for (const name of [shared, draft, solution])
      await s.rows("insert into private.asset_files values ($1, 'image/png', 'AAAA')", [name]);
    await s.rows("update questions set status = 'under_review' where id in ($1, $2)", [MCQ, NAT]);
    await s.rows("select set_config('app.change_reason', 'x', true)");
    await s.rows("insert into question_assets (question_id, storage_path) values ($1, $2), ($3, $4)", [NAT, shared, DRAFT, draft]);
    await s.rows("insert into private.solution_assets (question_id, storage_path) values ($1, $2)", [MCQ, solution]);
    for (const status of ["verified", "published"])
      await s.rows("update questions set status = $1::text::content_status where id in ($2, $3)", [status, MCQ, NAT]);
    const can = async (name?: string) => (await s.rows<{ v: unknown }>("select get_asset($1) v", [name]))[0]!.v !== null;
    await student(s);
    expect([await can(shared), await can(draft), await can(solution)]).toEqual([true, false, false]);
    await submit(s, ["B"]);
    await reveal(s, "solution");
    expect(await can(solution)).toBe(true);
    await teacher(s);
    expect(await can(draft)).toBe(true);
  });
});

describe("lists and progress", () => {
  const list = async (s: Session, filters: object) =>
    (await s.rows<{ v: { number: string; status: string }[] }>("select list_questions($1) v", [JSON.stringify(filters)]))[0]!.v;

  test("filters by status, type and paper, for teachers too", async (s) => {
    await student(s);
    await submit(s, ["A"]);
    expect((await list(s, {})).map((q) => q.status)).toEqual(["incorrect", "new"]);
    expect((await list(s, { status: "revise" })).map((q) => q.number)).toEqual(["1"]);
    expect((await list(s, { status: "new" })).map((q) => q.number)).toEqual(["2"]);
    expect(await list(s, { status: "new", keep: MCQ })).toHaveLength(2);
    expect((await list(s, { type: "NAT" })).map((q) => q.number)).toEqual(["2"]);
    expect(await list(s, { week: ["1"] })).toEqual([]);
    expect(JSON.stringify(await list(s, {}))).not.toContain("worked");
    await teacher(s);
    expect(await list(s, { paper: PAPER })).toHaveLength(2);
  });

  test("progress counts only the caller", async (s) => {
    await student(s);
    await submit(s, ["A"]);
    await submit(s, ["B"]);
    const progress = async () => (await s.rows<{ v: Record<string, unknown> }>("select get_progress() v"))[0]!.v;
    expect(await progress()).toMatchObject({ total: 2, attempted: 1, solved: 1, stars: 3, submissions: 2, correct_submissions: 1 });
    await student(s, BOB);
    expect(await progress()).toMatchObject({ total: 2, attempted: 0, stars: 0, submissions: 0, history: [] });
  });
});

describe("corrections", () => {
  test("a corrected key keeps the original, regrades and never removes stars", async (s) => {
    await student(s);
    await submit(s, ["B"]);
    await student(s, BOB);
    await submit(s, ["C"]);
    await teacher(s);
    const bulk = (status: string) => s.rows("select admin_bulk($1, $2, 'wrong key')", [JSON.stringify([MCQ]), JSON.stringify({ status })]);
    const save = "select admin_save_question($1, $2, $3)";
    const change = JSON.stringify({ verified_answer: ["C"], correction_reason: "calculation error" });
    expect(await s.error(save, [MCQ, change, "x"])).toMatch(/locked/);
    await bulk("under_review");
    expect(await s.error(save, [MCQ, change, ""])).toMatch(/needs a reason/);
    await s.rows(save, [MCQ, change, "wrong key"]);
    await bulk("published");
    await student(s, BOB);
    expect(await view(s)).toMatchObject({ solved: true, stars: 3 });
    await reveal(s, "answer");
    expect((await view(s)).answer).toEqual({ verified: ["C"], original: ["B"], reason: "calculation error" });
    await student(s);
    expect((await view(s)).stars).toBe(3);
  });

  test("an excluded question warns, opens without a wait and gives no stars", async (s) => {
    await teacher(s);
    await s.rows("select admin_bulk($1, '{\"status\": \"under_review\"}', 'x')", [JSON.stringify([MCQ])]);
    await s.rows("select admin_save_question($1, $2, 'x')", [MCQ, JSON.stringify({ excluded_from_scoring: true, issue_note: "Ambiguous" })]);
    await s.rows("select admin_bulk($1, '{\"status\": \"published\"}', 'x')", [JSON.stringify([MCQ])]);
    await student(s);
    expect(await s.error(`select submit_answer('${MCQ}', '["B"]')`)).toMatch(/not scored/);
    await reveal(s, "solution");
    expect(await view(s)).toMatchObject({ solution: "worked", stars: 0, issue_note: "Ambiguous" });
  });

  test("saving the same content again changes nothing on a published question", async (s) => {
    await teacher(s);
    const [row] = await s.rows<{ v: Record<string, unknown> }>("select admin_question($1) v", [MCQ]);
    const { question_text, options, hints, solution } = row!.v;
    await s.rows("select admin_save_question($1, $2, '')", [MCQ,
      JSON.stringify({ question_text, options, hints, solution, week: 3, topics: ["Nets > Deep"], difficulty: "easy" })]);
    const [after] = await s.rows<{ v: Record<string, unknown> }>("select admin_question($1) v", [MCQ]);
    expect(after!.v).toMatchObject({ status: "published", week: 3, topics: ["Nets > Deep"], difficulty: "easy" });
    const [catalog] = await s.rows<{ v: { topics: { name: string; questions: number }[] }[] }>("select get_catalog() v");
    expect(catalog!.v[0]!.topics.map((t) => [t.name, t.questions])).toEqual([["Nets", 1], ["Nets: Deep", 1]]);
  });

  test("bulk publishing reports what is not ready and publishes the rest", async (s) => {
    await teacher(s);
    const [row] = await s.rows<{ v: { done: number; failed: { number: string; error: string }[] } }>(
      "select admin_bulk($1, '{\"status\": \"published\"}', '') v", [JSON.stringify([MCQ, DRAFT])]);
    expect(row!.v).toEqual({ done: 1, failed: [{ number: "3", error: "Question has no valid verified answer" }] });
  });
});

describe("import", () => {
  const paper = (change: object = {}) => ({
    course: "NEW", course_name: "New course", year: 2031, term: "T2", exam_type: "Quiz 1", set_number: 1,
    source: { archive: "a.zip", file: "q.tex", sha256: "a".repeat(64) }, flags: [],
    groups: [{ content: "Shared ![](asset:aaaaaaaaaaaaaaaa.png)" }],
    assets: [{ name: "aaaaaaaaaaaaaaaa.png", mime: "image/png", data: "AAAA" }],
    questions: [
      { number: "1", group: null, question_type: "MCQ", marks: 1, week: 2, question_text: "Pick",
        options: [{ label: "A", content: "x" }, { label: "B", content: "y" }], original_answer: ["A"],
        verified_answer: ["A"], hints: ["h"], solution: "s", topics: ["T"], flags: [], raw_source: "r", content_hash: "h1" },
      { number: "2(a)", group: 0, question_type: "NAT", marks: 2, week: null, question_text: "Number", options: [],
        original_answer: { value: 3 }, hints: [], solution: null, flags: ["needs_diagram"], raw_source: "r", content_hash: "h2" },
    ], ...change,
  });
  const run = (s: Session, data: object, dry: boolean) =>
    s.rows<{ v: Record<string, unknown> }>("select admin_import($1, $2) v", [JSON.stringify(data), dry]).then((r) => r[0]!.v);
  const size = async (s: Session) => {
    await s.as("migrator");
    const n = [await s.count("questions"), await s.count("papers"), await s.count("courses"), await s.count("private.import_batches")];
    await teacher(s);
    return n;
  };

  test("a dry run reports and writes nothing, an import writes drafts once", async (s) => {
    const before = await size(s);
    expect(await run(s, paper(), true)).toMatchObject({ dry_run: true, questions: 2,
      missing: { answer: 0, hint: 1, solution: 1, week: 1 }, flags: { needs_diagram: ["2(a)"] } });
    expect(await size(s)).toEqual(before);
    await run(s, paper(), false);
    expect(await size(s)).toEqual(before.map((n, i) => n + (i === 0 ? 2 : 1)));
    expect(await s.rows("select distinct status::text from questions where original_number = '2(a)'")).toEqual([{ status: "draft" }]);
    expect(await s.rows("select storage_path from question_assets where storage_path like 'aaaa%'")).toHaveLength(1);
    for (const dry of [true, false])
      expect(await s.error("select admin_import($1, $2)", [JSON.stringify(paper()), dry])).toMatch(/Nothing was imported. This paper already exists/);
    expect(await s.error("select admin_import($1, false)", [JSON.stringify(paper({ exam_type: "Quiz 2" }))])).toMatch(/already imported/);
    await student(s);
    expect(await s.rows("select id from questions where original_number = '2(a)'")).toEqual([]);
  });

  test("one bad question cancels the whole paper", async (s) => {
    const before = await size(s);
    const good = paper().questions;
    for (const bad of [{ question_type: null }, { question_type: "ESSAY" }, { original_answer: ["Z"] }, { question_text: " " }])
      expect(await s.error("select admin_import($1, false)", [JSON.stringify(paper({ questions: [good[1], { ...good[0], ...bad }] }))]))
        .toMatch(/Nothing was imported. Question 1:/);
    expect(await size(s)).toEqual(before);
  });

  test("repeated questions are reported and a draft paper can be deleted and imported again", async (s) => {
    await teacher(s);
    const first = await run(s, paper(), false);
    expect(await run(s, paper({ set_number: 2, source: { file: "b", sha256: "b".repeat(64) } }), true))
      .toMatchObject({ possible_duplicates: ["1", "2(a)"] });
    await s.rows("select admin_delete('paper', $1)", [first.paper]);
    expect(await run(s, paper(), false)).toMatchObject({ dry_run: false });
    expect(await s.error("select admin_delete('paper', $1)", [PAPER])).toMatch(/Only draft papers/);
  });
});

describe("answer mode", () => {
  const release = async (s: Session, on = true) => {
    await teacher(s);
    await s.rows("select admin_release_answers($1, $2)", [PAPER, on]);
  };
  const open = (s: Session) => s.rows("select open_paper_answers($1)", [PAPER]);

  test("answers stay closed until an instructor releases the paper", async (s) => {
    await student(s);
    expect(await s.error("select open_paper_answers($1)", [PAPER])).toMatch(/not available/);
    expect(await s.error("select admin_release_answers($1, true)", [PAPER])).toMatch(/Only instructors/);
    await s.as("anon");
    expect(await s.error("select open_paper_answers($1)", [PAPER])).toMatch(/permission denied/);
    await release(s);
    const [catalog] = await s.rows<{ v: { papers: { answers_released: boolean }[] }[] }>("select get_catalog() v");
    expect(catalog!.v[0]!.papers[0]!.answers_released).toBe(true);
    await release(s, false);
    await student(s);
    expect(await s.error("select open_paper_answers($1)", [PAPER])).toMatch(/not available/);
  });

  const answers = async (s: Session) =>
    (await s.rows<{ v: Record<string, { verified: unknown }> }>("select get_paper_answers($1) v", [PAPER]))[0]!.v;

  test("viewing answers keeps Practice whole and limits unsolved questions to one star", async (s) => {
    await student(s);
    expect(await submit(s, ["B"])).toBe(true);
    await release(s);
    await student(s);
    expect(await answers(s)).toEqual({});
    await open(s);
    const keys = await answers(s);
    expect(Object.keys(keys).sort()).toEqual([MCQ, NAT].sort());
    expect(keys[NAT]!.verified).toBeTruthy();
    // Practice still hides the answer, and offers hints, the wait and the reveal.
    const nat = await view(s, NAT);
    expect(nat.answer).toBeUndefined();
    expect(nat.answers_viewed).toBe(true);
    expect(nat.stars).toBe(0);
    expect(await submit(s, { value: 9 }, NAT)).toBe(false);
    await reveal(s, "answer", NAT);
    expect((await view(s, NAT)).hints).toBeDefined();
    expect((await view(s, NAT)).answer).toBeUndefined();
    expect(await submit(s, { value: 2.5 }, NAT)).toBe(true);
    expect((await view(s, NAT)).stars).toBe(1);
    expect((await view(s)).stars).toBe(3);
    expect(await s.rows("select 1 from question_progress where question_id = $1", [DRAFT])).toHaveLength(0);
    await student(s, BOB);
    expect(await answers(s)).toEqual({});
    expect((await view(s, NAT)).answers_viewed).toBe(false);
    await release(s, false);
    await student(s);
    expect(await answers(s)).toEqual({});
  });

});

describe("one call per click", () => {
  const act = async (s: Session, intent: string, extra: unknown[] = [null, null], q = MCQ) =>
    (await s.rows<{ v: View & { hints?: string[] } }>("select question_act($1, $2, $3, $4) v", [q, intent, ...extra]))[0]!.v;

  test("does the action and returns the question as it may now be seen", async (s) => {
    await student(s);
    expect((await act(s, "refresh")).hints).toBeUndefined();
    expect((await act(s, "hint")).hints).toBeDefined();
    const waiting = await act(s, "reveal", ["answer", null]);
    expect(waiting.answer).toBeUndefined();
    expect(waiting.wait_ms).toBeGreaterThan(0);
    const solved = await act(s, "submit", [null, JSON.stringify(["B"])]);
    expect(solved.solved).toBe(true);
    expect(solved.stars).toBe(2);
    expect(await s.error("select question_act($1, 'grade_me')", [MCQ])).toMatch(/Unknown request/);
    expect(await s.error("select question_act($1, 'reveal', 'answer')", [DRAFT])).toMatch(/not found/);
  });
});
