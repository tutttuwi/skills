"""原文のうち、どの要素にもならずに黙って消える文字を見つける。

表の列数より多いセルや、使われていない参照と脚注の定義は、pandoc が知らせずに捨てる。
Markdown を自前で解釈すると pandoc とずれるので、判断は pandoc に任せる。

1. 各要素の位置 (sourcepos) を出させ、どの要素の範囲にも入らない文字を疑う
2. 疑わしい文字を取り除いて読み直し、構文木が変わらなければ、もともと消えていたと分かる
"""
import re
from collections.abc import Callable, Iterator
from urllib.parse import unquote

from doc_check import Node, targets, walk

POSITION = re.compile(r"(\d+):(\d+)-(\d+):(\d+)")
# 本文にならなくて当然なので、疑わない文字: 番号付きの箇条書き、チェックボックス、注意書きの種類、脚注の番号
MARKUP = re.compile(r"^[\s>*+-]*\d+[.)](?=\s|$)|(?<=[-*+.)]\s)\[[xX]\]|\[![A-Z]+\]|\[\^[^\]]+\]:?")
# よくある 1 行の定義。使われていれば、読み直すまでもなく消えていない
DEFINITION = re.compile(r"^\s*\[[^\]]+\]:\s*(\S+)\s*$")
# 英数字のほか、○ や ✅ のような ASCII 以外の記号
WORD = re.compile(r"\w|[^\x00-\x7F\s]")
# 表の行の中では、列の区切りと、行頭の引用や箇条書きの記号だけが本文にならない
TABLE_MARKUP = re.compile(r"^[\s>]*(?:(?:[-*+]|\d+[.)])\s)?|\|")
# 引用と箇条書きの記号。一緒に取り除くと、空になった引用や項目が構文木から消え、消える文字を見逃す
CONTAINER = re.compile(r"^[\s>]*(?:(?:[-*+]|\d+[.)])(?:\s+|$)[\s>]*)*")
TAB_STOP = 4
# 定義は、行き先と題を次の行に書ける。続く行はまとめて取り除いて確かめる
DEFINITION_LINES = 3

Span = tuple[int, int, int, int]
Reader = Callable[..., Node]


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


def _table_rows(ast: Node) -> set[int]:
    """表の行の番号。区切りの行は除く。"""
    tables = [node["c"][0][2] for node in walk(ast["blocks"]) if node["t"] == "Table"]
    spans = [tuple(map(int, m)) for attributes in tables for _, value in attributes for m in POSITION.findall(value)]
    return {n for first, _, last, _ in spans for n in range(first, last) if n != first + 1}


def _suspects(lines: list[str], ast: Node) -> dict[int, str]:
    """本文になっていないかもしれない行の番号と、その文字を取り除いた行。"""
    used = {unquote(target) for kind in ("Link", "Image") for target in targets(ast, kind)}
    rows = _table_rows(ast)
    found = {}
    for number, (line, rest) in enumerate(zip(lines, _blank(lines, _covered(ast))), start=1):
        definition = DEFINITION.match(line)
        if definition and unquote(definition.group(1).strip("<>")) in used:
            continue
        in_table = number in rows
        left = (TABLE_MARKUP if in_table else MARKUP).sub(lambda match: " " * len(match.group()), rest)
        if left.strip() if in_table else WORD.search(left):
            lost = left if in_table else rest
            start = CONTAINER.match(line).end()
            kept = "".join(" " if mark.strip() else char for char, mark in zip(line[start:], lost[start:]))
            found[number] = (line[:start] + kept).rstrip()
    return found


def _windows(numbers: list[int]) -> Iterator[range]:
    """1 行ずつと、続いた行のまとまり。"""
    known = set(numbers)
    for size in range(1, DEFINITION_LINES + 1):
        yield from (range(n, n + size) for n in numbers if known.issuperset(range(n, n + size)))


def find_lost_text(markdown: str, read: Reader) -> list[str]:
    """read は、Markdown と、足す拡張 (省略可) を受け取って構文木を返す関数。"""
    # 位置の列は、タブを展開した幅で数えられている
    lines = [line.expandtabs(TAB_STOP) for line in markdown.split("\n")]
    suspects = _suspects(lines, read("\n".join(lines), "+sourcepos"))
    if not suspects:
        return []
    original = read("\n".join(lines))["blocks"]

    def is_lost(window: range) -> bool:
        kept = [suspects[n] if n in window else line for n, line in enumerate(lines, start=1)]
        return read("\n".join(kept))["blocks"] == original

    lost = sorted({number for window in _windows(list(suspects)) if is_lost(window) for number in window})
    return [
        f"Word に出ない文字があります ({n} 行目。列の多すぎる表か、使われていない定義など): {lines[n - 1].strip()}"
        for n in lost
    ]
