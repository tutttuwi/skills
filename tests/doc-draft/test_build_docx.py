import base64
import re
import subprocess
import sys
from pathlib import Path
from zipfile import ZipFile

import pytest
from docx import Document
from docx.oxml.ns import qn
from docx.shared import Mm

SCRIPT = Path(__file__).parents[2] / "skills/in-progress/doc-draft/scripts/build_docx.py"
PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)


@pytest.fixture
def build(tmp_path):
    def run(markdown, *options, name="out.docx"):
        source = tmp_path / "doc.md"
        source.write_text(markdown, encoding="utf-8")
        output = tmp_path / name
        result = subprocess.run(
            [sys.executable, str(SCRIPT), str(source), str(output), *options],
            capture_output=True, text=True, encoding="utf-8",
        )
        return result, output

    return run


def assert_rejected(result_and_output, *messages):
    result, output = result_and_output
    assert result.returncode == 1
    for message in messages:
        assert message in result.stderr
    assert not output.exists()


def body(output):
    return [(p.style.name, p.text) for p in Document(str(output)).paragraphs]


def test_converts_headings_and_joins_japanese_lines(build):
    result, output = build("# 手順書\n\n一行目の文章は\n二行目に続く。\n\n## 準備\n\n本文A<br>本文B\n")
    assert result.returncode == 0, result.stderr
    paragraphs = body(output)
    assert paragraphs[0] == ("Title", "手順書")
    assert paragraphs[1][1] == "一行目の文章は二行目に続く。"
    assert paragraphs[2] == ("Heading 1", "準備")
    assert paragraphs[3][1] == "本文A\n本文B"


def test_keeps_title_after_a_leading_comment(build):
    result, output = build("<!-- 作成メモ -->\n\n# 題名\n\n## 章\n\n本文\n")
    assert result.returncode == 0, result.stderr
    assert body(output)[:2] == [("Title", "題名"), ("Heading 1", "章")]


LETTER = "2026年12月29日\n\n株式会社サンプル 御中<br>\n営業部\n\n# `npm` 停止のお知らせ[^1]\n\n本文\n\n## 期間\n\n本文\n\n[^1]: 脚注\n"


def test_puts_date_and_addressee_above_title(build):
    result, output = build(LETTER)
    assert result.returncode == 0, result.stderr
    assert [text for _, text in body(output)][:3] == ["2026年12月29日", "株式会社サンプル 御中\n営業部", "npm 停止のお知らせ"]
    assert [style for style, _ in body(output)][2::2] == ["Title", "Heading 1"]
    assert Document(str(output)).core_properties.title == "npm 停止のお知らせ"


def test_title_below_addressee_uses_style_of_template(build, tmp_path):
    template = tmp_path / "company.docx"
    document = Document()
    for name in ("Title", "Body Text"):
        document.styles[name].delete()
    document.save(str(template))
    result, output = build(LETTER, "--template", str(template))
    assert result.returncode == 0, result.stderr
    assert undefined_styles(output) == set()
    _, usual = build("# 題名\n\n本文\n", "--template", str(template), name="usual.docx")
    sizes = [Document(str(path)).styles["Title"].font.size for path in (output, usual)]
    assert sizes[0] == sizes[1] is not None


def test_rejects_table_of_contents_above_addressee(build):
    assert_rejected(build(LETTER, "--toc"), "--toc")


def test_uses_a4_japanese_font_and_page_number(build):
    _, output = build("# 題名\n\n本文\n")
    document = Document(str(output))
    section = document.sections[0]
    assert abs(section.page_width - Mm(210)) < Mm(1)
    assert "PAGE" in section.footer._element.xml
    fonts = document.styles["Heading 1"].element.rPr.rFonts
    assert fonts.get(qn("w:eastAsia")) == "游ゴシック"
    assert fonts.get(qn("w:eastAsiaTheme")) is None


def test_table_has_borders_repeated_header_and_widths_by_content(build):
    _, output = build("# 題名\n\n| 番号 | 説明 |\n| --- | --- |\n| 1 | " + "長い説明" * 12 + " |\n")
    table = Document(str(output)).tables[0]
    assert table._tbl.tblPr.find(qn("w:tblBorders")) is not None
    assert table.rows[0]._tr.trPr.find(qn("w:tblHeader")) is not None
    narrow, wide = [int(c.get(qn("w:w"))) for c in table._tbl.tblGrid.findall(qn("w:gridCol"))]
    assert wide > narrow * 3


def test_turns_alerts_into_labelled_quotes(build):
    _, output = build("# 題名\n\n> [!WARNING]\n> 元に戻せません。\n")
    texts = [text for _, text in body(output)]
    assert "注意" in texts and "元に戻せません。" in texts
    assert "Warning" not in texts


def test_rejects_unfilled_placeholders_but_not_code(build):
    assert_rejected(build("# 案内\n\n{{会社 名}} 御中\n\n| a |\n| --- |\n| **{{金額}}** |\n"), "{{会社 名}}", "{{金額}}")
    result, _ = build("# 手順\n\n`{{ .Name }}` を使う。\n\n```\n{{ x }}\n```\n")
    assert result.returncode == 0, result.stderr


@pytest.mark.parametrize(
    ("markdown", "message"),
    [
        ("本文だけ\n", "題名"),
        ("# 一つ目\n\n本文\n\n# 二つ目\n\n本文\n", "題名"),
        ("## 章\n\n本文\n\n# 題名\n\n本文\n", "題名"),
        ("- 宛先\n\n# 題名\n\n本文\n", "題名"),
        ("# 題名\n\n> [!WARNING] 本番では実行しない\n", "[!WARNING]"),
        ("# 題名\n\n```js:app.js\nx\n```\n", "js:app.js"),
        ("# 題名\n\n- 項目\n\n  ```compose.yml\n  x\n  ```\n", "compose.yml"),
        ("# 題名\n\n## A\n\n#### B\n\n本文\n", "飛んで"),
        ("# 題名\n\n## 空\n\n## 次\n\n本文\n", "空"),
        ("# 題名\n\n本文\n\n## 最後が空\n", "最後が空"),
        ("# 題名\n\n![図](none.png)\n", "none.png"),
        ("# 題名\n\n![図](https://example.com/a.png)\n", "https://example.com/a.png"),
        ("# 題名\n\n[別紙](none.md)\n", "none.md"),
        ("# 題名\n\n[下](#nowhere)\n", "#nowhere"),
    ],
)
def test_rejects_broken_structure(build, markdown, message):
    assert_rejected(build(markdown), message)


def test_reports_all_problems_at_once(build):
    assert_rejected(build("# 題名\n\n{{氏名}}\n\n![図](none.png)\n"), "2 件", "{{氏名}}", "none.png")


def test_accepts_parent_heading_images_and_anchors(build, tmp_path):
    (tmp_path / "図 1.png").write_bytes(PNG)
    result, output = build("# 題名\n\n## 親\n\n### 子 見出し\n\n![図](<図 1.png>)\n\n[戻る](#子-見出し)\n")
    assert result.returncode == 0, result.stderr
    assert len(Document(str(output)).inline_shapes) == 1


def test_warns_about_open_items_and_things_word_cannot_show(build, tmp_path):
    (tmp_path / "other.md").write_text("x", encoding="utf-8")
    result, output = build(
        "# 題名\n\n担当は (要確認)。(要確認) と（要記入）。\n\n[別紙](other.md)\n\n"
        "<!-- メモ -->\n\n```mermaid\ngraph TD\n```\n\n```\nTOKEN=(要記入)\n```\n"
    )
    assert result.returncode == 0, result.stderr
    assert output.exists()
    for message in ("要確認 が 2 か所", "要記入 が 2 か所", "other.md", "mermaid"):
        assert message in result.stdout
    assert "メモ" not in result.stdout


def test_does_not_overwrite_without_permission(build):
    _, output = build("# 一回目\n\n本文\n")
    result, _ = build("# 二回目\n\n本文\n")
    assert result.returncode == 1
    assert "--overwrite" in result.stderr
    assert body(output)[0][1] == "一回目"
    result, _ = build("# 二回目\n\n本文\n", "--overwrite")
    assert result.returncode == 0, result.stderr
    assert body(output)[0][1] == "二回目"


def test_uses_given_template_and_table_of_contents(build, tmp_path):
    template = tmp_path / "template.docx"
    document = Document()
    document.sections[0].page_width = Mm(182)
    document.save(str(template))
    result, output = build("# 題名\n\n## 章\n\n本文\n", "--template", str(template), "--toc")
    assert result.returncode == 0, result.stderr
    built = Document(str(output))
    assert abs(built.sections[0].page_width - Mm(182)) < Mm(1)
    assert "目次" in built.element.xml


def test_reports_missing_files(build, tmp_path):
    assert_rejected(build("# 題名\n\n本文\n", "--template", str(tmp_path / "none.docx")), "none.docx")
    result = subprocess.run(
        [sys.executable, str(SCRIPT), str(tmp_path / "none.md"), str(tmp_path / "o.docx")],
        capture_output=True, text=True, encoding="utf-8",
    )
    assert result.returncode == 1
    assert "none.md" in result.stderr


@pytest.mark.parametrize(
    ("text", "message"),
    [
        ("接続先は ssh <user>@host です。", "<user>"),
        ("<table><tr><td>100円</td></tr></table>", "<table>"),
        ("<!-- a --> 重要な本文 <!-- b -->", "重要な本文"),
        ("<!-- 閉じ忘れ\n\n本文", "閉じ忘れ"),
        ("| a | b |\n| --- | --- |\n| `ps | grep x` | 検索 |", "検索"),
        ("> | a |\n> | --- |\n> | 1 | 消える |", "消える"),
        ("1. ```bash\n   npm test\n   ```\n\n| a |\n| --- |\n| 1 | 消える |", "消える"),
        ("```npm test``` を実行する。\n\n| a |\n| --- |\n| 1 | 消える |", "消える"),
        ("| 機能 | 無料 |\n| --- | --- |\n| 出力 | × | ○ |", "○"),
        ("| a |\n| --- |\n| 1 |\n| **2** | - |", "**2** | -"),
        ("- 親\n\t- 子\n\n| a |\n| --- |\n|\t1\t|\t✅\t|", "✅"),
        ("[公式][d]\n\n[d]: https://example.com\n[使わない]:\nhttps://example.org", "[使わない]"),
        ("[^1]: 使わない\n\n    続き", "続き"),
        ("```yaml title=\"compose.yml\"\nx\n```", "compose.yml"),
        ("~~~bash `x` は実行しない\nx\n~~~", "`x` は実行しない"),
        ("```npm test``` を `x` で実行 する。\n\n| a |\n| --- |\n| 1 | 消える |", "消える"),
        ("- 項目\n\n  ```bash 本番では実行しない\n  x\n  ```", "本番では実行しない"),
        ("本文[^1]\n\n[^1]: 脚注\n\n    ~~~bash 本番では実行しない\n    x\n    ~~~", "本番では実行しない"),
        ("> [重要]: 期限は3月末です。", "[重要]"),
        ("- [重要]: 期限は3月末です。\n- 次の項目", "[重要]"),
        ("1. [手順1]: サーバーを停止する。\n2. 再起動する。", "[手順1]"),
        ("> - [重要]: 期限は3月末です。", "[重要]"),
        ("- 手順A\n\n[重要]: 期限は3月末です。\n\n- 手順B", "[重要]"),
        ("1. 手順A\n\n[重要]: 期限は3月末です。\n\n2. 手順B", "[重要]"),
        ("- 手順A\n\n  [重要]: 期限は3月末です。\n\n  続き", "[重要]"),
        ("本文\n\n    code\n\n[重要]: 期限は3月末です。\n\n    code", "[重要]"),
        ("- 手順A\n\n[^9]: 使わない\n\n- 手順B", "使わない"),
        ("本文[^1]\n\n[^1]: 脚注\n\n    | a |\n    | --- |\n    | 1 | 消える |", "消える"),
        ("> [^1]: 使わない脚注", "使わない脚注"),
        ("添字は `a[x]` と書く。\n\n[x]: https://example.com", "[x]"),
        ("[a]\n\n[a]: https://example.com/1\n[a]: https://example.com/2", "example.com/2"),
        ("| a | b | c |\n| --- | --- |\n| 1 | 2 |", "表になっていません"),
        ("\t- 字下げ\n\n|\ta\t|\n| --- |\n|\t1\t|\t消える\t|", "消える"),
        ("[重要]: 期限は3月末です。", "[重要]"),
        ("[^1]: 使われない脚注", "[^1]"),
        ("[申込](https://example.com/{{id}})", "{{id}}"),
        ("[先頭](#題名)", "#題名"),
    ],
)
def test_rejects_text_that_would_vanish(build, text, message):
    assert_rejected(build(f"# 題名\n\n本文\n\n{text}\n"), message)


def test_rejects_front_matter(build):
    assert_rejected(build("---\nauthor: '{{氏名}}'\n---\n\n# 題名\n\n本文\n"), "YAML")


def test_heading_followed_only_by_comment_is_empty(build):
    assert_rejected(build("# 題名\n\n本文\n\n## 空\n\n<!-- メモ -->\n"), "空")


@pytest.mark.parametrize("name", ["a.svg", "a.md", "broken.png"])
def test_rejects_images_word_cannot_show(build, tmp_path, name):
    (tmp_path / name).write_text("<svg/>", encoding="utf-8")
    assert_rejected(build(f"# 題名\n\n![図]({name})\n"), name)


def test_keeps_text_that_looks_special(build):
    result, output = build(
        "<!-- 作成メモ -->\n\n# 題名\n\n価格は$100から$200まで。\n\n"
        "| 命令 | 意味 |\n| --- | --- |\n| `a \\| b` | 検索 |\n| 一つだけ |\n\n"
        "詳細は[公式][doc]と脚注[^n]を見る。`<user>` を使う。\n\n"
        "```\n| a |\n| --- |\n| 1 | 2 |\n[x]: y\n```\n\n"
        "[doc]: https://example.com\n[^n]: 脚注の中身\n\n"
        "1. 一\n   - 一の子\n     - 孫\n2. 二\n"
    )
    assert result.returncode == 0, result.stderr
    document = Document(str(output))
    texts = [p.text for p in document.paragraphs]
    assert "価格は$100から$200まで。" in texts
    assert document.tables[0].cell(1, 0).text == "a | b"
    assert document.tables[0].cell(1, 1).text == "検索"
    assert {"一", "一の子", "孫", "二"} <= set(texts)
    footnotes = next(p for p in document.part.package.iter_parts() if p.partname == "/word/footnotes.xml")
    assert "脚注の中身" in footnotes.blob.decode("utf-8")


RICH = (
    "# 題名\n\n本文 `code`[^1]\n\n> 引用\n\n- 項目\n\n| a |\n| --- |\n| 1 |\n\n"
    "```bash\ncp -R a b\n```\n\n[^1]: 脚注\n"
)


def undefined_styles(output):
    document = Document(str(output))
    defined = {style.style_id for style in document.styles}
    parts = [p for p in document.part.package.iter_parts() if str(p.partname).startswith("/word/")]
    xml = "".join(p.blob.decode("utf-8") for p in parts if str(p.partname).endswith(".xml"))
    used = set(re.findall(r'<w:(?:p|r|tbl)Style w:val="([^"]+)"', xml))
    based_on = set(re.findall(r'<w:basedOn w:val="([^"]+)"', document.styles.element.xml))
    # TableNormal は pandoc の既定の書式がもともと定義せずに参照している
    return (used | based_on) - defined - {"TableNormal"}


def test_defines_every_style_even_with_plain_template(build, tmp_path):
    template = tmp_path / "company.docx"
    document = Document()
    document.sections[0].header.paragraphs[0].text = "社外秘"
    document.save(str(template))
    _, default = build(RICH, name="default.docx")
    result, output = build(RICH, "--template", str(template))
    assert result.returncode == 0, result.stderr
    assert undefined_styles(default) == set()
    assert undefined_styles(output) == set()
    built = Document(str(output))
    assert built.sections[0].header.paragraphs[0].text == "社外秘"
    assert "游ゴシック" not in built.styles.element.xml
    code, usual = (Document(str(path)).styles["Source Code"] for path in (output, default))
    assert code.font.size == usual.font.size is not None
    assert "F5F5F5" in code.element.xml
    # 色分けのスタイルも、使っているものは標準と同じ見た目にする
    colors = [Document(str(path)).styles["AttributeTok"].font.color.rgb for path in (output, default)]
    assert colors[0] == colors[1] is not None


def test_keeps_table_style_of_template_that_has_one(build, tmp_path):
    _, template = build("# 書式\n\n本文\n", name="template.docx")
    result, output = build(RICH, "--template", str(template))
    assert result.returncode == 0, result.stderr
    assert Document(str(output)).tables[0]._tbl.tblPr.find(qn("w:tblBorders")) is None


def test_warns_about_template_with_several_sections(build, tmp_path):
    template = tmp_path / "sections.docx"
    document = Document()
    document.add_section()
    document.save(str(template))
    result, _ = build("# 題名\n\n本文\n", "--template", str(template))
    assert result.returncode == 0, result.stderr
    assert "セクション" in result.stdout


def test_code_uses_monospace_font_and_quotes_have_a_bar(build):
    _, output = build(RICH)
    styles = Document(str(output)).styles
    fonts_of = lambda name: styles[name].element.find(".//" + qn("w:rFonts"))
    assert fonts_of("Source Code").get(qn("w:ascii")) == "Consolas"
    assert fonts_of("NormalTok") is None
    assert styles["Block Text"].element.pPr.find(qn("w:pBdr")) is not None


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("[重要]: 期限は 3月末 です", "[重要]: 期限は 3月末 です"),
        ("次のとおり\n[重要]: 期限は3月末", "次のとおり [重要]: 期限は3月末"),
        ("本文\n\n    | a |\n    | --- |\n    | 1 | 2 |\n    [x]: y", "| a |\n| --- |\n| 1 | 2 |\n[x]: y"),
        ("10. 十番\n11. 十一番", "十番"),
        ("- [x] 済み\n- [ ] まだ", "済み"),
        ("[公式][doc]\n\n[doc]: <https://example.com/a%20b> \"題\"", "公式"),
        ("行末の空白2つ  \n次の行 &amp; **太字** ~~取り消し~~ https://example.com", "行末の空白2つ\n次の行 & 太字 取り消し https://example.com"),
        ("- 親\n\t- 子\n\n\t  続き", "子"),
        ("2026年12月28日<br>\n株式会社サンプル 御中", "2026年12月28日\n株式会社サンプル 御中"),
        ("[公式][d]\n\n> [d]: https://example.com/?a=1&amp;b=2", "公式"),
        ("-\t項目\n\n1.\t手順", "手順"),
        ("[公式][d]\n\n[d]:\nhttps://example.com/a\n\"題\"", "公式"),
        ("[公式][d]\n\n[d]: https://example.com/?a=1&amp;b=2\\_3 \"題\"", "公式"),
        ("[公式][d]\n\n1. [d]: https://example.com\n2. 項目", "公式"),
        ("本文[^1]\n\n[^1]: 脚注\n\n    ```\n    npm test\n    ```", "本文"),
        ("[公式][d]\n\n- 項目A\n\n[d]: https://example.com \"題\"\n\n- 項目B", "公式"),
        ("````markdown\n```bash 例の注記\nx\n```\n````", "```bash 例の注記\nx\n```"),
        ("```npm test``` のあとに `x` を実行 する。", "npm test のあとに x を実行 する。"),
        ("```c++\nx\n```\n\n```\ny\n```\n\n```objective-c \nz\n```", "z"),
        ("記号は `[!NOTE]` と書く。\n\n> [!NOTE]\n> 本文", "本文"),
        ("副見出し\n---\n\n本文\\*です", "本文*です"),
    ],
)
def test_accepts_valid_markdown(build, text, expected):
    result, output = build(f"# 題名\n\n{text}\n")
    assert result.returncode == 0, result.stderr
    assert expected in [content for _, content in body(output)]


def test_accepts_table_on_the_same_line_as_bullet(build):
    result, output = build("# 題名\r\n\r\n- | a | b |\r\n  | --- | --- |\r\n  | 1 | 2 |\r\n")
    assert result.returncode == 0, result.stderr
    assert Document(str(output)).tables[0].cell(1, 1).text == "2"


def test_rejects_template_word_cannot_use_before_writing(build, tmp_path):
    source, dotx, broken = tmp_path / "a.docx", tmp_path / "a.dotx", tmp_path / "broken.docx"
    Document().save(str(source))
    with ZipFile(source) as original, ZipFile(dotx, "w") as copy:
        for name in original.namelist():
            copy.writestr(name, original.read(name).replace(b"document.main+xml", b"template.main+xml"))
    broken.write_text("x", encoding="utf-8")
    for template in (dotx, broken):
        assert_rejected(build("# 題名\n\n本文\n", "--template", str(template)), template.name)


def test_accepts_table_cells_separated_by_tabs(build):
    text = "|\t機能\t|\t**対応**\t|\n| --- | :-: |\n|\t`a \\| b`\t|\t○\t|\n|\t\t|\t-\t|"
    result, output = build(f"# 題名\n\n{text}\n")
    assert result.returncode == 0, result.stderr
    table = Document(str(output)).tables[0]
    assert [cell.text for row in table.rows for cell in row.cells] == ["機能", "対応", "a | b", "○", "", "-"]
