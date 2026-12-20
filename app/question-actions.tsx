"use server";

// One question changes without reloading the page. The database grades, times and decides
// what may be shown; this only passes the request on and draws the question again.
import type { ReactNode } from "react";
import { QuestionBody, type Mode } from "@/components/QuestionBody";
import { call, UserError } from "@/lib/db";
import { isId, parseNumber } from "@/lib/input";
import type { QuestionView } from "@/lib/types";

export type CardResult = { node: ReactNode; stars: number; solved: boolean };

const text = (data: FormData, name: string) => String(data.get(name) ?? "");

export async function questionAction(data: FormData): Promise<CardResult> {
  const id = text(data, "question");
  if (!isId(id)) throw new Error("Unknown question");
  const mode: Mode = text(data, "mode") === "paper" ? "paper" : "single";
  let error: string | undefined;
  try {
    switch (text(data, "intent")) {
      case "submit": {
        let answer: unknown = data.getAll("option").map(String);
        if (text(data, "type") === "NAT") {
          const value = parseNumber(text(data, "value"));
          if (value === null) throw new UserError("Enter one number, for example 2.5, -3 or 12000 (no commas)");
          answer = { value };
        }
        await call("submit_answer", { p_question: id, p_answer: answer }, false);
        break;
      }
      case "hint":
        await call("show_hint", { p_question: id }, false);
        break;
      case "reveal":
        await call("request_reveal", { p_question: id, p_what: text(data, "what") }, false);
        break;
    }
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    error = e.message;
  }
  const q = await call<QuestionView | null>("get_question", { p_question: id }, false);
  if (!q)
    return {
      node: <p className="notice notice-warn">This question was withdrawn for correction. Reload the page.</p>,
      stars: 0, solved: false,
    };
  return { node: <QuestionBody q={q} mode={mode} error={error} />, stars: q.stars, solved: q.solved };
}
