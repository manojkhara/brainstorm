import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { call, getMe } from "@/lib/db";
import { toQuery } from "@/lib/input";
import type { Progress, Tally } from "@/lib/types";

export const metadata: Metadata = { title: "My progress" };

const KINDS: [Tally["kind"], string][] = [
  ["course", "By course"], ["exam", "By examination"], ["week", "By week"], ["topic", "By topic"],
];
const date = (value: string) => new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

export default async function ProgressPage() {
  if (!(await getMe())) redirect("/login?next=/progress");
  const p = await call<Progress>("get_progress");
  const accuracy = p.submissions ? `${Math.round((100 * p.correct_submissions) / p.submissions)}%` : "–";
  const figures: [string, React.ReactNode, string?][] = [
    ["Solved", `${p.solved} of ${p.total}`, "solved"],
    ["Stars", <span key="s" className="text-star">{`${p.stars} of ${p.total * 3}`}</span>],
    ["Accuracy", accuracy],
    ["Attempted, not solved", p.incorrect, "incorrect"],
    ["Not attempted", p.total - p.attempted, "new"],
    ["Needs revision", p.revise, "revise"],
  ];
  return (
    <>
      <h1>My progress</h1>
      <dl className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3">
        {figures.map(([label, value, status]) => (
          <div key={label} className="card">
            <dt className="text-sm text-muted">
              {status ? (
                <Link href={`/practice?status=${status}`} className="link">
                  {label}
                </Link>
              ) : (
                label
              )}
            </dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 max-w-prose text-sm text-muted">
        Accuracy is correct submissions out of all submissions. A question needs revision when you tried or opened it
        without solving it, or solved it only after seeing the answer.
      </p>

      {KINDS.map(([kind, title]) => {
        const rows = p.groups.filter((g) => g.kind === kind);
        return (
          rows.length > 0 && (
            <section key={kind} className="mt-10" aria-label={title}>
              <h2>{title}</h2>
              <div className="card mt-3 overflow-x-auto p-0">
                <table className="w-full min-w-120 text-sm">
                  <thead className="text-left text-muted">
                    <tr>
                      {["Name", "Solved", "Attempted", "Stars"].map((h) => (
                        <th key={h} scope="col" className="px-4 py-2 font-medium">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((g) => (
                      <tr key={g.label} className="border-t border-border">
                        <th scope="row" className="px-4 py-2 text-left font-normal">
                          <Link href={`/practice${toQuery(g.link)}`} className="link">
                            {g.label}
                          </Link>
                        </th>
                        <td className="px-4 py-2 tabular-nums">
                          <progress max={g.total} value={g.solved} aria-hidden className="mr-2 w-24 align-middle" />
                          {g.solved} of {g.total}
                        </td>
                        <td className="px-4 py-2 tabular-nums">{g.attempted}</td>
                        <td className="px-4 py-2 tabular-nums">
                          {g.stars} of {g.total * 3}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )
        );
      })}

      <section className="mt-10" aria-labelledby="history">
        <h2 id="history">Recent attempts</h2>
        {p.history.length === 0 && (
          <p className="mt-3 text-muted">
            Nothing yet.{" "}
            <Link href="/practice" className="link">
              Start practising
            </Link>
          </p>
        )}
        <ul className="rows mt-3">
          {p.history.map((h) => (
            <li key={h.attempted_at + h.id} className="flex flex-wrap items-center gap-x-3 py-2 text-sm">
              <span className={`tag ${h.correct ? "tag-good" : "tag-bad"}`}>{h.correct ? "✓ Correct" : "✗ Incorrect"}</span>
              <Link href={`/questions/${h.id}`} className="link">
                {h.paper}, question {h.number}
              </Link>
              <time dateTime={h.attempted_at} className="ml-auto text-muted">
                {date(h.attempted_at)}
              </time>
            </li>
          ))}
        </ul>
      </section>

      {p.reports.length > 0 && (
        <section className="mt-10" aria-labelledby="reports">
          <h2 id="reports">My error reports</h2>
          <ul className="rows mt-3">
            {p.reports.map((r) => (
              <li key={r.created_at} className="py-3">
                <span className="tag">{r.status.replace("_", " ")}</span> {r.description}
                {r.response && <p className="mt-1 text-sm text-muted">Instructor: {r.response}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
