import type { Metadata } from "next";
import { ActionForm } from "@/components/ActionForm";
import { call } from "@/lib/db";
import type { Overview } from "@/lib/types";
import { deleteItem, saveCatalog } from "../actions";

export const metadata: Metadata = { title: "Courses and tags" };

type FieldSpec = { name: string; label: string; type?: string; value?: string | number | null; optional?: boolean };

function Row({ kind, id, fields, published, hidden }: {
  kind: string; id?: string; fields: FieldSpec[]; published?: boolean; hidden?: Record<string, string>;
}) {
  return (
    <ActionForm action={saveCatalog} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="kind" value={kind} />
      {id && <input type="hidden" name="id" value={id} />}
      {Object.entries(hidden ?? {}).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {fields.map((f) => (
        <label key={f.name} className="label min-w-28 flex-1">
          {f.label}
          <input name={f.name} type={f.type ?? "text"} defaultValue={f.value ?? ""} required={!f.optional} className="input mt-1 font-normal" />
        </label>
      ))}
      {published !== undefined && (
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" name="is_published" defaultChecked={published} /> Published
        </label>
      )}
      <button className={id ? "button-quiet" : "button"}>{id ? "Save" : "Add"}</button>
    </ActionForm>
  );
}

const Remove = ({ kind, id, name }: { kind: string; id: string; name: string }) => (
  <ActionForm action={deleteItem}>
    <input type="hidden" name="kind" value={kind} />
    <input type="hidden" name="id" value={id} />
    <button className="button-quiet button-danger" aria-label={`Delete ${name}`}>
      Delete if unused
    </button>
  </ActionForm>
);

export default async function CatalogPage() {
  const o = await call<Overview>("admin_overview");
  const course = (c?: Overview["courses"][number]): FieldSpec[] => [
    { name: "code", label: "Code", value: c?.code }, { name: "name", label: "Name", value: c?.name },
    { name: "description", label: "Description", value: c?.description, optional: true },
  ];
  const term = (t?: Overview["terms"][number]): FieldSpec[] => [
    { name: "year", label: "Year", type: "number", value: t?.year }, { name: "code", label: "Code", value: t?.code },
    { name: "name", label: "Name", value: t?.name }, { name: "sort_order", label: "Order", type: "number", value: t?.sort_order ?? 0 },
  ];
  const exam = (e?: Overview["exams"][number]): FieldSpec[] => [
    { name: "name", label: "Name", value: e?.name }, { name: "sort_order", label: "Order", type: "number", value: e?.sort_order ?? 0 },
  ];
  return (
    <>
      <h1>Courses and tags</h1>
      <section className="mt-6" aria-labelledby="courses">
        <h2 id="courses">Courses</h2>
        <div className="mt-3 space-y-4">
          {o.courses.map((c) => (
            <div key={c.id} className="card space-y-4">
              <Row kind="course" id={c.id} fields={course(c)} published={c.is_published} />
              <details>
                <summary className="text-sm text-muted">Weeks and topics</summary>
                <div className="mt-4 grid gap-6 lg:grid-cols-2">
                  <div className="space-y-3">
                    <h3>Weeks</h3>
                    {o.weeks.filter((w) => w.course_id === c.id).map((w) => (
                      <div key={w.id} className="flex flex-wrap items-end gap-2">
                        <Row kind="week" id={w.id} hidden={{ course_id: c.id }} fields={[
                          { name: "week_number", label: "Week", type: "number", value: w.week_number },
                          { name: "title", label: "Title", value: w.title, optional: true }]} />
                        <Remove kind="week" id={w.id} name={`week ${w.week_number}`} />
                      </div>
                    ))}
                    <Row kind="week" hidden={{ course_id: c.id }} fields={[
                      { name: "week_number", label: "New week", type: "number" }, { name: "title", label: "Title", optional: true }]} />
                  </div>
                  <div className="space-y-3">
                    <h3>Topics</h3>
                    <ul className="space-y-2">
                      {o.topics.filter((t) => t.course_id === c.id).map((t) => (
                        <li key={t.id} className="flex items-center justify-between gap-3">
                          {t.path}
                          <Remove kind="topic" id={t.id} name={t.path} />
                        </li>
                      ))}
                    </ul>
                    <Row kind="topic" hidden={{ course_id: c.id }} fields={[{ name: "name", label: "New topic, or Topic > Subtopic" }]} />
                  </div>
                </div>
              </details>
            </div>
          ))}
          <div className="card">
            <Row kind="course" fields={course()} published={false} />
          </div>
        </div>
      </section>
      <section className="mt-10" aria-labelledby="terms">
        <h2 id="terms">Years and terms</h2>
        <div className="card mt-3 space-y-4">
          {o.terms.map((t) => (
            <Row key={t.id} kind="term" id={t.id} fields={term(t)} />
          ))}
          <Row kind="term" fields={term()} />
        </div>
      </section>
      <section className="mt-10" aria-labelledby="exams">
        <h2 id="exams">Examination types</h2>
        <div className="card mt-3 space-y-4">
          {o.exams.map((e) => (
            <Row key={e.id} kind="exam" id={e.id} fields={exam(e)} />
          ))}
          <Row kind="exam" fields={exam()} />
        </div>
      </section>
    </>
  );
}
