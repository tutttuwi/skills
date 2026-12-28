"""pandoc の構文木 (JSON) を調べ、渡してはいけない文書の誤りと、注意点を見つける。

find_problems は直すまで Word にしない誤り、find_warnings は知らせるだけの注意点を返す。
"""
import re
from collections import Counter
from collections.abc import Iterator
from pathlib import Path
from typing import Any
from urllib.parse import unquote

Node = dict[str, Any]

PLACEHOLDER = re.compile(r"\{\{.*?\}\}")
OPEN_ITEM = re.compile(r"[(（](要記入|要確認)[)）]")
# スキーム付きの URL (https:, mailto: など)。1 文字だけのものは Windows のドライブ名
EXTERNAL = re.compile(r"^([a-zA-Z][a-zA-Z0-9+.-]+:|//)")
TEXT_BLOCKS = ("Para", "Plain", "Header")
# コードブロックの言語名。c++ や objective-c を含む。app.js や js:app.js はファイル名なので含めない
LANGUAGE = re.compile(r"[A-Za-z0-9+#_-]+")
# 注意書きになりそこねた印。Word には文字のまま出る
BROKEN_ALERT = re.compile(r"\[![A-Za-z]+\]")
# 消えても困らない HTML。<br> は改行に変える
HARMLESS_HTML = re.compile(r"<!--(?:(?!-->).)*-->|<br\s*/?>", re.DOTALL | re.IGNORECASE)
IMAGE_SIGNATURES = (b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff", b"GIF87a", b"GIF89a")
SNIPPET_LENGTH = 40
# 表になりそこねた区切りの行。Word には | が並んだ文字のまま出る
BROKEN_TABLE = re.compile(r"\|\s*:?-{3,}")


def walk(node: Any) -> Iterator[Node]:
    if isinstance(node, dict):
        if "t" in node:
            yield node
        for value in node.values():
            yield from walk(value)
    elif isinstance(node, list):
        for value in node:
            yield from walk(value)


def text_of(node: Any) -> str:
    """文字だけをつなぐ。コードと脚注は含めない (脚注の段落は walk が別に拾う)。"""
    if isinstance(node, list):
        return "".join(text_of(child) for child in node)
    if not isinstance(node, dict):
        return ""
    kind = node.get("t")
    if kind == "Str":
        return node["c"]
    if kind in ("Space", "SoftBreak", "LineBreak"):
        return " "
    return "" if kind in ("Code", "Note", "RawInline") else text_of(node.get("c"))


def block_texts(ast: Node) -> list[str]:
    return [text_of(node["c"]) for node in walk(ast["blocks"]) if node["t"] in TEXT_BLOCKS]


def _lost_html(node: Node) -> str:
    """Word にすると消えてしまう HTML。なければ空文字。"""
    if node["t"] not in ("RawBlock", "RawInline"):
        return ""
    return HARMLESS_HTML.sub("", node["c"][1]).strip()


def _is_comment(node: Node) -> bool:
    return node["t"] == "RawBlock" and not _lost_html(node)


def without_comments(ast: Node) -> Node:
    """文書の先頭などにあるコメントを除く。残すと、題名が先頭でなくなり、本文の段落になる。"""
    return {**ast, "blocks": [block for block in ast["blocks"] if not _is_comment(block)]}


def _html_problems(ast: Node) -> list[str]:
    lost = dict.fromkeys(html for node in walk(ast["blocks"]) if (html := _lost_html(node)))
    return [
        f"HTML は Word で消えます。文字として書くなら `…` で囲んでください: {html[:SNIPPET_LENGTH]}" for html in lost
    ]


def _placeholder_problems(ast: Node) -> list[str]:
    links = [unquote(target) for kind in ("Link", "Image") for target in targets(ast, kind)]
    found = dict.fromkeys(name for text in [*block_texts(ast), *links] for name in PLACEHOLDER.findall(text))
    return [f"差し込みが埋まっていません (コードの説明なら `…` で囲む): {name}" for name in found]


def targets(ast: Node, kind: str) -> list[str]:
    return [node["c"][2][0] for node in walk(ast["blocks"]) if node["t"] == kind]


def title_index(blocks: list[Node]) -> int | None:
    """題名の位置。前に置けるのは、日付や宛先などの段落だけ。正しく書かれていなければ None。"""
    titles = [i for i, block in enumerate(blocks) if block["t"] == "Header" and block["c"][0] == 1]
    if len(titles) != 1 or any(block["t"] != "Para" for block in blocks[: titles[0]]):
        return None
    return titles[0]


def _heading_problems(blocks: list[Node]) -> list[str]:
    headings = [(i, b["c"][0], text_of(b["c"][2])) for i, b in enumerate(blocks) if b["t"] == "Header"]
    problems = []
    if title_index(blocks) is None:
        problems.append("題名 (# の見出し) は一つだけ書き、その前には日付や宛先などの段落だけを置いてください")
    for (_, before, _), (_, level, title) in zip(headings, headings[1:]):
        if level > before + 1:
            problems.append(f"見出しの段が飛んでいます (# {before} 個の次に {level} 個): {title}")
    for index, level, title in headings:
        following = blocks[index + 1] if index + 1 < len(blocks) else None
        if following is None or (following["t"] == "Header" and following["c"][0] <= level):
            problems.append(f"見出しの中身が空です: {title}")
    return problems


def _table_problems(ast: Node) -> list[str]:
    broken = [text for text in block_texts(ast) if BROKEN_TABLE.search(text)]
    return [f"表になっていません (見出しと区切りの行の列数を確かめる): {text[:SNIPPET_LENGTH]}" for text in broken]


def _alert_problems(ast: Node) -> list[str]:
    broken = [text for text in block_texts(ast) if BROKEN_ALERT.match(text)]
    return [
        "注意書きになっていません (> [!NOTE] などの種類だけを 1 行に書き、文は次の行に書く。"
        f"種類は NOTE、TIP、IMPORTANT、WARNING、CAUTION): {text[:SNIPPET_LENGTH]}" for text in broken
    ]


def _language_problems(ast: Node) -> list[str]:
    names = [name for node in walk(ast["blocks"]) if node["t"] == "CodeBlock" for name in node["c"][0][1]]
    return [
        f"コードブロックの 1 行目に書けるのは言語名だけです。ファイル名などは Word で消えるので本文に書く: {name}"
        for name in dict.fromkeys(names) if not LANGUAGE.fullmatch(name)
    ]


def _is_supported_image(path: Path) -> bool:
    with path.open("rb") as file:
        return file.read(8).startswith(IMAGE_SIGNATURES)


def _image_problems(ast: Node, base: Path) -> list[str]:
    problems = []
    for target in targets(ast, "Image"):
        if EXTERNAL.match(target):
            problems.append(f"画像は手元のファイルを指定してください: {target}")
            continue
        path = base / unquote(target)
        if not path.is_file():
            problems.append(f"画像がありません: {unquote(target)}")
        elif not _is_supported_image(path):
            problems.append(f"Word に入れられる画像は PNG、JPEG、GIF です: {unquote(target)}")
    return problems


def _link_problems(ast: Node, base: Path) -> list[str]:
    # 題名は Word で見出しではなくなり、リンク先にできない
    anchors = {n["c"][1][0] for n in walk(ast["blocks"]) if n["t"] == "Header" and n["c"][0] > 1}
    problems = []
    for target in targets(ast, "Link"):
        path, _, anchor = target.partition("#")
        if EXTERNAL.match(target):
            continue
        if path and not (base / unquote(path)).exists():
            problems.append(f"リンク先のファイルがありません: {unquote(target)}")
        elif not path and unquote(anchor) not in anchors:
            problems.append(f"リンク先の見出しがありません: #{unquote(anchor)}")
    return problems


def find_problems(ast: Node, base: Path) -> list[str]:
    blocks = ast["blocks"]
    if not blocks:
        return ["本文がありません"]
    return [
        *(["先頭の YAML は使えません。題名は # の見出しに書いてください"] if ast["meta"] else []),
        *_placeholder_problems(ast),
        *_html_problems(ast),
        *_heading_problems(blocks),
        *_table_problems(ast),
        *_alert_problems(ast),
        *_language_problems(ast),
        *_image_problems(ast, base),
        *_link_problems(ast, base),
    ]


def find_warnings(ast: Node) -> list[str]:
    nodes = list(walk(ast["blocks"]))
    codes = [n["c"][1] for n in nodes if n["t"] in ("Code", "CodeBlock")]
    open_items = Counter(name for text in [*block_texts(ast), *codes] for name in OPEN_ITEM.findall(text))
    files = [t for t in targets(ast, "Link") if not EXTERNAL.match(t) and not t.startswith("#")]
    has_mermaid = any(n["t"] == "CodeBlock" and "mermaid" in n["c"][0][1] for n in nodes)
    return [
        *(f"{name} が {count} か所に残っています" for name, count in open_items.items()),
        *(f"手元のファイルへのリンクは、渡した相手の Word では開けません: {unquote(t)}" for t in dict.fromkeys(files)),
        *(["mermaid の図は Word ではコードのまま出ます。画像にして入れてください"] if has_mermaid else []),
    ]
