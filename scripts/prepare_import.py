"""Join extracted papers with the review files into files the website can import.

    python scripts/prepare_import.py

Reads  data/extracted/<paper>/paper.json   rebuilt by extract_papers.py, never edited
       data/reviews/<paper>.md             decisions, hints and solutions, edited by hand
Writes data/import/<paper>.json            for the Import button, private because it has answers

A review file has one section per question:

    # 3(a)
    type: MCQ                    when the source does not say
    answer: confirmed            the original key was checked; or a corrected key, such as ["A", "C"]
    reason: why the key was wrong
    topics: Topic, Topic > Subtopic
    difficulty: medium
    week: 4
    resolved: flag_a, flag_b     import flags that were checked
    skip: why this question is left out
    note: a question for the owner; the question stays blocked
    ## hint
    ## solution

The section "# drawings" lists files in data/reviews/drawings, such as "1: network.svg".
"""

import base64
import json
import re
import sys
from pathlib import Path

from extraction.common import store_asset

ROOT = Path(__file__).resolve().parents[1]
MIME = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp"}
KEYS = {"type", "answer", "reason", "topics", "difficulty", "week", "marks", "resolved", "skip", "note"}
NAMES = {"DL": "Deep Learning", "LLM": "Large Language Models", "DLP": "Deep Learning Practice"}


def parse_review(text):
    drawings, questions = {}, {}
    for block in re.split(r"^# (?=\S)", text, flags=re.M)[1:]:
        title, _, body = block.partition("\n")
        title = title.strip()
        head, *parts = re.split(r"^## (hint|solution)[ \t]*\n", body, flags=re.M)
        fields = {}
        for line in filter(str.strip, head.splitlines()):
            key, colon, value = line.partition(":")
            if not colon or (title != "drawings" and key.strip() not in KEYS):
                raise ValueError(f"{title}: cannot read the line {line!r}")
            fields[key.strip()] = value.strip()
        if title == "drawings":
            drawings = fields
            continue
        if title in questions:
            raise ValueError(f"{title}: written twice")
        fields["hints"] = [t.strip() for k, t in zip(parts[::2], parts[1::2]) if k == "hint" and t.strip()]
        fields["solution"] = "\n\n".join(t.strip() for k, t in zip(parts[::2], parts[1::2]) if k == "solution")
        questions[title] = fields
    return drawings, questions


def split(text):
    return [t.strip() for t in (text or "").split(",") if t.strip()]


def merge(paper, review, read_drawing, assets):
    """Returns the paper for import. Raises ValueError when a decision does not fit."""
    drawings, decisions = review
    unknown = decisions.keys() - {q["number"] for q in paper["questions"]}
    if unknown:
        raise ValueError(f"not in the paper: {', '.join(sorted(unknown))}")

    def draw(text):
        def replace(m):
            name = drawings.get(m[1])
            return f"![](asset:{store_asset(assets, read_drawing(name), Path(name).suffix)})" if name else m[0]
        return re.sub(r"\[\[drawing:(\d+)\]\]", replace, text)

    groups = [{"content": draw(g["content"])} for g in paper["groups"]]
    questions, skipped = [], []
    for q in paper["questions"]:
        d = decisions.get(q["number"], {})
        if d.get("skip"):
            skipped.append({"number": q["number"], "reason": d["skip"]})
            continue
        q = {k: v for k, v in q.items() if k != "raw_answers"}
        flags = set(q["flags"]) - set(split(d.get("resolved")))
        q["question_text"] = draw(q["question_text"])
        q["options"] = [{**o, "content": draw(o["content"])} for o in q["options"]]
        shared = groups[q["group"]]["content"] if q["group"] is not None else ""
        if "[[drawing:" not in shared + q["question_text"] + "".join(o["content"] for o in q["options"]):
            flags.discard("needs_diagram")
        if d.get("type"):
            q["question_type"] = d["type"]
            flags -= {"type_inferred", "unsupported_question_type"}
        if d.get("answer") == "confirmed":
            q["verified_answer"] = q["original_answer"]
        elif d.get("answer"):
            q["verified_answer"] = json.loads(d["answer"])
            if not d.get("reason"):
                raise ValueError(f"{q['number']}: a corrected answer needs a reason")
            q["correction_reason"] = d["reason"]
        if d.get("note"):
            flags.add("owner_decision_needed")
        for key in ("week", "marks"):
            if d.get(key):
                q[key] = float(d[key]) if "." in d[key] else int(d[key])
        q["difficulty"], q["topics"] = d.get("difficulty"), split(d.get("topics"))
        q["hints"] = d.get("hints") or q["hints"]
        if d.get("solution"):
            q["solution"] = d["solution"]
            flags.discard("solution_may_cover_all_parts")
        q["flags"] = sorted(flags)
        questions.append(q)

    keep = ("course", "year", "term", "exam_type", "set_number", "source", "flags")
    return {**{k: paper[k] for k in keep}, "course_name": NAMES.get(paper["course"], paper["course"]),
            "groups": groups, "questions": questions, "skipped": skipped,
            "assets": [{"name": n, "mime": MIME[Path(n).suffix], "data": base64.b64encode(b).decode()}
                       for n, b in sorted(assets.items())]}


def run(data):
    (data / "import").mkdir(exist_ok=True)
    for source in sorted(data.glob("extracted/*/paper.json")):
        name = source.parent.name
        review = data / "reviews" / f"{name}.md"
        assets = {f.name: f.read_bytes() for f in (source.parent / "assets").iterdir()}
        try:
            paper = merge(json.loads(source.read_text(encoding="utf-8")),
                          parse_review(review.read_text(encoding="utf-8") if review.exists() else ""),
                          lambda f: (data / "reviews" / "drawings" / f).read_bytes(), assets)
        except (ValueError, OSError) as error:
            raise SystemExit(f"{name}: {error}")
        (data / "import" / f"{name}.json").write_text(json.dumps(paper, ensure_ascii=False), encoding="utf-8")
        ready = sum(bool(q.get("verified_answer") and q["hints"] and q["solution"] and not q["flags"])
                    for q in paper["questions"])
        waiting = [q["number"] for q in paper["questions"] if q["flags"] or not q.get("verified_answer")]
        print(f"{name}: {len(paper['questions'])} questions, {ready} ready to publish, "
              f"{len(paper['skipped'])} left out" + (f", waiting: {', '.join(waiting)}" if waiting else ""))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    run(ROOT / "data")
