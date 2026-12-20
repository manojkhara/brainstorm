// Creates or updates the private database in data/local-db. Safe to repeat: it applies only
// new migrations and imports only new papers. Stop the website first.
//
//   npm run setup:local                 papers stay drafts
//   npm run setup:local -- --publish    also publish every question that passes all checks
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { ACCOUNTS_SQL, callLocal, createLocal, localSignUp } from "../lib/local.ts";

const TEACHER = "teacher@brainstorm.local";
const ACCOUNTS_FILE = "data/local-accounts.txt";
const MIGRATIONS = "supabase/migrations/";

const portInUse = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = createConnection({ port, host: "127.0.0.1" });
    socket.on("connect", () => resolve(!!socket.end()));
    socket.on("error", () => resolve(false));
  });
if (await portInUse(4310)) {
  console.error("The website is running on port 4310. Stop it first (Ctrl+C), then run this again.");
  process.exit(1);
}

mkdirSync("data", { recursive: true });
const db = await createLocal();
const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];

if (!(await one("select 1 from pg_roles where rolname = 'migrator'")))
  await db.transaction((tx) => tx.exec(readFileSync("supabase/local-stub.sql", "utf8")));
await db.exec(ACCOUNTS_SQL);
await db.exec("create table if not exists local_auth.migrations (name text primary key)");
for (const name of readdirSync(MIGRATIONS).sort()) {
  if (await one("select 1 from local_auth.migrations where name = $1", [name])) continue;
  await db.transaction(async (tx) => {
    await tx.exec("set local role migrator");
    await tx.exec(readFileSync(MIGRATIONS + name, "utf8"));
    await tx.exec("reset role");
    await tx.query("insert into local_auth.migrations values ($1)", [name]);
  });
  console.log(`Applied ${name}`);
}

let teacher = (await one<{ id: string }>("select user_id as id from local_auth.accounts where email = $1", [TEACHER]))?.id;
if (!teacher) {
  const password = randomBytes(9).toString("base64url");
  teacher = (await localSignUp(TEACHER, password))!;
  await db.query("insert into private.user_roles (user_id, role) values ($1, 'admin')", [teacher]);
  writeFileSync(ACCOUNTS_FILE, `Instructor account for this computer only\nEmail: ${TEACHER}\nPassword: ${password}\n`);
  console.log(`Instructor account created. Email and password are in ${ACCOUNTS_FILE}`);
}

type Row = { id: string; code: string; name: string; description: string | null; title: string };
const files = existsSync("data/import") ? readdirSync("data/import").filter((f) => f.endsWith(".json")).sort() : [];
for (const file of files) {
  const paper = JSON.parse(readFileSync(`data/import/${file}`, "utf8"));
  try {
    const report = (await callLocal("admin_import", { p_paper: paper, p_dry_run: false }, teacher)) as Record<string, unknown>;
    console.log(`Imported ${report.title}: ${report.questions} questions as drafts`);
  } catch (e) {
    const { message } = e as Error;
    if (!/already exists|already imported/.test(message)) throw e;
    console.log(`Skipped ${file}: already in the database`);
  }
}

if (process.argv.includes("--publish")) {
  const drafts = await db.query<{ id: string }>("select id from public.questions where status = 'draft'");
  const result = (await callLocal("admin_bulk", {
    p_questions: drafts.rows.map((q) => q.id), p_change: { status: "published" }, p_reason: "",
  }, teacher)) as { done: number; failed: { number: string; error: string }[] };
  console.log(`Published ${result.done} questions`);
  for (const f of result.failed) console.log(`  Question ${f.number} stays a draft: ${f.error}`);
  for (const { id } of (await db.query<Row>("select id from public.papers where status = 'draft'")).rows)
    await callLocal("admin_set_paper", { p_paper: id, p_title: "", p_status: "published" }, teacher);
  for (const { id, code, name, description } of (await db.query<Row>("select * from public.courses where not is_published")).rows)
    await callLocal("admin_save_catalog", { p_kind: "course", p_data: { id, code, name, description, is_published: true } }, teacher);
}
await db.close();
console.log("Ready. Start the website with: npm run build && npm start");
