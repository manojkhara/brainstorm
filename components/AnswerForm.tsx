"use client";

import { useState, type ReactNode } from "react";
import type { Answer } from "@/lib/types";
import { useCard } from "./QuestionCard";

type Props = {
  type: "MCQ" | "MSQ" | "NAT";
  options: { label: string; content: ReactNode }[];
  last: { answer: Answer; correct: boolean } | null;
  /** Present only after the server revealed the answer. */
  verified: Answer | null;
  /** Help buttons, shown beside the check button. */
  help: ReactNode;
};

export function AnswerForm({ type, options, last, verified, help }: Props) {
  const { run, pending, doing } = useCard();
  const [editing, setEditing] = useState(!last);
  const chosen = last && Array.isArray(last.answer) ? last.answer : [];
  const correct = Array.isArray(verified) ? verified : [];
  const tone = last?.correct ? "good" : "bad";

  return (
    <form
      aria-label="Your answer"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        data.set("intent", "submit");
        data.set("type", type);
        run(data);
      }}
    >
      <fieldset disabled={pending} className="space-y-3">
        {type === "NAT" ? (
          <label className="block">
            <span className="text-sm text-muted">Your answer (a number)</span>
            <input
              name="value"
              inputMode="decimal"
              autoComplete="off"
              required
              readOnly={!editing}
              defaultValue={!editing && last && !Array.isArray(last.answer) ? last.answer.value : undefined}
              key={String(editing)}
              className={`input mt-1 max-w-60 ${editing ? "" : `answer-${tone}`}`}
            />
          </label>
        ) : (
          <div role={type === "MCQ" ? "radiogroup" : "group"} aria-label="Options" className="space-y-2">
            {options.map(({ label, content }) => {
              const picked = !editing && chosen.includes(label);
              const right = !editing && correct.includes(label);
              return (
                <label key={label} className={`option ${type === "MSQ" ? "multi" : ""} ${right ? "answer-good" : picked ? `answer-${tone}` : ""}`}>
                  <input
                    type={type === "MCQ" ? "radio" : "checkbox"}
                    name="option"
                    value={label}
                    required={type === "MCQ"}
                    disabled={!editing}
                    defaultChecked={picked}
                    key={String(editing)}
                    className="sr-only"
                  />
                  <span className="letter" aria-hidden>
                    {label}
                  </span>
                  <span className="sr-only">Option {label}:</span>
                  <span className="min-w-0 flex-1">{content}</span>
                  {(right || picked) && (
                    <span className="option-tags">
                      {right && <span className="tag tag-good">✓ Correct</span>}
                      {picked && <span className={`tag tag-${tone}`}>Your choice</span>}
                    </span>
                  )}
                </label>
              );
            })}
            <p className="text-sm text-muted">{type === "MCQ" ? "Select one option." : "Select every correct option."}</p>
          </div>
        )}

        {!editing && last && (
          <p role="status" className={`notice notice-${tone}`}>
            {last.correct ? "✓ Correct. Well done!" : "✗ Not correct yet. Think it through and try again."}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {editing ? (
            <button className={`button ${doing === "submit" ? "is-busy" : ""}`}>
              {doing === "submit" ? "Checking…" : "Check my answer"}
            </button>
          ) : (
            <button type="button" className={last?.correct ? "button-quiet" : "button"} onClick={() => setEditing(true)}>
              Try again
            </button>
          )}
          {help}
        </div>
      </fieldset>
    </form>
  );
}
