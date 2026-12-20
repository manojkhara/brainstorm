import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { Markdown } from "@/components/Markdown";
import { SelectAll } from "@/components/SelectAll";
import { StatusSelect } from "@/components/StatusSelect";
import { call } from "@/lib/db";
import type { SearchParams } from "@/lib/input";
import type { AdminRow, Overview, Status } from "@/lib/types";
import { changeQuestions } from "../actions";

export const metadata: Metadata = { title: "Questions" };

export default async function Questions({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const filters: Record<string, string> = {};
  for (const name of ["paper", "course", "status", "type", "flagged", "search"]) {
    const value = [params[name]].flat()[0];
    if (value) filters[name] = value;
  }
  const [o, rows] = await Promise.all([
    call<Overview>("admin_overview"),
    call<AdminRow[]>("admin_questions", { p_filters: filters }),
  ]);
  return (
    <>
      <h1>Questions</h1>
      <form key={JSON.stringify(filters)} className="card mt-5 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-5" aria-label="Filter">
        <label className="label">
          Paper
          <select name="paper" defaultValue={filters.paper ?? ""} className="input mt-1 font-normal">
            <option value="">All</option>
            {o.papers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </label>
        <StatusSelect value={filters.status as Status} empty="All" />
        <label className="label">
          Search text
          <input name="search" defaultValue={filters.search} className="input mt-1 font-normal" />
        </label>
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" name="flagged" value="1" defaultChecked={!!filters.flagged} /> Only flagged
        </label>
        <button className="button">Apply</button>
      </form>

      <ActionForm action={changeQuestions} className="mt-6">
        <div className="card grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <StatusSelect empty="No change" />
          <label className="label">
            Week
            <input name="week" inputMode="numeric" placeholder="No change" className="input mt-1 font-normal" />
          </label>
          <label className="label">
            Difficulty
            <select name="difficulty" className="input mt-1 font-normal">
              <option value="">No change</option>
              {["easy", "medium", "hard"].map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
          <label className="label">
            Add topic
            <input name="topic" placeholder="Topic or Topic > Subtopic" className="input mt-1 font-normal" />
          </label>
          <label className="label">
            Reason for change
            <input name="reason" className="input mt-1 font-normal" />
          </label>
          <button className="button">Change selected</button>
        </div>
        <p className="mt-2 text-sm text-muted">
          Publishing runs every check first. Questions that are not ready stay as they are, with the reason shown.
        </p>
        <div className="mt-4 flex items-center justify-between">
          <p>{rows.length} questions</p>
          <SelectAll />
        </div>
        <ul className="mt-2 space-y-2">
          {rows.map((q) => (
            <li key={q.id} className="card flex gap-3 py-3">
              <input type="checkbox" name="id" value={q.id} aria-label={`Select question ${q.number}`} className="mt-1.5 self-start" />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-1.5">
                  <Link href={`/instructor/questions/${q.id}`} className="link mr-1 font-medium">
                    {!filters.paper && `${q.paper}, `}Question {q.number}
                  </Link>
                  <span className={`tag ${q.status === "published" ? "tag-good" : ""}`}>{q.status.replace("_", " ")}</span>
                  <span className="tag">{q.type}</span>
                  {q.marks !== null && <span className="tag">{q.marks} marks</span>}
                  {q.week && <span className="tag">Week {q.week}</span>}
                  {q.excluded && <span className="tag tag-warn">not scored</span>}
                  {q.flags.map((f) => (
                    <span key={f} className="tag tag-warn">
                      {f.replaceAll("_", " ")}
                    </span>
                  ))}
                  {q.missing.length > 0 && <span className="tag tag-bad">Missing: {q.missing.join(", ")}</span>}
                </p>
                <Markdown className="mt-1 line-clamp-2 text-sm text-muted">{q.excerpt}</Markdown>
              </div>
            </li>
          ))}
        </ul>
      </ActionForm>
    </>
  );
}
