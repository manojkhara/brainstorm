import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signIn } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { getUser, isLocal } from "@/lib/db";
import { safePath, type SearchParams } from "@/lib/input";

export const metadata: Metadata = { title: "Sign in" };

export default async function Login({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { next, error } = await searchParams;
  if (await getUser()) redirect(safePath(next));
  return (
    <div className="card mx-auto max-w-md">
      <h1>Sign in</h1>
      <p className="mt-2 text-muted">New here? Fill in both fields and choose Create account.</p>
      {error && <p className="notice notice-bad mt-4">That link did not work. It may have expired, so please try again.</p>}
      <ActionForm action={signIn} className="mt-5 space-y-4">
        <input type="hidden" name="next" value={safePath(next)} />
        <label className="label">
          Email
          <input name="email" type="email" required autoComplete="email" className="input mt-1 font-normal" />
        </label>
        <label className="label">
          Password (at least 8 characters)
          <input name="password" type="password" autoComplete="current-password" className="input mt-1 font-normal" />
        </label>
        <div className="flex flex-wrap gap-2">
          <button name="intent" value="signin" className="button">
            Sign in
          </button>
          <button name="intent" value="signup" className="button-quiet">
            Create account
          </button>
          {!isLocal() && (
            <button name="intent" value="forgot" className="button-quiet">
              Forgot password
            </button>
          )}
        </div>
      </ActionForm>
    </div>
  );
}
