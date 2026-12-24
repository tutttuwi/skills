# /// script
# requires-python = ">=3.11"
# dependencies = ["openpyxl>=3.1,<4"]
# ///
"""判定結果の JSON を検査し、重要度つきの Excel を作る。

使い方: uv run build_digest.py 判定.json 出力.xlsx
取得したのに判定していないスレッドが1件でもあれば、Excel を作らずに終了する。
"""
import json
import sys
from collections import Counter
from datetime import date
from pathlib import Path
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.worksheet import Worksheet

IMPORTANCE_COLORS = {"高": "F8CBAD", "中": "FFE699", "低": "E2EFDA"}
ACTIONS = ("返信", "支払い", "手続き", "確認", "把握のみ")
COLUMNS = (
    ("importance", "重要度", 8), ("action", "対応", 10), ("deadline", "期限", 12), ("sender", "差出人", 24),
    ("subject", "件名", 40), ("summary", "要点", 50), ("next_step", "次にすること", 36),
    ("reply_draft", "返信文の案", 50), ("date", "受信日", 12), ("url", "メール", 10),
)
HEADERS = [header for _, header, _ in COLUMNS]
REQUIRED_TEXT = ("sender", "subject", "summary", "date")
URL_PREFIX = "https://mail.google.com/"
NO_DEADLINE = "9999-12-31"


def is_iso_date(value: str) -> bool:
    try:
        return date.fromisoformat(value).isoformat() == value
    except ValueError:
        return False


def find_item_problems(item: dict[str, Any]) -> list[str]:
    label = item.get("thread_id", "ID不明")
    missing = [key for key, _, _ in COLUMNS if not isinstance(item.get(key), str)]
    if missing:
        return [f"{label}: 項目がない、または文字列でない: {', '.join(missing)}"]
    checks = (
        (item["importance"] in IMPORTANCE_COLORS, f"重要度が不正: {item['importance']}"),
        (item["action"] in ACTIONS, f"対応が不正: {item['action']}"),
        (item["deadline"] == "" or is_iso_date(item["deadline"]), f"期限は YYYY-MM-DD か空: {item['deadline']}"),
        (is_iso_date(item["date"]), f"受信日は YYYY-MM-DD: {item['date']}"),
        (item["url"].startswith(URL_PREFIX), "メールの URL が Gmail ではない"),
        (all(item[key].strip() for key in REQUIRED_TEXT), "差出人・件名・要点・受信日のどれかが空"),
    )
    return [f"{label}: {message}" for ok, message in checks if not ok]


def find_problems(data: dict[str, Any]) -> list[str]:
    fetched = set(data["fetched_ids"])
    judged = Counter(entry.get("thread_id") for entry in [*data["items"], *data["excluded"]])
    return [
        *(f"{i}: 取得したが判定していない" for i in sorted(fetched - set(judged))),
        *(f"{i}: 取得していないのに判定がある" for i in judged if i not in fetched),
        *(f"{i}: 判定が重複している" for i, count in judged.items() if count > 1),
        *(problem for item in data["items"] for problem in find_item_problems(item)),
    ]


def append_text_row(sheet: Worksheet, values: list[str]) -> None:
    """メール由来の文字列が数式として実行されないよう、必ず文字列型で書く。"""
    row = sheet.max_row + 1
    for column, value in enumerate(values, start=1):
        cell = sheet.cell(row, column, value)
        cell.data_type = "s"
        cell.alignment = Alignment(wrap_text=True, vertical="top")


def write_workbook(data: dict[str, Any], out: Path) -> None:
    if out.exists():
        raise FileExistsError(f"既に存在するため上書きしません: {out}")
    order = list(IMPORTANCE_COLORS)
    items = sorted(data["items"], key=lambda i: (order.index(i["importance"]), i["deadline"] or NO_DEADLINE))
    book = Workbook()
    sheet = book.active
    sheet.title = "重要メール"
    sheet.append(HEADERS)
    for item in items:
        append_text_row(sheet, [item[key] for key, _, _ in COLUMNS])
        row = sheet.max_row
        sheet.cell(row, 1).fill = PatternFill("solid", fgColor=IMPORTANCE_COLORS[item["importance"]])
        link = sheet.cell(row, len(COLUMNS), "開く")
        link.hyperlink = item["url"]
        link.font = Font(color="0563C1", underline="single")
    for index, (_, _, width) in enumerate(COLUMNS):
        sheet.column_dimensions[chr(ord("A") + index)].width = width

    excluded = book.create_sheet("対象外")
    excluded.append(["件名", "差出人", "理由"])
    for entry in data["excluded"]:
        append_text_row(excluded, [entry.get("subject", ""), entry.get("sender", ""), entry.get("reason", "")])
    for column, width in zip("ABC", (60, 30, 30)):
        excluded.column_dimensions[column].width = width

    for each in book.worksheets:
        each.freeze_panes = "A2"
        each.auto_filter.ref = each.dimensions
        for cell in each[1]:
            cell.font = Font(bold=True)
    out.parent.mkdir(parents=True, exist_ok=True)
    book.save(out)


def main(argv: list[str]) -> int:
    if len(argv) != 3:
        print(__doc__, file=sys.stderr)
        return 2
    try:
        data = json.loads(Path(argv[1]).read_text(encoding="utf-8"))
        problems = find_problems(data)
        if problems:
            print("Excel を作りませんでした。判定を直してください。\n- " + "\n- ".join(problems), file=sys.stderr)
            return 1
        write_workbook(data, Path(argv[2]))
    except (OSError, KeyError, json.JSONDecodeError) as error:
        print(f"失敗: {type(error).__name__}: {error}", file=sys.stderr)
        return 1
    counts = Counter(item["importance"] for item in data["items"])
    summary = " / ".join(f"{level} {counts[level]}件" for level in IMPORTANCE_COLORS)
    print(f"{argv[2]}\n{summary} / 対象外 {len(data['excluded'])}件（取得 {len(data['fetched_ids'])}件）")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
