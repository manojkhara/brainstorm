import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ALICE, COURSE, createDatabase, DRAFT, EXAM, GROUP, isolated, MCQ, NAT, PAPER, seed, type Session, TERM,
} from "./helpers";

let db: PGlite;
beforeAll(async () => {
  db = await createDatabase();
  await seed(db);
}, 60_000);
afterAll(() => db?.close());

// The owner connection is used throughout: these rules must bind even trusted code.
const test = (name: string, fn: (s: Session) => Promise<void>) =>
  it(name, () =>
    isolated(db, async (s) => {
      await s.as("migrator");
      await fn(s);
    }),
  );

const setStatus = (id: string, status: string) =>
  `update questions set status = '${status}' where id = '${id}'`;
const giveReason = (s: Session) => s.rows("select set_config('app.change_reason', 'key was wrong', true)");

describe("publishing", () => {
  test("new content is always a draft", async (s) => {
    expect(
      await s.error(`insert into questions (paper_id, position, original_number, question_type, question_text, status)
        values ('${PAPER}', 9, '9', 'NAT', 'x', 'published')`),
    ).toMatch(/must be drafts/);
    expect(
      await s.error(`insert into papers (course_id, term_id, exam_type_id, set_number, title, status)
        values ('${COURSE}', '${TERM}', '${EXAM}', 2, 'x', 'published')`),
    ).toMatch(/must be drafts/);
  });

  test("review steps cannot be skipped", async (s) => {
    expect(await s.error(setStatus(DRAFT, "published"))).toMatch(/cannot change from draft/);
    await s.rows(setStatus(DRAFT, "under_review"));
    expect(await s.error(setStatus(DRAFT, "published"))).toMatch(/cannot change from under_review/);
  });

  test("verification needs an answer, hint, solution and no import flags", async (s) => {
    await s.rows(setStatus(DRAFT, "under_review"));
    const verify = setStatus(DRAFT, "verified");
    expect(await s.error(verify)).toMatch(/no valid verified answer/);
    await s.rows(`update private.answer_keys set verified_answer = '{"value": 2}' where question_id = '${DRAFT}'`);
    expect(await s.error(verify)).toMatch(/needs a correction reason/);
    await s.rows(`update private.answer_keys set correction_reason = 'slip' where question_id = '${DRAFT}'`);
    expect(await s.error(verify)).toMatch(/no hint/);
    await s.rows(`insert into private.hints (question_id, content) values ('${DRAFT}', 'h')`);
    expect(await s.error(verify)).toMatch(/no detailed solution/);
    await s.rows(`insert into private.solutions values ('${DRAFT}', 's')`);
    await s.rows(`insert into private.question_sources (question_id, unresolved_flags)
      values ('${DRAFT}', '{possible_answer_leak}')`);
    expect(await s.error(verify)).toMatch(/unresolved import flags/);
    await s.rows("update private.question_sources set unresolved_flags = '{}'");
    expect(await s.error(verify)).toBeNull();
  });

  test("an invalid question can be published only with a warning and no scoring", async (s) => {
    await s.rows(setStatus(DRAFT, "under_review"));
    await s.rows(`update questions set excluded_from_scoring = true where id = '${DRAFT}'`);
    expect(await s.error(setStatus(DRAFT, "verified"))).toMatch(/needs an issue note/);
    await s.rows(`update questions set issue_note = 'No option is correct' where id = '${DRAFT}'`);
    expect(await s.error(setStatus(DRAFT, "verified"))).toBeNull();
  });
});

describe("answer format", () => {
  test("accepts only well-formed answers", async (s) => {
    const cases: [string, string, string | null, boolean][] = [
      [MCQ, "MCQ", '["B"]', true],
      [MCQ, "MCQ", '["A","B"]', false],
      [MCQ, "MCQ", '["Z"]', false],
      [MCQ, "MCQ", '"B"', false],
      [MCQ, "MSQ", '["A","C"]', true],
      [MCQ, "MSQ", '["C","A"]', false],
      [MCQ, "MSQ", '["A","A"]', false],
      [MCQ, "MSQ", "[]", false],
      [NAT, "NAT", '{"value":-0.5}', true],
      [NAT, "NAT", '{"min":1,"max":2}', true],
      [NAT, "NAT", '{"value":3,"min":1,"max":2}', false],
      [NAT, "NAT", '{"min":2,"max":1}', false],
      [NAT, "NAT", '{"min":2}', false],
      [NAT, "NAT", '{"value":"2"}', false],
      [NAT, "NAT", "{}", false],
      [NAT, "NAT", "2.5", false],
      [NAT, "NAT", null, false],
    ];
    for (const [id, type, answer, ok] of cases) {
      const [row] = await s.rows<{ ok: boolean }>(
        "select private.answer_is_valid($1, $2, $3::text::jsonb) ok",
        [id, type, answer],
      );
      expect(row!.ok, `${type} ${answer}`).toBe(ok);
    }
  });
});

describe("corrections", () => {
  test("verified content is locked", async (s) => {
    for (const sql of [
      `update questions set question_text = 'x' where id = '${MCQ}'`,
      `delete from question_options where question_id = '${MCQ}'`,
      `update private.answer_keys set verified_answer = '["A"]' where question_id = '${MCQ}'`,
      `update private.solutions set content = 'x' where question_id = '${MCQ}'`,
      `insert into private.hints (question_id, position, content) values ('${MCQ}', 2, 'x')`,
      `update question_groups set content = 'x' where id = '${GROUP}'`,
      `insert into question_assets (group_id, storage_path) values ('${GROUP}', 'x')`,
    ])
      expect(await s.error(sql), sql).toMatch(/locked/);
    expect(await s.error(`delete from questions where id = '${MCQ}'`)).toMatch(/Only draft/);
  });

  test("tagging a published question is allowed", async (s) => {
    expect(await s.error(`update questions set difficulty = 'easy' where id = '${MCQ}'`)).toBeNull();
  });

  test("needs a reason and records the old version", async (s) => {
    await s.rows(setStatus(MCQ, "under_review"));
    const fix = `update private.answer_keys set verified_answer = '["C"]', correction_reason = 'slip'
      where question_id = '${MCQ}'`;
    expect(await s.error(fix)).toMatch(/needs a reason/);
    await giveReason(s);
    await s.rows(fix);
    type Key = { verified_answer: unknown };
    const [h] = await s.rows<{ old_row: Key; new_row: Key; reason: string; changed_at: unknown }>(
      "select * from private.content_history where table_name = 'answer_keys' order by id desc limit 1",
    );
    expect(h!.old_row.verified_answer).toEqual(["B"]);
    expect(h!.new_row.verified_answer).toEqual(["C"]);
    expect(h!.reason).toBe("key was wrong");
    expect(h!.changed_at).toBeTruthy();
    expect(await s.error(setStatus(MCQ, "verified"))).toBeNull();
  });

  test("never overwrites the original answer or question", async (s) => {
    await s.rows(setStatus(MCQ, "under_review"));
    await giveReason(s);
    const original = (value: string, id: string) =>
      `update private.answer_keys set original_answer = ${value} where question_id = '${id}'`;
    expect(await s.error(original(`'["A"]'`, MCQ))).toMatch(/never overwritten/);
    expect(await s.error(original("null", DRAFT))).toMatch(/never overwritten/);
    expect(await s.error(`delete from private.answer_keys where question_id = '${DRAFT}'`)).toMatch(/cannot be deleted/);
    expect(await s.error(`update questions set question_text = 'x' where id = '${MCQ}'`)).toMatch(/preserved/);
    expect(await s.error(`update questions set corrected_text = 'x' where id = '${MCQ}'`)).toBeNull();
    expect(await s.error(setStatus(MCQ, "draft"))).toMatch(/cannot become a draft/);
  });

  test("history cannot be altered", async (s) => {
    expect(await s.count("private.content_history")).toBeGreaterThan(0);
    for (const sql of [
      "delete from private.content_history",
      "update private.content_history set reason = 'x'",
      "truncate private.content_history",
    ])
      expect(await s.error(sql)).toMatch(/cannot be changed/);
  });
});

describe("structure", () => {
  test("duplicate papers, question numbers and import files are rejected", async (s) => {
    expect(
      await s.error(`insert into papers (course_id, term_id, exam_type_id, title)
        values ('${COURSE}', '${TERM}', '${EXAM}', 'again')`),
    ).toMatch(/duplicate key/);
    expect(
      await s.error(`insert into questions (paper_id, position, original_number, question_type, question_text)
        values ('${PAPER}', 9, '1', 'NAT', 'x')`),
    ).toMatch(/duplicate key/);
    const batch = "insert into private.import_batches (source_name, source_sha256) values ('a.zip', repeat('a', 64))";
    await s.rows(batch);
    expect(await s.error(batch)).toMatch(/duplicate key/);
  });

  test("weeks, topics and groups cannot cross courses or papers", async (s) => {
    const create = async (sql: string, params: unknown[] = []) =>
      (await s.rows<{ id: string }>(`${sql} returning id`, params))[0]!.id;
    const course = await create("insert into courses (code, slug, name) values ('T2', 'two', 'Two')");
    const week = await create("insert into course_weeks (course_id, week_number) values ($1, 1)", [course]);
    const topic = await create("insert into topics (course_id, name) values ($1, 'x')", [course]);
    const paper = await create(
      `insert into papers (course_id, term_id, exam_type_id, title) values ($1, '${TERM}', '${EXAM}', 'x')`,
      [course],
    );
    expect(await s.error(`update questions set week_id = $1 where id = '${DRAFT}'`, [week])).toMatch(/another course/);
    expect(await s.error(`insert into question_topics values ('${DRAFT}', $1)`, [topic])).toMatch(/another course/);
    expect(
      await s.error(`insert into topics (course_id, parent_id, name) values ('${COURSE}', $1, 'y')`, [topic]),
    ).toMatch(/foreign key/);
    expect(
      await s.error(
        `insert into questions (paper_id, group_id, position, original_number, question_type, question_text)
          values ($1, '${GROUP}', 1, '1', 'NAT', 'x')`,
        [paper],
      ),
    ).toMatch(/foreign key/);
  });

  test("a draft can be deleted with all its parts", async (s) => {
    await s.rows(`insert into private.hints (question_id, content) values ('${DRAFT}', 'h')`);
    await s.rows(`delete from questions where id = '${DRAFT}'`);
    expect(await s.rows(`select 1 from private.answer_keys where question_id = '${DRAFT}'`)).toEqual([]);
  });

  test("impossible timers and stars are rejected", async (s) => {
    const set = (v: string) => s.error(`update question_progress set ${v} where user_id = '${ALICE}'`);
    expect(await set("stars = 4")).toMatch(/check constraint/);
    expect(await set("stars = 3")).toMatch(/check constraint/);
    expect(await set("reveal_wait_started_at = now()")).toMatch(/check constraint/);
    expect(
      await set("reveal_wait_started_at = now(), reveal_allowed_at = now() + interval '60 seconds'"),
    ).toBeNull();
  });
});
