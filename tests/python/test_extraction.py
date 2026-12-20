"""Extraction tests. Every question here is invented."""

import base64
import io
import json
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))

import extract_papers  # noqa: E402
from extraction import latex, notebook  # noqa: E402
from extraction.common import parse_numeric  # noqa: E402

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")


def tex(body, front="", files=None):
    source = front + "\\begin{document}\\begin{questions}" + body + "\\end{questions}\\end{document}"
    paper = latex.Paper({"p.tex": lambda: source.encode(), **(files or {})}, "p.tex")
    return paper.parse(), paper


def cells(*texts, **extra):
    data = json.dumps({"cells": [{"cell_type": "markdown", "source": [t], **extra} for t in texts]}).encode()
    paper = notebook.Paper({"n.ipynb": lambda: data}, "n.ipynb")
    return paper.parse(), paper


class Numbers(unittest.TestCase):
    def test_formats(self):
        for raw, expected in {
            "91": {"value": 91},
            "$-2.5$": {"value": -2.5},
            "$40,960$": {"value": 40960},
            "131328.": {"value": 131328},
            ".5": {"value": 0.5},
            "0.88 Range: [0.86, 0.90]": {"value": 0.88, "min": 0.86, "max": 0.9},
            "-0.02 Range: [-0.04, 0.00]": {"value": -0.02, "min": -0.04, "max": 0},
            "1.60 (Range: 1.57 to 1.63)": {"value": 1.6, "min": 1.57, "max": 1.63},
            "0.16 Range 0.14-0.18": {"value": 0.16, "min": 0.14, "max": 0.18},
            "0.867 (range -- [0.857, 0.877])": {"value": 0.867, "min": 0.857, "max": 0.877},
        }.items():
            self.assertEqual(parse_numeric(raw), (expected, []), raw)

    def test_doubtful_values_are_not_guessed(self):
        self.assertEqual(parse_numeric("cat,dog"), (None, []))
        self.assertEqual(parse_numeric("1,2"), (None, []))
        self.assertEqual(parse_numeric("5 Range: [1, 2]")[1], ["answer_outside_range"])
        self.assertEqual(parse_numeric("5 Range: [6, 4]"), ({"value": 5}, ["unreadable_range"]))


class Latex(unittest.TestCase):
    def one(self, body, **kwargs):
        questions = tex(body, **kwargs)[0]["questions"]
        self.assertEqual(len(questions), 1)
        return questions[0]

    def test_choice_question(self):
        q = self.one(r"""\section{MCQ}\question[2] Pick $a|b$.
            \begin{checkboxes}\choice one \CorrectChoice{}{two} \choice{$3$}\end{checkboxes}
            \textit{Note:} read on.""")
        self.assertEqual((q["question_type"], q["marks"], q["original_answer"]), ("MCQ", 2, ["B"]))
        self.assertEqual([o["content"] for o in q["options"]], ["one", "two", "$3$"])
        self.assertIn("*Note:* read on.", q["question_text"])
        self.assertEqual(q["flags"], [])

    def test_commented_content_is_ignored(self):
        q = self.one("\\question[1] Keep 50\\% of it.\n% \\question[9] Old\n\\fillin[1] % \\fillin[2]\n")
        self.assertEqual((q["question_text"], q["raw_answers"]), ("Keep 50% of it.", ["1"]))

    def test_type_is_flagged_when_source_does_not_say(self):
        box = r"\question[1] x %s\begin{checkboxes}\CorrectChoice a \choice b\end{checkboxes}"
        self.assertIn("type_inferred", self.one(box % "")["flags"])
        square = self.one(box % r"\checkboxchar{$\square$}")
        self.assertEqual((square["question_type"], square["flags"]), ("MSQ", []))
        circle = self.one(box % r"\checkboxchar{$\bigcirc$}")
        self.assertEqual((circle["question_type"], circle["flags"]), ("MCQ", []))

    def test_parts_share_information_and_late_answer_is_kept(self):
        result, _ = tex(r"""\question Shared facts.\begin{parts}\part[1] First \fillin[1]
            \part[2] Second $\partial x$\end{parts}\fillin[$-2$]""")
        first, second = result["questions"]
        self.assertEqual([first["number"], second["number"]], ["1(a)", "1(b)"])
        self.assertEqual((first["group"], second["group"]), (0, 0))
        self.assertEqual(result["groups"][0]["content"], "Shared facts.")
        self.assertEqual(second["original_answer"], {"value": -2})
        self.assertEqual(second["flags"], ["answer_after_parts"])

    def test_other_answer_styles_and_solution(self):
        for style in (r"\Ans[7 (Range: 6 to 8)]", r"\fillin[7]{(6, 8)}", r"\fillin[7], Range: [6, 8]",
                      r"\fillin[$7$] Range: $[6, 8]$", r"\fillin[7] Range: 6 to 8", r"\fillin[7] (Range: 6 - 8)"):
            q = self.one(r"\question[1] x " + style)
            self.assertEqual((q["question_text"], q["original_answer"]), ("x", {"value": 7, "min": 6, "max": 8}), style)
        q = self.one(r"\question[1] x \textcolor{blue}{\textbf{Answer: 7}}\begin{solution}Because $7$.\end{solution}")
        self.assertEqual((q["question_text"], q["original_answer"], q["solution"]), ("x", {"value": 7}, "Because $7$."))

    def test_markdown_conversion(self):
        q = self.one(r"""\question[1] \textbf{Bold} and ``quoted''.
            \begin{itemize}\item a \item b\end{itemize}
            \begin{align*} x &= 1 \nonumber\\ y &= 2 \end{align*}
            \begin{center}\begin{tabular}{|c|c|}\hline $|x|$ & y \\ \hline 1 & 2 \\ \hline\end{tabular}\end{center}
            \fillin[1]""")
        text = q["question_text"]
        for expected in ('**Bold** and "quoted".', "- a\n- b", "\\begin{aligned}\nx &= 1 \\\\ y &= 2",
                         "| $\\vert x\\vert $ | y |\n| --- | --- |\n| 1 | 2 |"):
            self.assertIn(expected, text)
        self.assertEqual(q["flags"], [])

    def test_several_question_blocks(self):
        result, _ = tex(r"""\section{MCQ}\question[1] a \fillin[1]\end{questions}
            \section{NAT}\begin{questions}\question[1] b \fillin[2]""")
        self.assertEqual([q["question_text"] for q in result["questions"]], ["a", "b"])
        self.assertEqual([q["section"] for q in result["questions"]], ["MCQ", "NAT"])
        self.assertEqual(result["raw_counts"]["questions"], 2)

    def test_indented_source_does_not_become_a_code_block(self):
        q = self.one("\\question[1] a\n    \\[x\\]\n    where $y$ is\n      \\textbf{b}\n \\fillin[1]")
        self.assertEqual(q["question_text"], "a\n\n$$\nx\n$$\n\nwhere $y$ is\n**b**")

    def test_unknown_commands_and_leaks_are_flagged(self):
        self.assertIn("unconverted_latex:mystery", self.one(r"\question[1] \mystery{x} \fillin[1]")["flags"])
        self.assertIn("possible_answer_leak", self.one(r"\question[1] x Answer: 4 \fillin[4]")["flags"])
        self.assertIn("missing_answer", self.one(r"\question[1] x")["flags"])

    def test_images_and_drawings(self):
        body = r"\question[1] \includegraphics[width=1cm]{pic} \begin{tikzpicture}\draw;\end{tikzpicture}\fillin[1]"
        result, paper = tex(body, files={"pic.PNG": lambda: PNG})
        q = result["questions"][0]
        name = next(iter(paper.assets))
        self.assertRegex(name, r"^[0-9a-f]{16}\.png$")
        self.assertIn(f"![](asset:{name})", q["question_text"])
        self.assertIn("[[drawing:1]]", q["question_text"])
        self.assertEqual(q["flags"], ["needs_diagram"])
        self.assertIn("missing_image", self.one(body)["flags"])


class Notebook(unittest.TestCase):
    def test_options_week_and_tags(self):
        result, _ = cells("# Week 3", "## Q6 [4 marks] [MSQ]\n\nPick \\(x\\).\n- [x] a\n- [ ] b\n\n- [X] c\n\n---\n\nSolution:\nworks")
        q = result["questions"][0]
        self.assertEqual((q["number"], q["week"], q["marks"], q["question_type"]), ("6", 3, 4, "MSQ"))
        self.assertEqual((q["question_text"], q["original_answer"], q["solution"]), ("Pick $x$.", ["A", "C"], "works"))
        self.assertEqual(q["flags"], [])

    def test_parts_and_separate_solution(self):
        result, _ = cells("## Q1 (comprehension)\nShared\n## (a)[3 marks]\nOne?\n\n**Answer : red,blue**\n##(b)[2 marks] [NAT]\nTwo?\\\nAnswer: 3",
                          "## Solution\nBoth.")
        a, b = result["questions"]
        self.assertEqual((a["number"], a["question_text"], a["original_answer"], a["question_type"]), ("1(a)", "One?", "red,blue", None))
        self.assertIn("unsupported_question_type", a["flags"])
        self.assertEqual((b["question_text"], b["original_answer"], b["marks"]), ("Two?", {"value": 3}, 2))
        self.assertEqual(result["groups"][0]["content"], "Shared")
        for q in (a, b):
            self.assertEqual(q["solution"], "Both.")
            self.assertIn("solution_may_cover_all_parts", q["flags"])

    def test_nothing_is_dropped_silently(self):
        result, _ = cells("Loose text", "## Question [MCQ] [1]\nx\n- [x] a\n- [ ] b")
        self.assertEqual(result["flags"], ["unrecognised_cell:0"])

    def test_images(self):
        data = base64.b64encode(PNG).decode()
        result, paper = cells(f"## Q1 [NAT] [1]\n![p](data:image/png;base64,{data}) ![q](attachment:a.png)\nAnswer: 1",
                              attachments={"a.png": {"image/png": data}})
        self.assertEqual(len(paper.assets), 1)
        self.assertEqual(result["questions"][0]["flags"], [])
        broken, _ = cells("## Q1 [NAT] [1]\n![p](http://example.invalid/x.png)\nAnswer: 1")
        self.assertIn("missing_image", broken["questions"][0]["flags"])


class EndToEnd(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        front = "\\begin{document} Term: Term-2, 2031 MCQ & $5$ & $9$"
        body = r"\begin{questions}\question[1] secret-text \fillin[42]\end{questions}\end{document}"
        inner = io.BytesIO()
        with zipfile.ZipFile(inner, "w") as z:
            z.writestr("q.tex", front + body)
        with zipfile.ZipFile(self.root / "a.zip", "w") as z:
            z.writestr("in.zip", inner.getvalue())
        self.manifest = {"sources": [{
            "archive": "a.zip", "inner": "in.zip", "course": "ZZ", "year": 2030, "term": "T1",
            "papers": [{"file": "q.tex", "exam_type": "Quiz 9"}]}]}

    def run_it(self):
        return extract_papers.run(self.root, self.manifest, self.root / "out")

    def test_report_flags_wrong_paper_and_hides_content(self):
        report = self.run_it()
        for expected in ("stated=T2:found=T1", "stated=2031:found=2030", "stated=5:found=1", "stated=9:found=1"):
            self.assertIn(expected, report)
        self.assertNotIn("secret-text", report)
        self.assertNotIn("42", report)
        paper = json.loads((self.root / "out/ZZ-2030-T1-Quiz-9-set1/paper.json").read_text(encoding="utf-8"))
        self.assertEqual(paper["questions"][0]["original_answer"], {"value": 42})

    def test_repeat_run_gives_the_same_result(self):
        self.run_it()
        path = self.root / "out/ZZ-2030-T1-Quiz-9-set1/paper.json"
        first = path.read_bytes()
        self.run_it()
        self.assertEqual(path.read_bytes(), first)

    def test_bad_manifest_writes_nothing(self):
        self.manifest["sources"][0]["papers"].append({"file": "gone.tex", "exam_type": "Quiz 8"})
        with self.assertRaises(SystemExit):
            self.run_it()
        self.assertFalse((self.root / "out").exists())
        self.manifest["sources"][0]["papers"][1] = {"file": "q.tex", "exam_type": "Quiz 9"}
        with self.assertRaises(SystemExit):
            self.run_it()


if __name__ == "__main__":
    unittest.main()
