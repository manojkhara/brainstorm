import Link from "next/link";
import { call } from "@/lib/db";
import type { Catalog } from "@/lib/types";

export default async function Home() {
  const courses = await call<Catalog>("get_catalog");
  return (
    <>
      <h1>Practise past examination papers</h1>
      <p className="mt-3 max-w-prose text-muted">
        Try each question yourself first. A hint is always available, and the answer and worked solution open after you
        solve it or after a one-minute wait.
      </p>
      <h2 className="mt-10">Courses</h2>
      {courses.length === 0 && <p className="card mt-4 text-muted">No courses have been published yet.</p>}
      <ul className="mt-4 grid gap-4 sm:grid-cols-2">
        {courses.map((c) => (
          <li key={c.id} className="card flex flex-col gap-2">
            <h3>
              <Link href={`/courses/${c.slug}`} className="link">
                {c.name}
              </Link>
            </h3>
            {c.description && <p className="text-muted">{c.description}</p>}
            <p className="text-sm text-muted">
              {c.papers.length} {c.papers.length === 1 ? "paper" : "papers"}, {c.questions} questions
            </p>
          </li>
        ))}
      </ul>
      <section className="mt-12 max-w-prose" aria-labelledby="stars">
        <h2 id="stars">How stars work</h2>
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-5 gap-y-2">
          <dt className="text-star">★★★</dt>
          <dd>Solved with no help. Wrong attempts do not count against you.</dd>
          <dt className="text-star">★★☆</dt>
          <dd>Solved after opening a hint.</dd>
          <dt className="text-star">★☆☆</dt>
          <dd>Opened the answer or solution before solving.</dd>
        </dl>
        <p className="mt-3 text-muted">Stars you have earned are never taken away.</p>
      </section>
    </>
  );
}
