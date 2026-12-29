import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const skill = join(dirname(fileURLToPath(import.meta.url)), "../../skills/in-progress/pr-write");

function check(body, { host = "github", template, templateName = "template.md" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "pr-write-"));
  try {
    const args = [join(skill, "scripts/check-body.mjs"), join(dir, "body.md"), "--host", host];
    writeFileSync(join(dir, "body.md"), body);
    if (template !== undefined) {
      writeFileSync(join(dir, templateName), template);
      args.push("--template", join(dir, templateName));
    }
    const { status, stdout, stderr } = spawnSync(process.execPath, args, { encoding: "utf8" });
    return { status, out: stdout + stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const clean = (body, options) => {
  const { status, out } = check(body, options);
  assert.equal(status, 0, out);
  assert.match(out, /誤り 0 件、注意 0 件/);
};
const rejects = (body, pattern, options) => {
  const { status, out } = check(body, options);
  assert.equal(status, 1, out);
  assert.match(out, pattern);
};
const warns = (body, pattern, options) => {
  const { status, out } = check(body, options);
  assert.equal(status, 0, out);
  assert.match(out, pattern);
};

const TEMPLATE = `---
name: PR
---

# 変更

## 概要

<!-- 何を変えたか -->

## 影響

- (影響 1)

## 確認

- [ ] テストを足した
- [ ] 文書を直した
`;

test("書き方の資料にある「直した後」の例は、誤りも注意も出ない", () => {
  const text = readFileSync(join(skill, "references/writing.md"), "utf8");
  clean(text.match(/直した後:\n\n```markdown\n([\s\S]*?)\n```/)[1]);
});

test("図の資料にある例は、誤りも注意も出ない", () => {
  const text = readFileSync(join(skill, "references/diagrams.md"), "utf8");
  clean(text.match(/````markdown\n([\s\S]*?)\n````/)[1]);
});

test("秘密情報と手元のパスを、コードの中でも見つける。秘密の値は表示しない", () => {
  const secret = `ghp_${"a1".repeat(18)}`;
  const { status, out } = check(`概要です。\n\n\`\`\`\nexport T=${secret}\ncd /Users/someone/app\n\`\`\`\n`);
  assert.equal(status, 1);
  assert.match(out, /秘密情報.*4 行目/);
  assert.match(out, /手元のパス.*5 行目/);
  assert.ok(!out.includes(secret));
  clean("手元のパス `/Users/...` は書かない。");
});

test("書きかけの箇所と、表示から消えるタグを見つける", () => {
  rejects("<困っていたこと> を直す。", /書きかけ.*<困っていたこと>/);
  rejects("%{all_commits}", /書きかけ/);
  rejects("戻り値を List<User> にする。", /消えます.*<User>/);
  clean("戻り値を `List<User>` にする。詳しくは <https://example.com> を見る。<br>次の行。");
  clean("<details>\n<summary>ログ</summary>\n\n細かい内容です。\n\n</details>");
});

test("テンプレートの見出し、順番、チェック項目がそろっているかを調べる", () => {
  const good = "# 変更\n\n## 概要\n\n直した。\n\n## 影響\n\nなし。\n\n## 確認\n\n- [x] テストを足した（3 件）\n- [ ] 文書を直した\n";
  clean(good, { template: TEMPLATE });
  rejects(good.replace("## 影響\n\nなし。\n\n", ""), /見出しがありません.*影響/, { template: TEMPLATE });
  rejects(good.replace("- [ ] 文書を直した\n", ""), /チェック項目がありません.*文書を直した/, { template: TEMPLATE });
  const swapped = good.replace("## 概要", "## X").replace("## 影響", "## 概要").replace("## X", "## 影響");
  rejects(swapped, /順番/, { template: TEMPLATE });
  warns(good.replace("なし。", "- (影響 1)"), /そのまま残っています.*影響 1/, { template: TEMPLATE });
});

test("中身のない見出しを知らせる。コメントだけでも空とみなす", () => {
  warns("## 概要\n\n<!-- 何を変えたか -->\n\n## 確認\n\n確かめた。", /中身が空です.*概要/);
  clean("## 概要\n\n### 背景\n\n直した。\n\n## 手順\n\n```\nnpm test\n```\n\n## 名前\n\n`app`\n");
});

test("説明のない略語を知らせる", () => {
  warns("RBS の SLO を守る。", /説明のない略語.*RBS、SLO/);
  clean("RBS（返品の受付システム）を直す。RBS は止めない。");
  clean("守ると決めた稼働率（SLO）を守る。");
  clean("RBS を直す。\n\n| 用語 | 意味 |\n| --- | --- |\n| RBS | 返品の受付システム |");
  clean("API と URL を直す。`RBS_URL` と ABC-123 と https://example.com/RBS と [資料](https://example.com/SLO) を見る。");
});

test("番号や、長いコードを含む文は知らせない", () => {
  clean("見本 D08、F15 を直す。");
  warns("P95 を下げる。", /P95/);
  clean(`設定の \`${"x".repeat(120)}\` を直す。`);
});

test("改行の扱いの違いを、投稿先に合わせて知らせる", () => {
  const wrapped = "返品が二重に登録される不具合を\n直しました。";
  const separate = "不具合を直しました。\n設定は変わりません。";
  warns(wrapped, /文の途中で改行/);
  clean(separate);
  clean(wrapped, { host: "gitlab" });
  warns(separate, /つながって表示/, { host: "gitlab" });
  clean("不具合を直しました。\\\n設定は変わりません。", { host: "gitlab" });
  clean("- 一つ目\n- 二つ目\n\n1. 三つ目\n2. 四つ目", { host: "gitlab" });
  // Forgejo は GitHub と同じく、改行 1 つで改行される
  warns(wrapped, /文の途中で改行/, { host: "forgejo" });
  clean(separate, { host: "forgejo" });
});

test("知らない投稿先は、使い方を示して 2 で終わる", () => {
  const { status, out } = check("直した。", { host: "bitbucket" });
  assert.equal(status, 2);
  assert.match(out, /github\|gitlab\|forgejo/);
});

test("フォーム形式 (YAML) のテンプレートは、書き直し方を示して 2 で終わる", () => {
  const template = "name: 変更\n# 必須\nbody:\n  - type: textarea\n    attributes:\n      label: 概要\n";
  for (const templateName of ["pull_request_template.yaml", "pull_request_template.YML"]) {
    const { status, out } = check("## 概要\n\n直した。", { host: "forgejo", template, templateName });
    assert.equal(status, 2, out);
    assert.match(out, /フォーム形式.*### /);
  }
});

test("Forgejo のトークンを見つけ、コミットの番号は拒まない", () => {
  const hex = "0123456789abcdef".repeat(3).slice(0, 40);
  const { status, out } = check(`\`Authorization: token ${hex}\` を付ける。`, { host: "forgejo" });
  assert.equal(status, 1, out);
  assert.match(out, /秘密情報/);
  assert.ok(!out.includes(hex));
  clean(`${hex} で直した。`, { host: "forgejo" });
});

test("長すぎる文、段落、本文を知らせる。畳んだ部分は数えない", () => {
  warns(`${"長い文".repeat(40)}。`, /一文が長すぎます/);
  warns("短い文です。".repeat(50), /段落が長すぎます/);
  const long = Array.from({ length: 200 }, () => "同じくらいの長さの文です。").join("\n\n");
  warns(long, /本文が長すぎます/);
  clean(`概要です。\n\n<details>\n<summary>経緯</summary>\n\n${long}\n\n</details>`);
});

test("手元の画像、説明のない図、多すぎる図を知らせる", () => {
  const diagram = '```mermaid\nflowchart TD\n  A["受付"] --> B["登録"]\n```\n';
  warns("変更後の画面です。\n\n![画面](./after.png)", /手元の画像.*after\.png/);
  clean("変更後の画面です。\n\n![画面](https://example.com/after.png)");
  warns(`## 流れ\n\n${diagram}`, /図の直前/);
  clean(`登録までの流れです。\n\n${diagram}`);
  warns(`流れです。\n\n${diagram}\n次です。\n\n${diagram}\n次です。\n\n${diagram}`, /図が 3 個/);
});

test("流れ図の箱の文字が、GitHub で途中から折り返されるときに知らせる", () => {
  const flow = (label) => `流れです。\n\n\`\`\`mermaid\nflowchart TD\n  A["${label}"] -- "とても長い矢印の説明です" --> B["登録"]\n\`\`\`\n`;
  warns(flow("本文と図を調べる"), /箱の文字.*本文と図を調べる/);
  clean(flow("本文と図を<br>調べる"));
  // 英単語は空白で折り返されるので、途中で切れない
  clean(flow("create the pull request"));
  clean(flow("本文と図を<br>調べる").replace("flowchart TD", "sequenceDiagram"));
});

test("空の本文と、誤った使い方を拒む", () => {
  rejects("\n \n", /本文が空/);
  assert.equal(check("x", { host: "bitbucket" }).status, 2);
});

test("手元のパスを見つけ、ソースのパスや URL は拒まない", () => {
  for (const path of ["/Volumes/SSD/dev/app", "/var/folders/ab/x/T/body.md", "/private/tmp/work", "C:\\Users\\taro\\app"]) {
    rejects(`\`${path}\` で確かめた。`, /手元のパス/);
  }
  clean("`src/pages/Users/index.tsx` と https://example.com/api/Users/list を直す。");
  // コンテナの中のパスかもしれないので、止めずに知らせる
  warns("`/home/node/app` に置く。", /手元のパスなら/);
});

test("不等号を含む普通の文は、書きかけとみなさない", () => {
  clean("応答は a <= b かつ c > d のとき返す。");
  clean("目標は <200ms で、超過は >1s です。");
});

test("テンプレートの見出しと項目にある記入の説明は、消してよい", () => {
  const template = "## 概要 <!-- 必須 -->\n\n## 確認\n\n- [ ] テストを足した <!-- 該当すれば -->\n";
  clean("## 概要\n\n直した。\n\n## 確認\n\n- [x] テストを足した\n", { template });
});

test("コードとして書いた記号のあとも、続けて調べる", () => {
  const rest = "\n\n## 確認\n\n<確かめたこと>\n";
  for (const first of ["`<!--` の扱いを直す。", "```npm test``` を直した。", "<!-- `メモ -->概要です。"]) {
    const { status, out } = check(`## 概要\n\n${first}${rest}`, { template: "## 概要\n\n## 確認\n" });
    assert.equal(status, 1, out);
    assert.match(out, /書きかけ.*<確かめたこと>/);
    assert.match(out, /誤り 1 件/);
  }
});

test("テンプレートとして使えないファイルを、合格にしない", () => {
  const json = check("好きに書いた。", { template: '[{"filename": "a.md", "body": "## 概要"}]' });
  assert.equal(json.status, 2);
  assert.match(json.out, /JSON/);
  warns("好きに書いた。", /見出しもチェック項目もありません/, { template: "変更の内容を書いてください\n" });
});

test("同じ見出しが 2 回あるテンプレートで、片方を消したら知らせる", () => {
  const template = "## 画面\n\n### 変更点\n\n## API\n\n### 変更点\n";
  const good = "## 画面\n\n### 変更点\n\n直した。\n\n## API\n\n### 変更点\n\nなし。\n";
  clean(good, { template });
  rejects(good.replace("### 変更点\n\nなし。", "なし。"), /見出しがありません.*変更点/, { template });
});

test("箇条書き、引用、コードで終わる行でも、文の途中の改行を知らせる", () => {
  warns("- 二重に登録される不具合を\n  直しました。", /文の途中で改行.*1 行目/);
  warns("> 二重に登録される不具合を\n> 直しました。", /文の途中で改行/);
  warns("理由は設定の `timeout`\nが短いためです。", /文の途中で改行/);
  clean("> [!NOTE]\n> 設定は変わりません。\n\n- 一つ目\n  - 二つ目");
});

test("改行が CRLF でも、同じように調べる", () => {
  const template = "---\nname: x\n# 自動で付ける\n---\n\n## 概要\n".replaceAll("\n", "\r\n");
  clean("## 概要\r\n\r\n直した。\r\n", { template });
});
