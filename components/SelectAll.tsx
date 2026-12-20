"use client";

export function SelectAll() {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        onChange={(event) => {
          const { form, checked } = event.currentTarget;
          form?.querySelectorAll<HTMLInputElement>('input[name="id"]').forEach((box) => (box.checked = checked));
        }}
      />
      Select all
    </label>
  );
}
