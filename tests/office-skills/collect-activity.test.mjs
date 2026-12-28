import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const script = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../skills/in-progress/work-report/scripts/collect_activity.mjs",
);
const ME = { name: "Me", email: "me@example.com" };
const OTHER = { name: "Other", email: "other@example.com" };

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), "work-report-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function git(cwd, args, env = {}) {
  // 手元の Git 設定 (署名、フックなど) に結果が左右されないようにする
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", ...env },
  });
}

function initRepo(dir) {
  mkdirSync(dir, { recursive: true });
  git(dir, ["init", "-q", "-b", "main"]);
  git(dir, ["config", "user.name", ME.name]);
  git(dir, ["config", "user.email", ME.email]);
  return dir;
}

function commit(dir, subject, authored, { who = ME, committed = authored } = {}) {
  git(dir, ["commit", "-q", "--allow-empty", "-m", subject], {
    GIT_AUTHOR_NAME: who.name,
    GIT_AUTHOR_EMAIL: who.email,
    GIT_COMMITTER_NAME: who.name,
    GIT_COMMITTER_EMAIL: who.email,
    GIT_AUTHOR_DATE: authored,
    GIT_COMMITTER_DATE: committed,
  });
}

function run(...args) {
  const result = spawnSync("node", [script, "--today", "2026-12-23", ...args], { encoding: "utf8" });
  return { ...result, json: result.status === 0 ? JSON.parse(result.stdout) : null };
}

const subjects = (repo) => repo.commits.map((c) => c.subject);

test("期間の指定を日付に直す", () => {
  const cases = {
    today: ["2026-12-23", "2026-12-23"],
    "this-week": ["2026-12-21", "2026-12-23"],
    "last-week": ["2026-12-14", "2026-12-20"],
    "this-month": ["2026-12-01", "2026-12-23"],
    "last-month": ["2026-11-01", "2026-11-30"],
    "2026-12-01..2026-12-05": ["2026-12-01", "2026-12-05"],
  };
  for (const [period, [start, end]] of Object.entries(cases)) {
    assert.deepEqual(run("--period", period).json.period, { start, end }, period);
  }
});

test("年と週をまたぐ期間を正しく求める", () => {
  const at = (today, period) =>
    JSON.parse(execFileSync("node", [script, "--today", today, "--period", period], { encoding: "utf8" })).period;
  assert.deepEqual(at("2027-01-03", "this-week"), { start: "2026-12-28", end: "2027-01-03" });
  assert.deepEqual(at("2027-01-31", "last-month"), { start: "2026-12-01", end: "2026-12-31" });
});

test("誤った引数は理由を出して止まる", () => {
  for (const args of [
    ["--period", "someday"],
    ["--period", "2026-02-30..2026-03-01"],
    ["--period", "2026-12-05..2026-12-01"],
    ["--unknown", "x"],
    ["--repo"],
  ]) {
    const result = run(...args);
    assert.equal(result.status, 1, args.join(" "));
    assert.match(result.stderr, /^error: /);
  }
});

test("日本時間の日付で、期間内の自分のコミットだけを拾う", (t) => {
  const repo = initRepo(join(tempDir(t), "app"));
  commit(repo, "前の週の日曜 23:59 JST", "2026-12-20T14:59:59Z");
  commit(repo, "月曜 0:00 JST", "2026-12-20T15:00:00Z");
  commit(repo, "他の人", "2026-12-21T03:00:00Z", { who: OTHER });
  commit(repo, "翌日", "2026-12-23T15:00:00Z");

  const [found] = run("--period", "this-week", "--repo", repo).json.repos;

  assert.deepEqual(subjects(found), ["月曜 0:00 JST"]);
  assert.equal(found.commits[0].date, "2026-12-21");
  assert.deepEqual(found.other_authors, [{ name: "Other", count: 1 }]);
});

test("--author の名義を user.email に加えて自分のものにする", (t) => {
  const repo = initRepo(join(tempDir(t), "app"));
  commit(repo, "別名義", "2026-12-21T03:00:00Z", { who: OTHER });
  commit(repo, "本人", "2026-12-21T04:00:00Z");

  const [found] = run("--repo", repo, "--author", "OTHER@example.com").json.repos;

  assert.deepEqual(subjects(found), ["別名義", "本人"]);
});

test("未マージのブランチを含め、rebase の重複と stash は除く", (t) => {
  const repo = initRepo(join(tempDir(t), "app"));
  commit(repo, "土台", "2026-12-01T03:00:00Z");
  git(repo, ["checkout", "-q", "-b", "old"]);
  commit(repo, "作業", "2026-12-21T03:00:00Z");
  git(repo, ["checkout", "-q", "main"]);
  commit(repo, "作業", "2026-12-21T03:00:00Z", { committed: "2026-12-22T03:00:00Z" });
  writeFileSync(join(repo, "a.txt"), "a");
  git(repo, ["add", "a.txt"]);
  git(repo, ["stash", "-q"], {
    GIT_AUTHOR_DATE: "2026-12-22T03:00:00Z",
    GIT_COMMITTER_DATE: "2026-12-22T03:00:00Z",
  });
  git(repo, ["checkout", "-q", "-b", "wip"]);
  commit(repo, "途中の作業", "2026-12-22T04:00:00Z");
  git(repo, ["checkout", "-q", "main"]);

  const [found] = run("--repo", repo).json.repos;

  assert.deepEqual(subjects(found), ["作業", "途中の作業"]);
  // rebase 前ではなく、新しいほうのハッシュを返す
  const rebased = git(repo, ["log", "-1", "--format=%H", "main"]).trim();
  assert.ok(rebased.startsWith(found.commits[0].hash));
});

test("--root の下からリポジトリを探し、動きのないものは省く", (t) => {
  const root = tempDir(t);
  commit(initRepo(join(root, "group/active")), "作業", "2026-12-21T03:00:00Z");
  commit(initRepo(join(root, "quiet")), "昔の作業", "2026-01-01T03:00:00Z");
  commit(initRepo(join(root, "node_modules/dep")), "依存", "2026-12-21T03:00:00Z");
  initRepo(join(root, "empty"));

  const { repos, warnings } = run("--root", root).json;

  assert.deepEqual(repos.map((r) => r.name), ["active"]);
  assert.deepEqual(warnings, []);
});

test("読めない場所は黙って飛ばさず warnings に出す", (t) => {
  const dir = tempDir(t);
  const { warnings } = run("--repo", dir, "--root", join(dir, "x"), "--tasks", join(dir, "y")).json;
  assert.equal(warnings.length, 3);
});

test("タスクノートの対応記録から、期間内の記録だけを拾う", (t) => {
  const tasks = tempDir(t);
  writeFileSync(
    join(tasks, "請求画面.md"),
    [
      "---", "title: 請求画面", "---", "### 2026-12-21 節の外", "",
      "## 対応記録", "",
      "### 2026-12-01 古い記録", "古い本文", "",
      "### 2026-12-22 税計算を直した", "**結論**: 直した", "",
      "```markdown", "### 2026-12-22 例の中", "```", "",
      "#### 学び", "- 端数", "",
      "## 別の節", "### 2026-12-22 これも節の外",
    ].join("\n"),
  );

  const { tasks: found } = run("--tasks", tasks).json;

  assert.equal(found.length, 1);
  assert.equal(found[0].note, "請求画面");
  assert.equal(found[0].date, "2026-12-22");
  assert.equal(found[0].summary, "税計算を直した");
  assert.match(found[0].body, /結論[\s\S]*例の中[\s\S]*端数$/);
});

test("worktree、サブディレクトリ、複製があっても同じコミットを二度数えない", (t) => {
  const root = tempDir(t);
  const app = initRepo(join(root, "app"));
  commit(app, "作業", "2026-12-21T03:00:00Z");
  commit(app, "他の人", "2026-12-21T04:00:00Z", { who: OTHER });
  mkdirSync(join(app, "sub"));
  git(app, ["worktree", "add", "-q", "-b", "wt", join(root, "wt")]);
  git(root, ["clone", "-q", app, join(root, "copy")]);
  git(join(root, "copy"), ["config", "user.email", ME.email]);
  commit(join(root, "copy"), "複製だけの作業", "2026-12-22T03:00:00Z");

  const { repos } = run("--repo", app, "--repo", join(app, "sub"), "--repo", join(root, "wt"), "--root", root).json;

  assert.deepEqual(repos.map((r) => [r.name, subjects(r)]), [
    ["app", ["作業"]],
    ["copy", ["複製だけの作業"]],
  ]);
  assert.deepEqual(repos.map((r) => r.other_authors), [[{ name: "Other", count: 1 }], []]);
});

test("署名の表示を有効にした設定でも読める", (t) => {
  const repo = initRepo(join(tempDir(t), "app"));
  const key = join(dirname(repo), "key");
  execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", key]);
  for (const [name, value] of [["gpg.format", "ssh"], ["user.signingkey", key], ["commit.gpgsign", "true"], ["log.showSignature", "true"]]) {
    git(repo, ["config", name, value]);
  }
  commit(repo, "署名つき", "2026-12-21T03:00:00Z");
  assert.deepEqual(subjects(run("--repo", repo).json.repos[0]), ["署名つき"]);
});

test("読めないディレクトリがあっても、残りを集めて warnings に出す", { skip: process.getuid?.() === 0 }, (t) => {
  const root = tempDir(t);
  commit(initRepo(join(root, "app")), "作業", "2026-12-21T03:00:00Z");
  writeFileSync(join(root, "n.md"), "## 対応記録\n\n### 2026-12-22 記録\n");
  const locked = join(root, "locked");
  mkdirSync(locked);
  chmodSync(locked, 0o000);
  t.after(() => existsSync(locked) && chmodSync(locked, 0o700));

  const { json, stderr } = run("--root", root, "--tasks", root);
  chmodSync(locked, 0o700);

  assert.ok(json, stderr);
  assert.equal(json.repos.length, 1);
  assert.equal(json.tasks.length, 1);
  assert.equal(json.warnings.filter((w) => w.includes(locked)).length, 2);
});

test("入れ子のコードブロックで記録を取り違えず、隠しディレクトリのノートは見ない", (t) => {
  const tasks = tempDir(t);
  const note = ["## 対応記録", "### 2026-12-21 一件目", "~~~~", "```", "~~~", "~~~~", "### 2026-12-22 二件目", "本文"].join("\n");
  writeFileSync(join(tasks, "a.md"), note);
  mkdirSync(join(tasks, ".trash"));
  writeFileSync(join(tasks, ".trash/b.md"), note);
  assert.deepEqual(run("--tasks", tasks).json.tasks.map((x) => x.summary), ["一件目", "二件目"]);
});

test("--out-dir を付けると、期間の名前のディレクトリに保存する", (t) => {
  const out = tempDir(t);
  const { status, stdout } = spawnSync(
    "node", [script, "--today", "2026-12-23", "--out-dir", out], { encoding: "utf8" },
  );
  const path = join(out, "2026-12-21_2026-12-23/activity.json");
  assert.equal(status, 0);
  assert.equal(stdout.trim(), path);
  assert.equal(JSON.parse(readFileSync(path, "utf8")).period.start, "2026-12-21");
});

test("--today を省くと日本時間の今日になる", () => {
  const jstToday = () => new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const before = jstToday();
  const { period } = JSON.parse(execFileSync("node", [script, "--period", "today"], { encoding: "utf8" }));
  assert.ok([before, jstToday()].includes(period.end));
});
