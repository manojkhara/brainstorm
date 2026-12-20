"""Read papers written as Markdown cells in a Jupyter notebook."""

import base64
import binascii
import json
import re

from .common import build_question, number, share_solution, store_asset

WEEK = re.compile(r"^#*\s*Week\s*[-:]?\s*(\d+)\s*$", re.I)
HEADING = re.compile(r"^#+[ \t]*(?:Q(?:uestion)?\b|Q\s*\.?\s*\d+|\[Comprehension\])", re.M | re.I)
TITLE = re.compile(r"^[#\s*]*(?:Q(?:uestion)?\b\s*\.?\s*|Q\s*\.?\s*)?(\d+)?\s*[.:)]?", re.I)
TAG = re.compile(r"^[\s*]*(?:\[([^\]\n]{1,30})\]|\((comprehension)\))", re.I)
PART = re.compile(r"^(?:#+[ \t]*)?\(([A-Za-z])\)[ \t]*(?=\[)", re.M)
SOLUTION = re.compile(r"^[#\s*(]*Solution\b[\s*]*:?[ \t*]*", re.M | re.I)
OPTION = re.compile(r"^\s*[-*]\s*\[([ xX])\]\s*(.*)$")
ANSWER = re.compile(r"^[#\s*]*Ans(?:wer)?[\s*]*:\s*(.+?)\s*$", re.I)


class Paper:
    def __init__(self, files, path):
        self.files, self.path = files, path
        self.assets, self.drawings = {}, []

    def images(self, text, attachments, flags):
        def replace(m):
            target = m[2]
            if target.startswith("attachment:"):
                kind, data = next(iter(attachments.get(target[11:], {}).items()), (None, None))
            else:
                found = re.match(r"data:(image/[\w+.-]+);base64,(.*)", target, re.S)
                kind, data = found.groups() if found else (None, None)
            extension = {"image/png": ".png", "image/jpeg": ".jpg", "image/svg+xml": ".svg",
                         "image/webp": ".webp"}.get(kind)
            try:
                blob = base64.b64decode("".join(data).replace("\n", ""), validate=True) if extension else None
            except binascii.Error:
                blob = None
            if not blob:
                flags.append("missing_image")
                return "[[missing image]]"
            return f"![{m[1]}](asset:{store_asset(self.assets, blob, extension)})"
        return re.sub(r"!\[([^\]]*)\]\(([^)\s]+)[^)]*\)", replace, text)

    @staticmethod
    def tidy(text):
        text = re.sub(r"\\\((.+?)\\\)", r"$\1$", text, flags=re.S)
        text = re.sub(r"\\\[(.+?)\\\]", r"$$\1$$", text, flags=re.S)
        text = re.sub(r"(?<!\\)\\[ \t]*$", "", text, flags=re.M)
        text = re.sub(r"(?:\n\s*-{3,}\s*)+\Z", "", text)
        return re.sub(r"\n{3,}", "\n\n", text).strip()

    @staticmethod
    def tags(text):
        """Read leading [MCQ] [3 marks] labels. Returns (type, marks, remaining text)."""
        kind = marks = None
        while m := TAG.match(text):
            tag = (m[1] or m[2]).strip()
            points = re.fullmatch(r"(\d+(?:\.\d+)?)\s*(?:marks?)?", tag, re.I)
            if points:
                marks = number(points[1])
            elif re.fullmatch(r"[A-Za-z]+", tag):
                kind = tag.upper()
            else:
                break
            text = text[m.end():]
        return kind, marks, text.lstrip("* \t")

    def unit(self, number_, source, week, flags=()):
        kind, marks, text = self.tags(source)
        flags, solution = list(flags), None
        if m := SOLUTION.search(text):
            solution = self.tidy(text[m.end():])
            if "(" in m[0] and solution.endswith(")"):
                solution = solution[:-1].rstrip()
            text = text[:m.start()]
        lines, options, answers, open_option = [], [], [], False
        for line in text.split("\n"):
            if m := OPTION.match(line):
                options.append([m[1] != " ", m[2].strip()])
                open_option = True
            elif m := ANSWER.match(line):
                answers.append(m[1].strip("* "))
                open_option = False
            elif open_option and line.strip():
                options[-1][1] += "\n" + line.strip()
            else:
                open_option = False
                lines.append(line)
        return build_question(
            number_, self.tidy("\n".join(lines)), marks=marks, declared_type=kind,
            options=[(ok, self.tidy(t)) for ok, t in options], raw_answers=answers,
            raw_source=source.strip(), solution=solution or None, week=week, flags=flags)

    def parse(self):
        cells = json.loads(self.files[self.path]().decode("utf-8-sig"))["cells"]
        groups, questions, flags = [], [], []
        week, count, latest, everything = None, 0, [], []
        for position, cell in enumerate(cells):
            text = "".join(cell["source"]).replace("\r\n", "\n")
            if not text.strip():
                continue
            if cell["cell_type"] != "markdown":
                flags.append(f"code_cell_ignored:{position}")
                continue
            if m := WEEK.match(text.strip()):
                week = int(m[1])
                continue
            image_flags = []
            text = self.images(text, cell.get("attachments", {}), image_flags)
            everything.append(text)
            starts = [m.start() for m in HEADING.finditer(text)]
            before = text[:starts[0]] if starts else text
            if before.strip():
                # Nothing is dropped quietly: a solution joins its question, the rest is reported.
                if (m := SOLUTION.match(before)) and latest:
                    self.attach(latest, self.tidy(before[m.end():]))
                else:
                    flags.append(f"unrecognised_cell:{position}")
            for start, end in zip(starts, [*starts[1:], len(text)]):
                count += 1
                latest = self.question(text[start:end], count, week, groups, image_flags)
                questions += latest
        joined = "\n".join(everything)
        raw = {
            "questions": len(HEADING.findall(joined)),
            "parts": len(PART.findall(joined)),
            "options": len(re.findall(r"^\s*[-*]\s*\[[ xX]\]", joined, re.M)),
            "answers": len(re.findall(r"^\W*Ans(?:wer)?[\s*]*:", joined, re.M | re.I)),
        }
        return {"groups": groups, "questions": questions, "flags": flags, "front": "",
                "top_level": count, "raw_counts": raw}

    @staticmethod
    def attach(latest, solution):
        if len(latest) > 1:
            share_solution(latest, solution)
        else:
            latest[0]["solution"] = "\n\n".join(filter(None, [latest[0]["solution"], solution]))

    def question(self, text, count, week, groups, flags):
        title = TITLE.match(text)
        name = title[1] or str(count)
        body = text[title.end():]
        parts = PART.split(body)
        if len(parts) == 1:
            extra = ["comprehension_without_parts"] if self.tags(body)[0] == "COMPREHENSION" else []
            return [self.unit(name, body, week, flags + extra)]
        stem = self.tidy(self.tags(parts[0])[2])
        groups.append({"content": stem, "raw_source": parts[0].strip()})
        made = [self.unit(f"{name}({letter.lower()})", part, week, flags)
                for letter, part in zip(parts[1::2], parts[2::2])]
        for part in made:
            part["group"] = len(groups) - 1
        if made[-1]["solution"] and not any(p["solution"] for p in made[:-1]):
            share_solution(made, made[-1]["solution"])
        return made
