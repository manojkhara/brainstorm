"""Review file tests. Every question here is invented."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))

from prepare_import import merge, parse_review  # noqa: E402


def question(number="1", **change):
    return {"number": number, "group": None, "question_type": "MCQ", "marks": 1, "week": None, "question_text": "Pick",
            "options": [{"label": "A", "content": "x"}, {"label": "B", "content": "y"}], "original_answer": ["A"],
            "raw_answers": [], "hints": [], "solution": None, "flags": [], "raw_source": "r", "content_hash": "h", **change}


def paper(*questions, groups=()):
    return {"course": "ZZ", "year": 2030, "term": "T1", "exam_type": "Quiz 9", "set_number": 1, "source": {},
            "flags": [], "groups": list(groups), "questions": list(questions)}


def prepare(text, *questions, **kwargs):
    assets = {}
    return merge(paper(*questions, **kwargs), parse_review(text), lambda name: f"<svg>{name}</svg>".encode(), assets)


class Prepare(unittest.TestCase):
    def test_decisions_are_applied(self):
        result = prepare(
            "# 1\ntype: MCQ\nanswer: confirmed\ntopics: Nets > Deep, Maths\ndifficulty: easy\nweek: 3\nresolved: other\n"
            "## hint\nThink.\n## solution\nFirst.\n\n# 2\nskip: text answer\n",
            question(flags=["type_inferred", "other", "kept"]), question("2"))
        q = result["questions"][0]
        self.assertEqual((q["verified_answer"], q["topics"], q["difficulty"], q["week"]), (["A"], ["Nets > Deep", "Maths"], "easy", 3))
        self.assertEqual((q["hints"], q["solution"], q["flags"]), (["Think."], "First.", ["kept"]))
        self.assertEqual(result["skipped"], [{"number": "2", "reason": "text answer"}])

    def test_unreviewed_questions_stay_unverified(self):
        q = prepare("", question(flags=["type_inferred"]))["questions"][0]
        self.assertNotIn("verified_answer", q)
        self.assertEqual(q["flags"], ["type_inferred"])

    def test_correction_keeps_the_original_and_needs_a_reason(self):
        q = prepare('# 1\nanswer: ["B"]\nreason: slip\n', question())["questions"][0]
        self.assertEqual((q["original_answer"], q["verified_answer"], q["correction_reason"]), (["A"], ["B"], "slip"))
        with self.assertRaisesRegex(ValueError, "needs a reason"):
            prepare('# 1\nanswer: ["B"]\n', question())

    def test_a_note_blocks_publication(self):
        q = prepare("# 1\nnote: check this\n", question())["questions"][0]
        self.assertEqual(q["flags"], ["owner_decision_needed"])

    def test_drawings(self):
        parts = [question("1(a)", group=0, flags=["needs_diagram"])]
        group = [{"content": "See [[drawing:1]]", "raw_source": ""}]
        waiting = prepare("", *parts, groups=group)
        self.assertEqual(waiting["questions"][0]["flags"], ["needs_diagram"])
        done = prepare("# drawings\n1: a.svg\n", *parts, groups=group)
        self.assertEqual(done["questions"][0]["flags"], [])
        self.assertEqual(done["groups"][0]["content"], f"See ![](asset:{done['assets'][0]['name']})")

    def test_mistakes_in_the_file_are_reported(self):
        for text, message in (("# 9\nanswer: confirmed\n", "not in the paper"), ("# 1\nanswr: confirmed\n", "cannot read"),
                              ("# 1\n# 1\n", "written twice")):
            with self.assertRaisesRegex(ValueError, message):
                prepare(text, question())


if __name__ == "__main__":
    unittest.main()
