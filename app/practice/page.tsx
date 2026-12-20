import type { Metadata } from "next";
import Link from "next/link";
import { Markdown } from "@/components/Markdown";
import { Stars } from "@/components/Stars";
import { call, getMe } from "@/lib/db";
import { readFilters, type SearchParams, toQuery } from "@/lib/input";
import type { Catalog, QuestionRow } from "@/lib/types";

export const metadata: Metadata = { title: "Practice" };

const STATUS = {
  new: { text: "Not attempted", tone: "" },
  incorrect: { text: "✗ Not solved yet", tone: "tag-bad" },
  revealed: { text: "Answer seen", tone: "tag-warn" },
  solved: { text: "✓ Solved", tone: "tag-good" },
};
const STATUS_FILTERS = [
  ["new", "Not attempted"], ["attempted", "Attempted"], ["incorrect", "Attempted, not solved"],
  ["solved", "Solved"], ["revise", "Needs revision"],
] as const;

function Select({ name, label, value, options }: {
  name: string; label: string; value?: string; options: (readonly [string, string])[];
}) {
  return (
    <label className="label">
      {label}
      <select name={name} defaultValue={value ?? ""} className="input mt-1 font-normal">
        <option value="">All</option>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

function Checks({ name, label, values, options }: {
  name: string; label: string; values?: string[]; options: [string, string][];
}) {
  if (!options.length) return null;
  return (
    <details open={!!values?.length}>
      <summary className="label">{label}</summary>
      <div className="mt-2 max-h-60 space-y-1 overflow-y-auto text-sm">
        {options.map(([v, text]) => (
          <label key={v} className="flex items-baseline gap-2">
            <input type="checkbox" name={name} value={v} defaultChecked={values?.includes(v)} />
            {text}
          </label>
        ))}
      </div>
    </details>
  );
}

const unique = (pairs: [string, string][]) => [...new Map(pairs)];

export default async function Practice({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const filters = readFilters(await searchParams);
  const [me, catalog] = await Promise.all([getMe(), call<Catalog>("get_catalog")]);
  if (!me)
    return (
      <>
        <h1>Practice</h1>
        <p className="card mt-6">
          Sign in to open questions, so your attempts and stars can be saved.{" "}
          <Link href={`/login?next=${encodeURIComponent(`/practice${toQuery(filters)}`)}`} className="link">
            Sign in or create an account
          </Link>
        </p>
      </>
    );

  const questions = await call<QuestionRow[]>("list_questions", { p_filters: filters });
  const paper = catalog.flatMap((c) => c.papers.map((p) => ({ ...p, course: c.slug }))).find((p) => p.id === filters.paper);
  const course = catalog.find((c) => c.slug === (filters.course ?? paper?.course)) ?? (catalog.length === 1 ? catalog[0] : undefined);
  const papers = (course ? [course] : catalog).flatMap((c) => c.papers);
  const query = toQuery(filters);
  const first = questions.find((q) => q.status !== "solved") ?? questions[0];

  return (
    <div className="grid gap-8 lg:grid-cols-[16rem_1fr]">
      <form action="/practice" aria-label="Filter questions" className="lg:order-first">
        <details className="filters card">
          <summary className="font-medium">Filters</summary>
          <div className="mt-4 space-y-4">
            {/* A new key resets the menus when the address changes. */}
            <div key={query} className="space-y-4">
              <Select name="course" label="Course" value={filters.course} options={catalog.map((c) => [c.slug, c.name])} />
              <Select name="paper" label="Paper" value={filters.paper} options={papers.map((p) => [p.id, p.title])} />
              <Select name="year" label="Year" value={filters.year} options={unique(papers.map((p) => [`${p.year}`, `${p.year}`]))} />
              <Select name="term" label="Term" value={filters.term} options={unique(papers.map((p) => [p.term, p.term_name]))} />
              <Select name="exam" label="Examination" value={filters.exam} options={unique(papers.map((p) => [p.exam, p.exam_name]))} />
              <Select name="set" label="Set" value={filters.set} options={unique(papers.map((p) => [`${p.set}`, `Set ${p.set}`]))} />
              <Select name="type" label="Question type" value={filters.type}
                options={[["MCQ", "One option (MCQ)"], ["MSQ", "Several options (MSQ)"], ["NAT", "Number (NAT)"]]} />
              <Select name="difficulty" label="Difficulty" value={filters.difficulty}
                options={[["easy", "Easy"], ["medium", "Medium"], ["hard", "Hard"]]} />
              <Select name="status" label="My status" value={filters.status} options={[...STATUS_FILTERS]} />
              {course ? (
                <>
                  <Checks name="week" label="Weeks" values={filters.week}
                    options={course.weeks.map((w) => [`${w.number}`, `Week ${w.number}${w.title ? `: ${w.title}` : ""}`])} />
                  <Checks name="topic" label="Topics" values={filters.topic} options={course.topics.map((t) => [t.id, t.name])} />
                </>
              ) : (
                <p className="text-sm text-muted">Apply a course to filter by week or topic.</p>
              )}
            </div>
            <div className="flex gap-2">
              <button className="button">Apply</button>
              <Link href="/practice" className="button-quiet">
                Clear
              </Link>
            </div>
          </div>
        </details>
      </form>

      <section aria-labelledby="questions">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 id="questions">{paper?.title ?? "Practice"}</h1>
            <p className="text-muted">
              {questions.length} {questions.length === 1 ? "question" : "questions"}
            </p>
          </div>
          {paper ? (
            <Link href={`/papers/${paper.id}`} className="button">
              Open the whole paper
            </Link>
          ) : (
            first && (
              <Link href={`/questions/${first.id}${query}`} className="button">
                {questions.some((q) => q.status !== "new") ? "Continue" : "Start"}
              </Link>
            )
          )}
        </div>
        {questions.length === 0 && (
          <p className="card mt-5 text-muted">No question matches these filters. Remove one and apply again.</p>
        )}
        <ol className="mt-5 space-y-3">
          {questions.map((q) => (
            <li key={q.id} className="card py-4">
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/questions/${q.id}${query}`} className="link font-medium">
                  Question {q.number}
                </Link>
                {!paper && <span className="text-sm text-muted">{q.paper}</span>}
                <span className="ml-auto flex items-center gap-2">
                  {q.excluded ? <span className="tag">Not scored</span> : <Stars count={q.stars} />}
                  <span className={`tag ${STATUS[q.status].tone}`}>{STATUS[q.status].text}</span>
                </span>
              </div>
              <Markdown className="mt-2 line-clamp-2 text-sm text-muted">{q.excerpt}</Markdown>
              <p className="mt-2 flex flex-wrap gap-1.5">
                <span className="tag">{q.type}</span>
                {q.marks !== null && <span className="tag">{q.marks} {q.marks === 1 ? "mark" : "marks"}</span>}
                {q.week && <span className="tag">Week {q.week}</span>}
                {q.difficulty && <span className="tag">{q.difficulty}</span>}
              </p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
