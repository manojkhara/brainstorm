// A private copy of the platform on this computer: a PostgreSQL database in
// data/local-db and simple email accounts. Used only when BRAINSTORM_DATABASE=local.
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const FOLDER = "data/local-db";
const shared = globalThis as { brainstormDb?: Promise<PGlite> };

export const localExists = () => existsSync(FOLDER);

/** Only one program may use the folder at a time, so the website keeps a single connection. */
export function openLocal() {
  if (process.env.VERCEL) throw new Error("The local database must not be used on a public server");
  if (!localExists()) throw new Error("The local database is missing. Run: npm run setup:local");
  return (shared.brainstormDb ??= PGlite.create(FOLDER));
}

export const createLocal = () => (shared.brainstormDb = PGlite.create(FOLDER));

/** Calls a database function with the same role and identity that Supabase would use. */
export async function callLocal(name: string, args: Record<string, unknown>, userId: string | null) {
  const db = await openLocal();
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [userId ?? ""]);
    await tx.exec(`set local role ${userId ? "authenticated" : "anon"}`);
    const keys = Object.keys(args);
    const list = keys.map((key, i) => `${key} => $${i + 1}`).join(", ");
    const { rows } = await tx.query<{ result: unknown }>(`select public.${name}(${list}) as result`, Object.values(args));
    return rows[0]?.result ?? null;
  });
}

export const ACCOUNTS_SQL = `
  create schema if not exists local_auth;
  create table if not exists local_auth.accounts (
    user_id uuid primary key references auth.users on delete cascade,
    email text not null unique, salt text not null, hash text not null);
  create table if not exists local_auth.sessions (
    token_hash text primary key, user_id uuid not null references auth.users on delete cascade,
    expires_at timestamptz not null);`;

const digest = (token: string) => createHash("sha256").update(token).digest("hex");
const derive = (password: string, salt: string) => scryptSync(password, salt, 32);

export async function localSignUp(email: string, password: string) {
  const db = await openLocal();
  const id = randomUUID();
  const salt = randomBytes(16).toString("hex");
  const created = await db.transaction(async (tx) => {
    const taken = await tx.query("select 1 from local_auth.accounts where email = $1", [email]);
    if (taken.rows.length) return false;
    await tx.query("insert into auth.users (id) values ($1)", [id]);
    await tx.query("insert into local_auth.accounts values ($1, $2, $3, $4)", [
      id, email, salt, derive(password, salt).toString("hex"),
    ]);
    return true;
  });
  return created ? id : null;
}

/** Returns a session token, or null when the email or password is wrong. */
export async function localSignIn(email: string, password: string) {
  const db = await openLocal();
  const { rows } = await db.query<{ user_id: string; salt: string; hash: string }>(
    "select user_id, salt, hash from local_auth.accounts where email = $1", [email]);
  const account = rows[0];
  const hash = derive(password, account?.salt ?? "none");
  if (!account || !timingSafeEqual(hash, Buffer.from(account.hash, "hex"))) return null;
  const token = randomBytes(32).toString("hex");
  await db.query("delete from local_auth.sessions where expires_at < now()");
  await db.query("insert into local_auth.sessions values ($1, $2, now() + interval '30 days')", [
    digest(token), account.user_id,
  ]);
  return token;
}

export async function localUser(token: string | undefined) {
  if (!token) return null;
  const db = await openLocal();
  const { rows } = await db.query<{ id: string; email: string }>(
    `select a.user_id as id, a.email from local_auth.sessions s join local_auth.accounts a using (user_id)
     where s.token_hash = $1 and s.expires_at > now()`, [digest(token)]);
  return rows[0] ?? null;
}

export async function localSignOut(token: string) {
  await (await openLocal()).query("delete from local_auth.sessions where token_hash = $1", [digest(token)]);
}

export async function localSetPassword(userId: string, password: string) {
  const salt = randomBytes(16).toString("hex");
  await (await openLocal()).query("update local_auth.accounts set salt = $2, hash = $3 where user_id = $1", [
    userId, salt, derive(password, salt).toString("hex"),
  ]);
}
