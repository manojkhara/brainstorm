"use client";

import { startTransition, useActionState } from "react";

export type Result = { error?: string; ok?: string; warnings?: string[] } | null;
export type Action = (previous: Result, data: FormData) => Promise<Result>;

/** A form that shows progress and messages, and keeps what was typed when something is wrong. */
export function ActionForm({
  action, children, className = "", label,
}: { action: Action; children: React.ReactNode; className?: string; label?: string }) {
  const [result, run, pending] = useActionState(action, null);
  return (
    <form
      action={run}
      aria-label={label}
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
        startTransition(() => run(data));
      }}
    >
      <fieldset disabled={pending} aria-busy={pending} className={className}>
        {children}
      </fieldset>
      <div aria-live="polite">
        {result?.error && <p className="notice notice-bad mt-3">{result.error}</p>}
        {result?.ok && <p className="notice notice-good mt-3">{result.ok}</p>}
        {result?.warnings?.map((w) => (
          <p key={w} className="notice notice-warn mt-2">
            {w}
          </p>
        ))}
      </div>
    </form>
  );
}
