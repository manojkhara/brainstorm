import { reportError } from "@/app/actions";
import { ActionForm } from "./ActionForm";

const CATEGORIES = [
  ["question", "Incorrect question"], ["answer", "Incorrect answer"], ["solution", "Incorrect solution"],
  ["hint", "Incorrect hint"], ["missing_information", "Missing information"],
  ["math_rendering", "Formula is displayed wrongly"], ["diagram", "Missing or wrong diagram"],
  ["ambiguous_options", "Ambiguous options"], ["other", "Something else"],
];

/** A folded "Report a problem" form under a question. */
export function ReportForm({ question }: { question: string }) {
  return (
    <details className="mt-4">
      <summary className="text-sm text-muted">Report a problem with this question</summary>
      <ActionForm action={reportError} className="mt-3 max-w-xl space-y-3">
        <input type="hidden" name="question" value={question} />
        <label className="label">
          What is wrong?
          <select name="category" className="input mt-1 font-normal">
            {CATEGORIES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="label">
          Describe the problem
          <textarea name="description" required maxLength={2000} rows={3} className="input mt-1 font-normal" />
        </label>
        <button className="button">Send report</button>
      </ActionForm>
    </details>
  );
}
