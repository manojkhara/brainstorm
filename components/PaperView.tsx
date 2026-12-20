// The frame of a paper page: the course's papers on the left, the paper's title, figures and the
// Practice / Answers switch on top. Used by both modes.
import Link from "next/link";
import type { ReactNode } from "react";
import { groupShared, paperName, type Course, type Paper } from "@/lib/paper";
import type { QuestionRow, QuestionView } from "@/lib/types";
import { Markdown } from "./Markdown";
import { PaperCount } from "./QuestionCard";

type Props = {
  course: Course; paper: Paper; all: QuestionRow[]; views: QuestionView[];
  mode: "practice" | "answers"; summary?: ReactNode; intro?: ReactNode; children: ReactNode;
};

export function PaperView({ course, paper, all, views, mode, summary, intro, children }: Props) {
  const terms = Map.groupBy(course.papers, (p) => `${p.term_name} ${p.year}`);
  const byPaper = Map.groupBy(all, (q) => q.paper);
  const marks = views.reduce((n, q) => n + (q.marks ?? 0), 0);
  const base = `/papers/${paper.id}`;

  return (
    <div className="paper-layout">
      <nav aria-label={`${course.name} papers`} className="paper-nav">
        <details className="filters">
          <summary className="font-semibold">All {course.name} papers</summary>
          {[...terms].map(([term, papers]) => (
            <div key={term} className="mt-4">
              <p className="nav-group">{term}</p>
              <ul className="mt-1 space-y-1">
                {papers.map((p) => {
                  const scored = (byPaper.get(p.title) ?? []).filter((q) => !q.excluded);
                  const solved = scored.filter((q) => q.status === "solved").length;
                  const stars = scored.reduce((n, q) => n + q.stars, 0);
                  const count = (
                    <>
                      <span className="tabular-nums text-xs">
                        {stars > 0 && `★${stars} · `}
                        {solved}/{scored.length}
                      </span>
                      <span className="meter col-span-2" aria-hidden>
                        <i style={{ width: `${scored.length ? (100 * solved) / scored.length : 0}%` }} />
                      </span>
                    </>
                  );
                  return (
                    <li key={p.id}>
                      <Link
                        href={`/papers/${p.id}${mode === "answers" && p.answers_released ? "/answers" : ""}`}
                        className="nav-paper"
                        aria-current={p.id === paper.id ? "page" : undefined}
                      >
                        <span>{paperName(course.papers, p)}</span>
                        {p.id === paper.id ? <PaperCount ids={views.map((q) => q.id)}>{count}</PaperCount> : count}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <p className="mt-6 text-sm">
            <Link href={`/courses/${course.slug}`} className="link">
              Weeks and topics
            </Link>
          </p>
        </details>
      </nav>

      <div className="min-w-0">
        <header className="paper-head">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <p className="text-muted">
              <Link href={`/courses/${course.slug}`} className="link">
                {course.name}
              </Link>{" "}
              · {paper.term_name} {paper.year}
            </p>
            {paper.answers_released && (
              <nav aria-label="Mode" className="modes">
                <Link href={base} aria-current={mode === "practice" ? "page" : undefined}>
                  Practice
                </Link>
                <Link href={`${base}/answers`} aria-current={mode === "answers" ? "page" : undefined}>
                  Answers
                </Link>
              </nav>
            )}
          </div>
          <h1 className="mt-1">{paperName(course.papers, paper)}</h1>
          <p className="paper-meta mt-3">
            <span>
              <b>{views.length}</b> questions
            </span>
            <span>
              <b>{marks}</b> marks
            </span>
            {summary}
          </p>
          {intro}
        </header>
        {children}
      </div>
    </div>
  );
}

/** The questions in order, with shared introductory text shown once above its questions. */
export function QuestionList({ views, render }: { views: QuestionView[]; render: (q: QuestionView) => ReactNode }) {
  if (!views.length) return <p className="mt-8 text-muted">This paper has no questions yet.</p>;
  return groupShared(views).map((g) =>
    g.shared && g.questions.length > 1 ? (
      <section key={g.questions[0]!.id} className="passage mt-8" aria-label="Questions sharing this information">
        <p className="passage-label">
          Questions {g.questions[0]!.number} to {g.questions.at(-1)!.number} use this information
        </p>
        <Markdown>{g.shared}</Markdown>
        <div className="mt-2">{g.questions.map(render)}</div>
      </section>
    ) : (
      <div key={g.questions[0]!.id}>
        {g.shared && (
          <div className="passage mt-8">
            <Markdown>{g.shared}</Markdown>
          </div>
        )}
        {g.questions.map(render)}
      </div>
    ),
  );
}
