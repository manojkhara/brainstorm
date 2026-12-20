// The only way the website reaches data: named database functions, called as the
// signed-in person. No secret key exists here, so the database decides what is allowed.
import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { cache } from "react";
import { callLocal, localUser } from "./local";

export const SESSION_COOKIE = "brainstorm_session";
export const isLocal = () => process.env.BRAINSTORM_DATABASE === "local";

/** A problem the person can fix. Its message is safe to show. */
export class UserError extends Error {}

/** saveSession: false never writes cookies. proxy.ts already refreshed the login for this request,
 *  and a cookie written during an action would make Next.js draw the whole page again. */
export const supabase = cache(async (saveSession = true) => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase is not configured. See README.md");
  const jar = await cookies();
  return createServerClient(url, key, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (items) => {
        if (!saveSession) return;
        try {
          for (const { name, value, options } of items) jar.set(name, value, options);
        } catch {
          // Pages cannot set cookies. proxy.ts refreshes the session instead.
        }
      },
    },
  });
});

/** Who is asking. The identity is verified, not just read from the cookie. */
export const getUser = cache(async (): Promise<{ id: string; email: string } | null> => {
  if (isLocal()) return localUser((await cookies()).get(SESSION_COOKIE)?.value);
  const { data } = await (await supabase()).auth.getClaims();
  return data ? { id: data.claims.sub, email: String(data.claims.email ?? "") } : null;
});

export async function call<T>(name: string, args: Record<string, unknown> = {}, saveSession = true): Promise<T> {
  let code: string | undefined;
  let message = "";
  if (isLocal()) {
    const user = await getUser();
    try {
      return (await callLocal(name, args, user?.id ?? null)) as T;
    } catch (e) {
      code = (e as { code?: string }).code;
      message = (e as Error).message;
    }
  } else {
    const { data, error } = await (await supabase(saveSession)).rpc(name, args);
    if (!error) return data as T;
    ({ code, message } = error);
  }
  if (code === "P0001") throw new UserError(message);
  if (code?.startsWith("22") || code?.startsWith("23")) throw new UserError("One of the values is not allowed");
  // Never log arguments or details: they can contain answers.
  console.error(`Database function ${name} failed (${code ?? "no code"})`);
  throw new Error("The database could not answer. Please try again.");
}

export type Me = { id: string; email: string; name: string | null; instructor: boolean };

export const getMe = cache(async (): Promise<Me | null> => {
  const user = await getUser();
  if (!user) return null;
  const me = await call<{ name: string | null; instructor: boolean } | null>("get_me");
  return me && { ...user, ...me };
});
