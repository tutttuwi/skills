// playbook-setup/scripts/playbook.mjs の順序の強制を、実際の CLI で確かめる。
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(
  new URL("../../skills/engineering/playbook-setup/scripts/playbook.mjs", import.meta.url),
);
const ITEM = { id: "WI-001", title: "受注登録", requirements: ["FR-001"] };
let dir;

const run = (...args) => {
  const { status, stdout, stderr } = spawnSync("node", [CLI, ...args], { cwd: dir, encoding: "utf8" });
  return { ok: status === 0, stdout, stderr };
};
const ok = (...args) => {
  const result = run(...args);
  assert.ok(result.ok, `${args.join(" ")}: ${result.stderr}`);
  return result.stdout.startsWith("{") ? JSON.parse(result.stdout) : result.stdout;
};
const fails = (pattern, ...args) => {
  const result = run(...args);
  assert.equal(result.ok, false, `失敗するはずの操作が通りました: ${args.join(" ")}`);
  assert.match(result.stderr, pattern);
};
const init = (...extra) =>
  ok("init", "--code", "AOMS", "--name", "受発注", "--playbook", "/pb", "--commit", "abc", ...extra);
const phase = (id) => {
  ok("start", id);
  return ok("done", id, "--evidence", "doc.md");
};
const go = (id) => ok("gate", id, "--decision", "go", "--by", "佐藤", "--record", "doc.md");
const addItems = (...items) => {
  writeFileSync(join(dir, "items.json"), JSON.stringify(items));
  return run("items", "--file", "items.json");
};
const toBuild = () => {
  phase("01");
  go("G0");
  phase("02");
  go("G1");
  phase("03");
  phase("04");
  go("G2");
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "playbook-"));
  execFileSync("git", ["init", "-q"], { cwd: dir });
  writeFileSync(join(dir, "doc.md"), "x");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("最初に進められるのは工程 01 だけ", () => {
  assert.deepEqual(init().next.startPhases, ["01"]);
});

test("ゲートを通過するまで次の工程を開始できない", () => {
  init();
  assert.deepEqual(phase("01").judgeGates, ["G0"]);
  fails(/G0 を通過していません/, "start", "02");
  go("G0");
  ok("start", "02");
});

test("工程が終わるまでゲートを判定できない", () => {
  init();
  fails(/工程 01 が終わっていません/, "gate", "G0", "--decision", "go", "--by", "x", "--record", "doc.md");
});

test("判定者か記録がないゲート判定は拒否する", () => {
  init();
  phase("01");
  fails(/--by/, "gate", "G0", "--decision", "go", "--record", "doc.md");
  fails(/ファイルがありません/, "gate", "G0", "--decision", "go", "--by", "x", "--record", "none.md");
  fails(/--condition/, "gate", "G0", "--decision", "conditional_go", "--by", "x", "--record", "doc.md");
});

test("G0 G1 G5 G6 は AI に委任できない", () => {
  for (const gate of ["G0", "G1", "G5", "G6"]) {
    fails(/委任できません/, "init", "--code", "AB", "--name", "x", "--playbook", "p", "--commit", "c", "--delegate", gate);
  }
});

test("委任判定は、委任されたゲートで Must の NG が 0 件のときだけ使える", () => {
  init("--delegate", "G2");
  phase("01");
  fails(/委任されていません/, "gate", "G0", "--decision", "go", "--delegated", "--must-ng", "0", "--record", "doc.md");
  go("G0");
  phase("02");
  go("G1");
  phase("03");
  phase("04");
  const judge = ["gate", "G2", "--delegated", "--record", "doc.md"];
  fails(/Must の NG/, ...judge, "--decision", "go", "--must-ng", "1");
  fails(/Must の NG/, ...judge, "--decision", "go");
  fails(/go だけ/, ...judge, "--decision", "hold", "--must-ng", "0");
  ok(...judge, "--decision", "go", "--must-ng", "0");
});

test("必須の工程とゲートは省略できない", () => {
  init();
  for (const id of ["02", "05", "10", "12", "G1", "G5"]) {
    fails(/省略できません/, "skip", id, "--reason", "r", "--approver", "a");
  }
});

test("工程とゲートを省略しても、その手前の工程は飛ばせない", () => {
  init();
  for (const id of ["04", "G2"]) ok("skip", id, "--reason", "小規模", "--approver", "佐藤");
  phase("01");
  go("G0");
  phase("02");
  go("G1");
  fails(/工程 03 が終わっていません/, "start", "05");
  phase("03");
  ok("start", "05");
});

test("中止と判定したら何も開始できない", () => {
  init();
  phase("01");
  const next = ok("gate", "G0", "--decision", "stop", "--by", "佐藤", "--record", "doc.md");
  assert.deepEqual(next.stopped, ["G0"]);
  fails(/中止と判定/, "start", "02");
});

test("保留したゲートは再判定できる", () => {
  init();
  phase("01");
  const next = ok("gate", "G0", "--decision", "hold", "--by", "佐藤", "--record", "doc.md");
  assert.deepEqual(next.judgeGates, ["G0"]);
  go("G0");
});

test("作業項目は依存順に着手し、PR がないと完了できない", () => {
  init();
  toBuild();
  assert.ok(addItems({ ...ITEM, id: "WI-002", dependsOn: ["WI-001"] }, ITEM).ok);
  assert.deepEqual(ok("start", "05").implementItems, ["WI-001"]);
  fails(/依存する作業項目/, "item", "WI-002", "--status", "in_progress");
  fails(/--pr が必要/, "item", "WI-001", "--status", "done");
  fails(/完了していない作業項目/, "done", "05", "--evidence", "doc.md");
  const next = ok("item", "WI-001", "--status", "done", "--pr", "https://example.com/pull/1");
  assert.deepEqual(next.implementItems, ["WI-002"]);
});

test("循環する依存、要件のない項目、重複した ID は登録できない", () => {
  init();
  const cycle = addItems({ ...ITEM, dependsOn: ["WI-002"] }, { ...ITEM, id: "WI-002", dependsOn: ["WI-001"] });
  assert.match(cycle.stderr, /循環/);
  assert.match(addItems({ ...ITEM, requirements: [] }).stderr, /要件 ID/);
  assert.match(addItems(ITEM, ITEM).stderr, /重複/);
  assert.match(addItems({ ...ITEM, dependsOn: ["WI-009"] }).stderr, /存在しない/);
});

test("工程をやり直すと、下流の工程とゲートが無効になる", () => {
  init();
  toBuild();
  ok("reopen", "02", "--reason", "要件変更 CR-001");
  const status = ok("status");
  assert.match(status, /\| 01 [^|]+\| done/);
  assert.match(status, /\| 02 [^|]+\| in_progress/);
  assert.match(status, /\| 03 [^|]+\| stale/);
  assert.match(status, /\| G0 [^|]+\| go/);
  assert.match(status, /\| G1 [^|]+\| pending/);
  assert.match(status, /\| G2 [^|]+\| pending/);
  fails(/開始できません/, "start", "03");
});

test("G5 を通過するまで工程 12 を終えられない。最後まで通せる", () => {
  init();
  toBuild();
  addItems(ITEM);
  ok("start", "05");
  ok("item", "WI-001", "--status", "done", "--pr", "https://example.com/pull/1");
  ok("done", "05", "--evidence", "doc.md");
  phase("06");
  go("G3");
  for (const id of ["07", "08", "09", "10", "11"]) phase(id);
  go("G4");
  fails(/工程 12 に着手していません/, "gate", "G5", "--decision", "go", "--by", "x", "--record", "doc.md");
  ok("start", "12");
  fails(/G5 を通過していない/, "done", "12", "--evidence", "doc.md");
  go("G5");
  ok("done", "12", "--evidence", "doc.md");
  ok("start", "13");
  go("G6");
});

test("状態は worktree 間で共有され、snapshot から復元できる", () => {
  init();
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: dir });
  git("commit", "-q", "--allow-empty", "-m", "x");
  git("worktree", "add", "-q", "wt");
  const inWorktree = spawnSync("node", [CLI, "next"], { cwd: join(dir, "wt"), encoding: "utf8" });
  assert.deepEqual(JSON.parse(inWorktree.stdout).startPhases, ["01"]);
  phase("01");
  ok("snapshot", "--file", "docs/state.json");
  fails(/すでにあります/, "restore", "--file", "docs/state.json");
  rmSync(join(dir, ".git", "playbook"), { recursive: true });
  ok("restore", "--file", "docs/state.json");
  assert.deepEqual(ok("next").judgeGates, ["G0"]);
});
