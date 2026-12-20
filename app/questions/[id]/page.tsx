import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { QuestionBody } from "@/components/QuestionBody";
import { QuestionCard } from "@/components/QuestionCard";
import { call, getMe } from "@/lib/db";
import { isId, readFilters, type SearchParams, toQuery } from "@/lib/input";
import type { QuestionRow, QuestionView } from "@/lib/types";

export const metadata: Metadata = { title: "Question" };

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

  return (
    <div className="mx-auto max-w-3xl">
      <p className="text-sm">
        <Link href={`/practice${query}`} className="link">
          Back to the list
        </Link>
        <span className="text-muted"> · </span>
        <Link href={`/papers/${q.paper.id}#q${q.number}`} className="link">
          Open the whole paper
        </Link>
      </p>
      <h1 className="mt-2">Question {q.number}</h1>
      <section aria-label="Question" className="mt-6">
        <QuestionCard question={q.id} mode="single">
          <QuestionBody q={q} mode="single" />
        </QuestionCard>
      </section>

      <nav aria-label="Questions" className="mt-6 flex items-center justify-between gap-3">
        {go(list[index - 1], "← Previous")}
        <span className="text-sm text-muted">
          {index + 1} of {list.length}
        </span>
        {go(list[index + 1], "Next →")}
      </nav>

    </div>
  );
}
