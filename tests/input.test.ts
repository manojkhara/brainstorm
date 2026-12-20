import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown } from "../components/Markdown";
import { formatAnswer, parseKey, parseNumber, readFilters, safePath, toQuery } from "../lib/input";

describe("numbers typed by students", () => {
  it.each([["2.5", 2.5], [" -3 ", -3], [".5", 0.5], ["1e3", 1000], ["\u22120.02", -0.02], ["+4", 4], ["5.", 5]])(
    "reads %s", (text, value) => expect(parseNumber(text)).toBe(value));
  it.each(["", "abc", "1,000", "1/2", "2.5.1", "Infinity", "0x10", "1e999", "--1", "1 2"])(
    "rejects %j", (text) => expect(parseNumber(text)).toBeNull());
});

describe("answer keys typed by instructors", () => {
  it.each([
    ["c, a", "MSQ", ["A", "C"]], ["B", "MCQ", ["B"]], ["", "MCQ", null], ["yes", "MCQ", undefined],
    ["2.5", "NAT", { value: 2.5 }], ["2.5 [2.4, 2.6]", "NAT", { value: 2.5, min: 2.4, max: 2.6 }],
    ["[-1, 1]", "NAT", { min: -1, max: 1 }], ["2.5 [2.4]", "NAT", undefined], ["A", "NAT", undefined],
  ])("reads %j as %s", (text, type, key) => expect(parseKey(text, type)).toEqual(key));
  it("formats what it reads", () => {
    for (const text of ["2.5", "2.5 [2.4, 2.6]", "[-1, 1]"]) expect(formatAnswer(parseKey(text, "NAT")!)).toBe(text);
  });
});

describe("addresses", () => {
  it("keeps known filters only", () => {
    const filters = readFilters({ course: "dl", week: ["1", "2"], topic: "", evil: "x", type: ["NAT", "MCQ"] });
    expect(filters).toEqual({ course: "dl", week: ["1", "2"], type: "NAT" });
    expect(toQuery(filters)).toBe("?course=dl&type=NAT&week=1&week=2");
  });
  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", undefined, "/a b"])(
    "never redirects to %s", (path) => expect(safePath(path)).toBe("/"));
  it("allows inside paths", () => expect(safePath("/practice?week=1")).toBe("/practice?week=1"));
});

describe("question text", () => {
  const html = (text: string) => renderToStaticMarkup(createElement(Markdown, null, text));
  it("renders formulas, tables and private images", () => {
    expect(html("a $x^2$")).toContain("katex");
    expect(html("$$x$$")).toContain("katex-display");
    expect(html("$$x,\\qquad y$$ $$z$$").match(/katex-display/g)).toHaveLength(2);
    expect(html("$$x$$ $$z$$")).not.toContain("katex-error");
    expect(html("| a |\n| --- |\n| $\\vert x\\vert$ |")).toContain("<table>");
    expect(html("![](asset:0123456789abcdef.svg)")).toContain('src="/api/assets/0123456789abcdef.svg"');
  });
  it("never runs HTML, scripts or outside images", () => {
    expect(html("<script>alert(1)</script><img src=x onerror=alert(1)>")).not.toMatch(/<script|<img/);
    expect(html("[x](javascript:alert(1))")).not.toContain("javascript:");
    expect(html("![](https://evil.example/a.png)")).not.toContain("evil.example");
  });
});
