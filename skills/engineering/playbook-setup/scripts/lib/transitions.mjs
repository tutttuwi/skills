// 状態遷移。どの関数も state を書き換えず、新しい state を返す。
import {
  DECISIONS,
  GATES,
  ITEM_STATUSES,
  PHASES,
  downstreamPhases,
  gateBlockers,
  phaseBlockers,
} from "./model.mjs";

const LIFECYCLES = ["predictive", "hybrid", "agile"];
const SIZES = ["small", "medium", "large"];
const MERGE_POLICIES = ["human", "auto"];
export const STATE_VERSION = 1;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
const assertOneOf = (value, allowed, label) =>
  assert(allowed.includes(value), `${label} は ${allowed.join(" / ")} のいずれかにしてください: ${value}`);
const assertPhase = (id) => assert(Object.hasOwn(PHASES, id), `工程は 01〜13 で指定してください: ${id}`);
const assertGate = (id) => assert(Object.hasOwn(GATES, id), `ゲートは G0〜G6 で指定してください: ${id}`);

const record = (state, event, now) => ({ ...state, history: [...state.history, { at: now, ...event }] });
const setPhase = (state, id, patch) => ({
  ...state,
  phases: { ...state.phases, [id]: { ...state.phases[id], ...patch } },
});
const setGate = (state, id, patch) => ({
  ...state,
  gates: { ...state.gates, [id]: { ...state.gates[id], ...patch } },
});

export function createState(options, now) {
  const { code, name, docs, lifecycle, size, merge, playbook, commit, delegate } = options;
  assert(/^[A-Z][A-Z0-9]{1,9}$/.test(code), `code は英大文字で始まる 2〜10 文字の英数字にしてください: ${code}`);
  assertOneOf(lifecycle, LIFECYCLES, "lifecycle");
  assertOneOf(size, SIZES, "size");
  assertOneOf(merge, MERGE_POLICIES, "merge");
  for (const id of delegate) {
    assertGate(id);
    assert(GATES[id].canDelegate, `${id} は人間が判定するゲートなので、委任できません`);
  }
  const entries = (source, status) =>
    Object.fromEntries(Object.keys(source).map((id) => [id, { status }]));
  return {
    version: STATE_VERSION,
    project: { code, name, docs, lifecycle, size },
    playbook: { path: playbook, commit },
    policy: { merge, delegatedGates: delegate },
    phases: entries(PHASES, "not_started"),
    gates: entries(GATES, "pending"),
    items: [],
    history: [{ at: now, type: "init" }],
  };
}

export function skip(state, id, { reason, approver }, now) {
  const isGate = id.startsWith("G");
  if (isGate) assertGate(id);
  else assertPhase(id);
  assert((isGate ? GATES : PHASES)[id].skippable, `${id} は、どの規模でも省略できません`);
  const current = (isGate ? state.gates : state.phases)[id].status;
  assert(["not_started", "pending"].includes(current), `${id} は着手済みなので省略できません (${current})`);
  const patch = { status: "skipped", reason, approver };
  const next = isGate ? setGate(state, id, patch) : setPhase(state, id, patch);
  return record(next, { type: "skip", id, reason, approver }, now);
}

export function startPhase(state, id, now) {
  assertPhase(id);
  const { status } = state.phases[id];
  assert(["not_started", "stale"].includes(status), `工程 ${id} は開始できる状態ではありません (${status})`);
  const blockers = phaseBlockers(state, id);
  assert(blockers.length === 0, `工程 ${id} は開始できません:\n- ${blockers.join("\n- ")}`);
  return record(setPhase(state, id, { status: "in_progress" }), { type: "start", id }, now);
}

export function finishPhase(state, id, evidence, now) {
  assertPhase(id);
  const { status } = state.phases[id];
  assert(status === "in_progress", `工程 ${id} は作業中ではありません (${status})`);
  assert(evidence.length > 0, "--evidence に成果物またはレビュー記録を指定してください");
  if (id === "05") {
    const open = state.items.filter((i) => i.status !== "done").map((i) => i.id);
    assert(state.items.length > 0, "作業項目が登録されていません");
    assert(open.length === 0, `完了していない作業項目があります: ${open.join(", ")}`);
  }
  if (id === "12") {
    const { status: g5 } = state.gates.G5;
    assert(["go", "conditional_go"].includes(g5), "G5 を通過していないので、工程 12 は終えられません");
  }
  return record(setPhase(state, id, { status: "done", evidence }), { type: "done", id, evidence }, now);
}

/** 工程をやり直す。影響を受ける下流の工程は stale、通過済みのゲートは pending に戻す。 */
export function reopenPhase(state, id, reason, now) {
  assertPhase(id);
  assert(state.phases[id].status === "done", `工程 ${id} は完了していません (${state.phases[id].status})`);
  const affected = downstreamPhases(id).filter((p) =>
    ["done", "in_progress"].includes(state.phases[p].status),
  );
  const touched = [id, ...affected];
  const gateIds = Object.keys(GATES);
  const firstGate = gateIds.findIndex((g) =>
    [...GATES[g].closes, ...GATES[g].during].some((p) => touched.includes(p)),
  );
  const resetGates = gateIds
    .slice(firstGate)
    .filter((g) => !["pending", "skipped"].includes(state.gates[g].status));
  const reopened = setPhase(state, id, { status: "in_progress" });
  const withPhases = affected.reduce((s, p) => setPhase(s, p, { status: "stale" }), reopened);
  const withGates = resetGates.reduce((s, g) => setGate(s, g, { status: "pending" }), withPhases);
  return record(withGates, { type: "reopen", id, reason, stale: affected, resetGates }, now);
}

export function judgeGate(state, id, judgement, now) {
  assertGate(id);
  const { decision, by, record: recordPath, conditions, isDelegated, mustNg } = judgement;
  assertOneOf(decision, DECISIONS, "decision");
  const { status } = state.gates[id];
  assert(["pending", "hold"].includes(status), `${id} は判定済みです (${status})`);
  const blockers = gateBlockers(state, id);
  assert(blockers.length === 0, `${id} は判定できません:\n- ${blockers.join("\n- ")}`);
  assert(
    decision !== "conditional_go" || conditions.length > 0,
    "条件付き Go には --condition (条件・担当者・期限) が必要です",
  );
  if (isDelegated) {
    assert(state.policy.delegatedGates.includes(id), `${id} の判定は委任されていません。人間に確認してください`);
    assert(decision === "go", "委任された判定で出せるのは go だけです。それ以外は人間に確認してください");
    assert(mustNg === 0, "Must の NG が 0 件のときだけ、委任された判定を使えます (--must-ng 0)");
  } else {
    assert(by, "--by に、判定した人の名前を指定してください");
  }
  const result = {
    status: decision,
    by: isDelegated ? "委任判定 (AI)" : by,
    record: recordPath,
    conditions,
    at: now,
  };
  return record(setGate(state, id, result), { type: "gate", id, decision, by: result.by }, now);
}

function assertNoCycle(items) {
  const visit = (id, path) => {
    assert(!path.includes(id), `作業項目の依存が循環しています: ${[...path, id].join(" -> ")}`);
    const item = items.find((i) => i.id === id);
    assert(item, `存在しない作業項目に依存しています: ${id}`);
    for (const dependency of item.dependsOn) visit(dependency, [...path, id]);
  };
  for (const { id } of items) visit(id, []);
}

/** 依存先が後から出てきてもよいように、まとめて受け取って検証する。 */
export function addItems(state, items, now) {
  assert(state.phases["05"].status !== "done", "工程 05 は完了しています。追加するなら reopen してください");
  const added = items.map(({ id, title, requirements = [], dependsOn = [], ticket = null }) => {
    assert(id && title, "作業項目には id と title が必要です");
    assert(requirements.length > 0, `${id}: requirements に要件 ID (FR-001 など) を指定してください`);
    return { id, title, requirements, dependsOn, ticket, pr: null, status: "todo" };
  });
  const all = [...state.items, ...added];
  assert(new Set(all.map((i) => i.id)).size === all.length, "作業項目の id が重複しています");
  assertNoCycle(all);
  return record({ ...state, items: all }, { type: "items", ids: added.map((i) => i.id) }, now);
}

export function updateItem(state, id, { status, pr, ticket }, now) {
  const item = state.items.find((i) => i.id === id);
  assert(item, `作業項目がありません: ${id}`);
  if (status) assertOneOf(status, ITEM_STATUSES, "status");
  const updated = {
    ...item,
    ...(status ? { status } : {}),
    ...(pr ? { pr } : {}),
    ...(ticket ? { ticket } : {}),
  };
  assert(updated.status !== "done" || updated.pr, `${id}: 完了にするには --pr が必要です`);
  if (["in_progress", "in_review", "done"].includes(status)) {
    const open = item.dependsOn.filter((d) => state.items.find((i) => i.id === d).status !== "done");
    assert(open.length === 0, `${id}: 依存する作業項目が終わっていません: ${open.join(", ")}`);
    assert(state.phases["05"].status === "in_progress", "工程 05 を開始していません");
  }
  const items = state.items.map((i) => (i.id === id ? updated : i));
  return record({ ...state, items }, { type: "item", id, status: updated.status }, now);
}
