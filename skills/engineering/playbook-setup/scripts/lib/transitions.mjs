// 状態遷移。どの関数も state を書き換えず、新しい state を返す。
import {
  DECISIONS,
  GATES,
  ITEM_STATUSES,
  PHASES,
  PHASE_IDS,
  downstreamPhases,
  gateBlockers,
  phaseBlockers,
  stoppedGates,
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

function assertPolicy({ lifecycle, size, merge, delegate }) {
  assertOneOf(lifecycle, LIFECYCLES, "lifecycle");
  assertOneOf(size, SIZES, "size");
  assertOneOf(merge, MERGE_POLICIES, "merge");
  for (const id of delegate) {
    assertGate(id);
    assert(GATES[id].canDelegate, `${id} は人間が判定するゲートなので、委任できません`);
  }
}

/** 中止は人間の判定なので、状態の操作では取り消せない。 */
function assertNotStopped(state) {
  const stopped = stoppedGates(state);
  assert(stopped.length === 0, `${stopped.join(", ")} で中止と判定されています`);
}

export function createState(options, now) {
  const { code, name, docs, lifecycle, size, merge, playbook, commit, delegate } = options;
  assert(/^[A-Z][A-Z0-9]{1,9}$/.test(code), `code は英大文字で始まる 2〜10 文字の英数字にしてください: ${code}`);
  assertPolicy(options);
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

export function changePolicy(state, { reason, approver, ...changes }, now) {
  const next = {
    lifecycle: changes.lifecycle ?? state.project.lifecycle,
    size: changes.size ?? state.project.size,
    merge: changes.merge ?? state.policy.merge,
    delegate: changes.delegate ?? state.policy.delegatedGates,
  };
  assertPolicy(next);
  const { lifecycle, size, merge, delegate } = next;
  return record(
    {
      ...state,
      project: { ...state.project, lifecycle, size },
      policy: { merge, delegatedGates: delegate },
    },
    { type: "policy", ...next, reason, approver },
    now,
  );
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
  const unfinished = (PHASES[id].finishAfter ?? []).filter((p) => state.phases[p].status !== "done");
  assert(unfinished.length === 0, `工程 ${unfinished.join(", ")} が終わっていません`);
  assert(evidence.length > 0, "--evidence に成果物またはレビュー記録を指定してください");
  if (id === "05") {
    const open = state.items.filter((i) => !["done", "cancelled"].includes(i.status)).map((i) => i.id);
    assert(state.items.some((i) => i.status !== "cancelled"), "作業項目が登録されていません");
    assert(open.length === 0, `完了していない作業項目があります: ${open.join(", ")}`);
  }
  if (id === "12") {
    const { status: g5 } = state.gates.G5;
    assert(["go", "conditional_go"].includes(g5), "G5 を通過していないので、工程 12 は終えられません");
  }
  return record(setPhase(state, id, { status: "done", evidence }), { type: "done", id, evidence }, now);
}

const isWorked = (state, id) => ["done", "in_progress"].includes(state.phases[id].status);

/** phases を stale にし、firstGate 以降の判定済みゲートを pending に戻す。以前の判定は履歴に残る。 */
function invalidate(state, phases, firstGate) {
  const gateIds = Object.keys(GATES);
  const resetGates = gateIds
    .slice(gateIds.indexOf(firstGate))
    .filter((g) => !["pending", "skipped"].includes(state.gates[g].status));
  const next = {
    ...state,
    phases: { ...state.phases, ...Object.fromEntries(phases.map((p) => [p, { status: "stale" }])) },
    gates: { ...state.gates, ...Object.fromEntries(resetGates.map((g) => [g, { status: "pending" }])) },
  };
  return { next, impact: { stale: phases, resetGates } };
}

const firstGateFor = (phases) =>
  Object.keys(GATES).find((g) => [...GATES[g].closes, ...GATES[g].during].some((p) => phases.includes(p)));

/** 省略を取り消す。その先で進めた工程とゲートは無効になる。 */
export function unskip(state, id, { reason, approver }, now) {
  assertNotStopped(state);
  const isGate = id.startsWith("G");
  if (isGate) assertGate(id);
  else assertPhase(id);
  const { status } = (isGate ? state.gates : state.phases)[id];
  assert(status === "skipped", `${id} は省略されていません (${status})`);
  const gateIds = Object.keys(GATES);
  const candidates = isGate
    ? PHASE_IDS.filter((p) => gateIds.indexOf(PHASES[p].gate) >= gateIds.indexOf(id))
    : downstreamPhases(id);
  const affected = candidates.filter((p) => isWorked(state, p));
  const firstGate = isGate ? id : firstGateFor([id, ...affected]);
  const { next, impact } = invalidate(state, affected, firstGate);
  const restored = isGate
    ? { ...next, gates: { ...next.gates, [id]: { status: "pending" } } }
    : { ...next, phases: { ...next.phases, [id]: { status: "not_started" } } };
  return record(restored, { type: "unskip", id, reason, approver, ...impact }, now);
}

/** 工程をやり直す。影響を受ける下流の工程は stale、通過済みのゲートは pending に戻す。 */
export function reopenPhase(state, id, reason, now) {
  assertPhase(id);
  assertNotStopped(state);
  assert(state.phases[id].status === "done", `工程 ${id} は完了していません (${state.phases[id].status})`);
  const affected = downstreamPhases(id).filter((p) => isWorked(state, p));
  const { next, impact } = invalidate(state, affected, firstGateFor([id, ...affected]));
  const reopened = setPhase(next, id, { status: "in_progress" });
  return record(reopened, { type: "reopen", id, reason, ...impact }, now);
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
    conditions: conditions.map((text) => ({ text, evidence: null })),
    at: now,
  };
  const event = { type: "gate", id, decision, by: result.by, record: recordPath, conditions };
  return record(setGate(state, id, result), event, now);
}

export function resolveCondition(state, id, { number, evidence }, now) {
  assertGate(id);
  const conditions = state.gates[id].conditions ?? [];
  assert(conditions[number - 1], `${id} に条件 ${number} はありません`);
  const updated = conditions.map((c, i) => (i === number - 1 ? { ...c, evidence } : c));
  return record(setGate(state, id, { conditions: updated }), { type: "condition", id, number, evidence }, now);
}

function assertNoCycle(items) {
  const checked = new Set();
  const visit = (id, path) => {
    if (checked.has(id)) return;
    assert(!path.includes(id), `作業項目の依存が循環しています: ${[...path, id].join(" -> ")}`);
    const item = items.find((i) => i.id === id);
    assert(item, `存在しない作業項目に依存しています: ${id}`);
    for (const dependency of item.dependsOn) visit(dependency, [...path, id]);
    checked.add(id);
  };
  for (const { id } of items) visit(id, []);
}

const isText = (value) => typeof value === "string" && value.trim() !== "";
const isTextList = (value) => Array.isArray(value) && value.every(isText);

/** 依存先が後から出てきてもよいように、まとめて受け取って検証する。 */
export function addItems(state, items, now) {
  assert(state.phases["05"].status !== "done", "工程 05 は完了しています。追加するなら reopen してください");
  assert(Array.isArray(items), "作業項目は配列で渡してください");
  const added = items.map(({ id, title, requirements = [], dependsOn = [], ticket = null }) => {
    assert(isText(id) && isText(title), "作業項目の id と title は、空でない文字列にしてください");
    assert(
      isTextList(requirements) && requirements.length > 0,
      `${id}: requirements に要件 ID (FR-001 など) の配列を指定してください`,
    );
    assert(isTextList(dependsOn), `${id}: dependsOn は作業項目 ID の配列にしてください`);
    return { id, title, requirements, dependsOn, ticket, pr: null, status: "todo" };
  });
  const all = [...state.items, ...added];
  assert(new Set(all.map((i) => i.id)).size === all.length, "作業項目の id が重複しています");
  assertNoCycle(all);
  return record({ ...state, items: all }, { type: "items", ids: added.map((i) => i.id) }, now);
}

export function updateItem(state, id, { status, pr, ticket, dependsOn, reason, approver }, now) {
  const item = state.items.find((i) => i.id === id);
  assert(item, `作業項目がありません: ${id}`);
  if (status) assertOneOf(status, ITEM_STATUSES, "status");
  assert(item.status !== "cancelled", `${id} は取り下げ済みです。必要なら新しい ID で登録してください`);
  if (status || dependsOn) {
    assert(state.phases["05"].status !== "done", "工程 05 は完了しています。変えるなら reopen してください");
  }
  const updated = {
    ...item,
    ...(dependsOn ? { dependsOn } : {}),
    ...(status ? { status } : {}),
    ...(pr ? { pr } : {}),
    ...(ticket ? { ticket } : {}),
  };
  assert(updated.status !== "done" || updated.pr, `${id}: 完了にするには --pr が必要です`);
  if (["in_progress", "in_review", "done"].includes(status)) {
    const open = updated.dependsOn.filter((d) => state.items.find((i) => i.id === d)?.status !== "done");
    assert(open.length === 0, `${id}: 依存する作業項目が終わっていません: ${open.join(", ")}`);
    assert(state.phases["05"].status === "in_progress", "工程 05 を開始していません");
  }
  if (status === "cancelled") {
    assert(item.status !== "done", `${id} は完了しているので取り下げられません`);
    assert(reason && approver, "取り下げには --reason, --approver が必要です");
    const dependents = state.items
      .filter((i) => i.dependsOn.includes(id) && i.status !== "cancelled")
      .map((i) => i.id);
    assert(dependents.length === 0, `${id} に依存する作業項目があります: ${dependents.join(", ")}`);
  }
  const items = state.items.map((i) => (i.id === id ? updated : i));
  assertNoCycle(items);
  const event = { type: "item", id, status: updated.status, ...(reason ? { reason, approver } : {}) };
  return record({ ...state, items }, event, now);
}
