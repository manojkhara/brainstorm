import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { call } from "@/lib/db";
import { toQuery } from "@/lib/input";
import type { Catalog } from "@/lib/types";

type Props = { params: Promise<{ slug: string }> };

const find = async ({ params }: Props) => {
  const { slug } = await params;
  return (await call<Catalog>("get_catalog")).find((c) => c.slug === slug) ?? notFound();
};

export async function generateMetadata(props: Props): Promise<Metadata> {
  return { title: (await find(props)).name };
}

export default async function CoursePage(props: Props) {
  const course = await find(props);
  const terms = Map.groupBy(course.papers, (p) => `${p.year}, ${p.term_name}`);
  const link = (filters: Record<string, string | number>) => `/practice${toQuery({ course: course.slug, ...filters })}`;
  return (
    <>
      <p className="text-sm">
        <Link href="/" className="link">
          Courses
        </Link>
      </p>
      <h1 className="mt-2">{course.name}</h1>
      {course.description && <p className="mt-2 max-w-prose text-muted">{course.description}</p>}
      <p className="mt-4">
        <Link href={link({})} className="button">
          Practise all {course.questions} questions
        </Link>
      </p>
      <div className="mt-10 grid gap-10 lg:grid-cols-[2fr_1fr]">
        <section aria-labelledby="papers">
          <h2 id="papers">Examination papers</h2>
          {course.papers.length === 0 && <p className="mt-3 text-muted">No papers have been published yet.</p>}
          {[...terms].map(([term, papers]) => (
            <section key={term} className="mt-5">
              <h3>{term}</h3>
              <ul className="card rows mt-2 py-1">
                {papers.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-3">
                    <Link href={`/practice?paper=${p.id}`} className="link font-medium">
                      {p.exam_name}
                      {papers.filter((x) => x.exam === p.exam).length > 1 && `, Set ${p.set}`}
                    </Link>
                    <span className="text-sm text-muted">
                      {p.questions} questions, {p.marks} marks
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </section>
        <div className="space-y-8">
          {course.weeks.length > 0 && (
            <section aria-labelledby="weeks">
              <h2 id="weeks">By week</h2>
              <ul className="mt-3 space-y-1.5">
                {course.weeks.map((w) => (
                  <li key={w.number}>
                    <Link href={link({ week: w.number })} className="link">
                      Week {w.number}
                      {w.title && `: ${w.title}`}
                    </Link>{" "}
                    <span className="text-sm text-muted">({w.questions})</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {course.topics.length > 0 && (
            <section aria-labelledby="topics">
              <h2 id="topics">By topic</h2>
              <ul className="mt-3 space-y-1.5">
                {course.topics.map((t) => (
                  <li key={t.id}>
                    <Link href={link({ topic: t.id })} className="link">
                      {t.name}
                    </Link>{" "}
                    <span className="text-sm text-muted">({t.questions})</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
