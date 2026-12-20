import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { StatusSelect } from "@/components/StatusSelect";
import { call } from "@/lib/db";
import type { Catalog, Overview, Status } from "@/lib/types";
import { createPaper, createQuestion, deleteItem, importPaper, releaseAnswers, savePaper } from "./actions";

export const metadata: Metadata = { title: "Papers" };

const ORDER: Status[] = ["draft", "under_review", "verified", "published", "archived"];

export default async function Papers() {
  const [o, catalog] = await Promise.all([call<Overview>("admin_overview"), call<Catalog>("get_catalog")]);
  const released = new Set(catalog.flatMap((c) => c.papers.filter((p) => p.answers_released).map((p) => p.id)));
  const pick = (name: string, label: string, options: [string, string][]) => (
    <label className="label">
      {label}
      <select name={name} required className="input mt-1 font-normal">
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <>
      <h1>Papers</h1>
      {o.open_reports > 0 && (
        <p className="notice notice-warn mt-4">
          <Link href="/instructor/reports" className="underline">
            {o.open_reports} error {o.open_reports === 1 ? "report needs" : "reports need"} attention
          </Link>
        </p>
      )}
      <ul className="mt-5 space-y-4">
        {o.papers.map((p) => (
          <li key={p.id} className="card">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="mr-auto">
                <Link href={`/instructor/questions?paper=${p.id}`} className="link">
                  {p.title}
                </Link>
              </h2>
              {ORDER.map((s) => p.counts[s] && (
                <span key={s} className={`tag ${s === "published" ? "tag-good" : ""}`}>
                  {p.counts[s]} {s.replace("_", " ")}
                </span>
              ))}
              {p.flagged > 0 && <span className="tag tag-warn">{p.flagged} flagged</span>}
            </div>
            {p.status === "published" && (
              <ActionForm action={releaseAnswers} className="mt-3 flex flex-wrap items-center gap-3 text-sm">
                <input type="hidden" name="id" value={p.id} />
                <input type="hidden" name="released" value={released.has(p.id) ? "" : "1"} />
                <span className={`tag ${released.has(p.id) ? "tag-good" : ""}`}>
                  {released.has(p.id) ? "Answers released" : "Answers not released"}
                </span>
                <span className="text-muted">
                  {released.has(p.id)
                    ? "Students can view every answer key. Viewing limits a question to 1 star."
                    : "Students see answers only in Practice, after solving or waiting."}
                </span>
                <button className="button-quiet">{released.has(p.id) ? "Hide the answers" : "Release the answers"}</button>
              </ActionForm>
            )}
            {p.status === "published" && !p.course_published && (
              <p className="mt-2 text-sm text-muted">Students cannot see this yet, because the course is not published.</p>
            )}
            <details className="mt-3">
              <summary className="text-sm text-muted">Paper is {p.status.replace("_", " ")}. Edit, add or delete</summary>
              <div className="mt-4 grid gap-6 md:grid-cols-2">
                <ActionForm action={savePaper} className="space-y-3">
                  <input type="hidden" name="id" value={p.id} />
                  <label className="label">
                    Title
                    <input name="title" defaultValue={p.title} className="input mt-1 font-normal" />
                  </label>
                  <StatusSelect value={p.status} />
                  <button className="button">Save paper</button>
                </ActionForm>
                <div className="space-y-6">
                  <ActionForm action={createQuestion} className="space-y-3">
                    <input type="hidden" name="paper" value={p.id} />
                    <div className="grid grid-cols-2 gap-3">
                      <label className="label">
                        New question number
                        <input name="number" required className="input mt-1 font-normal" />
                      </label>
                      {pick("type", "Type", [["MCQ", "MCQ"], ["MSQ", "MSQ"], ["NAT", "NAT"]])}
                    </div>
                    <button className="button-quiet">Add question</button>
                  </ActionForm>
                  {p.status === "draft" && (
                    <details>
                      <summary className="text-sm text-bad">Delete this draft paper</summary>
                      <ActionForm action={deleteItem} className="mt-2">
                        <input type="hidden" name="kind" value="paper" />
                        <input type="hidden" name="id" value={p.id} />
                        <p className="text-sm">This removes all its draft questions, hints and solutions.</p>
                        <button className="button-quiet button-danger mt-2">Delete {p.title}</button>
                      </ActionForm>
                    </details>
                  )}
                </div>
              </div>
            </details>
          </li>
        ))}
      </ul>
      {o.papers.length === 0 && <p className="mt-5 text-muted">No papers yet. Import one below.</p>}

      <div className="mt-10 grid gap-6 md:grid-cols-2">
        <section className="card" aria-labelledby="import">
          <h2 id="import">Import a paper</h2>
          <p className="mt-1 text-sm text-muted">
            Choose a prepared file from <code>data/import</code>. Check it first: checking saves nothing. An import saves
            everything or nothing, always as drafts.
          </p>
          <ActionForm action={importPaper} className="mt-4 space-y-3">
            <label className="label">
              Paper file (JSON)
              <input type="file" name="file" accept=".json,application/json" required className="input mt-1 font-normal" />
            </label>
            <div className="flex gap-2">
              <button name="mode" value="check" className="button">
                Check file
              </button>
              <button name="mode" value="import" className="button-quiet">
                Import as drafts
              </button>
            </div>
          </ActionForm>
        </section>
        <section className="card" aria-labelledby="create">
          <h2 id="create">Create an empty paper</h2>
          <ActionForm action={createPaper} className="mt-4 space-y-3">
            {pick("course", "Course", o.courses.map((c) => [c.id, c.name]))}
            {pick("term", "Term", o.terms.map((t) => [t.id, `${t.year}, ${t.name}`]))}
            {pick("exam", "Examination", o.exams.map((e) => [e.id, e.name]))}
            <label className="label">
              Set
              <input name="set" type="number" min={1} defaultValue={1} className="input mt-1 font-normal" />
            </label>
            <button className="button">Create paper</button>
          </ActionForm>
        </section>
      </div>

      {o.imports.length > 0 && (
        <section className="mt-10" aria-labelledby="imports">
          <h2 id="imports">Import history</h2>
          <ul className="rows mt-3 text-sm">
            {o.imports.map((b) => (
              <li key={b.source} className="py-3">
                <p className="font-medium">
                  {b.report.title}: {b.report.questions} questions, {new Date(b.at).toLocaleDateString("en-GB")}
                </p>
                <p className="break-words text-muted">{b.source}</p>
                {b.report.skipped.map((s) => (
                  <p key={s.number}>
                    Left out {s.number}: {s.reason}
                  </p>
                ))}
                {b.report.paper_flags.map((f) => (
                  <p key={f}>Paper: {f}</p>
                ))}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
