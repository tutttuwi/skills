import importlib.util
from pathlib import Path

import pytest
from openpyxl import load_workbook

SCRIPT = Path(__file__).parents[2] / "skills/in-progress/mail-digest/scripts/build_digest.py"
spec = importlib.util.spec_from_file_location("build_digest", SCRIPT)
digest = importlib.util.module_from_spec(spec)
spec.loader.exec_module(digest)


def item(thread_id="a1", **changes):
    base = {
        "thread_id": thread_id, "importance": "高", "action": "支払い", "deadline": "2026-12-28",
        "sender": "カード会社", "subject": "請求額のお知らせ", "summary": "引き落とし予定", "next_step": "残高を確認",
        "reply_draft": "", "date": "2026-12-23", "url": "https://mail.google.com/mail/x",
    }
    return {**base, **changes}


def payload(**changes):
    return {"fetched_ids": ["a1"], "items": [item()], "excluded": [], **changes}


def test_accepts_complete_payload():
    assert digest.find_problems(payload()) == []


def test_reports_thread_that_was_fetched_but_never_judged():
    problems = digest.find_problems(payload(fetched_ids=["a1", "b2"]))
    assert any("b2" in p for p in problems)


def test_excluded_thread_counts_as_judged():
    data = payload(fetched_ids=["a1", "b2"], excluded=[{"thread_id": "b2", "reason": "宣伝"}])
    assert digest.find_problems(data) == []


def test_reports_thread_that_was_never_fetched():
    assert digest.find_problems(payload(items=[item(), item("zz")]))


def test_reports_duplicate_judgement():
    assert digest.find_problems(payload(items=[item(), item()]))


@pytest.mark.parametrize("changes", [
    {"importance": "最高"}, {"action": "謎"}, {"deadline": "来週"}, {"url": "javascript:alert(1)"}, {"summary": ""},
])
def test_reports_invalid_field(changes):
    assert digest.find_problems(payload(items=[item(**changes)]))


def test_reports_missing_field():
    broken = {k: v for k, v in item().items() if k != "summary"}
    assert digest.find_problems(payload(items=[broken]))


def test_sorts_by_importance_then_deadline(tmp_path):
    data = payload(
        fetched_ids=["a", "b", "c"],
        items=[item("a", importance="低", subject="3番目"), item("b", deadline="", subject="2番目"), item("c", subject="1番目")],
    )
    out = tmp_path / "x.xlsx"
    digest.write_workbook(data, out)
    sheet = load_workbook(out)["重要メール"]
    column = digest.HEADERS.index("件名") + 1
    assert [sheet.cell(r, column).value for r in (2, 3, 4)] == ["1番目", "2番目", "3番目"]


def test_mail_text_is_never_stored_as_formula(tmp_path):
    out = tmp_path / "x.xlsx"
    digest.write_workbook(payload(items=[item(subject='=HYPERLINK("http://evil","x")')]), out)
    cell = load_workbook(out)["重要メール"].cell(2, digest.HEADERS.index("件名") + 1)
    assert cell.data_type == "s"


def test_refuses_to_overwrite(tmp_path):
    out = tmp_path / "x.xlsx"
    out.write_text("既存")
    with pytest.raises(FileExistsError):
        digest.write_workbook(payload(), out)
