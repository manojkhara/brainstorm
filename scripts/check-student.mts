// Signs in to Supabase as a student and checks what that student can reach, without the website.
// Use a test student account: the check starts the reveal wait on one question and opens its answer.
//
//   node scripts/check-student.mts      (asks for the email and password; needs about a minute)
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";

const env = Object.fromEntries(
  readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => /^\w+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "")]),
);
const url = env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) throw new Error("The Supabase URL and publishable key are missing from .env.local");
if (!process.stdin.isTTY) {
  console.error("Run this in Windows PowerShell, so that the password stays hidden while you type.");
  process.exit(1);
}

let hidden = false;
const output = new Writable({ write(chunk, _, done) { if (!hidden) process.stdout.write(chunk); done(); } });
const prompt = createInterface({ input: process.stdin, output, terminal: true });
const ask = (label: string, secret = false) =>
  new Promise<string>((resolve) => {
    process.stdout.write(label);
    hidden = secret;
    prompt.question("", (value) => {
      if (secret) process.stdout.write("\n");
      hidden = false;
      resolve(value);
    });
  });
const email = (await ask("Student email: ")).trim();
const password = await ask("Password (hidden): ", true);
prompt.close();

const headers: Record<string, string> = { apikey: key, "content-type": "application/json" };
async function request(path: string, method = "GET", body?: unknown, extra: Record<string, string> = {}) {
  const r = await fetch(url + path, {
    method, headers: { ...headers, ...extra }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  return { ok: r.ok, status: r.status, data, message: String(data?.message ?? "") };
}
const rpc = (name: string, args: object = {}) => request(`/rest/v1/rpc/${name}`, "POST", args);

const login = await request("/auth/v1/token?grant_type=password", "POST", { email, password });
if (!login.ok) {
  console.error("Could not sign in. Check the email and password, and that the email is confirmed.");
  process.exit(1);
}
headers.authorization = `Bearer ${login.data.access_token}`;

let failures = 0;
function check(name: string, pass: boolean, detail = "") {
  if (!pass) failures++;
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}
const secrets = (q: Record<string, unknown>) => ["hints", "answer", "solution"].filter((k) => k in q);

const me = await rpc("get_me");
if (me.data?.instructor !== false) {
  console.error("This account is an instructor, or could not be read. Use an ordinary student account.");
  process.exit(1);
}

// Instructor functions. Every argument is null, so nothing could change even if a check were missing.
const sql = readFileSync("supabase/migrations/20261220000700_instructor_api.sql", "utf8");
const admin = [...sql.matchAll(/^create function public\.(admin_\w+)\(([^)]*)\)/gm)];
const refused = await Promise.all(admin.map(async ([, name, args]) => {
  const names = args!.split(",").map((a) => a.trim().split(/\s+/)[0]!).filter(Boolean);
  const r = await rpc(name!, Object.fromEntries(names.map((n) => [n, null])));
  return { name, r, good: !r.ok && r.message === "Only instructors can do this" };
}));
check(`all ${admin.length} instructor functions refuse a student`, admin.length > 0 && refused.every((x) => x.good),
  refused.filter((x) => !x.good).map((x) => `${x.name}: ${x.r.status} ${x.r.message}`).join("; "));

// Tables.
const papers = await request("/rest/v1/papers?select=id,status");
check("only published papers are visible", papers.ok && papers.data.length > 0
  && papers.data.every((p: { status: string }) => p.status === "published"), `${papers.data?.length} visible`);
const questions = await request("/rest/v1/questions?select=id,status");
check("only published questions are visible", questions.ok && questions.data.length > 0
  && questions.data.every((q: { status: string }) => q.status === "published"), `${questions.data?.length} visible`);
for (const table of ["user_roles", "asset_files"]) {
  const r = await request(`/rest/v1/${table}?select=*`, "GET", undefined, { "accept-profile": "private" });
  check(`private.${table} is closed`, !r.ok, String(r.status));
}
const nobody = "00000000-0000-0000-0000-000000000000";
const writes = await Promise.all([
  request(`/rest/v1/question_progress?user_id=eq.${nobody}`, "PATCH", { stars: 3 }),
  request(`/rest/v1/attempts?user_id=eq.${nobody}`, "DELETE"),
  request(`/rest/v1/questions?id=eq.${nobody}`, "PATCH", { status: "draft" }),
]);
check("stars, attempts and questions cannot be changed directly", writes.every((r) => !r.ok),
  writes.map((r) => r.status).join(", "));

// The reveal wait, on the first question this student has not touched.
const list = await rpc("list_questions", { p_filters: {} });
const fresh = (list.data as { id: string; status: string; excluded: boolean }[] | null)
  ?.filter((q) => q.status === "new" && !q.excluded) ?? [];
let target: string | undefined;
for (const q of fresh) {
  const view = (await rpc("get_question", { p_question: q.id })).data;
  if (view && !view.hint_viewed && view.wait_ms === 0 && !view.can_reveal) {
    check("a new question arrives without hint, answer or solution", !secrets(view).length, secrets(view).join(", "));
    target = q.id;
    break;
  }
}
if (!target) check("found an untouched question for the reveal test", false, "create another student account");
else {
  const get = async () => (await rpc("get_question", { p_question: target })).data;
  const reveal = () => rpc("request_reveal", { p_question: target, p_what: "answer" });
  await reveal();
  const first = await get();
  check("asking for the answer starts a wait of about 60 seconds", first.wait_ms > 50_000 && first.wait_ms <= 60_000,
    `${Math.round(first.wait_ms / 1000)} s`);
  await reveal();
  const second = await get();
  check("asking again neither reveals the answer nor restarts the wait",
    !("answer" in second) && !("solution" in second) && second.wait_ms <= first.wait_ms);
  console.log("Waiting for the timer...");
  let view = second;
  while (view.wait_ms > 0) {
    await new Promise((r) => setTimeout(r, view.wait_ms + 200));
    view = await get();
  }
  check("when the wait ends, nothing is shown until the student asks",
    view.can_reveal && !("answer" in view) && !("solution" in view));
  await reveal();
  view = await get();
  check("the answer opens after the wait, for 1 star", !!view.answer && !("solution" in view) && view.stars === 1,
    `${view.stars} star`);
}

await request("/auth/v1/logout?scope=local", "POST");
console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
