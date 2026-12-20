"""Turn the private source archives into draft questions under data/extracted/.

    python scripts/extract_papers.py            all papers in scripts/sources.json
    python scripts/extract_papers.py --only LLM papers whose folder name contains LLM

Archives are only read. Results are private, unverified and rebuilt on every run.
"""

import argparse
import collections
import hashlib
import io
import json
import re
import sys
import zipfile
from pathlib import Path

from extraction import latex, notebook
from extraction.common import LEAK, content_hash

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "data" / "extracted"
READERS = {".tex": latex.Paper, ".ipynb": notebook.Paper}


def open_archive(root, source):
    archive = zipfile.ZipFile(root / source["archive"])
    inner = source.get("inner")
    if not inner:
        return archive
    matches = [i for i in archive.infolist() if i.filename == inner]
    if len(matches) != 1:
        raise SystemExit(f"{source['archive']}: expected one {inner!r}, found {len(matches)}")
    return zipfile.ZipFile(io.BytesIO(archive.read(matches[0])))


def folder_name(source, paper):
    parts = [source["course"], source["year"], source["term"], paper["exam_type"], f"set{paper.get('set', 1)}"]
    return re.sub(r"[^A-Za-z0-9-]+", "-", "_".join(map(str, parts)).replace("_", "-"))


def extract(files, source, entry):
    reader = READERS[Path(entry["file"]).suffix.lower()](files, entry["file"])
    result = reader.parse()
    questions, flags = result["questions"], result["flags"]
    for group in result["groups"]:
        if LEAK.search(group["content"]):
            flags.append("possible_answer_leak_in_shared_text")
    for q in questions:
        shared = result["groups"][q["group"]]["content"] if q["group"] is not None else ""
        q["content_hash"] = content_hash(q, shared)

    # Count again straight from the source, independently of the parser.
    raw, multipart = result["raw_counts"], {q["group"] for q in questions} - {None}
    found = {
        "questions": sum(q["group"] is None for q in questions) + len(multipart),
        "parts": sum(q["group"] is not None for q in questions),
        "options": sum(len(q["options"]) for q in questions),
        "answers": sum(len(q["raw_answers"]) for q in questions),
    }
    for key in raw:
        if raw[key] != found[key]:
            flags.append(f"count_mismatch:{key}:source={raw[key]}:extracted={found[key]}")

    marks = sum(q["marks"] or 0 for q in questions)
    stated = latex.declared(result["front"])
    for key, actual in (("term", source["term"]), ("year", source["year"]),
                        ("questions", result["top_level"]), ("marks", marks)):
        if stated[key] is not None and stated[key] != actual:
            flags.append(f"paper_states_other_{key}:stated={stated[key]}:found={actual}")

    data = files[entry["file"]]()
    return {
        "course": source["course"], "year": source["year"], "term": source["term"],
        "exam_type": entry["exam_type"], "set_number": entry.get("set", 1),
        "stated_exam_name": stated["exam"],
        "source": {"archive": source["archive"], "inner": source.get("inner"), "file": entry["file"],
                   "sha256": hashlib.sha256(data).hexdigest()},
        "total_marks": marks, "flags": sorted(set(flags)), "raw_counts": raw,
        "groups": result["groups"], "questions": questions, "drawings": reader.drawings,
    }, reader.assets


def summarise(name, paper):
    """Counts only. Reports must never contain question text or answers."""
    qs = paper["questions"]
    return {
        "paper": name, "numbered_questions": paper["raw_counts"]["questions"], "answerable_items": len(qs),
        "types": dict(collections.Counter(q["question_type"] or "unsupported" for q in qs)),
        "marks": paper["total_marks"],
        "missing": {
            "answer": sum(q["original_answer"] is None for q in qs),
            "solution": sum(not q["solution"] for q in qs),
            "hint": sum(not q["hints"] for q in qs),
            "week": sum(q["week"] is None for q in qs),
            "range": sum(q["question_type"] == "NAT" and "min" not in (q["original_answer"] or {}) for q in qs),
        },
        "paper_flags": paper["flags"],
        "question_flags": {f: [q["number"] for q in qs if f in q["flags"]]
                           for f in sorted({f for q in qs for f in q["flags"]})},
    }


def render(summaries, duplicates):
    lines = ["# Extraction report", "", "Counts and question numbers only. All content is unverified.", "",
             "| Paper | Questions | Answerable items | Types | Marks | No answer | No solution | No week | NAT without range |",
             "|---|---|---|---|---|---|---|---|---|"]
    for s in summaries:
        types = ", ".join(f"{k} {v}" for k, v in sorted(s["types"].items()))
        m = s["missing"]
        lines.append(f"| {s['paper']} | {s['numbered_questions']} | {s['answerable_items']} | {types} | {s['marks']} "
                     f"| {m['answer']} | {m['solution']} | {m['week']} | {m['range']} |")
    for s in summaries:
        lines += ["", f"## {s['paper']}", ""]
        lines += [f"- Paper: `{f}`" for f in s["paper_flags"]]
        lines += [f"- `{f}`: {', '.join(n)}" for f, n in s["question_flags"].items()]
        if not s["paper_flags"] and not s["question_flags"]:
            lines.append("- No flags")
    lines += ["", "## Identical questions", ""]
    lines += [f"- {', '.join(d)}" for d in duplicates] or ["- None"]
    return "\n".join(lines) + "\n"


def run(root, manifest, output, only=""):
    papers = {}
    for source in manifest["sources"]:
        wanted = {folder_name(source, e): e for e in source["papers"]}
        if len(wanted) != len(source["papers"]) or wanted.keys() & papers.keys():
            raise SystemExit("The same paper is listed twice in the manifest")
        wanted = {n: e for n, e in wanted.items() if only.lower() in n.lower()}
        if not wanted:
            continue
        archive = open_archive(root, source)
        files = {i.filename: (lambda i=i, a=archive: a.read(i)) for i in archive.infolist() if not i.is_dir()}
        for name, entry in wanted.items():
            if entry["file"] not in files:
                raise SystemExit(f"{source['archive']}: {entry['file']!r} not found")
            papers[name] = extract(files, source, entry)
    if not papers:
        raise SystemExit("No paper matches")

    # Everything was read successfully, so start writing only now.
    seen = collections.defaultdict(list)
    for name, (paper, assets) in papers.items():
        folder = output / name
        (folder / "assets").mkdir(parents=True, exist_ok=True)
        for old in (folder / "assets").iterdir():
            if old.name not in assets:
                old.unlink()
        for asset, data in assets.items():
            (folder / "assets" / asset).write_bytes(data)
        (folder / "paper.json").write_text(json.dumps(paper, indent=2, ensure_ascii=False), encoding="utf-8")
        for q in paper["questions"]:
            seen[q["content_hash"]].append(f"{name} Q{q['number']}")
    summaries = [summarise(name, paper) for name, (paper, _) in papers.items()]
    report = render(summaries, [v for v in seen.values() if len(v) > 1])
    (output / "report.md").write_text(report, encoding="utf-8")
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--only", default="", help="part of a paper folder name")
    options = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    settings = json.loads((ROOT / "scripts" / "sources.json").read_text(encoding="utf-8"))
    print(run(ROOT, settings, OUTPUT, options.only))
