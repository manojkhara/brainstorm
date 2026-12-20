import Link from "next/link";

export default function NotFound() {
  return (
    <div className="card mx-auto max-w-md">
      <h1>Page not found</h1>
      <p className="mt-2 text-muted">It may have been moved or withdrawn for correction.</p>
      <Link href="/" className="button mt-4">
        Go to courses
      </Link>
    </div>
  );
}
