import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/ActionForm";
import { Markdown } from "@/components/Markdown";
import { StatusSelect } from "@/components/StatusSelect";
import { call } from "@/lib/db";
import { formatAnswer, isId } from "@/lib/input";
import type { AdminQuestion } from "@/lib/types";
import { changeQuestions, deleteItem, saveQuestion, uploadImage } from "../../actions";

export const metadata: Metadata = { title: "Edit question" };

function Field({ name, label, value, rows, help, ...rest }: {
  name: string; label: string; value?: string | number | null; rows?: number; help?: string; readOnly?: boolean;
}) {
  const props = { name, defaultValue: value ?? "", className: "input mt-1 font-normal", ...rest };
  return (
    <label className="label">
      {label}
      {help && <span className="block text-xs font-normal text-muted">{help}</span>}
      {rows ? <textarea rows={rows} {...props} /> : <input {...props} />}
    </label>
  );
}

const IGNORED = new Set(["id", "question_id", "created_at", "updated_at"]);

/** The fields that differ between two saved versions. */
function changes(old: Record<string, unknown> | null, now: Record<string, unknown> | null) {
  const show = (v: unknown) => (v === null || v === undefined ? "(empty)" : typeof v === "string" ? v : JSON.stringify(v));
  return Object.keys({ ...old, ...now })
    .filter((k) => !IGNORED.has(k) && JSON.stringify(old?.[k]) !== JSON.stringify(now?.[k]))
    .map((k) => ({ field: k.replaceAll("_", " "), from: show(old?.[k]), to: show(now?.[k]) }));
}

export default async function EditQuestion({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const q = isId(id) ? await call<AdminQuestion | null>("admin_question", { p_question: id }) : null;
  if (!q) notFound();
  const locked = ["verified", "published", "archived"].includes(q.status);
  const everVerified = !!q.first_verified_at;
  const nextLabel = String.fromCharCode(65 + q.options.length);
  const tolerance = q.key?.absolute_tolerance ?? q.key?.relative_tolerance;
  const go = (target: string | null, label: string) =>
    target && (
      <Link href={`/instructor/questions/${target}`} className="button-quiet">
        {label}
      </Link>
    );

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <p className="text-sm">
            <Link href={`/instructor/questions?paper=${q.paper_id}`} className="link">
              {q.paper}
            </Link>
          </p>
          <h1>Question {q.original_number}</h1>
        </div>
        <span className={`tag ${q.status === "published" ? "tag-good" : ""}`}>{q.status.replace("_", " ")}</span>
        {go(q.previous, "← Previous")}
        {go(q.next, "Next →")}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="preview" className="space-y-4">
          <h2 id="preview">Student view, as saved</h2>
          <div className="card space-y-5">
            {q.issue_note && <p className="notice notice-warn">⚠ {q.issue_note}</p>}
            {q.shared && (
              <div className="border-b border-border pb-4">
                <Markdown>{q.shared}</Markdown>
              </div>
            )}
            <Markdown>{q.corrected_text ?? q.question_text}</Markdown>
            <ul className="space-y-2">
              {q.options.map((o) => {
                const right = Array.isArray(q.key?.verified_answer) && q.key.verified_answer.includes(o.label);
                return (
                  <li key={o.label} className={`option ${right ? "answer-good" : ""}`}>
                    <span className="font-medium">{o.label}.</span>
                    <Markdown className="flex-1">{o.content}</Markdown>
                    {right && <span className="tag tag-good">✓ Verified</span>}
                  </li>
                );
              })}
            </ul>
            <p>
              <strong>Original answer:</strong> {formatAnswer(q.key?.original_answer ?? null) || "none"}
              <br />
              <strong>Verified answer:</strong> {formatAnswer(q.key?.verified_answer ?? null) || "none yet"}
            </p>
            {q.key?.correction_reason && <Markdown>{`**Correction:** ${q.key.correction_reason}`}</Markdown>}
            <div>
              <h3>Hint</h3>
              {q.hints.length ? q.hints.map((h, i) => <Markdown key={i}>{h}</Markdown>) : <p className="text-muted">None yet</p>}
            </div>
            <div>
              <h3>Solution</h3>
              {q.solution ? <Markdown>{q.solution}</Markdown> : <p className="text-muted">None yet</p>}
            </div>
          </div>
          {q.source && (
            <details className="card">
              <summary>Source text from {q.source.reference}</summary>
              <pre className="mt-3 overflow-x-auto whitespace-pre-wrap text-xs">{q.source.raw}</pre>
            </details>
          )}
        </section>

        <div className="space-y-6">
          <section className="card" aria-labelledby="status">
            <h2 id="status">Review status</h2>
            <p className="mt-1 text-sm text-muted">
              {locked
                ? "This question is locked. To correct it, move it to Under review. Students will not see it until it is published again."
                : "Publishing needs marks, a verified answer, a hint, a solution and no open flags."}
            </p>
            <ActionForm action={changeQuestions} className="mt-3 flex flex-wrap items-end gap-3">
              <input type="hidden" name="id" value={q.id} />
              <StatusSelect key={q.status} value={q.status} />
              <button className="button">Change status</button>
            </ActionForm>
          </section>

          <section className="card" aria-labelledby="edit">
            <h2 id="edit">{locked ? "Tags" : "Edit"}</h2>
            <ActionForm action={saveQuestion} className="mt-4 space-y-4">
              <input type="hidden" name="id" value={q.id} />
              <div className="grid grid-cols-2 gap-3">
                <Field name="week" label="Week" value={q.week} />
                <label className="label">
                  Difficulty
                  <select name="difficulty" defaultValue={q.difficulty ?? ""} className="input mt-1 font-normal">
                    <option value="">Not set</option>
                    {["easy", "medium", "hard"].map((d) => (
                      <option key={d}>{d}</option>
                    ))}
                  </select>
                </label>
              </div>
              <Field name="topics" label="Topics" value={q.topics.join(", ")} help="Separate with commas. Write a subtopic as Topic > Subtopic." />
              {!locked && (
                <>
                  <div className="grid grid-cols-3 gap-3">
                    <Field name="original_number" label="Number" value={q.original_number} readOnly={everVerified} />
                    <label className="label">
                      Type
                      <select name="question_type" defaultValue={q.question_type} className="input mt-1 font-normal">
                        {["MCQ", "MSQ", "NAT"].map((t) => (
                          <option key={t}>{t}</option>
                        ))}
                      </select>
                    </label>
                    <Field name="marks" label="Marks" value={q.marks} />
                  </div>
                  {q.shared !== null && (
                    <Field name="shared" label={`Shared information (also used by ${q.shared_with.join(", ") || "no other question"})`} value={q.shared} rows={6} />
                  )}
                  {everVerified ? (
                    <p className="text-sm text-muted">
                      The original question text is preserved. Write a corrected version below if it is needed.
                    </p>
                  ) : (
                    <Field name="question_text" label="Question text (Markdown with $formulas$)" value={q.question_text} rows={8} />
                  )}
                  <Field name="corrected_text" label="Corrected question text" value={q.corrected_text} rows={3} help="Only when the original question itself is wrong." />
                  <fieldset className="space-y-2">
                    <legend className="label">Options</legend>
                    {[...q.options, { label: nextLabel, content: "" }].map((o) => (
                      <label key={o.label} className="flex items-start gap-2">
                        <span className="mt-2 font-medium">{o.label}</span>
                        <input type="hidden" name="option_label" value={o.label} />
                        <textarea name="option_content" rows={2} defaultValue={o.content} className="input" aria-label={`Option ${o.label}`} />
                      </label>
                    ))}
                  </fieldset>
                  {!q.key?.original_answer && (
                    <Field name="original_answer" label="Original answer" help="As printed in the source. It cannot be changed after saving." />
                  )}
                  <Field name="verified_answer" label="Verified answer (used for grading)" value={formatAnswer(q.key?.verified_answer ?? null)}
                    help="B, or A, C, or 2.5, or 2.5 [2.4, 2.6]" />
                  <div className="grid grid-cols-2 gap-3">
                    <Field name="tolerance" label="Tolerance (numbers only)" value={tolerance} help="Leave empty for an exact match or a range." />
                    <label className="label self-end">
                      Tolerance kind
                      <select name="tolerance_kind" defaultValue={q.key?.relative_tolerance != null ? "relative" : "absolute"} className="input mt-1 font-normal">
                        <option value="absolute">Absolute (± value)</option>
                        <option value="relative">Relative (0.01 = 1%)</option>
                      </select>
                    </label>
                  </div>
                  <Field name="correction_reason" label="Why the original answer was wrong" value={q.key?.correction_reason} rows={2} help="Needed when the verified answer differs. Students see this." />
                  <Field name="hints" label="Hints" value={q.hints.join("\n\n---\n\n")} rows={4} help="Separate several hints with a line of ---" />
                  <Field name="solution" label="Detailed solution" value={q.solution} rows={10} />
                  <Field name="issue_note" label="Warning shown to students" value={q.issue_note} rows={2} />
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="excluded_from_scoring" defaultChecked={q.excluded_from_scoring} /> Do not score this question
                  </label>
                  {!!q.source?.flags.length && (
                    <fieldset>
                      <legend className="label">Open import flags</legend>
                      <p className="text-xs text-muted">Untick a flag once you have checked it.</p>
                      {q.source.flags.map((f) => (
                        <label key={f} className="mt-1 flex items-center gap-2 text-sm">
                          <input type="checkbox" name="flag" value={f} defaultChecked /> {f.replaceAll("_", " ")}
                        </label>
                      ))}
                    </fieldset>
                  )}
                  {everVerified && <Field name="reason" label="Reason for this change (saved in the history)" />}
                </>
              )}
              <button className="button">Save</button>
            </ActionForm>
          </section>

          {!locked && (
            <section className="card" aria-labelledby="image">
              <h2 id="image">Add an image</h2>
              <ActionForm action={uploadImage} className="mt-3 space-y-3">
                <input type="file" name="file" required accept=".png,.jpg,.jpeg,.webp,.svg" aria-label="Image file" className="input" />
                <button className="button-quiet">Upload image</button>
              </ActionForm>
            </section>
          )}
          {q.status === "draft" && (
            <details>
              <summary className="text-sm text-bad">Delete this draft question</summary>
              <ActionForm action={deleteItem} className="mt-2">
                <input type="hidden" name="kind" value="question" />
                <input type="hidden" name="id" value={q.id} />
                <input type="hidden" name="back" value="1" />
                <button className="button-quiet button-danger">Delete question {q.original_number}</button>
              </ActionForm>
            </details>
          )}
        </div>
      </div>

      <section className="mt-10" aria-labelledby="history">
        <h2 id="history">Change history</h2>
        {q.history.length === 0 && <p className="mt-2 text-muted">No changes recorded.</p>}
        <ul className="rows mt-3 text-sm">
          {q.history.map((h, i) => (
            <li key={i} className="py-3">
              <p>
                <time dateTime={h.at}>{new Date(h.at).toLocaleString("en-GB")}</time>, {h.by ?? "system or unnamed instructor"}
                {h.reason && <>: {h.reason}</>}
              </p>
              {changes(h.old, h.new).map((c) => (
                <p key={c.field} className="mt-1 break-words text-muted">
                  {h.table.replaceAll("_", " ")}, {c.field}: <del>{c.from}</del> → <ins>{c.to}</ins>
                </p>
              ))}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
