import "server-only";
import { notFound } from "next/navigation";
import { call } from "./db";
import { isId } from "./input";
import type { Catalog, QuestionRow, QuestionView } from "./types";

export type Course = Catalog[number];
export type Paper = Course["papers"][number];

/** The published paper and its course, or a 404. */
export async function findPaper(id: string): Promise<{ course: Course; paper: Paper }> {
  if (!isId(id)) notFound();
  for (const course of await call<Catalog>("get_catalog")) {
    const paper = course.papers.find((p) => p.id === id);
    if (paper) return { course, paper };
  }
  notFound();
}

/** "Quiz 1", or "End Term, Set 2" when the term has more than one set. */
export const paperName = (papers: Paper[], p: Paper) =>
  papers.filter((x) => x.year === p.year && x.term === p.term && x.exam === p.exam).length > 1
    ? `${p.exam_name}, Set ${p.set}`
    : p.exam_name;

/** Every question of the paper as the student may see it, plus the course list for the paper menu. */
export async function loadPaper(course: Course, paper: Paper) {
  const all = await call<QuestionRow[]>("list_questions", { p_filters: { course: course.slug } });
  const rows = all.filter((q) => q.paper === paper.title);
  const views = (await Promise.all(rows.map((q) => call<QuestionView | null>("get_question", { p_question: q.id }))))
    .filter((q): q is QuestionView => !!q);
  return { all, views };
}

/** Questions that share introductory text, kept together in order. */
export function groupShared(views: QuestionView[]) {
  const groups: { shared: string | null; questions: QuestionView[] }[] = [];
  for (const q of views) {
    const last = groups.at(-1);
    if (last && q.shared && last.shared === q.shared) last.questions.push(q);
    else groups.push({ shared: q.shared, questions: [q] });
  }
  return groups;
}
