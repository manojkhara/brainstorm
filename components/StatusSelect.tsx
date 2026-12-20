import type { Status } from "@/lib/types";

const LABELS: Record<Status, string> = {
  draft: "Draft", under_review: "Under review", verified: "Verified", published: "Published", archived: "Archived",
};

export function StatusSelect({ value, empty }: { value?: Status; empty?: string }) {
  return (
    <label className="label">
      Status
      <select name="status" defaultValue={value ?? ""} className="input mt-1 font-normal">
        {empty !== undefined && <option value="">{empty}</option>}
        {Object.entries(LABELS).map(([v, label]) => (
          <option key={v} value={v}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}
