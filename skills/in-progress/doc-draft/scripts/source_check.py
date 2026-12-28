"""Markdown の原文を調べ、構文木になる前に黙って消える文字を見つける。

表の列数より多いセル、使われていない参照と脚注の定義は、pandoc が知らせずに捨てる。
"""
import re
from collections import Counter

FENCE = re.compile(r"^[\s>]*(`{3,}|~{3,})(.*)$")
DELIMITER_ROW = re.compile(r"^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$")
CELL_BORDER = re.compile(r"(?<!\\)\|")
DEFINITION = re.compile(r"^[\s>]*\[([^\]]+)\]:\s*\S")
LABEL = re.compile(r"\[([^\[\]]+)\]")


def prose_lines(markdown: str) -> list[str]:
    """コードブロックの中を空行に置き換えた行を返す。"""
    lines, fence = [], None
    for line in markdown.splitlines():
        marker, rest = match.groups() if (match := FENCE.match(line)) else ("", "")
        if fence is None:
            fence = marker or None
            lines.append("" if marker else line)
            continue
        if marker and marker[0] == fence[0] and len(marker) >= len(fence) and not rest.strip():
            fence = None
        lines.append("")
    return lines


def _row(line: str) -> str:
    return line.lstrip(" \t>").rstrip()


def _cell_count(row: str) -> int:
    inner = re.sub(r"(?<!\\)\|$", "", row.removeprefix("|"))
    return len(CELL_BORDER.findall(inner)) + 1


def _table_problems(lines: list[str]) -> list[str]:
    rows = [_row(line) for line in lines]
    problems = []
    for index, row in enumerate(rows):
        if index == 0 or "|" not in row or not DELIMITER_ROW.match(row) or "|" not in rows[index - 1]:
            continue
        columns = _cell_count(row)
        if _cell_count(rows[index - 1]) != columns:
            problems.append(f"表の見出しと区切りの行で、列の数が違います: {rows[index - 1]}")
            continue
        for body in rows[index + 1:]:
            if not body:
                break
            if _cell_count(body) > columns:
                problems.append(f"表の列が見出しより多く、はみ出した分が消えます (文字の | は \\| と書く): {body}")
    return problems


def _definition_problems(lines: list[str]) -> list[str]:
    defined = Counter(m.group(1).casefold() for line in lines if (m := DEFINITION.match(line)))
    text = "\n".join(re.sub(r"^[\s>]*\[[^\]]+\]:", "", line) if DEFINITION.match(line) else line for line in lines)
    used = {label.casefold() for label in LABEL.findall(text)}
    return [
        *(f"どこからも使われていない定義で、本文に出ません: [{n}]" for n in defined if n not in used),
        *(f"同じ名前の定義が {count} つあります: [{n}]" for n, count in defined.items() if count > 1),
    ]


def find_problems(markdown: str) -> list[str]:
    lines = prose_lines(markdown)
    return [*_table_problems(lines), *_definition_problems(lines)]
