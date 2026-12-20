import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { QuestionView } from "../lib/types";

// The view only needs these modules to exist; nothing is called while drawing.
vi.mock("../app/actions", () => ({ reportError: vi.fn() }));
vi.mock("../app/question-actions", () => ({ questionAction: vi.fn() }));

const { AnswerView } = await import("../components/AnswerView");

const base: QuestionView = {
  id: "00000000-0000-4000-8000-000000000001", number: "3", type: "MSQ", marks: 2, difficulty: null, text: "Pick",
  corrected_text: null, issue_note: null, excluded: false, week: null, topics: [], shared: null,
  options: ["A", "B", "C", "D"].map((label) => ({ label, content: `Option ${label}` })),
  paper: { id: "p", title: "P" }, course: { code: "C", slug: "c" }, attempts: 0, last_attempt: null,
  solved: false, stars: 1, hint_viewed: false, answers_viewed: true, wait_ms: 0, can_reveal: true,
};
const html = (q: Partial<QuestionView>) => renderToStaticMarkup(createElement(AnswerView, { q: { ...base, ...q } }));
const option = (page: string, label: string) =>
  new RegExp(`<li class="option ([a-z-]*)"><span class="letter" aria-hidden="true">${label}<`).exec(page)?.[1] ?? "";

describe("answer mode", () => {
  it("shows a corrected key in green and the wrong original in red", () => {
    const page = html({ answer: { verified: ["A", "C"], original: ["C", "D"], reason: "D is false" } });
    expect(option(page, "A")).toBe("answer-good");
    expect(option(page, "C")).toBe("answer-good");
    expect(option(page, "D")).toBe("answer-bad");
    expect(option(page, "B")).toBe("");
    expect(page).toContain("Original answer key, which is wrong");
    expect(page).toContain("D is false");
  });
  it("shows an uncorrected key in green only, and never hints or solutions", () => {
    const page = html({ answer: { verified: ["B"], original: null, reason: null }, hints: ["secret hint"], solution: "secret" });
    expect(option(page, "B")).toBe("answer-good");
    expect(page).not.toContain("answer-bad");
    expect(page).not.toContain("secret");
  });
  it("shows numbers in boxes", () => {
    const page = html({ type: "NAT", options: [], answer: { verified: { value: 2.5 }, original: { value: 25 }, reason: null } });
    expect(page).toMatch(/answer-box.*2\.5/);
    expect(page).toMatch(/wrong-box.*25/);
  });
});
