import type { Answer, NumberKey } from "./types";

/** Reads what a student typed. Returns null when it is not one plain number. */
export function parseNumber(text: string): number | null {
  const clean = text.trim().replace(/[\u2212\u2013]/g, "-");
  if (clean.length > 40 || !/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d{1,2})?$/i.test(clean)) return null;
  return Number(clean);
}

/** Reads an instructor's key: "A, C", "2.5" or "2.5 [2.4, 2.6]". Returns undefined when unreadable. */
export function parseKey(text: string, type: string): Answer | null | undefined {
  const clean = text.trim();
  if (!clean) return null;
  if (type !== "NAT") {
    const labels = clean.toUpperCase().split(/[\s,]+/).filter(Boolean);
    return labels.every((l) => /^[A-Z]$/.test(l)) ? [...new Set(labels)].sort() : undefined;
  }
  const match = /^([^[\]]*)(?:\[([^,\]]+),([^,\]]+)\])?$/.exec(clean);
  if (!match) return undefined;
  const key: NumberKey = {};
  for (const [name, part] of [["value", match[1]], ["min", match[2]], ["max", match[3]]] as const) {
    if (!part?.trim()) continue;
    const n = parseNumber(part);
    if (n === null) return undefined;
    key[name] = n;
  }
  return Object.keys(key).length ? key : undefined;
}

export function formatAnswer(answer: Answer | null): string {
  if (!answer) return "";
  if (Array.isArray(answer)) return answer.join(", ");
  const range = answer.min !== undefined ? `[${answer.min}, ${answer.max}]` : "";
  return [answer.value, range].filter((x) => x !== undefined && x !== "").join(" ");
}

const SINGLE = ["course", "paper", "year", "term", "exam", "set", "type", "difficulty", "status"] as const;
const MANY = ["week", "topic"] as const;
export type Filters = Partial<Record<(typeof SINGLE)[number], string> & Record<(typeof MANY)[number], string[]>>;
export type SearchParams = Record<string, string | string[] | undefined>;

/** Keeps only known, non-empty filters from the page address. */
export function readFilters(params: SearchParams): Filters {
  const filters: Filters = {};
  for (const name of SINGLE) {
    const value = [params[name]].flat()[0];
    if (value) filters[name] = value.slice(0, 100);
  }
  for (const name of MANY) {
    const values = [params[name]].flat().filter((v): v is string => !!v).slice(0, 100);
    if (values.length) filters[name] = values;
  }
  return filters;
}

export function toQuery(filters: Record<string, string | number | string[] | undefined>): string {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(filters))
    for (const v of [value].flat()) if (v !== undefined && v !== "") query.append(name, String(v));
  const text = query.toString();
  return text && `?${text}`;
}

export const isId = (text: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(text);

/** Only paths inside this website, so a crafted link cannot send people elsewhere. */
export const safePath = (path: unknown) =>
  typeof path === "string" && /^\/(?![/\\])[^\\\s]*$/.test(path) ? path : "/";
