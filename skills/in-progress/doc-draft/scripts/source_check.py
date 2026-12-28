"""原文のうち、どの要素にもならずに黙って消える文字を見つける。

表の列数より多いセルや、使われていない参照と脚注の定義は、pandoc が知らせずに捨てる。
Markdown を自前で解釈すると pandoc とずれるので、pandoc に各要素の位置 (sourcepos) を出させ、
どの要素の範囲にも入らない文字を探す。
"""
import re
from collections.abc import Iterator
from urllib.parse import unquote

from doc_check import Node, targets, walk

POSITION = re.compile(r"(\d+):(\d+)-(\d+):(\d+)")
# 本文にならなくて当然の文字: 番号付きの箇条書き、チェックボックス、注意書きの種類、脚注の番号
MARKUP = re.compile(r"^[\s>*+-]*\d+[.)](?=\s|$)|(?<=[-*+.)]\s)\[[xX]\]|\[![A-Z]+\]|\[\^[^\]]+\]:?")
DEFINITION = re.compile(r"""^[\s>]*(?:[-*+]\s+)?\[[^\]]+\]:\s*<?([^\s>]+)>?(?:\s+["'(].*["')])?\s*$""")
WORD = re.compile(r"\w")

Span = tuple[int, int, int, int]


def _attributes(node: Node) -> list[list[str]]:
    content = node.get("c")
    if node["t"] in ("Span", "Code", "CodeBlock", "Link", "Image"):
        return content[0][2]
    is_html_wrapper = node["t"] == "Div" and any(block["t"] == "RawBlock" for block in content[1])
    return content[0][2] if is_html_wrapper else []


def _covered(ast: Node) -> Iterator[Span]:
    for node in walk(ast["blocks"]):
        for name, value in _attributes(node):
            if name == "data-pos":
                yield from (tuple(map(int, match)) for match in POSITION.findall(value))


def _blank(lines: list[str], spans: Iterator[Span]) -> list[str]:
    """要素になった範囲を空白に置き換えた行を返す。"""
    rows = [list(line) for line in lines]
    for first, start, last, end in spans:
        for number in range(first, min(last, len(rows)) + 1):
            row = rows[number - 1]
            left = start - 1 if number == first else 0
            right = min(end - 1, len(row)) if number == last else len(row)
            row[left:right] = " " * max(right - left, 0)
    return ["".join(row) for row in rows]


def find_lost_text(markdown: str, positioned: Node) -> list[str]:
    """positioned は、同じ原文を sourcepos つきで読んだ構文木。"""
    lines = markdown.split("\n")
    used = {unquote(target) for kind in ("Link", "Image") for target in targets(positioned, kind)}
    problems = []
    for number, (line, rest) in enumerate(zip(lines, _blank(lines, _covered(positioned))), start=1):
        definition = DEFINITION.match(line)
        if definition and unquote(definition.group(1)) in used:
            continue
        if WORD.search(MARKUP.sub(" ", rest)):
            problems.append(
                f"Word に出ない文字があります ({number} 行目。列の多すぎる表か、使われていない定義など): {line.strip()}"
            )
    return problems
