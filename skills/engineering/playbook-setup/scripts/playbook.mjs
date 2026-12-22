#!/usr/bin/env node
// pmbok-dev-playbook に沿ったプロジェクトの進行状態を管理する。
// 順序に反する操作 (ゲート未通過で次工程へ進むなど) はエラーにする。
//
//   init     --code AOMS --name <名前> --playbook <path> --commit <sha>
//            [--docs docs/project] [--lifecycle hybrid] [--size medium]
//            [--merge human|auto] [--delegate G2,G3,G4]
//   status | next
//   skip     <工程|ゲート> --reason <理由> --approver <承認者>
//   unskip   <工程|ゲート> --reason <理由> --approver <承認者>
//   policy   [--merge ...] [--delegate G2,G3 | --delegate ""] [--size ...] [--lifecycle ...]
//            --reason <理由> --approver <承認者>
//   start    <工程>
//   done     <工程> --evidence <パスかURL> [--evidence ...]
//   reopen   <工程> --reason <理由>
//   gate     <ゲート> --decision go|conditional_go|hold|stop --record <パス>
//            (--by <判定者> | --delegated --must-ng 0) [--condition <条件> ...]
//   condition <ゲート> --number <番号> --evidence <パスかURL>   条件付き Go の条件を解決済みにする
//   items    --file <items.json>
//   item     <ID> [--status <状態>] [--pr <URL>] [--ticket <URL>] [--depends-on WI-001,WI-002]
//            取り下げは --status cancelled --reason <理由> --approver <承認者>
//   snapshot --file <path> / restore --file <path> --playbook <path>
//
// 状態は git の共通ディレクトリに置く。全 worktree から同じ状態が見え、
// ブランチの切り替えや並行作業で競合しない。別のマシンへは snapshot で渡す。
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { GATES, PHASES, PHASE_IDS, nextActions } from "./lib/model.mjs";
import * as transitions from "./lib/transitions.mjs";

const print = (value) => console.log(JSON.stringify(value, null, 2));
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

function statePath() {
  try {
    const dir = execFileSync("git", ["rev-parse", "--git-common-dir"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
    return join(resolve(dir), "playbook", "state.json");
  } catch (error) {
    throw new Error("git リポジトリの中で実行してください", { cause: error });
  }
}

function writeJson(path, value) {
  mkdirSync(dirname(resolve(path)), { recursive: true });
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(temporary, path);
}

function load() {
  const path = statePath();
  if (!existsSync(path)) {
    throw new Error("状態がありません。init、または restore --file <snapshot> を実行してください");
  }
  return readJson(path);
}

function required(values, ...names) {
  const missing = names.filter((name) => values[name] === undefined || values[name] === "");
  if (missing.length > 0) throw new Error(`--${missing.join(", --")} を指定してください`);
}

function assertExists(paths) {
  const missing = paths.filter((p) => !/^https?:\/\//.test(p) && !existsSync(p));
  if (missing.length > 0) throw new Error(`ファイルがありません: ${missing.join(", ")}`);
}

function assertNoState() {
  if (existsSync(statePath())) throw new Error(`状態がすでにあります: ${statePath()}`);
}

function formatStatus(state) {
  const { project, policy, playbook } = state;
  const phases = PHASE_IDS.map(
    (id) => `| ${id} ${PHASES[id].name} | ${state.phases[id].status} |`,
  );
  const gates = Object.entries(GATES).map(
    ([id, { name }]) => `| ${id} ${name} | ${state.gates[id].status} | ${state.gates[id].by ?? ""} |`,
  );
  const items = state.items.map(
    (i) => `| ${i.id} ${i.title} | ${i.requirements.join(", ")} | ${i.status} | ${i.pr ?? ""} |`,
  );
  return [
    `# ${project.name} (${project.code}) の進行状況`,
    `ライフサイクル: ${project.lifecycle} / 規模: ${project.size} / 文書: ${project.docs}`,
    `マージ: ${policy.merge} / 委任したゲート: ${policy.delegatedGates.join(", ") || "なし"}`,
    `プレイブック: ${playbook.path} @ ${playbook.commit}`,
    ["| 工程 | 状態 |", "| --- | --- |", ...phases].join("\n"),
    ["| ゲート | 判定 | 判定者 |", "| --- | --- | --- |", ...gates].join("\n"),
    items.length > 0
      ? ["| 作業項目 | 要件 | 状態 | PR / MR |", "| --- | --- | --- | --- |", ...items].join("\n")
      : null,
  ]
    .filter((part) => part !== null)
    .join("\n\n");
}

const now = () => new Date().toISOString();
const splitList = (value) => value?.split(",").map((v) => v.trim()).filter(Boolean);

function parseCount(values, name) {
  if (values[name] === undefined) return null;
  if (!/^\d+$/.test(values[name])) throw new Error(`--${name} は 0 以上の整数にしてください`);
  return Number(values[name]);
}

/** state を受け取り、新しい state を返すコマンド。 */
const updates = {
  skip(state, id, values) {
    required(values, "reason", "approver");
    return transitions.skip(state, id, values, now());
  },
  unskip(state, id, values) {
    required(values, "reason", "approver");
    return transitions.unskip(state, id, values, now());
  },
  policy(state, _id, values) {
    required(values, "reason", "approver");
    const { merge, size, lifecycle, reason, approver } = values;
    const changes = { merge, size, lifecycle, delegate: splitList(values.delegate), reason, approver };
    return transitions.changePolicy(state, changes, now());
  },
  start: (state, id) => transitions.startPhase(state, id, now()),
  done(state, id, values) {
    const evidence = values.evidence ?? [];
    assertExists(evidence);
    return transitions.finishPhase(state, id, evidence, now());
  },
  reopen(state, id, values) {
    required(values, "reason");
    return transitions.reopenPhase(state, id, values.reason, now());
  },
  gate(state, id, values) {
    required(values, "decision", "record");
    assertExists([values.record]);
    const judgement = {
      decision: values.decision,
      by: values.by,
      record: values.record,
      conditions: values.condition ?? [],
      isDelegated: Boolean(values.delegated),
      mustNg: parseCount(values, "must-ng"),
    };
    return transitions.judgeGate(state, id, judgement, now());
  },
  condition(state, id, values) {
    const [evidence] = values.evidence ?? [];
    required({ ...values, evidence }, "number", "evidence");
    assertExists([evidence]);
    return transitions.resolveCondition(state, id, { number: parseCount(values, "number"), evidence }, now());
  },
  items(state, _id, values) {
    required(values, "file");
    return transitions.addItems(state, readJson(values.file), now());
  },
  item: (state, id, values) =>
    transitions.updateItem(state, id, { ...values, dependsOn: splitList(values["depends-on"]) }, now()),
};
const NEEDS_ID = ["skip", "unskip", "start", "done", "reopen", "gate", "condition", "item"];

const others = {
  init(values) {
    required(values, "code", "name", "playbook", "commit");
    assertNoState();
    const state = transitions.createState(
      {
        code: values.code,
        name: values.name,
        docs: values.docs ?? "docs/project",
        lifecycle: values.lifecycle ?? "hybrid",
        size: values.size ?? "medium",
        merge: values.merge ?? "human",
        playbook: values.playbook,
        commit: values.commit,
        delegate: splitList(values.delegate) ?? [],
      },
      now(),
    );
    writeJson(statePath(), state);
    print({ state: statePath(), next: nextActions(state) });
  },
  status: () => console.log(formatStatus(load())),
  next: () => print(nextActions(load())),
  snapshot(values) {
    required(values, "file");
    // プレイブックの場所はマシンごとに違い、ユーザー名も含むので、版だけを残す
    const state = load();
    writeJson(values.file, { ...state, playbook: { commit: state.playbook.commit } });
    print({ snapshot: values.file });
  },
  restore(values) {
    assertNoState();
    required(values, "file", "playbook");
    assertExists([values.file, values.playbook]);
    const state = readJson(values.file);
    if (state.version !== transitions.STATE_VERSION) {
      throw new Error(`対応していない版の状態です: ${state.version}`);
    }
    const playbook = { ...state.playbook, path: resolve(values.playbook) };
    writeJson(statePath(), { ...state, playbook });
    print({ restored: statePath(), expectedCommit: playbook.commit, next: nextActions(state) });
  },
};

try {
  const text = { type: "string" };
  const list = { type: "string", multiple: true };
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      code: text, name: text, docs: text, lifecycle: text, size: text, merge: text,
      playbook: text, commit: text, delegate: text, reason: text, approver: text,
      decision: text, by: text, record: text, "must-ng": text, number: text, "depends-on": text, file: text,
      status: text, pr: text, ticket: text, evidence: list, condition: list,
      delegated: { type: "boolean" },
    },
  });
  const [command = "", id] = positionals;
  if (Object.hasOwn(others, command)) {
    others[command](values);
  } else if (Object.hasOwn(updates, command)) {
    if (NEEDS_ID.includes(command) && !id) throw new Error(`${command} の対象を指定してください`);
    const state = updates[command](load(), id, values);
    writeJson(statePath(), state);
    print(nextActions(state));
  } else {
    throw new Error(`コマンドを指定してください: ${[...Object.keys(others), ...Object.keys(updates)].join(" / ")}`);
  }
} catch (error) {
  console.error(`error: ${error.message}`);
  process.exit(1);
}
