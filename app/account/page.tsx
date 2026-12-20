import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { changePassword, saveName } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { getMe } from "@/lib/db";

export const metadata: Metadata = { title: "Account" };

export default async function Account() {
  const me = await getMe();
  if (!me) redirect("/login?next=/account");
  return (
    <div className="mx-auto max-w-md space-y-6">
      <h1>Account</h1>
      <p className="text-muted">
        Signed in as {me.email}
        {me.instructor && " (instructor)"}
      </p>
      <section className="card">
        <ActionForm action={saveName} className="space-y-4">
          <label className="label">
            Display name
            <input name="name" required maxLength={80} defaultValue={me.name ?? ""} autoComplete="name" className="input mt-1 font-normal" />
          </label>
          <button className="button">Save name</button>
        </ActionForm>
      </section>
      <section className="card">
        <ActionForm action={changePassword} className="space-y-4">
          <label className="label">
            New password (at least 8 characters)
            <input name="password" type="password" required minLength={8} autoComplete="new-password" className="input mt-1 font-normal" />
          </label>
          <button className="button">Change password</button>
        </ActionForm>
      </section>
    </div>
  );
}
