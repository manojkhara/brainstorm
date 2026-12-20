"use client";

import { createContext, useContext, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { unstable_isUnrecognizedActionError } from "next/navigation";
import { questionAction } from "@/app/question-actions";
import type { Mode } from "./QuestionBody";

/** doing: which request is on its way ("submit", "hint", "reveal:answer" ...), to label its button. */
type Card = { run: (data: FormData) => void; pending: boolean; doing: string | null };
const CardContext = createContext<Card | null>(null);

export function useCard(): Card {
  const card = useContext(CardContext);
  if (!card) throw new Error("useCard needs a QuestionCard");
  return card;
}

export type Progress = Record<string, { stars: number; solved: boolean; scored: boolean }>;
type PaperState = { progress: Progress; update: (id: string, stars: number, solved: boolean) => void };
const PaperContext = createContext<PaperState | null>(null);
export const usePaper = () => useContext(PaperContext);

/** Holds the stars of every question on a page, so totals change as questions are solved. */
export function PaperProvider({ initial, children }: { initial: Progress; children: ReactNode }) {
  const [progress, setProgress] = useState(initial);
  const update = (id: string, stars: number, solved: boolean) =>
    setProgress((p) => (p[id] ? { ...p, [id]: { ...p[id], stars, solved } } : p));
  return <PaperContext value={{ progress, update }}>{children}</PaperContext>;
}

/** One question. After an action the server sends this question again, and only this one. */
export function QuestionCard({ question, mode, children }: { question: string; mode: Mode; children: ReactNode }) {
  const [node, setNode] = useState<ReactNode>(null);
  const [pending, start] = useTransition();
  const [doing, setDoing] = useState<string | null>(null);
  const paper = usePaper();
  const run = (data: FormData) => {
    setDoing([data.get("intent"), data.get("what")].filter(Boolean).join(":"));
    data.set("question", question);
    data.set("mode", mode);
    start(async () => {
      try {
        const result = await questionAction(data);
        setNode(result.node);
        paper?.update(question, result.stars, result.solved);
      } catch (e) {
        // The website was updated after this page opened, or the connection failed.
        setNode(
          <p className="notice notice-warn" role="alert">
            {unstable_isUnrecognizedActionError(e)
              ? "The website was updated after you opened this page."
              : "That did not reach the server."}{" "}
            <button type="button" className="link" onClick={() => location.reload()}>
              Reload the page
            </button>{" "}
            and try again. Your saved progress is safe.
          </p>,
        );
      }
    });
  };
  return (
    <CardContext value={{ run, pending, doing: pending ? doing : null }}>
      <div aria-busy={pending} className={pending ? "busy" : undefined}>
        {node ?? children}
      </div>
    </CardContext>
  );
}

/** A help button: hint, answer or solution. */
export function Act({ intent, what, className, disabled, children }: {
  intent: "hint" | "reveal"; what?: "answer" | "solution"; className: string; disabled?: boolean; children: ReactNode;
}) {
  const { run, pending, doing } = useCard();
  const busy = doing === [intent, what].filter(Boolean).join(":");
  return (
    <button
      type="button"
      className={`${className} ${busy ? "is-busy" : ""}`}
      disabled={pending || disabled}
      onClick={() => {
        const data = new FormData();
        data.set("intent", intent);
        if (what) data.set("what", what);
        run(data);
      }}
    >
      {busy ? (intent === "hint" ? "Opening the hint…" : "Opening…") : children}
    </button>
  );
}

/** Shows the wait. The server decides when it ends; this only asks again at zero. */
export function Countdown({ ms }: { ms: number }) {
  const { run } = useCard();
  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  });
  const [seconds, setSeconds] = useState(Math.ceil(ms / 1000));
  useEffect(() => {
    const end = Date.now() + ms;
    const timer = setInterval(() => {
      const left = Math.ceil((end - Date.now()) / 1000);
      setSeconds(Math.max(0, left));
      if (left <= 0) {
        clearInterval(timer);
        const data = new FormData();
        data.set("intent", "refresh");
        runRef.current(data);
      }
    }, 250);
    return () => clearInterval(timer);
  }, [ms]);
  return (
    <div className="mt-2">
      <p>
        Answer and solution unlock in <strong className="tabular-nums">{seconds}</strong> seconds.
      </p>
      <progress className="mt-2 w-full" max={60} value={60 - seconds} aria-label="Waiting time" />
    </div>
  );
}

export function PaperSummary({ ids }: { ids: string[] }) {
  const progress = usePaper()?.progress ?? {};
  const rows = ids.map((id) => progress[id]).filter((p) => p?.scored);
  const stars = rows.reduce((n, p) => n + p!.stars, 0);
  const solved = rows.filter((p) => p!.solved).length;
  return (
    <>
      <span>
        <b>★ {stars}</b> of {rows.length * 3} stars
      </span>
      <span className="flex items-center gap-2">
        <span className="meter" aria-hidden>
          <i style={{ width: `${rows.length ? (100 * solved) / rows.length : 0}%` }} />
        </span>
        <span>
          <b>{solved}</b> solved
        </span>
      </span>
    </>
  );
}

/** The paper list entry for the open paper, kept up to date. */
export function PaperCount({ ids, children }: { ids: string[]; children: ReactNode }) {
  const paper = usePaper();
  if (!paper) return children;
  const rows = ids.map((id) => paper.progress[id]).filter((p) => p?.scored);
  const solved = rows.filter((p) => p!.solved).length;
  const stars = rows.reduce((n, p) => n + p!.stars, 0);
  return (
    <>
      <span className="tabular-nums text-xs">
        {stars > 0 && `★${stars} · `}
        {solved}/{rows.length}
      </span>
      <span className="meter col-span-2" aria-hidden>
        <i style={{ width: `${rows.length ? (100 * solved) / rows.length : 0}%` }} />
      </span>
    </>
  );
}
