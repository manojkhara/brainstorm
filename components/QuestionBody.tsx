// One question with its answer form and help. Drawn on the server, first by the page and then
// after every action, so hints, answers and solutions appear only once the database sends them.
import { reportError } from "@/app/actions";
import { formatAnswer } from "@/lib/input";
import type { QuestionView } from "@/lib/types";
import { ActionForm } from "./ActionForm";
import { AnswerForm } from "./AnswerForm";
import { Markdown } from "./Markdown";
import { Act, Countdown } from "./QuestionCard";
import { Stars } from "./Stars";

/** "paper": one of many questions, group text shown once above them. "single": a page of its own. */
export type Mode = "paper" | "single";

const TYPES = { MCQ: "Single correct (MCQ)", MSQ: "Multiple correct (MSQ)", NAT: "Numerical answer (NAT)" };
const CATEGORIES = [
  ["question", "Incorrect question"], ["answer", "Incorrect answer"], ["solution", "Incorrect solution"],
  ["hint", "Incorrect hint"], ["missing_information", "Missing information"],
  ["math_rendering", "Formula is displayed wrongly"], ["diagram", "Missing or wrong diagram"],
  ["ambiguous_options", "Ambiguous options"], ["other", "Something else"],
];

export function QuestionBody({ q, mode, error }: { q: QuestionView; mode: Mode; error?: string }) {
  const opened = !!(q.answer || q.solution);
  const earned = q.solved || opened;
  const worth = earned ? q.stars : q.hint_viewed ? 2 : 3;
  const waiting = q.wait_ms > 0;
  const help = (
    <>
      {!q.hints && (
        <Act intent="hint" className="button-hint">
          Show hint
        </Act>
      )}
      {!q.answer && (
        <Act intent="reveal" what="answer" className="button-quiet" disabled={waiting}>
          Show answer
        </Act>
      )}
      {!q.solution && (
        <Act intent="reveal" what="solution" className="button-quiet" disabled={waiting}>
          Detailed solution
        </Act>
      )}
    </>
  );

  return (
    <>
      <div className="qhead">
        {mode === "paper" && <h2 id={`h-${q.id}`} className="qnum">Q{q.number}</h2>}
        <span className="font-semibold">{TYPES[q.type]}</span>
        {q.marks !== null && <span>{q.marks} {q.marks === 1 ? "mark" : "marks"}</span>}
        {q.week && <span>Week {q.week}</span>}
        {q.difficulty && <span>{q.difficulty}</span>}
        {q.topics.length > 0 && <span>{q.topics.join(", ")}</span>}
        <span className="ml-auto flex items-center gap-2">
          {q.solved ? (
            <span className="tag tag-good">✓ Solved</span>
          ) : (
            q.attempts > 0 && <span className="tag tag-bad">✗ Not solved yet</span>
          )}
          {q.excluded ? (
            <span className="tag">Not scored</span>
          ) : (
            <span className="whitespace-nowrap text-sm text-muted">
              {earned ? "earned" : "worth"} <Stars count={worth} />
            </span>
          )}
        </span>
      </div>

      {q.issue_note && (
        <p className="notice notice-warn mt-3">
          <strong>⚠ Known problem with this question.</strong> {q.issue_note}
          {q.excluded && " It is not scored."}
        </p>
      )}
      {mode === "single" && q.shared && (
        <div className="passage mt-4">
          <p className="passage-label">Information for this group of questions</p>
          <Markdown>{q.shared}</Markdown>
        </div>
      )}

      <div className="qtext mt-3">
        {q.corrected_text ? (
          <>
            <p className="mb-2 text-sm text-muted">Corrected version</p>
            <Markdown>{q.corrected_text}</Markdown>
            <details className="mt-3">
              <summary className="text-sm text-muted">Original wording</summary>
              <Markdown className="mt-2">{q.text}</Markdown>
            </details>
          </>
        ) : (
          <Markdown>{q.text}</Markdown>
        )}
      </div>

      <div className="mt-4">
        {q.excluded ? (
          <>
            <ol className="space-y-2">
              {q.options.map((o) => (
                <li key={o.label} className="option">
                  <span className="letter">{o.label}</span>
                  <Markdown>{o.content}</Markdown>
                </li>
              ))}
            </ol>
            <div className="mt-4 flex flex-wrap gap-2">{help}</div>
          </>
        ) : (
          <AnswerForm
            key={q.attempts}
            type={q.type}
            options={q.options.map((o) => ({ label: o.label, content: <Markdown>{o.content}</Markdown> }))}
            last={q.last_attempt}
            verified={q.answer?.verified ?? null}
            help={help}
          />
        )}
      </div>

      {error && (
        <p className="notice notice-bad mt-3" role="alert">
          {error}
        </p>
      )}

      {!q.excluded && !q.solved && (waiting || (q.can_reveal && !opened)) && (
        <div className="gate mt-4" role="status">
          {waiting ? (
            <>
              <p>
                {q.attempts
                  ? "Not quite right. Read the hint and try again before you look at the answer."
                  : "Give it a try first! Read the hint and attempt the question."}
              </p>
              <Countdown ms={q.wait_ms} />
            </>
          ) : (
            <p>The answer and solution are unlocked. You can still try it yourself first.</p>
          )}
        </div>
      )}
      {opened && !q.solved && !q.excluded && (
        <p className="mt-4 text-sm text-muted">You opened the answer or solution. Try the question again from memory.</p>
      )}

      {q.hints && (
        <div className="mt-4 space-y-2">
          {q.hints.length === 0 && <p className="hint">There is no hint for this question.</p>}
          {q.hints.map((hint, i) => (
            <div key={i} className="hint">
              <p className="hint-label">{q.hints!.length > 1 ? `Hint ${i + 1}` : "Hint"}</p>
              <Markdown>{hint}</Markdown>
            </div>
          ))}
        </div>
      )}
      {q.answer && (
        <div className="answer-box mt-4">
          <p className="text-sm font-semibold">{q.answer.original ? "Corrected answer" : "Answer"}</p>
          <p className="text-lg font-bold">{formatAnswer(q.answer.verified) || "This question has no valid answer"}</p>
          {q.answer.original && (
            <p className="mt-2 text-sm">
              <span className="font-semibold text-bad">The original answer key said {formatAnswer(q.answer.original)}</span>,
              which is wrong.
            </p>
          )}
          {q.answer.reason && <Markdown className="mt-2 text-sm">{`**Why it was corrected:** ${q.answer.reason}`}</Markdown>}
        </div>
      )}
      {q.solution && (
        <div className="solution-box mt-4">
          <h3 className="mb-2 text-base">Detailed solution</h3>
          <Markdown>{q.solution}</Markdown>
        </div>
      )}

      <details className="mt-4">
        <summary className="text-sm text-muted">Report a problem with this question</summary>
        <ActionForm action={reportError} className="mt-3 max-w-xl space-y-3">
          <input type="hidden" name="question" value={q.id} />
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
            <textarea name="description" required maxLength={2000} rows={3} className="input mt-1 font-normal" />
          </label>
          <button className="button">Send report</button>
        </ActionForm>
      </details>
    </>
  );
}
