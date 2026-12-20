// A question in answer mode: the question with its answer key, and no hints or solutions.
// When a key was corrected, the correct answer is green and the wrong original key is red.
import { formatAnswer } from "@/lib/input";
import type { QuestionView } from "@/lib/types";
import { Markdown } from "./Markdown";
import { TYPES } from "./QuestionBody";
import { ReportForm } from "./ReportForm";

export function AnswerView({ q }: { q: QuestionView }) {
  const verified = q.answer?.verified ?? null;
  const original = q.answer?.original ?? null;
  const right = Array.isArray(verified) ? verified : [];
  const wrong = Array.isArray(original) ? original.filter((label) => !right.includes(label)) : [];
  const options = q.type !== "NAT" && q.options.length > 0;

  return (
    <>
      <div className="qhead">
        <h2 id={`h-${q.id}`} className="qnum">
          Q{q.number}
        </h2>
        <span className="font-semibold">{TYPES[q.type]}</span>
        {q.marks !== null && <span>{q.marks} {q.marks === 1 ? "mark" : "marks"}</span>}
        {q.topics.length > 0 && <span>{q.topics.join(", ")}</span>}
        {q.solved && <span className="tag tag-good ml-auto">✓ You solved this</span>}
      </div>
      {q.issue_note && (
        <p className="notice notice-warn mt-3">
          <strong>⚠ Known problem with this question.</strong> {q.issue_note}
        </p>
      )}
      <div className="qtext mt-3">
        <Markdown>{q.corrected_text ?? q.text}</Markdown>
      </div>

      {options && (
        <ul className="mt-4 space-y-2" aria-label="Options">
          {q.options.map((o) => {
            const isRight = right.includes(o.label);
            const isWrong = wrong.includes(o.label);
            return (
              <li key={o.label} className={`option ${isRight ? "answer-good" : isWrong ? "answer-bad" : ""}`}>
                <span className="letter" aria-hidden>
                  {o.label}
                </span>
                <span className="sr-only">Option {o.label}:</span>
                <span className="min-w-0 flex-1">
                  <Markdown>{o.content}</Markdown>
                </span>
                {(isRight || isWrong) && (
                  <span className="option-tags">
                    {isRight && <span className="tag tag-good">✓ Correct answer</span>}
                    {isWrong && <span className="tag tag-bad">✗ Original key, wrong</span>}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {!q.answer ? (
        <p className="notice notice-warn mt-4">The answer to this question is not available.</p>
      ) : verified === null ? (
        <p className="notice notice-warn mt-4">This question has no valid answer.</p>
      ) : (
        <div className="answer-box mt-4">
          <p className="text-sm font-semibold">{original ? "Correct answer" : "Answer"}</p>
          <p className="text-lg font-bold">{formatAnswer(verified)}</p>
        </div>
      )}
      {original && (
        <div className="wrong-box mt-2">
          <p className="text-sm font-semibold">Original answer key, which is wrong</p>
          <p className="text-lg font-bold">{formatAnswer(original)}</p>
          {q.answer?.reason && <Markdown className="mt-1 text-sm">{`**Why it was corrected:** ${q.answer.reason}`}</Markdown>}
        </div>
      )}
      <ReportForm question={q.id} />
    </>
  );
}
