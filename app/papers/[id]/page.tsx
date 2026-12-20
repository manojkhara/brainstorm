import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Markdown } from "@/components/Markdown";
import { QuestionBody } from "@/components/QuestionBody";
import { PaperCount, PaperProvider, PaperSummary, QuestionCard, type Progress } from "@/components/QuestionCard";
import { Stars } from "@/components/Stars";
import { call, getMe } from "@/lib/db";
import { isId } from "@/lib/input";
import type { Catalog, QuestionRow, QuestionView } from "@/lib/types";

type Props = { params: Promise<{ id: string }> };

const find = async (id: string) => {
  if (!isId(id)) notFound();
  for (const course of await call<Catalog>("get_catalog")) {
    const paper = course.papers.find((p) => p.id === id);
    if (paper) return { course, paper };
  }
  notFound();
};

/** "Quiz 1", or "End Term, Set 2" when the term has more than one set. */
const name = (papers: Catalog[number]["papers"], p: Catalog[number]["papers"][number]) =>
  papers.filter((x) => x.year === p.year && x.term === p.term && x.exam === p.exam).length > 1
    ? `${p.exam_name}, Set ${p.set}`
    : p.exam_name;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { course, paper } = await find((await params).id);
  return { title: `${name(course.papers, paper)}, ${paper.year} ${paper.term_name}` };
}

export default async function PaperPage({ params }: Props) {
  const { id } = await params;
  if (!(await getMe())) redirect(`/login?next=${encodeURIComponent(`/papers/${id}`)}`);
  const { course, paper } = await find(id);

  const all = await call<QuestionRow[]>("list_questions", { p_filters: { course: course.slug } });
  const rows = all.filter((q) => q.paper === paper.title);
  const views = (await Promise.all(rows.map((q) => call<QuestionView | null>("get_question", { p_question: q.id }))))
    .filter((q): q is QuestionView => !!q);

  const initial: Progress = Object.fromEntries(
    views.map((q) => [q.id, { stars: q.stars, solved: q.solved, scored: !q.excluded }]),
  );
  // Questions that share introductory text are shown together under it.
  const groups: { shared: string | null; questions: QuestionView[] }[] = [];
  for (const q of views) {
    const last = groups.at(-1);
    if (last && q.shared && last.shared === q.shared) last.questions.push(q);
    else groups.push({ shared: q.shared, questions: [q] });
  }
  const terms = Map.groupBy(course.papers, (p) => `${p.term_name} ${p.year}`);
  const byPaper = Map.groupBy(all, (q) => q.paper);
  const marks = views.reduce((n, q) => n + (q.marks ?? 0), 0);

  const card = (q: QuestionView) => (
    <article key={q.id} id={`q${q.number}`} className="question" aria-labelledby={`h-${q.id}`}>
      <QuestionCard question={q.id} mode="paper">
        <QuestionBody q={q} mode="paper" />
      </QuestionCard>
    </article>
  );

  return (
    <PaperProvider initial={initial}>
      <div className="paper-layout">
        <nav aria-label={`${course.name} papers`} className="paper-nav">
          <details className="filters">
            <summary className="font-semibold">All {course.name} papers</summary>
            {[...terms].map(([term, papers]) => (
              <div key={term} className="mt-4">
                <p className="nav-group">{term}</p>
                <ul className="mt-1 space-y-1">
                  {papers.map((p) => {
                    const list = byPaper.get(p.title) ?? [];
                    const scored = list.filter((q) => !q.excluded);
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
                          href={`/papers/${p.id}`}
                          className="nav-paper"
                          aria-current={p.id === paper.id ? "page" : undefined}
                        >
                          <span>{name(course.papers, p)}</span>
                          {p.id === paper.id ? (
                            <PaperCount ids={views.map((q) => q.id)}>{count}</PaperCount>
                          ) : (
                            count
                          )}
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
            <p className="text-muted">
              <Link href={`/courses/${course.slug}`} className="link">
                {course.name}
              </Link>{" "}
              · {paper.term_name} {paper.year}
            </p>
            <h1 className="mt-1">{name(course.papers, paper)}</h1>
            <p className="paper-meta mt-3">
              <span>
                <b>{views.length}</b> questions
              </span>
              <span>
                <b>{marks}</b> marks
              </span>
              <PaperSummary ids={views.map((q) => q.id)} />
            </p>
            <p className="mt-3 max-w-3xl text-sm text-muted">
              <Stars count={3} /> solved without help · <Stars count={2} /> after a hint · <Stars count={1} /> after
              opening the answer or solution. Asking for the answer before solving shows a hint and a one-minute wait to
              try again first.
            </p>
          </header>

          {views.length === 0 && <p className="mt-8 text-muted">This paper has no questions yet.</p>}
          {groups.map((g) =>
            g.shared && g.questions.length > 1 ? (
              <section key={g.questions[0]!.id} className="passage mt-8" aria-label="Questions sharing this information">
                <p className="passage-label">
                  Questions {g.questions[0]!.number} to {g.questions.at(-1)!.number} use this information
                </p>
                <Markdown>{g.shared}</Markdown>
                <div className="mt-2">{g.questions.map(card)}</div>
              </section>
            ) : (
              <div key={g.questions[0]!.id}>
                {g.shared && (
                  <div className="passage mt-8">
                    <Markdown>{g.shared}</Markdown>
                  </div>
                )}
                {g.questions.map(card)}
              </div>
            ),
          )}
          <p className="mt-10 text-sm text-muted">
            End of paper.{" "}
            <Link href="/progress" className="link">
              See your progress
            </Link>
          </p>
        </div>
      </div>
    </PaperProvider>
  );
}
