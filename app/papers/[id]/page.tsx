import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PaperView, QuestionList } from "@/components/PaperView";
import { QuestionBody } from "@/components/QuestionBody";
import { PaperProvider, PaperSummary, QuestionCard, type Progress } from "@/components/QuestionCard";
import { Stars } from "@/components/Stars";
import { getMe } from "@/lib/db";
import { findPaper, loadPaper, paperName } from "@/lib/paper";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { course, paper } = await findPaper((await params).id);
  return { title: `${paperName(course.papers, paper)}, ${paper.year} ${paper.term_name}` };
}

export default async function PaperPage({ params }: Props) {
  const { id } = await params;
  if (!(await getMe())) redirect(`/login?next=${encodeURIComponent(`/papers/${id}`)}`);
  const { course, paper } = await findPaper(id);
  const { all, views } = await loadPaper(course, paper);
  const initial: Progress = Object.fromEntries(
    views.map((q) => [q.id, { stars: q.stars, solved: q.solved, scored: !q.excluded }]),
  );

  return (
    <PaperProvider initial={initial}>
      <PaperView
        course={course} paper={paper} all={all} views={views} mode="practice"
        summary={<PaperSummary ids={views.map((q) => q.id)} />}
        intro={
          <p className="mt-3 max-w-3xl text-sm text-muted">
            <Stars count={3} /> solved without help · <Stars count={2} /> after a hint · <Stars count={1} /> after
            opening the answer or solution. Asking for the answer before solving shows a hint and a one-minute wait to
            try again first.
          </p>
        }
      >
        <QuestionList
          views={views}
          render={(q) => (
            <article key={q.id} id={`q${q.number}`} className="question" aria-labelledby={`h-${q.id}`}>
              <QuestionCard question={q.id} mode="paper">
                <QuestionBody q={q} mode="paper" />
              </QuestionCard>
            </article>
          )}
        />
        <p className="mt-10 text-sm text-muted">
          End of paper.{" "}
          <Link href="/progress" className="link">
            See your progress
          </Link>
        </p>
      </PaperView>
    </PaperProvider>
  );
}
