"use client";

import { useState } from "react";
import { submitAnswer } from "@/app/actions";
import type { Answer } from "@/lib/types";
import { ActionForm } from "./ActionForm";

type Props = {
  question: string;
  type: "MCQ" | "MSQ" | "NAT";
  options: { label: string; content: React.ReactNode }[];
  last: { answer: Answer; correct: boolean } | null;
  /** Present only after the server revealed the answer. */
  verified: Answer | null;
};

export function AnswerForm({ question, type, options, last, verified }: Props) {
  const [editing, setEditing] = useState(!last);
  const chosen = last && Array.isArray(last.answer) ? last.answer : [];
  const correct = Array.isArray(verified) ? verified : [];
  const tone = last?.correct ? "good" : "bad";

  return (
    <>
      <ActionForm action={submitAnswer} label="Your answer" className="space-y-3">
        <input type="hidden" name="question" value={question} />
        <input type="hidden" name="type" value={type} />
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
            <p className="text-sm text-muted">{type === "MCQ" ? "Choose one option." : "Choose every correct option."}</p>
            {options.map(({ label, content }) => {
              const picked = !editing && chosen.includes(label);
              const right = !editing && correct.includes(label);
              return (
                <label key={label} className={`option ${right ? "answer-good" : picked ? `answer-${tone}` : ""}`}>
                  <input
                    type={type === "MCQ" ? "radio" : "checkbox"}
                    name="option"
                    value={label}
                    required={type === "MCQ"}
                    disabled={!editing}
                    defaultChecked={picked}
                    key={String(editing)}
                  />
                  <span className="font-medium">{label}.</span>
                  <span className="min-w-0 flex-1">{content}</span>
                  {right && <span className="tag tag-good">✓ Correct answer</span>}
                  {picked && <span className={`tag tag-${tone}`}>Your choice</span>}
                </label>
              );
            })}
          </div>
        )}
        {editing && <button className="button">Submit answer</button>}
      </ActionForm>

      {!editing && last && (
        <div className="mt-4 space-y-3">
          <p role="status" className={`notice notice-${tone}`}>
            {last.correct ? "✓ Correct. Well done!" : "✗ Not correct yet. Think it through and try again."}
          </p>
          <button type="button" className={last.correct ? "button-quiet" : "button"} onClick={() => setEditing(true)}>
            Re-attempt
          </button>
        </div>
      )}
    </>
  );
}
