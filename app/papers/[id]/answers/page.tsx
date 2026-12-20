import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { openAnswers } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { AnswerView } from "@/components/AnswerView";
import { PaperView, QuestionList } from "@/components/PaperView";
import { call, getMe } from "@/lib/db";
import { findPaper, loadPaper, paperName } from "@/lib/paper";
import type { QuestionView } from "@/lib/types";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { course, paper } = await findPaper((await params).id);
  return { title: `Answers: ${paperName(course.papers, paper)}, ${paper.year} ${paper.term_name}` };
}

export default async function AnswersPage({ params }: Props) {
  const { id } = await params;
  if (!(await getMe())) redirect(`/login?next=${encodeURIComponent(`/papers/${id}/answers`)}`);
  const { course, paper } = await findPaper(id);
  const practice = (
    <Link href={`/papers/${paper.id}`} className="button-quiet">
      Practise this paper instead
    </Link>
  );

  if (!paper.answers_released)
    return (
      <div className="mx-auto max-w-xl">
        <h1>Answers not released yet</h1>
        <p className="mt-3 text-muted">
          Your instructor has not released the answers to {paperName(course.papers, paper)} yet. You can still practise
          it, with hints, solutions and stars.
        </p>
        <p className="mt-5">{practice}</p>
      </div>
    );

  const [{ all, views }, keys] = await Promise.all([
    loadPaper(course, paper),
    call<Record<string, NonNullable<QuestionView["answer"]>>>("get_paper_answers", { p_paper: paper.id }),
  ]);
  const opened = views.length > 0 && views.every((q) => keys[q.id]);
  const capped = views.filter((q) => !q.solved && !q.excluded && !q.answers_viewed).length;

  return (
    <PaperView course={course} paper={paper} all={all} views={views} mode="answers"
      intro={
        <p className="mt-3 max-w-3xl text-sm text-muted">
          Each question with its answer key. Where a key was corrected, the correct answer is green and the wrong
          original is red. Hints and solutions are in Practice.
        </p>
      }
    >
      {opened ? (
        <QuestionList
          views={views}
          render={(q) => (
            <article key={q.id} id={`q${q.number}`} className="question" aria-labelledby={`h-${q.id}`}>
              <AnswerView q={{ ...q, answer: keys[q.id], hints: undefined, solution: undefined }} />
            </article>
          )}
        />
      ) : (
        <section className="gate mt-8 max-w-2xl" aria-labelledby="confirm">
          <h2 id="confirm">Show all the answers?</h2>
          <p className="mt-2">
            You can still practise every question afterwards, with hints and solutions.
            {capped > 0 ? (
              <>
                {" "}
                <strong>
                  {capped} {capped === 1 ? "question you have" : "questions you have"} not solved yet will then earn at
                  most 1 star, when you solve {capped === 1 ? "it" : "them"} in Practice.
                </strong>{" "}
                Stars you already earned stay.
              </>
            ) : (
              " Your stars stay as they are."
            )}
          </p>
          <ActionForm action={openAnswers} className="mt-4 flex flex-wrap gap-2">
            <input type="hidden" name="paper" value={paper.id} />
            <button className="button">Show the answers</button>
            {practice}
          </ActionForm>
        </section>
      )}
    </PaperView>
  );
}
