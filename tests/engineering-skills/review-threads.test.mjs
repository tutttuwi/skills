// review-loop/scripts の行の対応づけ、入力の検証、gh / glab へ送る内容を確かめる。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { commentableLines, locate } from "../../skills/engineering/review-loop/scripts/lib/diff.mjs";
import {
  findingBody,
  markers,
  validateReview,
} from "../../skills/engineering/review-loop/scripts/lib/findings.mjs";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const CLI = at("../../skills/engineering/review-loop/scripts/review-threads.mjs");
const PATCH = "@@ -1,3 +1,4 @@\n a\n-b\n+B\n+C\n d\n@@ -20,2 +21,2 @@\n x\n+y\n\\ No newline at end of file";
const GITHUB_PR = "https://github.com/o/r/pull/7";
const GITLAB_MR = "https://gitlab.example.com/g/sub/p/-/merge_requests/7";
const FINDING = {
  id: "R1-01", path: "a.js", line: 3, severity: "Major", title: "境界値", body: "0 件で落ちる", decision: "auto",
};
const REVIEW = { round: 1, headSha: "sha1", summary: "概ね良い", findings: [FINDING] };
let dir;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "review-"));
  for (const cli of ["gh", "glab"]) symlinkSync(at("./fixtures/fake-cli.mjs"), join(dir, cli));
  writeFileSync(join(dir, "log"), "");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function run(args, routes) {
  writeFileSync(join(dir, "routes.json"), JSON.stringify(routes));
  const result = spawnSync("node", [CLI, ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      FAKE_ROUTES: join(dir, "routes.json"),
      FAKE_LOG: join(dir, "log"),
    },
  });
  const calls = readFileSync(join(dir, "log"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  return { ...result, writes: calls.filter((c) => c.method !== "GET" && !c.payload?.query?.startsWith("query")) };
}
function post(url, review, routes, ...extra) {
  writeFileSync(join(dir, "review.json"), JSON.stringify(review));
  return run(["post", "--pr", url, "--file", join(dir, "review.json"), ...extra], routes);
}

const pull = "repos/o/r/pulls/7";
const githubRoutes = ({ threads = [], reviews = [] } = {}) => ({
  [`GET ${pull}`]: { head: { sha: "sha1" } },
  [`GET ${pull}/files`]: [{ filename: "a.js", patch: PATCH }],
  [`GET ${pull}/reviews`]: reviews,
  "POST graphql": {
    data: { node: { comments: { nodes: [{ databaseId: 55 }] } }, repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: false }, nodes: threads } } } },
  },
});
const thread = (id, body, isResolved = false) => ({
  id, isResolved, isOutdated: false, path: "a.js", line: 3,
  comments: { nodes: [{ author: { login: "bot" }, body, url: "u", createdAt: "t" }] },
});
const mr = "projects/g%2Fsub%2Fp/merge_requests/7";
const gitlabRoutes = {
  [`GET ${mr}`]: { sha: "sha1", diff_refs: { base_sha: "b", start_sha: "s", head_sha: "sha1" } },
  [`GET ${mr}/diffs`]: [{ new_path: "a.js", old_path: "old.js", diff: PATCH }],
  [`GET ${mr}/notes`]: [],
  [`GET ${mr}/discussions`]: [],
};

test("コメントできる行は、追加行と変更のない行だけ", () => {
  const lines = commentableLines(PATCH);
  assert.deepEqual([...lines.keys()], [1, 2, 3, 4, 21, 22]);
  assert.deepEqual(lines.get(3), { hunk: 0, oldLine: null });
  assert.deepEqual(lines.get(4), { hunk: 0, oldLine: 3 });
});

test("指摘の付け先を、行・ファイル・差分の外に分ける", () => {
  const files = [{ path: "a.js", patch: PATCH }, { path: "big.js" }];
  assert.equal(locate({ path: "a.js", line: 3 }, files).kind, "line");
  assert.equal(locate({ path: "a.js", line: 10 }, files).kind, "file");
  assert.equal(locate({ path: "big.js", line: 1 }, files).kind, "file");
  assert.equal(locate({ path: "none.js", line: 1 }, files).kind, "outside");
  assert.equal(locate({ path: "a.js", startLine: 2, line: 3 }, files).startLine, 2);
  const acrossHunks = locate({ path: "a.js", startLine: 4, line: 21 }, files);
  assert.equal(acrossHunks.startLine, null);
  assert.equal(acrossHunks.isExact, false);
});

test("不正なレビュー結果は、理由を全部まとめて拒否する", () => {
  const bad = { ...FINDING, id: "x", severity: "High", decision: "human" };
  assert.throws(() => validateReview({ ...REVIEW, findings: [bad] }), (error) => {
    assert.match(error.message, /R1-01 の形式/);
    assert.match(error.message, /severity/);
    assert.match(error.message, /question/);
    return true;
  });
  assert.throws(() => validateReview({ ...REVIEW, findings: [FINDING, FINDING] }), /重複/);
});

test("修正案のコード内の囲みで表示が崩れない", () => {
  const body = findingBody({ ...FINDING, suggestion: "```js\n```" }, { kind: "line", isExact: true }, "suggestion");
  assert.match(body, /````suggestion\n```js\n```\n````/);
});

test("GitHub: サマリ 1 件と、指摘ごとのスレッドを投稿する", () => {
  const findings = [FINDING, { ...FINDING, id: "R1-02", line: 10 }, { ...FINDING, id: "R1-03", path: "none.js" }];
  const { status, stderr, writes } = post(GITHUB_PR, { ...REVIEW, findings }, githubRoutes());
  assert.equal(status, 0, stderr);
  assert.equal(writes.length, 3);
  const [review, fileLevel, outside] = writes.map((w) => w.payload);
  assert.equal(review.event, "COMMENT");
  assert.match(review.body, /サマリ/);
  assert.deepEqual(review.comments.map((c) => [c.path, c.line, c.side]), [["a.js", 3, "RIGHT"]]);
  assert.equal(fileLevel.subject_type, "file");
  assert.match(fileLevel.body, /a\.js:10/);
  assert.equal(outside.path, "a.js");
  assert.match(outside.body, /none\.js:3.*差分の外/);
});

test("GitHub: 再実行しても、投稿済みのサマリと指摘を重複させない", () => {
  const routes = githubRoutes({
    threads: [thread("T1", markers.finding("R1-01"))],
    reviews: [{ body: `対象コミット: sha1\n${markers.summary(1)}` }],
  });
  const second = { ...FINDING, id: "R1-02" };
  const { writes, stdout } = post(GITHUB_PR, { ...REVIEW, findings: [FINDING, second] }, routes);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].path, `${pull}/comments`);
  assert.deepEqual(JSON.parse(stdout).skipped, ["R1-01"]);
});

test("GitHub: 確認できた指摘だけ解決済みにする", () => {
  const routes = githubRoutes({ threads: [thread("T1", "x"), thread("T2", "y")] });
  const verified = [
    { threadId: "T1", status: "fixed", note: "確認" },
    { threadId: "T2", status: "not_fixed", note: "残っている" },
  ];
  const { writes, status, stderr } = post(GITHUB_PR, { ...REVIEW, round: 2, findings: [], verified }, routes);
  assert.equal(status, 0, stderr);
  const reply = `${pull}/comments/55/replies`;
  assert.deepEqual(writes.slice(1).map((w) => w.path), [reply, "graphql", reply]);
  assert.match(writes[2].payload.query, /resolveReviewThread/);
  assert.equal(writes[2].payload.variables.id, "T1");
});

test("GitHub: 解決する権限がなければ、返信は全部残し、解決できなかったスレッドを返す", () => {
  const routes = {
    ...githubRoutes({ threads: [thread("T1", "x"), thread("T2", "y")] }),
    "mutation error": "Resource not accessible by personal access token",
  };
  const verified = ["T1", "T2"].map((threadId) => ({ threadId, status: "fixed", note: "確認" }));
  const { writes, status, stdout, stderr } = post(GITHUB_PR, { ...REVIEW, round: 2, findings: [], verified }, routes);
  assert.equal(status, 0, stderr);
  assert.equal(writes.filter((w) => w.path.endsWith("/replies")).length, 2);
  assert.deepEqual(JSON.parse(stdout).unresolvable, ["T1", "T2"]);
});

test("GitHub: 権限以外の理由で解決に失敗したら、エラーにする", () => {
  const routes = { ...githubRoutes({ threads: [thread("T1", "x")] }), "mutation error": "Something went wrong" };
  const verified = [{ threadId: "T1", status: "fixed", note: "確認" }];
  const { status, stderr } = post(GITHUB_PR, { ...REVIEW, round: 2, findings: [], verified }, routes);
  assert.equal(status, 1);
  assert.match(stderr, /Something went wrong/);
});

test("GitHub: reply --resolve は、解決できなくても返信を残して結果を返す", () => {
  const routes = { ...githubRoutes(), "mutation error": "Resource not accessible by personal access token" };
  writeFileSync(join(dir, "body.md"), "採用しない理由");
  const args = ["reply", "--pr", GITHUB_PR, "--thread", "T1", "--body-file", join(dir, "body.md"), "--resolve"];
  const { status, stdout, stderr } = run(args, routes);
  assert.equal(status, 0, stderr);
  assert.deepEqual(JSON.parse(stdout), { replied: "T1", resolved: false });
});

test("レビュー後にコミットが増えていたら、何も投稿しない", () => {
  const { status, stderr, writes } = post(GITHUB_PR, { ...REVIEW, headSha: "old" }, githubRoutes());
  assert.equal(status, 1);
  assert.match(stderr, /レビューし直して/);
  assert.equal(writes.length, 0);
});

test("--dry-run と、存在しないスレッドの確認では、何も投稿しない", () => {
  assert.equal(post(GITHUB_PR, REVIEW, githubRoutes(), "--dry-run").writes.length, 0);
  const verified = [{ threadId: "none", status: "fixed", note: "n" }];
  const { stderr, writes } = post(GITHUB_PR, { ...REVIEW, verified }, githubRoutes());
  assert.match(stderr, /存在しないスレッド/);
  assert.equal(writes.length, 0);
});

test("GitLab: サマリはノート、指摘は位置つきのディスカッションにする", () => {
  const findings = [
    { ...FINDING, startLine: 2, suggestion: "z" },
    { ...FINDING, id: "R1-02", line: 4 },
    { ...FINDING, id: "R1-03", path: "none.js" },
  ];
  const { status, stderr, writes } = post(GITLAB_MR, { ...REVIEW, findings }, gitlabRoutes);
  assert.equal(status, 0, stderr);
  assert.deepEqual(writes.map((w) => w.path), [`${mr}/notes`, ...Array(3).fill(`${mr}/discussions`)]);
  const [, added, unchanged, outside] = writes.map((w) => w.payload);
  assert.equal(added.position.new_line, 3);
  assert.equal(added.position.old_line, undefined);
  assert.equal(added.position.old_path, "old.js");
  assert.match(added.body, /suggestion:-1\+0/);
  assert.equal(unchanged.position.old_line, 3);
  assert.equal(outside.position, undefined);
});

test("list は、指摘 0 件の回も数えて次の回数を返す", () => {
  const routes = githubRoutes({
    threads: [thread("T1", markers.finding("R1-01"))],
    reviews: [{ body: `対象コミット: old\n${markers.summary(2)}` }, { body: null }],
  });
  const { stdout } = run(["list", "--pr", GITHUB_PR], routes);
  const { nextRound, summaries, threads } = JSON.parse(stdout);
  assert.deepEqual([nextRound, summaries, threads.length], [3, [{ round: 2, headSha: "old" }], 1]);
});

test("別のコミットで使った回数は拒否し、次の回数を示す", () => {
  const routes = githubRoutes({ reviews: [{ body: `対象コミット: old\n${markers.summary(1)}` }] });
  const { status, stderr, writes } = post(GITHUB_PR, REVIEW, routes);
  assert.equal(status, 1);
  assert.match(stderr, /round を 2 に/);
  assert.equal(writes.length, 0);
});

test("省略可の項目が null でも投稿でき、型が違えば投稿前に拒否する", () => {
  const nulls = { ...FINDING, suggestion: null, category: null, checkId: null, startLine: null };
  const posted = post(GITLAB_MR, { ...REVIEW, findings: [nulls], verified: null }, gitlabRoutes);
  assert.equal(posted.status, 0, posted.stderr);
  assert.doesNotMatch(posted.writes[1].payload.body, /修正案|null/);
  const empty = post(GITLAB_MR, { ...REVIEW, findings: [{ ...FINDING, suggestion: "" }] }, gitlabRoutes);
  assert.doesNotMatch(empty.writes.at(-1).payload.body, /修正案/);
  assert.throws(() => validateReview({ ...REVIEW, findings: [{ ...FINDING, suggestion: 1 }] }), /suggestion/);
  assert.throws(() => validateReview({ ...REVIEW, verified: { threadId: "T" } }), /verified は配列/);
});

test("公開しない指摘は、内容を投稿せず件数だけを返す", () => {
  const confidential = [{ title: "秘密の脆弱性", body: "詳細" }];
  const { stdout, writes } = post(GITHUB_PR, { ...REVIEW, confidential }, githubRoutes());
  assert.equal(JSON.parse(stdout).confidential, 1);
  assert.doesNotMatch(JSON.stringify(writes), /脆弱性/);
});

test("GitHub: 送信していないレビューが残っていれば、触らずに知らせる", () => {
  const routes = githubRoutes({ reviews: [{ body: "", state: "PENDING", html_url: "https://example.com/r" }] });
  const { status, stderr, writes } = post(GITHUB_PR, REVIEW, routes);
  assert.equal(status, 1);
  assert.match(stderr, /送信していないレビュー.*example\.com/);
  assert.equal(writes.length, 0);
});

test("本文に引用された目印を、投稿済みの指摘やサマリと取り違えない", () => {
  const quoting = `引用: ${markers.finding("R1-01")} と ${markers.finding("R9-01")}\n\n${markers.finding("R1-02")}\n`;
  const human = `この目印は何? ${markers.finding("R1-01")} を見て`;
  const routes = githubRoutes({
    threads: [thread("T1", quoting), thread("T2", human)],
    reviews: [{ body: `${markers.summary(8)} について` }],
  });
  const listed = JSON.parse(run(["list", "--pr", GITHUB_PR], routes).stdout);
  assert.deepEqual(listed.threads.map((t) => t.findingId), ["R1-02", null]);
  assert.equal(listed.nextRound, 2);
  assert.deepEqual(JSON.parse(post(GITHUB_PR, REVIEW, routes).stdout).skipped, []);
});
