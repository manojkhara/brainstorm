import { readdirSync, readFileSync } from "node:fs";
import { PGlite, type Transaction } from "@electric-sql/pglite";

const MIGRATIONS = "supabase/migrations/";

/** Builds an empty in-memory database from the migration files alone. */
export async function createDatabase() {
  const db = await PGlite.create();
  await db.exec(readFileSync("tests/db/supabase-stub.sql", "utf8"));
  await db.exec("set role migrator");
  for (const file of readdirSync(MIGRATIONS).sort()) {
    await db.transaction((tx) => tx.exec(readFileSync(MIGRATIONS + file, "utf8")));
  }
  await db.exec("reset role");
  return db;
}

export type Role = "anon" | "authenticated" | "service_role" | "migrator" | "supabase_auth_admin";

export class Session {
  constructor(private tx: Transaction) {}

  async as(role: Role, userId = "") {
    await this.tx.exec("reset role");
    await this.tx.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
    await this.tx.exec(`set local role ${role}`);
  }

  async rows<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
    return (await this.tx.query<T>(sql, params)).rows;
  }

  async count(table: string) {
    const [row] = await this.rows<{ n: number }>(`select count(*)::int n from ${table}`);
    return row!.n;
  }

  /** Returns the error message, or null when the statement succeeded. The effect is always undone. */
  async error(sql: string, params: unknown[] = []) {
    await this.tx.exec("savepoint attempt");
    let message: string | null = null;
    try {
      await this.tx.query(sql, params);
    } catch (e) {
      message = (e as Error).message;
    }
    await this.tx.exec("rollback to savepoint attempt");
    return message;
  }
}

/** Runs the test in a transaction that is always rolled back. */
export async function isolated(db: PGlite, test: (s: Session) => Promise<void>) {
  await db.transaction(async (tx) => {
    await test(new Session(tx));
    await tx.rollback();
  });
}

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const ALICE = id(1);
export const BOB = id(2);
export const TEACHER = id(3);
export const COURSE = id(10);
export const PAPER = id(11);
export const GROUP = id(12);
export const TERM = id(13);
export const EXAM = id(14);
export const MCQ = id(20);
export const NAT = id(21);
export const DRAFT = id(22);

/** Synthetic content: one published paper with two published questions and one draft. */
export async function seed(db: PGlite) {
  await db.exec(`
    set role supabase_auth_admin;
    insert into auth.users values ('${ALICE}'), ('${BOB}'), ('${TEACHER}');
    set role migrator;
    insert into private.user_roles (user_id, role) values ('${TEACHER}', 'instructor');
    insert into public.courses (id, code, slug, name, is_published)
      values ('${COURSE}', 'TEST1', 'test-one', 'Test course', true);
    insert into public.academic_terms (id, year, code, name) values ('${TERM}', 2030, 'T1', 'Term 1');
    insert into public.exam_types (id, code, name) values ('${EXAM}', 'quiz-1', 'Quiz 1');
    insert into public.papers (id, course_id, term_id, exam_type_id, title)
      values ('${PAPER}', '${COURSE}', '${TERM}', '${EXAM}', 'Test paper');
    insert into public.question_groups (id, paper_id, content) values ('${GROUP}', '${PAPER}', 'Shared');
    insert into public.questions (id, paper_id, group_id, position, original_number, question_type, question_text, marks) values
      ('${MCQ}', '${PAPER}', null, 1, '1', 'MCQ', 'Pick B', 1),
      ('${NAT}', '${PAPER}', '${GROUP}', 2, '2', 'NAT', 'Type 2.5', 2),
      ('${DRAFT}', '${PAPER}', null, 3, '3', 'NAT', 'Unfinished', 2);
    insert into public.question_options (question_id, label, content, position) values
      ('${MCQ}', 'A', 'first', 1), ('${MCQ}', 'B', 'second', 2), ('${MCQ}', 'C', 'third', 3);
    insert into public.question_assets (question_id, group_id, storage_path) values
      (null, '${GROUP}', 'shared.png'), ('${DRAFT}', null, 'draft.png');
    insert into private.answer_keys (question_id, original_answer, verified_answer) values
      ('${MCQ}', '["B"]', '["B"]'), ('${NAT}', '{"value": 2.5}', '{"value": 2.5}'),
      ('${DRAFT}', '{"value": 1}', null);
    insert into private.hints (question_id, content) values ('${MCQ}', 'hint'), ('${NAT}', 'hint');
    insert into private.solutions (question_id, content) values ('${MCQ}', 'worked'), ('${NAT}', 'worked');
    update public.questions set status = 'under_review' where id <> '${DRAFT}';
    update public.questions set status = 'verified' where id <> '${DRAFT}';
    update public.questions set status = 'published' where id <> '${DRAFT}';
    update public.papers set status = 'under_review';
    update public.papers set status = 'verified';
    update public.papers set status = 'published';
    insert into public.attempts (user_id, question_id, submitted_answer, is_correct) values
      ('${ALICE}', '${MCQ}', '["A"]', false), ('${BOB}', '${MCQ}', '["B"]', true);
    insert into public.question_progress (user_id, question_id) values
      ('${ALICE}', '${MCQ}'), ('${BOB}', '${MCQ}');
    insert into public.error_reports (user_id, question_id, category, description) values
      ('${ALICE}', '${MCQ}', 'other', 'a'), ('${BOB}', '${MCQ}', 'other', 'b');
    reset role;
  `);
}
