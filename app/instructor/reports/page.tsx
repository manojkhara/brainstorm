import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { call } from "@/lib/db";
import type { ErrorReport } from "@/lib/types";
import { updateReport } from "../actions";

export const metadata: Metadata = { title: "Error reports" };

export default async function Reports() {
  const reports = await call<ErrorReport[]>("admin_reports");
  return (
    <>
      <h1>Error reports</h1>
      {reports.length === 0 && <p className="mt-4 text-muted">Students have not reported any errors.</p>}
      <ul className="mt-5 space-y-4">
        {reports.map((r) => (
          <li key={r.id} className="card">
            <p className="flex flex-wrap items-center gap-2">
              <Link href={`/instructor/questions/${r.question}`} className="link font-medium">
                {r.paper}, question {r.number}
              </Link>
              <span className="tag">{r.category.replaceAll("_", " ")}</span>
              <span className="text-sm text-muted">{new Date(r.at).toLocaleString("en-GB")}</span>
            </p>
            <p className="mt-2 whitespace-pre-wrap">{r.description}</p>
            <ActionForm action={updateReport} className="mt-4 grid items-end gap-3 sm:grid-cols-[12rem_1fr_auto]">
              <input type="hidden" name="id" value={r.id} />
              <label className="label">
                Status
                <select name="status" defaultValue={r.status} className="input mt-1 font-normal">
                  {[["open", "Open"], ["under_review", "Under review"], ["resolved", "Resolved"], ["rejected", "Rejected"]].map(([v, text]) => (
                    <option key={v} value={v}>
                      {text}
                    </option>
                  ))}
                </select>
              </label>
              <label className="label">
                Reply to the student
                <input name="response" defaultValue={r.response ?? ""} className="input mt-1 font-normal" />
              </label>
              <button className="button">Save</button>
            </ActionForm>
          </li>
        ))}
      </ul>
    </>
  );
}
