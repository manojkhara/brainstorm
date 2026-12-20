import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { reportError, requestReveal, showHint } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { AnswerForm } from "@/components/AnswerForm";
import { Countdown } from "@/components/Countdown";
import { Markdown } from "@/components/Markdown";
import { Stars } from "@/components/Stars";
import { call, getMe } from "@/lib/db";
import { formatAnswer, isId, readFilters, type SearchParams, toQuery } from "@/lib/input";
import type { QuestionRow, QuestionView } from "@/lib/types";

export const metadata: Metadata = { title: "Question" };

const CATEGORIES = [
  ["question", "Incorrect question"], ["answer", "Incorrect answer"], ["solution", "Incorrect solution"],
  ["hint", "Incorrect hint"], ["missing_information", "Missing information"],
  ["math_rendering", "Formula is displayed wrongly"], ["diagram", "Missing or wrong diagram"],
  ["ambiguous_options", "Ambiguous options"], ["other", "Something else"],
];

type Props = { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> };

export default async function QuestionPage({ params, searchParams }: Props) {
  const { id } = await params;
  if (!isId(id)) notFound();
  let filters = readFilters(await searchParams);
  if (!(await getMe())) redirect(`/login?next=${encodeURIComponent(`/questions/${id}${toQuery(filters)}`)}`);
  const q = await call<QuestionView | null>("get_question", { p_question: id });
  if (!q) notFound();

  // Without a chosen list, Previous and Next walk through the same paper.
  if (!Object.keys(filters).length) filters = { paper: q.paper.id };
  const list = await call<QuestionRow[]>("list_questions", { p_filters: { ...filters, keep: id } });
  const index = list.findIndex((item) => item.id === id);
  const query = toQuery(filters);
  const go = (item: QuestionRow | undefined, label: string) =>
    item ? (
      <Link href={`/questions/${item.id}${query}`} className="button-quiet">
        {label}
      </Link>
    ) : (
      <span />
    );
  const hidden = <input type="hidden" name="question" value={q.id} />;
  const asked = q.wait_ms > 0 || (q.can_reveal && !q.solved && !q.excluded);

  return (
    <div className="mx-auto max-w-3xl">
      <p className="text-sm">
        <Link href={`/practice${query}`} className="link">
          Back to the list
        </Link>
        <span className="text-muted"> ({q.paper.title})</span>
      </p>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <h1>Question {q.number}</h1>
        {!q.excluded && <Stars count={q.stars} />}
      </div>
      <p className="mt-2 flex flex-wrap gap-1.5">
        <span className="tag">{q.type}</span>
        {q.marks !== null && <span className="tag">{q.marks} {q.marks === 1 ? "mark" : "marks"}</span>}
        {q.week && <span className="tag">Week {q.week}</span>}
        {q.difficulty && <span className="tag">{q.difficulty}</span>}
        {q.topics.map((t) => (
          <span key={t} className="tag">
            {t}
          </span>
        ))}
        <span className={`tag ${q.solved ? "tag-good" : q.attempts ? "tag-bad" : ""}`}>
          {q.solved ? "✓ Solved" : q.attempts ? "✗ Not solved yet" : "Not attempted"}
          {q.attempts > 0 && `, ${q.attempts} ${q.attempts === 1 ? "attempt" : "attempts"}`}
        </span>
      </p>

      {q.issue_note && (
        <p className="notice notice-warn mt-5">
          <strong>⚠ Known problem with this question.</strong> {q.issue_note}
          {q.excluded && " It is not scored."}
        </p>
      )}
      {q.shared && (
        <details open className="card mt-5">
          <summary className="font-medium">Information for this group of questions</summary>
          <Markdown className="mt-3">{q.shared}</Markdown>
        </details>
      )}

      <section aria-label="Question" className="card mt-5">
        {q.corrected_text ? (
          <>
            <p className="mb-2 text-sm text-muted">Corrected version</p>
            <Markdown>{q.corrected_text}</Markdown>
            <details className="mt-4">
              <summary className="text-sm text-muted">Original wording</summary>
              <Markdown className="mt-2">{q.text}</Markdown>
            </details>
          </>
        ) : (
          <Markdown>{q.text}</Markdown>
        )}
        <div className="mt-6">
          {q.excluded ? (
            <ol className="space-y-2">
              {q.options.map((o) => (
                <li key={o.label} className="option">
                  <span className="font-medium">{o.label}.</span>
                  <Markdown>{o.content}</Markdown>
                </li>
              ))}
            </ol>
          ) : (
            <AnswerForm
              key={`${q.id}-${q.attempts}`}
              question={q.id}
              type={q.type}
              options={q.options.map((o) => ({ label: o.label, content: <Markdown>{o.content}</Markdown> }))}
              last={q.last_attempt}
              verified={q.answer?.verified ?? null}
            />
          )}
        </div>
      </section>

      <section aria-labelledby="help" className="card mt-5">
        <h2 id="help">Help</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {!q.hints && (
            <ActionForm action={showHint}>
              {hidden}
              <button className="button-quiet">Show hint</button>
            </ActionForm>
          )}
          {(["answer", "solution"] as const).map(
            (what) =>
              !q[what] && (
                <ActionForm key={what} action={requestReveal}>
                  {hidden}
                  <input type="hidden" name="what" value={what} />
                  <button className="button-quiet" disabled={q.wait_ms > 0}>
                    {what === "answer" ? "Show answer" : "Show detailed solution"}
                  </button>
                </ActionForm>
              ),
          )}
        </div>
        {!q.solved && !q.hint_viewed && !q.excluded && (
          <p className="mt-3 text-sm text-muted">
            Solve it without help for three stars. A hint leaves two, and opening the answer or solution leaves one.
          </p>
        )}

        {asked && (
          <div className="notice notice-warn mt-4" role="status">
            {q.wait_ms > 0 ? (
              <>
                <p>
                  {q.attempts
                    ? "Not quite right. Review the hint and try solving the question again."
                    : "Give it a try! Use the hint below and attempt the question before checking the answer."}
                </p>
                <Countdown ms={q.wait_ms} />
              </>
            ) : (
              !q.answer && !q.solution && <p>The answer and solution are unlocked. You can still try it yourself first.</p>
            )}
            {(q.answer || q.solution) && <p>You opened the answer or solution. Try the question again from memory.</p>}
          </div>
        )}

        {q.hints && (
          <div className="mt-5">
            <h3>Hint</h3>
            {q.hints.length === 0 && <p className="mt-1 text-muted">There is no hint for this question.</p>}
            {q.hints.map((hint, i) => (
              <Markdown key={i} className="mt-1">
                {hint}
              </Markdown>
            ))}
          </div>
        )}
        {q.answer && (
          <div className="mt-5">
            <h3>Answer</h3>
            {q.answer.original && (
              <p className="notice notice-bad mt-2">✗ Original answer key: {formatAnswer(q.answer.original)}</p>
            )}
            <p className="notice notice-good mt-2">
              ✓ {q.answer.original ? "Corrected answer" : "Correct answer"}:{" "}
              {formatAnswer(q.answer.verified) || "this question has no valid answer"}
            </p>
            {q.answer.reason && <Markdown className="mt-2">{`**Why it was corrected:** ${q.answer.reason}`}</Markdown>}
          </div>
        )}
        {q.solution && (
          <div className="mt-5">
            <h3>Detailed solution</h3>
            <Markdown className="mt-2">{q.solution}</Markdown>
          </div>
        )}
      </section>

      <nav aria-label="Questions" className="mt-6 flex items-center justify-between gap-3">
        {go(list[index - 1], "← Previous")}
        <span className="text-sm text-muted">
          {index + 1} of {list.length}
        </span>
        {go(list[index + 1], "Next →")}
      </nav>

      <details className="mt-8">
        <summary className="text-sm text-muted">Report an error in this question</summary>
        <div className="card mt-3">
          <ActionForm action={reportError} className="space-y-4">
            {hidden}
            <label className="label">
              What is wrong?
              <select name="category" className="input mt-1 font-normal">
                {CATEGORIES.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="label">
              Describe the problem
              <textarea name="description" required maxLength={2000} rows={4} className="input mt-1 font-normal" />
            </label>
            <button className="button">Send report</button>
          </ActionForm>
        </div>
      </details>
    </div>
  );
}
