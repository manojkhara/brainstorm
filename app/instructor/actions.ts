"use server";

// The database checks the instructor role inside every function called here.
import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Result } from "@/components/ActionForm";
import { call, UserError } from "@/lib/db";
import { parseKey, parseNumber } from "@/lib/input";
import type { ImportReport } from "@/lib/types";

const text = (data: FormData, name: string) => String(data.get(name) ?? "").trim();
const lines = (value: string) => value.replace(/\r\n/g, "\n");
const refresh = () => revalidatePath("/", "layout");

async function attempt(work: () => Promise<Result>): Promise<Result> {
  try {
    return await work();
  } catch (e) {
    if (e instanceof UserError) return { error: e.message };
    throw e;
  }
}

function optionalNumber(data: FormData, name: string) {
  const value = text(data, name);
  if (!value) return null;
  const n = parseNumber(value);
  if (n === null) throw new UserError(`${name.replace("_", " ")} must be a number`);
  return n;
}

export async function saveQuestion(_: Result, data: FormData) {
  return attempt(async () => {
    const type = text(data, "question_type");
    const labels = data.getAll("option_label").map(String);
    const contents = data.getAll("option_content").map((v) => lines(String(v)).trim());
    const change: Record<string, unknown> = {
      week: optionalNumber(data, "week"),
      difficulty: text(data, "difficulty") || null,
      topics: text(data, "topics").split(",").map((t) => t.trim()).filter(Boolean),
    };
    // A locked question sends only its tags.
    if (data.has("question_type")) {
      const keys: Record<string, unknown> = {};
      for (const name of ["verified_answer", "original_answer"]) {
        if (!data.has(name)) continue;
        const key = parseKey(text(data, name), type);
        if (key === undefined) throw new UserError('Write answers as "B", "A, C", "2.5" or "2.5 [2.4, 2.6]"');
        keys[name] = key;
      }
      const tolerance = optionalNumber(data, "tolerance");
      const relative = text(data, "tolerance_kind") === "relative";
      Object.assign(change, keys, {
        question_type: type, marks: optionalNumber(data, "marks"),
        original_number: text(data, "original_number"),
        corrected_text: lines(text(data, "corrected_text")), issue_note: text(data, "issue_note"),
        excluded_from_scoring: data.has("excluded_from_scoring"),
        correction_reason: text(data, "correction_reason"),
        absolute_tolerance: relative ? null : tolerance, relative_tolerance: relative ? tolerance : null,
        options: labels.map((label, i) => ({ label, content: contents[i] })).filter((o) => o.content),
        hints: lines(text(data, "hints")).split(/\n-{3,}\n/).map((h) => h.trim()).filter(Boolean),
        solution: lines(text(data, "solution")), flags: data.getAll("flag").map(String),
      });
      if (data.has("question_text")) change.question_text = lines(text(data, "question_text"));
      if (data.has("shared")) change.shared = lines(text(data, "shared"));
    }
    await call("admin_save_question", { p_question: text(data, "id"), p_data: change, p_reason: text(data, "reason") });
    refresh();
    return { ok: "Saved." };
  });
}

type BulkResult = { done: number; failed: { number: string; error: string }[] };

export async function changeQuestions(_: Result, data: FormData) {
  return attempt(async () => {
    const ids = data.getAll("id").map(String);
    if (!ids.length) return { error: "Select at least one question." };
    const change: Record<string, unknown> = {};
    for (const name of ["status", "difficulty", "topic"]) if (text(data, name)) change[name] = text(data, name);
    if (text(data, "week")) change.week = optionalNumber(data, "week");
    if (!Object.keys(change).length) return { error: "Choose what to change." };
    const { done, failed } = await call<BulkResult>("admin_bulk", {
      p_questions: ids, p_change: change, p_reason: text(data, "reason"),
    });
    refresh();
    return {
      ok: done ? `${done} question${done === 1 ? "" : "s"} changed.` : undefined,
      warnings: failed.map((f) => `Question ${f.number} was not changed: ${f.error}`),
    };
  });
}

export async function savePaper(_: Result, data: FormData) {
  return attempt(async () => {
    await call("admin_set_paper", { p_paper: text(data, "id"), p_title: text(data, "title"), p_status: text(data, "status") });
    refresh();
    return { ok: "Saved." };
  });
}

export async function releaseAnswers(_: Result, data: FormData) {
  return attempt(async () => {
    const released = text(data, "released") === "1";
    await call("admin_release_answers", { p_paper: text(data, "id"), p_released: released });
    refresh();
    return { ok: released ? "Answers released." : "Answers hidden again." };
  });
}

export async function createPaper(_: Result, data: FormData) {
  return attempt(async () => {
    await call("admin_create_paper", {
      p_course: text(data, "course"), p_term: text(data, "term"), p_exam: text(data, "exam"),
      p_set: Number(text(data, "set")) || 1,
    });
    refresh();
    return { ok: "Paper created as a draft." };
  });
}

export async function createQuestion(_: Result, data: FormData) {
  let id = "";
  const result = await attempt(async () => {
    id = await call<string>("admin_create_question", {
      p_paper: text(data, "paper"), p_number: text(data, "number"), p_type: text(data, "type"),
    });
    return null;
  });
  if (result) return result;
  refresh();
  redirect(`/instructor/questions/${id}`);
}

export async function deleteItem(_: Result, data: FormData) {
  const result = await attempt(async () => {
    await call("admin_delete", { p_kind: text(data, "kind"), p_id: text(data, "id") });
    return null;
  });
  if (result) return result;
  refresh();
  if (data.has("back")) redirect("/instructor");
  return { ok: "Deleted." };
}

export async function saveCatalog(_: Result, data: FormData) {
  return attempt(async () => {
    const fields: Record<string, unknown> = {};
    for (const [name, value] of data) if (!name.startsWith("$") && value !== "") fields[name] = value;
    fields.is_published = data.has("is_published");
    await call("admin_save_catalog", { p_kind: text(data, "kind"), p_data: fields });
    refresh();
    return { ok: "Saved." };
  });
}

export async function updateReport(_: Result, data: FormData) {
  return attempt(async () => {
    await call("admin_update_report", {
      p_report: text(data, "id"), p_status: text(data, "status"), p_response: text(data, "response"),
    });
    refresh();
    return { ok: "Saved." };
  });
}

const list = (items: string[]) => items.join(", ");

export async function importPaper(_: Result, data: FormData) {
  return attempt(async () => {
    const file = data.get("file");
    if (!(file instanceof File) || !file.size) return { error: "Choose a paper file first." };
    let paper: unknown;
    try {
      paper = JSON.parse(await file.text());
    } catch {
      return { error: "This file is not valid JSON." };
    }
    const r = await call<ImportReport>("admin_import", { p_paper: paper, p_dry_run: text(data, "mode") !== "import" });
    if (!r.dry_run) refresh();
    const missing = Object.entries(r.missing).filter(([, n]) => n).map(([name, n]) => `${n} without ${name}`);
    return {
      ok: `${r.title}: ${r.questions} questions ${r.dry_run ? "can be imported. Nothing was saved yet" : "imported as drafts"}.`,
      warnings: [
        ...(r.created.length ? [`${r.dry_run ? "Would create" : "Created"}: ${list(r.created)}`] : []),
        ...(missing.length ? [`To complete before publishing: ${list(missing)}`] : []),
        ...Object.entries(r.flags).map(([flag, numbers]) => `${flag}: ${list(numbers)}`),
        ...r.skipped.map((s) => `Left out ${s.number}: ${s.reason}`),
        ...(r.possible_duplicates.length ? [`Same text as an existing question: ${list(r.possible_duplicates)}`] : []),
        ...r.paper_flags.map((f) => `Paper: ${f}`),
      ],
    };
  });
}

/** Recognises an image by its first bytes, not by its name. */
function imageType(bytes: Buffer): [string, string] | null {
  const start = bytes.subarray(0, 12).toString("latin1");
  if (start.startsWith("\x89PNG")) return ["png", "image/png"];
  if (start.startsWith("\xff\xd8\xff")) return ["jpg", "image/jpeg"];
  if (start.startsWith("RIFF") && start.endsWith("WEBP")) return ["webp", "image/webp"];
  if (/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/.test(bytes.toString("utf8"))) return ["svg", "image/svg+xml"];
  return null;
}

export async function uploadImage(_: Result, data: FormData) {
  return attempt(async () => {
    const file = data.get("file");
    if (!(file instanceof File) || !file.size) return { error: "Choose an image first." };
    if (file.size > 2_500_000) return { error: "The image must be smaller than 2.5 MB." };
    const bytes = Buffer.from(await file.arrayBuffer());
    const type = imageType(bytes);
    if (!type) return { error: "Use a PNG, JPEG, WebP or SVG image." };
    const name = `${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}.${type[0]}`;
    await call("admin_add_asset", { p_name: name, p_mime: type[1], p_data: bytes.toString("base64") });
    return { ok: `Uploaded. Paste this where the image belongs, then save:  ![Describe the image](asset:${name})` };
  });
}
