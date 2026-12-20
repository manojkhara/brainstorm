import type { Metadata } from "next";
import Link from "next/link";
import "katex/dist/katex.min.css";
import "./globals.css";
import { getMe, isLocal } from "@/lib/db";
import { signOut } from "./actions";

export const metadata: Metadata = {
  title: { default: "BRAINSTORM", template: "%s | BRAINSTORM" },
  description: "Practise previous examination questions with hints and worked solutions.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <a href="#main" className="button sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2">
          Skip to content
        </a>
        <header className="border-b border-border bg-surface">
          <nav aria-label="Main" className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3 text-sm">
            <Link href="/" className="mr-auto font-serif text-lg font-semibold tracking-wide">
              BRAINSTORM
            </Link>
            <Link href="/practice">Practice</Link>
            {me && <Link href="/progress">My progress</Link>}
            {me?.instructor && <Link href="/instructor">Instructor</Link>}
            {me ? (
              <>
                <Link href="/account">{me.name ?? "Account"}</Link>
                <form action={signOut}>
                  <button className="button-quiet">Sign out</button>
                </form>
              </>
            ) : (
              <Link href="/login" className="button">
                Sign in
              </Link>
            )}
          </nav>
        </header>
        <main id="main" className="mx-auto max-w-6xl px-5 py-8">
          {children}
        </main>
        {isLocal() && (
          <footer className="mx-auto max-w-6xl px-5 pb-6 text-sm text-muted">
            Local copy: accounts and progress are stored on this computer only.
          </footer>
        )}
      </body>
    </html>
  );
}
