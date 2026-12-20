import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { isLocal, supabase } from "@/lib/db";
import { safePath } from "@/lib/input";

/** Finishes sign-up and password-reset links sent by Supabase. */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  if (code && !isLocal()) {
    const { error } = await (await supabase()).auth.exchangeCodeForSession(code);
    if (!error) redirect(safePath(request.nextUrl.searchParams.get("next")));
  }
  redirect("/login?error=link");
}
