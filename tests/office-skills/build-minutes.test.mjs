import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const script = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../skills/in-progress/meeting-minutes/scripts/build_minutes.mjs",
);

const SOURCE = `田中: 決済画面は来月リリースにしましょう。
佐藤: 了解です。テスト項目は私が
来週の金曜までに作ります。
田中: 料金の改定はもう少し検討したいです。
`;

const MINUTES = {
  title: "定例会議",
  date: "2026-12-28",
  place: "",
  attendees: ["田中", "佐藤"],
  summary: ["決済画面を来月リリースする"],
  topics: [
    { title: "決済画面", points: [{ text: "来月に出す", quote: "決済画面は来月リリースにしましょう" }] },
  ],
  decisions: [{ text: "決済画面を来月リリースする", quote: "決済画面は来月リリースにしましょう" }],
  todos: [
    { task: "見積もり", owner: "", due: "", due_text: "", quote: "料金の改定はもう少し検討したいです" },
    {
      task: "テスト項目 | 作成",
      owner: "佐藤",
      due: "2027-01-08",
      due_text: "来週の金曜",
      quote: "テスト項目は私が来週の金曜までに作ります",
    },
  ],
  open_items: [{ text: "料金の改定", quote: "料金の改定はもう少し検討したいです" }],
  uncertain: [],
};

function build(t, changes = {}, source = SOURCE) {
  const dir = mkdtempSync(join(tmpdir(), "meeting-minutes-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const [json, text, out] = ["minutes.json", "source.txt", "minutes.md"].map((f) => join(dir, f));
  writeFileSync(json, typeof changes === "string" ? changes : JSON.stringify({ ...MINUTES, ...changes }));
  writeFileSync(text, source);
  const result = spawnSync("node", [script, json, text, out], { encoding: "utf8" });
  return { ...result, markdown: existsSync(out) ? readFileSync(out, "utf8") : null };
}

function assertRejected(result, pattern) {
  assert.equal(result.status, 1);
  assert.match(result.stderr, pattern);
  assert.equal(result.markdown, null, "誤りがあるときは議事録を書き出さない");
}

const todo = (changes) => ({ todos: [{ ...MINUTES.todos[1], ...changes }] });

test("議事録を書き出し、TODO を期限順に並べ、空欄を未定にする", (t) => {
  const { status, stderr, markdown } = build(t);
  assert.equal(status, 0, stderr);
  assert.match(markdown, /^# 定例会議\n/);
  assert.match(markdown, /- 日時: 2026-12-28\n- 出席: 田中、佐藤\n/);
  assert.match(markdown, /\| 1 \| テスト項目 \\\| 作成 \| 佐藤 \| 2027-01-08 \(来週の金曜\) \|\n\| 2 \| 見積もり \| 未定 \| 未定 \|/);
  assert.doesNotMatch(markdown, /場所|確認が必要な箇所/);
});

test("決定事項や TODO がなければ「なし」と書く", (t) => {
  const { markdown } = build(t, { decisions: [], todos: [] });
  assert.match(markdown, /## 決定事項\n\nなし\n/);
  assert.match(markdown, /## TODO\n\nなし\n/);
});

test("原文にない引用を拒む", (t) => {
  assertRejected(
    build(t, { decisions: [{ text: "x", quote: "決済画面は今月リリースにしましょう" }] }),
    /decisions\[0\].*原文に見つかりません/,
  );
});

test("短すぎる引用と空の引用を拒む", (t) => {
  assertRejected(build(t, { decisions: [{ text: "x", quote: "了解です" }] }), /decisions\[0\]/);
  assertRejected(build(t, { open_items: [{ text: "x", quote: "" }] }), /open_items\[0\]/);
});

test("名簿にない担当を拒み、原文や名前の一部とは一致させない", (t) => {
  assertRejected(build(t, todo({ owner: "佐藤、鈴木" })), /todos\[0\].*鈴木/);
  for (const owner of ["私", "田", "テスト項目", "中佐"]) {
    assertRejected(build(t, todo({ owner })), /todos\[0\].*担当/);
  }
});

test("敬称の違いと、others に書いた出席者以外の担当は認める", (t) => {
  const { status, stderr, markdown } = build(t, { ...todo({ owner: "佐藤さん、法務" }), others: ["法務"] });
  assert.equal(status, 0, stderr);
  assert.match(markdown, /- 出席者以外の担当: 法務/);
});

test("実在しない日付、会議より前の期限、根拠のない期限を拒む", (t) => {
  assertRejected(build(t, { date: "2026-02-30" }), /date/);
  assertRejected(build(t, todo({ due: "2027-02-30" })), /due/);
  assertRejected(build(t, todo({ due: "2026-12-01" })), /会議の日より前/);
  assertRejected(build(t, todo({ due_text: "" })), /due_text/);
  assertRejected(build(t, todo({ due_text: "再来週" })), /due_text/);
});

test("項目の抜けと壊れた JSON を拒む", (t) => {
  assertRejected(build(t, { decisions: undefined }), /decisions/);
  assertRejected(build(t, { attendees: "田中" }), /attendees/);
  assertRejected(build(t, { todos: [null] }), /todos\[0\]/);
  assertRejected(build(t, "{"), /JSON/);
  assertRejected(build(t, "null"), /JSON/);
});

test("字幕ファイルの時刻と番号をまたぐ引用を照合できる", (t) => {
  const vtt = `WEBVTT

1
00:00:01.000 --> 00:00:03.000
<v 田中>決済画面は来月

2
00:00:03.000 --> 00:00:05.000
リリースにしましょう</v>

3
00:00:05.000 --> 00:00:09.000
<v 佐藤>テスト項目は私が来週の金曜までに作ります。料金の改定はもう少し検討したいです</v>
`;
  const { status, stderr } = build(t, {}, vtt);
  assert.equal(status, 0, stderr);
});

test("いろいろな形の字幕でも、キューをまたぐ引用を照合できる", (t) => {
  const quotes = {
    decisions: [{ text: "x", quote: "決済画面は来月リリースにしましょう" }],
    topics: [], todos: [], open_items: [],
  };
  const sources = {
    "数字でないキュー ID": "WEBVTT\n\n3f2a-11/7-0\n00:01.000 --> 00:03.000\n決済画面は来月\n\n3f2a-11/7-1\n00:03.000 --> 00:05.000 align:start\nリリースにしましょう\n",
    "話者の接頭辞": "WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.000\n田中 太郎: 決済画面は来月\n\n2\n00:00:03.000 --> 00:00:05.000\n田中 太郎: リリースにしましょう\n",
    "NOTE のブロック": "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n決済画面は来月\n\nNOTE\n途中のメモ\n\n00:00:03.000 --> 00:00:05.000\nリリースにしましょう\n",
    "BOM と CRLF の SRT": "\uFEFF1\r\n00:00:01,000 --> 00:00:03,000\r\n決済画面は来月\r\n\r\n2\r\n00:00:03,000 --> 00:00:05,000\r\nリリースにしましょう\r\n",
  };
  for (const [name, source] of Object.entries(sources)) {
    const { status, stderr } = build(t, quotes, source);
    assert.equal(status, 0, `${name}: ${stderr}`);
  }
});

test("話者名だけの引用を拒む", (t) => {
  const source = `Speaker 1: はい\n${SOURCE}`;
  assertRejected(build(t, { decisions: [{ text: "x", quote: "Speaker 1:" }] }, source), /decisions\[0\]/);
});

test("期限の言い方は、その TODO の引用か due_quote の中にあるものだけ認める", (t) => {
  const away = { quote: "料金の改定はもう少し検討したいです" };
  assertRejected(build(t, todo(away)), /due_text/);
  const { status, stderr } = build(t, todo({ ...away, due_quote: "来週の金曜までに作ります" }));
  assert.equal(status, 0, stderr);
  assertRejected(build(t, todo({ ...away, due_quote: "来週の金曜までに出します" })), /due_quote/);
});

test("照合に失敗したら、前回の議事録が古いことを知らせる", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "meeting-minutes-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const [json, text, out] = ["minutes.json", "source.txt", "minutes.md"].map((f) => join(dir, f));
  writeFileSync(json, JSON.stringify({ ...MINUTES, title: "" }));
  writeFileSync(text, SOURCE);
  writeFileSync(out, "前回の議事録");
  const { status, stderr } = spawnSync("node", [script, json, text, out], { encoding: "utf8" });
  assert.equal(status, 1);
  assert.match(stderr, /前回のまま/);
  assert.equal(readFileSync(out, "utf8"), "前回の議事録");
});
