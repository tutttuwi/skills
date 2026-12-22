// playbook-setup/scripts/playbook.mjs の順序の強制を、実際の CLI で確かめる。
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  fails(/--must-ng/, ...judge, "--decision", "go", "--must-ng", "");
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
  assert.match(addItems({ ...ITEM, requirements: "FR-001" }).stderr, /WI-001: requirements/);
  assert.match(addItems({ ...ITEM, dependsOn: "WI-002" }).stderr, /WI-001: dependsOn/);
  writeFileSync(join(dir, "items.json"), JSON.stringify(ITEM));
  fails(/配列/, "items", "--file", "items.json");
  ok("status");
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
  assert.doesNotMatch(readFileSync(join(dir, "docs/state.json"), "utf8"), /"\/pb"/);
  const restore = ["restore", "--file", "docs/state.json"];
  fails(/すでにあります/, ...restore, "--playbook", ".");
  rmSync(join(dir, ".git", "playbook"), { recursive: true });
  fails(/--playbook/, ...restore);
  fails(/ファイルがありません/, ...restore, "--playbook", "/none");
  ok(...restore, "--playbook", ".");
  assert.deepEqual(ok("next").judgeGates, ["G0"]);
});

const APPROVED = ["--reason", "CR-001", "--approver", "佐藤"];
const DONE = ["--status", "done", "--pr", "https://example.com/pull/1"];
const toTested = () => {
  toBuild();
  addItems(ITEM);
  ok("start", "05");
  ok("item", "WI-001", ...DONE);
  ok("done", "05", "--evidence", "doc.md");
  phase("06");
};

test("単体テストは実装と並行して始められるが、実装より先に終えられない", () => {
  init();
  toBuild();
  ok("start", "06");
  fails(/工程 05 が終わっていません/, "done", "06", "--evidence", "doc.md");
});

test("実装をやり直すと、単体テストとゲートも無効になり、以前の判定者は残らない", () => {
  init();
  toTested();
  go("G3");
  ok("reopen", "05", "--reason", "不具合");
  const status = ok("status");
  assert.match(status, /\| 06 [^|]+\| stale/);
  assert.match(status, /\| G3 [^|]+\| pending \|  \|/);
});

test("中止の判定は、やり直しや省略の取り消しで消せない", () => {
  init();
  ok("skip", "08", ...APPROVED);
  phase("01");
  ok("gate", "G0", "--decision", "stop", "--by", "佐藤", "--record", "doc.md");
  fails(/中止と判定/, "reopen", "01", "--reason", "x");
  fails(/中止と判定/, "unskip", "08", ...APPROVED);
});

test("作業項目の取り下げには理由と承認者が要り、依存する項目があれば拒否する", () => {
  init();
  toBuild();
  addItems(ITEM, { ...ITEM, id: "WI-002", dependsOn: ["WI-001"] });
  ok("start", "05");
  fails(/--reason, --approver/, "item", "WI-001", "--status", "cancelled");
  fails(/WI-002/, "item", "WI-001", "--status", "cancelled", ...APPROVED);
  ok("item", "WI-002", "--depends-on", "");
  ok("item", "WI-001", "--status", "cancelled", ...APPROVED);
  fails(/取り下げ済み/, "item", "WI-001", "--status", "todo");
  ok("item", "WI-002", ...DONE);
  ok("done", "05", "--evidence", "doc.md");
});

test("実装工程の完了後は、作業項目の状態を変えられない", () => {
  init();
  toTested();
  fails(/reopen/, "item", "WI-001", "--status", "todo");
});

test("方針を変えられる。委任の制限は初期設定と同じ", () => {
  init();
  fails(/--reason/, "policy", "--merge", "auto");
  fails(/委任できません/, "policy", "--delegate", "G1", ...APPROVED);
  ok("policy", "--merge", "auto", "--delegate", "G2,G3", "--size", "small", ...APPROVED);
  assert.match(ok("status"), /規模: small[^]*マージ: auto \/ 委任したゲート: G2, G3/);
  ok("policy", "--delegate", "", ...APPROVED);
  assert.match(ok("status"), /委任したゲート: なし/);
});

test("工程の省略を取り消すと、その下流だけが無効になる", () => {
  init();
  ok("skip", "08", ...APPROVED);
  toTested();
  go("G3");
  phase("07");
  phase("09");
  phase("11");
  const next = ok("unskip", "08", ...APPROVED);
  assert.deepEqual(next.startPhases, ["08", "10"]);
  const status = ok("status");
  assert.match(status, /\| 09 [^|]+\| done/);
  assert.match(status, /\| 11 [^|]+\| stale/);
  assert.match(status, /\| G3 [^|]+\| go/);
});

test("ゲートの省略を取り消すと、通過後の工程が無効になる", () => {
  init();
  ok("skip", "G2", ...APPROVED);
  phase("01");
  go("G0");
  phase("02");
  go("G1");
  phase("03");
  phase("04");
  ok("start", "05");
  const next = ok("unskip", "G2", ...APPROVED);
  assert.deepEqual([next.judgeGates, next.startPhases, next.continuePhases], [["G2"], [], []]);
});

test("条件付き Go の条件は、証跡を付けて解決済みにできる", () => {
  init();
  phase("01");
  const next = ok("gate", "G0", "--decision", "conditional_go", "--by", "佐藤", "--record", "doc.md", "--condition", "A", "--condition", "B");
  assert.deepEqual(next.openConditions.map((c) => [c.gate, c.number, c.condition]), [["G0", 1, "A"], ["G0", 2, "B"]]);
  fails(/--evidence/, "condition", "G0", "--number", "1");
  fails(/条件 3/, "condition", "G0", "--number", "3", "--evidence", "doc.md");
  const after = ok("condition", "G0", "--number", "1", "--evidence", "doc.md");
  assert.deepEqual(after.openConditions.map((c) => c.number), [2]);
});

test("依存の合流が多くても、登録がすぐ終わる", () => {
  init();
  const ids = Array.from({ length: 40 }, (_, i) => `WI-${i}`);
  const items = ids.map((id, i) => ({ ...ITEM, id, dependsOn: ids.slice(0, i) }));
  writeFileSync(join(dir, "items.json"), JSON.stringify(items));
  const { status } = spawnSync("node", [CLI, "items", "--file", "items.json"], { cwd: dir, timeout: 5000 });
  assert.equal(status, 0);
});
