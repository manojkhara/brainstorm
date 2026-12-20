"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Result } from "@/components/ActionForm";
import { call, getUser, isLocal, SESSION_COOKIE, supabase, UserError } from "@/lib/db";
import { safePath } from "@/lib/input";
import { localSetPassword, localSignIn, localSignOut, localSignUp } from "@/lib/local";

const text = (data: FormData, name: string) => String(data.get(name) ?? "");

async function attempt(work: () => Promise<Result | void>): Promise<Result> {
  try {
    return (await work()) ?? null;
  } catch (e) {
    if (e instanceof UserError) return { error: e.message };
    throw e;
  }
}

export async function reportError(_: Result, data: FormData) {
  return attempt(async () => {
    await call("report_error", {
      p_question: text(data, "question"), p_category: text(data, "category"), p_description: text(data, "description"),
    });
    return { ok: "Thank you. An instructor will check this. You can follow it on your progress page." };
  });
}

/** Answer mode: opens every answer of a released paper. Unsolved questions then earn at most 1 star. */
export async function openAnswers(_: Result, data: FormData) {
  const paper = text(data, "paper");
  const result = await attempt(async () => {
    await call("open_paper_answers", { p_paper: paper });
  });
  if (result) return result;
  redirect(`/papers/${paper}/answers`);
}

export async function saveName(_: Result, data: FormData) {
  return attempt(async () => {
    await call("set_name", { p_name: text(data, "name") });
    revalidatePath("/", "layout");
    return { ok: "Name saved." };
  });
}

const origin = async () => {
  if (process.env.SITE_URL) return process.env.SITE_URL;
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
};

export async function signIn(_: Result, data: FormData): Promise<Result> {
  const email = text(data, "email").trim().toLowerCase();
  const password = text(data, "password");
  const next = safePath(data.get("next"));
  const intent = text(data, "intent");
  if (!/^\S+@\S+\.\S+$/.test(email)) return { error: "Enter a valid email address." };

  if (intent === "forgot") {
    if (isLocal()) return { error: "Password emails need Supabase. On this local copy, create another account." };
    await (await supabase()).auth.resetPasswordForEmail(email, { redirectTo: `${await origin()}/auth/callback?next=/account` });
    return { ok: "If that account exists, a reset link is on its way." };
  }
  if (password.length < 8) return { error: "The password needs at least 8 characters." };

  if (isLocal()) {
    if (intent === "signup" && !(await localSignUp(email, password))) return { error: "This email already has an account." };
    const token = await localSignIn(email, password);
    if (!token) return { error: "Wrong email or password." };
    (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 30 * 86400 });
  } else {
    const { auth } = await supabase();
    if (intent === "signup") {
      const { data: created, error } = await auth.signUp({
        email, password, options: { emailRedirectTo: `${await origin()}/auth/callback?next=${encodeURIComponent(next)}` },
      });
      if (error) return { error: error.message };
      if (!created.session) return { ok: "Check your email and open the link to finish." };
    } else {
      const { error } = await auth.signInWithPassword({ email, password });
      if (error) return { error: "Wrong email or password, or the email is not confirmed yet." };
    }
  }
  revalidatePath("/", "layout");
  redirect(next);
}

export async function signOut() {
  if (isLocal()) {
    const jar = await cookies();
    const token = jar.get(SESSION_COOKIE)?.value;
    if (token) await localSignOut(token);
    jar.delete(SESSION_COOKIE);
  } else {
    await (await supabase()).auth.signOut({ scope: "local" });
  }
  revalidatePath("/", "layout");
  redirect("/");
}

export async function changePassword(_: Result, data: FormData): Promise<Result> {
  const user = await getUser();
  const password = text(data, "password");
  if (!user) return { error: "Please sign in first." };
  if (password.length < 8) return { error: "The password needs at least 8 characters." };
  if (isLocal()) await localSetPassword(user.id, password);
  else {
    const { error } = await (await supabase()).auth.updateUser({ password });
    if (error) return { error: error.message };
  }
  return { ok: "Password changed." };
}
