import { execFileSync, spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const isIgnored = (path: string) => {
  const { status } = spawnSync("git", ["check-ignore", "--quiet", "--no-index", path]);
  if (status !== 0 && status !== 1) throw new Error(`git check-ignore failed for ${path}`);
  return status === 0;
};

describe("repository safety", () => {
  it.each([
    "Deep_Learning_cs3004/papers.zip",
    "Deep_Learning_Practice_da5013/quiz.ipynb",
    "Large_Language_Models/quiz.tex",
    "data/anything.json",
    "scripts/question_bank.json",
    "nested/paper.ipynb",
    "prompt.txt",
    ".env.local",
    ".env.production",
  ])("ignores private path %s", (path) => {
    expect(isIgnored(path)).toBe(true);
  });

  it.each([".env.example", "app/page.tsx", "REQUIREMENTS.md", "package-lock.json"])(
    "keeps source path %s",
    (path) => {
      expect(isIgnored(path)).toBe(false);
    },
  );

  it("has no private file tracked or eligible for commit", () => {
    const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
      encoding: "utf8",
    });
    const risky = files
      .split("\n")
      .filter((f) => /\.(zip|tex|ipynb|pdf|csv)$|^data\/|(^|\/)\.env(?!\.example$)/i.test(f));
    expect(risky).toEqual([]);
  });
});
