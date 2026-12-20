export type Option = { label: string; content: string };
export type NumberKey = { value?: number; min?: number; max?: number };
export type Answer = string[] | NumberKey;
export type Status = "draft" | "under_review" | "verified" | "published" | "archived";

export type Catalog = {
  id: string; code: string; slug: string; name: string; description: string | null; questions: number;
  papers: {
    id: string; title: string; set: number; year: number; term: string; term_name: string;
    exam: string; exam_name: string; questions: number; marks: number; answers_released: boolean;
  }[];
  weeks: { number: number; title: string | null; questions: number }[];
  topics: { id: string; name: string; questions: number }[];
}[];

export type QuestionRow = {
  id: string; number: string; type: string; marks: number | null; difficulty: string | null; week: number | null;
  excerpt: string; paper: string; course: string; stars: number; excluded: boolean;
  status: "new" | "incorrect" | "solved" | "revealed";
};

/** hints, answer and solution are absent until the database allows them. */
export type QuestionView = {
  id: string; number: string; type: "MCQ" | "MSQ" | "NAT"; marks: number | null; difficulty: string | null;
  text: string; corrected_text: string | null; issue_note: string | null; excluded: boolean;
  week: number | null; topics: string[]; shared: string | null; options: Option[];
  paper: { id: string; title: string }; course: { code: string; slug: string };
  attempts: number; last_attempt: { answer: Answer; correct: boolean } | null;
  solved: boolean; stars: number; hint_viewed: boolean; answers_viewed: boolean; wait_ms: number; can_reveal: boolean;
  hints?: string[]; answer?: { verified: Answer | null; original: Answer | null; reason: string | null };
  solution?: string | null;
};

export type Tally = {
  kind: "course" | "week" | "topic" | "exam"; label: string; link: Record<string, string | number>;
  total: number; attempted: number; solved: number; stars: number;
};
export type Progress = {
  total: number; attempted: number; solved: number; incorrect: number; revise: number; stars: number;
  submissions: number; correct_submissions: number; groups: Tally[];
  history: { attempted_at: string; correct: boolean; id: string; number: string; paper: string }[];
  reports: { created_at: string; category: string; description: string; status: string; response: string | null }[];
};

export type ImportReport = {
  title: string; questions: number; groups: number; created: string[]; possible_duplicates: string[];
  skipped: { number: string; reason: string }[]; paper_flags: string[]; missing: Record<string, number>;
  flags: Record<string, string[]>; dry_run?: boolean;
};

export type Overview = {
  courses: { id: string; code: string; name: string; description: string | null; is_published: boolean }[];
  terms: { id: string; year: number; code: string; name: string; sort_order: number }[];
  exams: { id: string; code: string; name: string; sort_order: number }[];
  weeks: { id: string; course_id: string; week_number: number; title: string | null }[];
  topics: { id: string; course_id: string; path: string }[];
  papers: {
    id: string; title: string; status: Status; course: string; course_published: boolean;
    counts: Partial<Record<Status, number>>; flagged: number;
  }[];
  imports: { source: string; at: string; report: ImportReport }[];
  open_reports: number;
};

export type AdminRow = {
  id: string; number: string; type: string; status: Status; marks: number | null; difficulty: string | null;
  paper: string; week: number | null; excerpt: string; excluded: boolean; flags: string[]; missing: string[];
};

export type AdminQuestion = {
  id: string; paper_id: string; paper: string; original_number: string; question_type: "MCQ" | "MSQ" | "NAT";
  question_text: string; corrected_text: string | null; issue_note: string | null; excluded_from_scoring: boolean;
  marks: number | null; difficulty: string | null; week: number | null; topics: string[]; status: Status;
  first_verified_at: string | null; shared: string | null; shared_with: string[]; options: Option[];
  key: {
    original_answer: Answer | null; verified_answer: Answer | null; correction_reason: string | null;
    absolute_tolerance: number | null; relative_tolerance: number | null;
  } | null;
  hints: string[]; solution: string | null;
  source: { reference: string; raw: string; flags: string[] } | null;
  history: {
    table: string; operation: string; old: Record<string, unknown> | null; new: Record<string, unknown> | null;
    reason: string | null; by: string | null; at: string;
  }[];
  previous: string | null; next: string | null;
};

export type ErrorReport = {
  id: string; category: string; description: string; status: string; response: string | null; at: string;
  question: string; number: string; paper: string;
};
