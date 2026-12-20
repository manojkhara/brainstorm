// Migration 0900 moves answer-mode views out of Practice. Checks it on data made by migration 0800.
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, test } from "vitest";
import { ALICE, BOB, MCQ, NAT, PAPER, seed } from "./helpers";

const M = "supabase/migrations/";
const CLEANUP = "20261221000900_practice_after_answers.sql";

test("answer views made before migration 0900 move out of Practice", async () => {
  const db = await PGlite.create();
  await db.exec(readFileSync("supabase/local-stub.sql", "utf8"));
  await db.exec("set role migrator");
  for (const f of readdirSync(M).sort().filter((f) => f < CLEANUP))
    await db.transaction((tx) => tx.exec(readFileSync(M + f, "utf8")));
  await db.exec("reset role");
  await seed(db);
  await db.exec(`set role migrator; update public.papers set answers_released_at = now() where id = '${PAPER}';
    reset role; select set_config('request.jwt.claim.sub', '${ALICE}', false); set role authenticated;`);
  // Alice solved MCQ and opened its answer in Practice, then opened the paper's answers.
  await db.query("select submit_answer($1, $2)", [MCQ, ["B"]]);
  await db.query("select request_reveal($1, 'answer')", [MCQ]);
  await db.query("select open_paper_answers($1)", [PAPER]);

  // Bob opened NAT's answer in Practice after the wait, and never used answer mode.
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${BOB}', false); set role authenticated;`);
  await db.query("select request_reveal($1, 'answer')", [NAT]);
  await db.exec(`reset role; set role migrator; update public.question_progress set
    reveal_wait_started_at = now() - interval '2 minutes', reveal_allowed_at = now() - interval '1 minute'
    where user_id = '${BOB}'; reset role; set role authenticated;`);
  await db.query("select request_reveal($1, 'answer')", [NAT]);
  await db.exec("reset role; set role migrator");
  await db.transaction((tx) => tx.exec(readFileSync(M + CLEANUP, "utf8")));
  const rows = (await db.query<{ q: string; stars: number; answer: boolean; viewed: boolean; user_id: string }>(`select question_id q,
    stars, answer_revealed_at is not null answer, answers_viewed_at is not null viewed, user_id::text
    from public.question_progress`)).rows;
  const row = (q: string, u = ALICE) => rows.find((r) => r.q === q && r.user_id === u);
  expect(row(MCQ)).toMatchObject({ stars: 3, answer: true, viewed: true });
  expect(row(NAT)).toMatchObject({ stars: 0, answer: false, viewed: true });
  expect(row(NAT, BOB)).toMatchObject({ stars: 1, answer: true, viewed: false });
  await db.close();
}, 120_000); // Builds its own database, which is slow while other tests run.
