"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="card mx-auto max-w-md">
      <h1>Something went wrong</h1>
      <p className="mt-2 text-muted">Your saved progress is safe. Please try again.</p>
      <button onClick={reset} className="button mt-4">
        Try again
      </button>
    </div>
  );
}
