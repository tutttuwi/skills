"""原文のうち、どの要素にもならずに黙って消える文字を見つける。

表の列数より多いセル、使われていない参照と脚注の定義、コードブロックの言語名のあとの文字は、
pandoc が知らせずに捨てる。
Markdown を自前で解釈すると pandoc とずれるので、判断は pandoc に任せる。

1. 各要素の位置 (sourcepos) を出させ、どの要素の範囲にも入らない文字を疑う。コードブロックの 1 行目は範囲に入るので、別に疑う
2. 疑わしい文字を別の文字に置き換えて読み直し、構文木が変わらなければ、もともと消えていたと分かる
   (取り除くと、前後の箇条書きなどのまとまり方が変わり、消える文字を見逃す)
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
# 引用と箇条書きの記号。置き換えると、引用や項目でなくなってしまう
CONTAINER = re.compile(r"^[\s>]*(?:(?:[-*+]|\d+[.)])(?:\s+|$)[\s>]*)*")
# コードブロックの 1 行目。言語名のあとに書いたものを疑う
FENCE_NOTE = re.compile(r"^(.*?(?:`{3,}|~{3,})\s*[^\s`]+\s+)([^\s`][^`]*)$")
TAB_STOP = 4
# 置き換えに使う、文書にまず現れない文字。原文が同じ文字なら 2 つ目を使う
MARKS = ("龠", "鑰")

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


def _replace(line: str, lost: str) -> str:
    """lost に残っている文字を置き換える。記号は、記法を壊さないよう、ほかに文字がないときだけ置き換える。"""
    is_target = WORD.match if WORD.search(lost) else str.strip
    first, second = MARKS
    return "".join((second if char == first else first) if is_target(rest) else char for char, rest in zip(line, lost))


def _suspects(lines: list[str], ast: Node) -> dict[int, str]:
    """本文になっていないかもしれない行の番号と、その文字を別の文字に置き換えた行。"""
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
            found[number] = line[:start] + _replace(line[start:], lost[start:])
    return found


def _fence_notes(lines: list[str]) -> dict[int, str]:
    matches = {number: FENCE_NOTE.match(line) for number, line in enumerate(lines, start=1)}
    return {number: match[1] + _replace(match[2], match[2]) for number, match in matches.items() if match}


def find_lost_text(markdown: str, read: Reader) -> list[str]:
    """read は、Markdown と、足す拡張 (省略可) を受け取って構文木を返す関数。"""
    # 位置の列は、タブを展開した幅で数えられている
    lines = [line.expandtabs(TAB_STOP) for line in markdown.split("\n")]
    suspects = [*_suspects(lines, read("\n".join(lines), "+sourcepos")).items(), *_fence_notes(lines).items()]
    if not suspects:
        return []
    original = read("\n".join(lines))["blocks"]

    def is_lost(number: int, replaced: str) -> bool:
        changed = [*lines[: number - 1], replaced, *lines[number:]]
        return read("\n".join(changed))["blocks"] == original

    return [
        f"Word に出ない文字があります ({number} 行目。列の多すぎる表、使われていない定義、"
        f"コードブロックの言語名のあとの文字など): {lines[number - 1].strip()}"
        for number in sorted({number for number, replaced in suspects if is_lost(number, replaced)})
    ]
