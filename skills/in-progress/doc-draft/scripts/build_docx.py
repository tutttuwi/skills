# /// script
# requires-python = ">=3.11"
# dependencies = ["pypandoc_binary>=1.17,<2", "python-docx>=1.2,<2"]
# ///
"""Markdown の文書を検査し、Word (.docx) にする。

使い方: uv run build_docx.py 文書.md 出力.docx [--template 書式.docx] [--toc] [--overwrite]
差し込みの残り、画像やリンクの切れ、見出しの乱れが一つでもあれば、全部を示して Word を作らずに終了する。
"""
import argparse
import json
import re
import sys
import tempfile
import unicodedata
from copy import deepcopy
from pathlib import Path
from typing import Any
from zipfile import BadZipFile

import pypandoc
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.opc.exceptions import PackageNotFoundError
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Mm, Pt, RGBColor

import doc_check
import source_check
from doc_check import Node

# $100 から $200 のような金額が数式にならないよう、$ の数式は使わない
SOURCE_FORMAT = "gfm+east_asian_line_breaks-tex_math_dollars"
BODY_FONT = "游ゴシック"
CODE_FONTS = ("Consolas", "MS ゴシック")
CODE_STYLES = ("Source Code", "Verbatim Char")
HEADING_COLOR = RGBColor(0x1F, 0x38, 0x64)
HEADER_FILL, CODE_FILL, BORDER_COLOR, BAR_COLOR = "E7ECF4", "F5F5F5", "A6A6A6", "C55A11"
PAGE_SIZE, MARGIN = (Mm(210), Mm(297)), Mm(25)
ALERT_LABELS = {"note": "補足", "tip": "ヒント", "important": "重要", "warning": "注意", "caution": "警告"}
# 列の幅は中身の長さで決める。短い列がつぶれず、長い列が独占しない範囲に収める
MIN_COLUMN, MAX_COLUMN = 6, 50

# Word は要素の順序に厳しいので、これらより前に入れる
AFTER_PARAGRAPH_FILL = (
    "w:tabs", "w:suppressAutoHyphens", "w:kinsoku", "w:wordWrap", "w:overflowPunct", "w:autoSpaceDE", "w:autoSpaceDN",
    "w:snapToGrid", "w:spacing", "w:ind", "w:contextualSpacing", "w:jc", "w:outlineLvl",
)
AFTER_TABLE_BORDERS = ("w:shd", "w:tblLayout", "w:tblCellMar", "w:tblLook", "w:tblCaption", "w:tblDescription")
AFTER_CELL_FILL = ("w:noWrap", "w:tcMar", "w:textDirection", "w:tcFitText", "w:vAlign", "w:hideMark")


class DocError(Exception):
    """利用者に理由を示して終了する誤り。"""


def element(tag: str, **attributes: str) -> Any:
    node = OxmlElement(tag)
    for name, value in attributes.items():
        node.set(qn(f"w:{name}"), value)
    return node


# --- 構文木を Word 向けに整える ---


def text_width(text: str) -> int:
    return sum(2 if unicodedata.east_asian_width(char) in "FWA" else 1 for char in text)


def with_column_widths(table: Node) -> Node:
    attributes, caption, columns, head, bodies, foot = table["c"]
    rows = [*head[1], *(row for body in bodies for row in [*body[2], *body[3]]), *foot[1]]
    cells = [[text_width(cell_text(cell[4])) for cell in row[1]] for row in rows]
    longest = [max((row[i] for row in cells if i < len(row)), default=0) for i in range(len(columns))]
    weights = [min(max(width, MIN_COLUMN), MAX_COLUMN) for width in longest]
    sized = [[align, {"t": "ColWidth", "c": w / sum(weights)}] for (align, _), w in zip(columns, weights)]
    return {**table, "c": [attributes, caption, sized, head, bodies, foot]}


def cell_text(blocks: list[Node]) -> str:
    codes = "".join(n["c"][1] for n in doc_check.walk(blocks) if n["t"] == "Code")
    return doc_check.text_of(blocks) + codes


def alert_to_quote(div: Node) -> Node | None:
    kind = next((name for name in div["c"][0][1] if name in ALERT_LABELS), None)
    if kind is None:
        return None
    label = {"t": "Para", "c": [{"t": "Strong", "c": [{"t": "Str", "c": ALERT_LABELS[kind]}]}]}
    content = [b for b in div["c"][1] if not (b["t"] == "Div" and "title" in b["c"][0][1])]
    return {"t": "BlockQuote", "c": [label, *content]}


def without_leading_space(nodes: list[Any]) -> list[Any]:
    """行末の <br> のあとの改行は空白になり、次の行の頭に残るので除く。"""
    kinds = [node.get("t") if isinstance(node, dict) else None for node in nodes]
    return [
        node for node, before, kind in zip(nodes, [None, *kinds], kinds)
        if not (before == "LineBreak" and kind in ("Space", "SoftBreak"))
    ]


def adapt(node: Any) -> Any:
    """新しい木を返す。<br> は改行に、注意書きはラベル付きの引用に、表は幅つきにする。"""
    if isinstance(node, list):
        return without_leading_space([adapt(child) for child in node])
    if not isinstance(node, dict):
        return node
    adapted = {key: adapt(value) for key, value in node.items()}
    kind = adapted.get("t")
    if kind == "RawInline" and re.fullmatch(r"<br\s*/?>", adapted["c"][1], re.IGNORECASE):
        return {"t": "LineBreak"}
    if kind == "Table":
        return with_column_widths(adapted)
    if kind == "Div":
        return alert_to_quote(adapted) or adapted
    return adapted


# --- 標準の書式 ---


def set_fonts(style: Any, latin: str, east_asian: str) -> None:
    properties = style.element.get_or_add_rPr()
    for old in properties.findall(qn("w:rFonts")):
        properties.remove(old)
    properties.insert(0, element("w:rFonts", ascii=latin, hAnsi=latin, cs=latin, eastAsia=east_asian))


def apply_fonts(styles: Any) -> None:
    for style in styles:
        if style.name in CODE_STYLES:
            set_fonts(style, *CODE_FONTS)
        elif style.name == "Normal" or style.element.find(".//" + qn("w:rFonts")) is not None:
            set_fonts(style, BODY_FONT, BODY_FONT)


def add_page_number(section: Any) -> None:
    paragraph = section.footer.paragraphs[0]
    # python-docx は、pandoc の書式にない Footer スタイルを指定してしまう
    paragraph.style = None
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    field = element("w:fldSimple", instr="PAGE")
    paragraph._p.append(field)


def decorate_blocks(styles: Any) -> None:
    code, quote = styles["Source Code"], styles["Block Text"]
    code.font.size = Pt(9)
    fill = element("w:shd", val="clear", color="auto", fill=CODE_FILL)
    code.element.get_or_add_pPr().insert_element_before(fill, *AFTER_PARAGRAPH_FILL)
    bar = element("w:pBdr")
    bar.append(element("w:left", val="single", sz="24", space="8", color=BAR_COLOR))
    quote.element.get_or_add_pPr().insert_element_before(bar, "w:shd", *AFTER_PARAGRAPH_FILL)


def write_default_template(path: Path) -> None:
    pypandoc.convert_text("", "docx", format="markdown", outputfile=str(path))
    document = Document(str(path))
    apply_fonts(document.styles)
    decorate_blocks(document.styles)
    for style in document.styles:
        if style.name == "Title" or style.name.startswith("Heading "):
            style.font.color.rgb = HEADING_COLOR
    for section in document.sections:
        section.page_width, section.page_height = PAGE_SIZE
        section.left_margin = section.right_margin = section.top_margin = section.bottom_margin = MARGIN
        add_page_number(section)
    document.save(str(path))


# --- 変換後の仕上げ ---


def used_style_ids(document: Any) -> set[str]:
    parts = [p for p in document.part.package.iter_parts() if re.fullmatch(r"/word/\w+\.xml", str(p.partname))]
    xml = "".join(p.blob.decode("utf-8") for p in parts)
    return set(re.findall(r'<w:(?:pStyle|rStyle|tblStyle|basedOn) w:val="([^"]+)"', xml))


def drop_generated_styles(document: Any, template: Any) -> None:
    """書式にない Title や Source Code を、pandoc は見た目の指定がないまま作る。除いて、標準のものを補わせる。"""
    own = {style.name for style in template.styles}
    for style in [style for style in document.styles if style.name not in own]:
        style.delete()


def add_missing_styles(document: Any, defaults: Any) -> None:
    """利用者の書式にないスタイルを標準から補う。フォントは利用者の書式に任せる。"""
    source = {style.style_id: style for style in defaults.styles}
    pending = used_style_ids(document)
    while pending:
        style_id = pending.pop()
        if style_id in {style.style_id for style in document.styles} or style_id not in source:
            continue
        copied = deepcopy(source[style_id].element)
        if source[style_id].name not in CODE_STYLES:
            for fonts in list(copied.iter(qn("w:rFonts"))):
                fonts.getparent().remove(fonts)
        for reference in [n for tag in ("basedOn", "next", "link") for n in copied.findall(qn(f"w:{tag}"))]:
            base = source.get(reference.get(qn("w:val")))
            # 日本語版の Word では同じスタイルでも ID が違うので、名前で探す
            same = next((s for s in document.styles if base and s.name == base.name), None)
            if same is not None:
                reference.set(qn("w:val"), same.style_id)
            elif base is not None:
                pending.add(base.style_id)
        document.styles.element.append(copied)


def style_tables(document: Any, has_own_style: bool) -> None:
    for table in document.tables:
        if not has_own_style:
            add_borders(table)
        for index, row in enumerate(table.rows):
            row._tr.get_or_add_trPr().insert(0, element("w:cantSplit"))
            if index == 0 and not has_own_style:
                shade_header(row)


def add_borders(table: Any) -> None:
    borders = element("w:tblBorders")
    for side in ("top", "left", "bottom", "right", "insideH", "insideV"):
        borders.append(element(f"w:{side}", val="single", sz="4", space="0", color=BORDER_COLOR))
    table._tbl.tblPr.insert_element_before(borders, *AFTER_TABLE_BORDERS)


def shade_header(row: Any) -> None:
    for cell in row.cells:
        fill = element("w:shd", val="clear", color="auto", fill=HEADER_FILL)
        cell._tc.get_or_add_tcPr().insert_element_before(fill, *AFTER_CELL_FILL)
        for run in (run for paragraph in cell.paragraphs for run in paragraph.runs):
            run.bold = True


def style_title(ast: Node) -> tuple[Node, str]:
    """宛先などの下にある題名を、その位置で Title スタイルの段落にする。文書の情報に入れる題名も返す。

    先頭の題名は pandoc が扱うので、そのまま返す。
    """
    blocks = ast["blocks"]
    index = doc_check.title_index(blocks)
    if not index:
        return ast, ""
    content = blocks[index]["c"][2]
    title = {"t": "Div", "c": [["", [], [["custom-style", "Title"]]], [{"t": "Para", "c": content}]]}
    # text_of はコードを含めないので、文字に直してから渡す
    plain = [{"t": "Str", "c": node["c"][1]} if node["t"] == "Code" else node for node in content]
    return {**ast, "blocks": [*blocks[:index], title, *blocks[index + 1:]]}, doc_check.text_of(plain)


def convert(ast: Node, output: Path, base: Path, template: Path | None, has_toc: bool) -> None:
    with tempfile.TemporaryDirectory() as work:
        default, built = Path(work) / "reference.docx", Path(work) / "built.docx"
        write_default_template(default)
        styled, title = style_title(ast)
        options = [
            f"--reference-doc={template or default}", f"--resource-path={base}",
            "--shift-heading-level-by=-1", "--metadata=lang:ja-JP",
            *(["--toc", "--toc-depth=2", "--metadata=toc-title:目次"] if has_toc else []),
        ]
        pypandoc.convert_text(
            json.dumps(adapt(styled)), "docx", format="json", outputfile=str(built), extra_args=options
        )
        document = Document(str(built))
        has_own_style = template is not None and "Table" in {style.name for style in document.styles}
        if title:
            document.core_properties.title = title
        drop_generated_styles(document, Document(str(template or default)))
        add_missing_styles(document, Document(str(default)))
        style_tables(document, has_own_style)
        document.save(str(built))
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_bytes(built.read_bytes())


def read_ast(markdown: str, extension: str = "") -> Node:
    return json.loads(pypandoc.convert_text(markdown, "json", format=SOURCE_FORMAT + extension))


def template_warnings(template: Path | None) -> list[str]:
    if template is None:
        return []
    try:
        sections = Document(str(template)).sections
    except (ValueError, KeyError, BadZipFile, PackageNotFoundError) as error:
        raise DocError(f"書式は、Word で開ける .docx を指定してください (.dotx は .docx で保存し直す): {template}") from error
    if len(sections) == 1:
        return []
    return ["書式にセクションが複数あります。余白とヘッダーは一つ分だけが全体に使われます"]


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Markdown の文書を検査し、Word にする")
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--template", type=Path, help="書式の元にする .docx (既定の書式は使わない)")
    parser.add_argument("--toc", action="store_true", help="目次を付ける")
    parser.add_argument("--overwrite", action="store_true", help="出力先にあるファイルを置き換える")
    return parser.parse_args()


def run(args: argparse.Namespace) -> list[str]:
    for path in filter(None, (args.source, args.template)):
        if not path.is_file():
            raise DocError(f"ファイルがありません: {path}")
    if args.output.suffix.lower() != ".docx":
        raise DocError(f"出力は .docx にしてください: {args.output}")
    if args.output.exists() and not args.overwrite:
        raise DocError(f"すでにあります。置き換えてよければ --overwrite を付けてください: {args.output}")
    warnings = template_warnings(args.template)
    markdown = args.source.read_text(encoding="utf-8-sig")
    ast = doc_check.without_comments(read_ast(markdown))
    base = args.source.resolve().parent
    problems = [
        *source_check.find_lost_text(markdown, read_ast),
        *doc_check.find_problems(ast, base),
    ]
    if problems:
        raise DocError(f"{len(problems)} 件の誤りがあります。\n" + "\n".join(f"- {p}" for p in problems))
    if args.toc and doc_check.title_index(ast["blocks"]):
        raise DocError("題名の前に宛先などがある文書には、--toc を付けられません (目次が宛先より上に出ます)")
    convert(ast, args.output, base, args.template, args.toc)
    return [*doc_check.find_warnings(ast), *warnings]


def main() -> int:
    args = parse_args()
    try:
        warnings = run(args)
    except (DocError, OSError, UnicodeDecodeError, RuntimeError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    print(f"{args.output} を作りました")
    for warning in warnings:
        print(f"注意: {warning}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
