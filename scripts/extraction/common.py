"""Rules shared by every source format."""

import hashlib
import re

NUMBER = r"(?<![\d.])[-+]?(?:\d+(?:\.\d+)?|\.\d+)"
LEAK = re.compile(r"\b(?:ans|answer|solution|range)\b\W{0,4}:|\\(?:CorrectChoice|fillin|Ans)\b|\[[xX]\]", re.I)


def number(text):
    value = float(text)
    return int(value) if value.is_integer() else value


def parse_numeric(raw):
    """Read '0.88', '$40,960$' or '1.60 (Range: 1.57 to 1.63)'. Returns (answer, flags)."""
    value_text, *range_text = re.split(r"range", raw, maxsplit=1, flags=re.I)
    value_text = re.sub(r"(?<=\d),(?=\d{3}(?!\d))", "", re.sub(r"[$*\s()\[\]]|\\,", "", value_text))
    value_text = value_text.strip(",;:.") if not value_text.startswith(".") else value_text.rstrip(",;:.")
    if not re.fullmatch(NUMBER, value_text):
        return None, []
    answer, flags = {"value": number(value_text)}, []
    if range_text:
        bounds = [number(n) for n in re.findall(NUMBER, range_text[0])]
        if len(bounds) != 2 or bounds[0] > bounds[1]:
            flags.append("unreadable_range")
        else:
            answer["min"], answer["max"] = bounds
            if not bounds[0] <= answer["value"] <= bounds[1]:
                flags.append("answer_outside_range")
    return answer, flags


def build_question(number_, text, *, marks, declared_type, options, raw_answers, raw_source,
                   solution=None, week=None, flags=()):
    """Turn the pieces found by a parser into one record. Doubts become flags, never guesses.

    options is a list of (is_correct, text).
    """
    flags = list(flags)
    records = [{"label": chr(65 + i), "content": t} for i, (_, t) in enumerate(options)]
    answer, kind = None, declared_type

    if options:
        correct = [chr(65 + i) for i, (ok, _) in enumerate(options) if ok]
        answer = correct or None
        if kind not in ("MCQ", "MSQ"):
            if kind:
                flags.append("options_do_not_fit_type")
            kind = "MSQ" if len(correct) > 1 else "MCQ"
            # One correct option could also be an MSQ, and the source does not say.
            if len(correct) == 1:
                flags.append("type_inferred")
        if kind == "MCQ" and len(correct) > 1:
            flags.append("mcq_with_several_answers")
        if len(options) < 2:
            flags.append("too_few_options")
        if any(not t for _, t in options):
            flags.append("empty_option")
        if len({t for _, t in options}) < len(options):
            flags.append("duplicate_options")
        if raw_answers:
            flags.append("options_and_written_answer")
    elif raw_answers:
        answer, more = parse_numeric(raw_answers[0])
        flags += more
        if answer is None:
            answer = raw_answers[0]
            kind = None
        elif kind in (None, "NAT"):
            kind = "NAT"
        else:
            flags.append("answer_does_not_fit_type")
    if kind not in ("MCQ", "MSQ", "NAT"):
        kind = None
        flags.append("unsupported_question_type")
    if answer is None:
        flags.append("missing_answer")
    if len(raw_answers) > 1:
        flags.append("several_answers")
    if marks is None:
        flags.append("missing_marks")
    if not text.strip():
        flags.append("empty_question")
    if any(LEAK.search(t) for t in [text, *(t for _, t in options)]):
        flags.append("possible_answer_leak")
    flags += math_flags("\n\n".join([text, *(t for _, t in options), solution or ""]))

    return {
        "number": number_, "group": None, "question_type": kind, "marks": marks, "week": week,
        "question_text": text, "options": records, "original_answer": answer,
        "raw_answers": raw_answers, "hints": [], "solution": solution,
        "flags": sorted(set(flags)), "raw_source": raw_source,
    }


def math_flags(text):
    """Cheap structural checks. Real KaTeX rendering is checked in the validation phase."""
    plain = re.sub(r"`[^`]*`|\\\$", "", text)
    if len(re.findall(r"\$\$", plain)) % 2 or plain.replace("$$", "").count("$") % 2:
        return ["unbalanced_math"]
    for block in re.findall(r"\$\$(.+?)\$\$|\$(.+?)\$", plain, re.S):
        body = re.sub(r"\\[{}]", "", "".join(block))
        if body.count("{") != body.count("}") or body.count(r"\begin{") != body.count(r"\end{"):
            return ["unbalanced_math"]
    return []


def share_solution(parts, solution):
    """A solution written after the last part may explain all of them, so a person must decide."""
    for part in parts:
        part["solution"] = solution
        part["flags"] = sorted({*part["flags"], "solution_may_cover_all_parts"})


def content_hash(question, group_text=""):
    text = "|".join([group_text, question["question_text"], *(o["content"] for o in question["options"])])
    return hashlib.sha256(re.sub(r"\W+", "", text).lower().encode()).hexdigest()


def store_asset(assets, data, extension):
    """Name images by content, so an archive can never choose where a file is written."""
    name = hashlib.sha256(data).hexdigest()[:16] + extension.lower()
    assets[name] = data
    return name
