"""Read papers written with the LaTeX 'exam' document class."""

import posixpath
import re

from .common import build_question, number, share_solution, store_asset

IMAGE_TYPES = (".png", ".jpg", ".jpeg", ".svg", ".webp")
OPTION_ENV = r"checkboxes|choices|oneparchoices|oneparcheckboxes"
MATH_ENV = r"align|equation|gather|multline|eqnarray"
MATH = re.compile(
    r"(?<!\\)\$\$(?P<a>.+?)(?<!\\)\$\$|\\\[(?P<b>.+?)\\\]"
    rf"|\\begin\{{(?P<env>(?:{MATH_ENV})\*?)\}}(?P<c>.+?)\\end\{{(?P=env)\}}"
    r"|\\\((?P<d>.+?)\\\)|(?<!\\)\$(?P<e>.+?)(?<!\\)\$", re.S)
WRITTEN_ANSWER = re.compile(
    r"\\(?:fillin|Ans)\s*\[([^\]]*)\]\s*(?:\{([^{}]*)\})?"
    r"(?:[ \t]*[,.]?[ \t]*\(?(Range\s*:?\s*\$?(?:[\[(][^\])]*[\])]|[-+\d.$ ]+(?:to|-)[-+\d.$ ]*\d)\$?\)?))?", re.I)


def strip_comments(text):
    text = re.sub(r"^[ \t]*%.*\n?", "", text, flags=re.M)
    return re.sub(r"(?<!\\)%.*", "", text)


def braced(text, start):
    """Content and end of the {...} group opening at start, or (None, start)."""
    if start >= len(text) or text[start] != "{":
        return None, start
    depth = 0
    for m in re.compile(r"\\.|[{}]", re.S).finditer(text, start):
        depth += {"{": 1, "}": -1}.get(m[0], 0)
        if depth == 0:
            return text[start + 1:m.start()], m.end()
    return None, start


def unwrap(text):
    text = re.sub(r"^\s*\{\}", "", text).strip()
    inner, end = braced(text, 0)
    return inner.strip() if inner is not None and end == len(text) else text


class Paper:
    """files maps archive paths to a function returning the bytes."""

    def __init__(self, files, path):
        self.files, self.path = files, path
        self.assets, self.drawings = {}, []

    # ---- LaTeX text to Markdown -------------------------------------------------

    def image(self, name, flags):
        folder = posixpath.dirname(self.path)
        wanted = {posixpath.normpath(posixpath.join(folder, name)), posixpath.normpath(name)}
        found = [f for f in self.files if f.lower().endswith(IMAGE_TYPES)
                 and (f in wanted or posixpath.splitext(f)[0] in wanted)]
        if len(found) != 1:
            flags.append("missing_image")
            return "[[missing image]]"
        asset = store_asset(self.assets, self.files[found[0]](), posixpath.splitext(found[0])[1])
        return f"![](asset:{asset})"

    def drawing(self, source, flags):
        # Browsers cannot draw TikZ. Keep the source so an image can be made from it.
        self.drawings.append(source)
        flags.append("needs_diagram")
        return f"\n\n[[drawing:{len(self.drawings)}]]\n\n"

    def table(self, text, held):
        def convert(m):
            rest, args = m[2], 2 if m[1].startswith("tabularx") else 1
            rest = re.sub(r"^\s*\[[^\]]*\]", "", rest)
            for _ in range(args):
                rest = rest.lstrip()
                rest = rest[braced(rest, 0)[1]:]
            rest = re.sub(r"\\(?:hline|toprule|midrule|bottomrule)\b|\\c(?:line|midrule)(?:\([^)]*\))?\{[^}]*\}", "", rest)
            rows = []
            for row in re.split(r"\\\\(?:\[[^\]]*\])?", rest):
                if row.strip():
                    cells = [" ".join(c.split()) for c in re.split(r"(?<!\\)&", row)]
                    # A bar inside maths would be read as a new column.
                    for i in re.findall("\x00(\\d+)\x00", row):
                        held[int(i)] = held[int(i)].replace("|", r"\vert ")
                    rows.append(cells)
            if not rows:
                return ""
            width = max(map(len, rows))
            lines = ["| " + " | ".join(r + [""] * (width - len(r))) + " |" for r in rows]
            lines.insert(1, "|" + " --- |" * width)
            return "\n\n" + "\n".join(lines) + "\n\n"
        return re.sub(r"\\begin\{(tabularx?\*?)\}(.*?)\\end\{\1\}", convert, text, flags=re.S)

    def markdown(self, text, flags):
        held = []

        def hold(value):
            held.append(value)
            return f"\x00{len(held) - 1}\x00"

        text = re.sub(r"\\begin\{tikzpicture\}.*?\\end\{tikzpicture\}",
                      lambda m: hold(self.drawing(m[0], flags)), text, flags=re.S)
        text = re.sub(r"\\includegraphics\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}",
                      lambda m: hold(self.image(m[1].strip(), flags)), text)

        def math(m):
            inline = m["d"] if m["d"] is not None else m["e"]
            if inline is not None:
                return hold(f"${' '.join(inline.split())}$")
            body = next(m[k] for k in "abc" if m[k] is not None).strip()
            if m["env"]:
                body = re.sub(r"\\nonumber\b|\\label\{[^}]*\}", "", body)
                if not m["env"].startswith("equation"):
                    body = "\\begin{aligned}\n" + body.strip() + "\n\\end{aligned}"
            return hold("\n\n$$\n" + re.sub(r"\n\s*\n", "\n", body) + "\n$$\n\n")
        text = MATH.sub(math, text)

        text = re.sub(r"\\renewcommand\*?\{[^}]*\}\{[^}]*\}|\\[vh]space\*?\s*\{[^}]*\}|\\label\{[^}]*\}", "", text)
        text = self.table(text, held)
        text = re.sub(r"\\begin\{(?:center|table|figure|minipage|flushleft)\*?\}(?:\[[^\]]*\])?(?:\{[^}]*\})?"
                      r"|\\end\{(?:center|table|figure|minipage|flushleft)\*?\}", "\n", text)
        text = re.sub(r"\\(?:newpage|clearpage|noindent|centering|hfill|hr|hrule|par|displaystyle|small|large)\b"
                      r"|\\color\{[^}]*\}", "", text)
        # Indented text would become a code block in Markdown.
        text = re.sub(r"^[ \t]+|[ \t]+$", "", re.sub(r"\\q?quad\b", " ", text), flags=re.M)
        text = re.sub(r"``|''", '"', text)
        text = re.sub(r"`(?=\S)", "\u2018", text).replace("'", "\u2019")

        previous = None
        while previous != text:
            previous = text
            text = re.sub(r"\\textcolor\{[^{}]*\}\{([^{}]*)\}", r"\1", text)
            for command, mark in (("textbf", "**"), ("textit", "*"), ("emph", "*"), ("texttt", "`")):
                text = re.sub(r"\\" + command + r"\{\s*([^{}]*?)(\s*)\}",
                              lambda m, k=mark: f"{k}{m[1]}{k}{m[2]}" if m[1] else "", text)
            text = re.sub(r"\\begin\{(itemize|enumerate)\}(?:\[[^\]]*\])?((?:(?!\\begin\{(?:itemize|enumerate)\}).)*?)\\end\{\1\}",
                          self.list, text, flags=re.S)
            text = re.sub(r"(?<!\\)(?<![A-Za-z])\{([^{}]*)\}", r"\1", text)
        text = re.sub(r"\\\\(?:\[[^\]]*\])?", "\n\n", text)
        text = re.sub(r"(?<!\\)~|\\ ", " ", text)
        for command in re.findall(r"\\([A-Za-z]+)", text):
            flags.append("unconverted_latex:" + command)
        text = re.sub(r"\\([%&_#{}])", r"\1", text)
        text = re.sub(r"(\x00)[ \t]+(?=\n)|^[ \t]+(?=\x00)", r"\1", text, flags=re.M)
        for i in reversed(range(len(held))):
            text = text.replace(f"\x00{i}\x00", held[i])
        return re.sub(r"\n\n[ \t]+(?=\S)", "\n\n", re.sub(r"\n{3,}", "\n\n", text)).strip()

    @staticmethod
    def list(m):
        items = re.split(r"\\item\b\s*(?:\[[^\]]*\])?", m[2])[1:]
        lines = []
        for i, item in enumerate(items, 1):
            mark = "- " if m[1] == "itemize" else f"{i}. "
            body = re.sub(r"\n\s*\n", "\n", item.strip())
            lines.append(mark + re.sub(r"\n\s*", "\n" + " " * max(2, len(mark)), body))
        return "\n\n" + "\n".join(lines) + "\n\n"

    # ---- Structure ----------------------------------------------------------------

    @staticmethod
    def take_solution(text):
        found = []
        text = re.sub(r"\\begin\{solution\}(?:\[[^\]]*\])?(.*?)\\end\{solution\}",
                      lambda m: found.append(m[1].strip()) or "", text, flags=re.S)
        return text, "\n\n".join(s for s in found if s)

    @staticmethod
    def take_answers(text):
        answers = []

        def written(m):
            extra = m[3] or (f"Range {m[2]}" if m[2] and m[2].strip() else "")
            answers.append(" ".join(f"{m[1]} {extra}".split()))
            return ""
        text = WRITTEN_ANSWER.sub(written, text)
        for m in reversed(list(re.finditer(r"\\textcolor\{blue\}(?=\{)", text))):
            inner, end = braced(text, m.end())
            found = inner and re.match(r"\s*(?:\\textbf\{)?\s*Ans(?:wer)?\s*:(.*)", inner, re.S | re.I)
            if found:
                answers.insert(0, " ".join(re.sub(r"\\textbf|[{}]", "", found[1]).split()))
                text = text[:m.start()] + text[end:]
        return text, answers

    def unit(self, number_, source, marks, section, flags=()):
        flags = list(flags)
        text, solution = self.take_solution(source)
        text, answers = self.take_answers(text)
        boxes = re.findall(r"\\checkboxchar\s*\{([^{}]*(?:\{[^{}]*\})?[^{}]*)\}", text)
        text = re.sub(r"\\checkboxchar\s*\{[^{}]*\}", "", text)
        options = []

        def take_options(m):
            for c in re.finditer(r"\\(CorrectChoice|choice)\b(.*?)(?=\\(?:CorrectChoice|choice)\b|\Z)", m[2], re.S):
                options.append((c[1] == "CorrectChoice", self.markdown(unwrap(c[2]), flags)))
            return "\n\n"
        text = re.sub(rf"\\begin\{{({OPTION_ENV})\}}(.*?)\\end\{{\1\}}", take_options, text, flags=re.S)

        kind = next((t for t in ("MCQ", "MSQ", "NAT") if re.search(rf"\b{t}\b", section)), None)
        if options and kind is None and boxes:
            kind = "MSQ" if "square" in boxes[-1].lower() else "MCQ" if "circ" in boxes[-1] else None
        return build_question(
            number_, self.markdown(text, flags), marks=marks, declared_type=kind, options=options,
            raw_answers=answers, raw_source=source.strip(),
            solution=self.markdown(solution, flags) if solution else None, flags=flags)

    def parse(self):
        source = self.files[self.path]().decode("utf-8-sig")
        clean = strip_comments(source)
        document = clean.split(r"\begin{document}", 1)[-1].split(r"\end{document}", 1)[0]
        # A paper may hold several question blocks, with section titles between them.
        front, _, rest = document.partition(r"\begin{questions}")
        body = re.sub(r"\\(?:begin|end)\{questions\}", "", rest if rest else document)
        groups, questions, paper_flags = [], [], []
        section = ""
        pieces = re.split(r"\\question\b\s*(?:\[([^\]]*)\])?(?:\{\})?", body)
        section = self.next_section(pieces[0], section)
        for index, (mark, chunk) in enumerate(zip(pieces[1::2], pieces[2::2]), 1):
            current, heading = section, re.search(r"\\section\*?\s*\{", chunk)
            if heading:
                section = self.next_section(chunk, section)
                after = re.sub(r"\\section\*?\s*\{[^}]*\}|\\newpage", "", chunk[heading.start():])
                if after.strip():
                    paper_flags.append(f"text_between_questions:{index}")
                chunk = chunk[:heading.start()]
            parts = re.split(r"\\part\b\s*(?:\[([^\]]*)\])?", chunk)
            if len(parts) == 1:
                questions.append(self.unit(str(index), chunk, marks_of(mark), current))
            else:
                self.multipart(index, parts, groups, questions)
            for q in questions:
                q.setdefault("section", current or None)

        raw = {
            "questions": len(re.findall(r"\\question\b", document)),
            "parts": len(re.findall(r"\\part\b", document)),
            "options": len(re.findall(r"\\(?:CorrectChoice|choice)\b", document)),
            "answers": len(re.findall(r"\\(?:fillin|Ans)\s*[\[{]|\\textcolor\{blue\}\{[^:]{0,12}Ans", document)),
        }
        return {"groups": groups, "questions": questions, "flags": paper_flags, "front": front,
                "top_level": len(pieces) // 2, "raw_counts": raw}

    @staticmethod
    def next_section(text, current):
        found = re.findall(r"\\section\*?\s*\{([^}]*)\}", text)
        return found[-1] if found else current

    def multipart(self, index, parts, groups, questions):
        stem = re.sub(r"\\begin\{parts\}\s*$", "", parts[0].strip())
        group_flags = []
        groups.append({"content": self.markdown(stem, group_flags), "raw_source": stem})
        last, _, tail = parts[-1].partition(r"\end{parts}")
        tail, solution = self.take_solution(tail)
        rest, moved = self.take_answers(tail)
        flags_last = []
        if moved:
            # Written after the list of parts by mistake: it can only answer the last one.
            last += "\n" + tail
            flags_last.append("answer_after_parts")
        elif re.sub(r"\\newpage", "", rest).strip():
            last += "\n" + rest
            flags_last.append("text_after_parts")
        bodies = [*parts[2:-1:2], last]
        made = []
        for i, (mark, body) in enumerate(zip(parts[1::2], bodies)):
            extra = group_flags + (flags_last if i == len(bodies) - 1 else [])
            made.append(self.unit(f"{index}({chr(97 + i)})", body, marks_of(mark), "", extra))
            made[-1]["group"] = len(groups) - 1
        if solution:
            notes = []
            share_solution(made, self.markdown(solution, notes))
        questions += made


def marks_of(text):
    return number(text) if text and re.fullmatch(r"\s*\d+(?:\.\d+)?\s*", text) else None


def declared(front):
    """The exam name, term and totals the paper states about itself."""
    front = front.replace("$", "")
    rows = re.findall(r"\b(MCQ|MSQ|NAT|Comprehension)\s*&\s*(\d+)\s*&\s*(\d+)", front)
    term = re.search(r"Term\s*:?\s*-?\s*(\d)\s*,?\s*(20\d\d)", front.replace("Term: Term", "Term"))
    name = re.search(r"Exam Name:\s*(.+)", front)
    return {
        "exam": name[1].strip() if name else None,
        "term": f"T{term[1]}" if term else None,
        "year": int(term[2]) if term else None,
        "questions": sum(int(r[1]) for r in rows) if rows else None,
        "marks": sum(int(r[2]) for r in rows) if rows else None,
    }
