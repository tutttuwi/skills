// pmbok-dev-playbook の工程 (01〜13) とゲート (G0〜G6) の順序。
// 出典: docs/lifecycle.ja.md「フェーズゲート」、docs/tailoring.ja.md「成果物テーラリング」。

/** requires: 着手前に終わっている工程 / finishAfter: 並行してよいが、先には終えられない工程 / gate: 着手前に通過しているゲート / skippable: 統合・省略できるか */
export const PHASES = {
  "01": { name: "企画・構想", requires: [], gate: null, skippable: false },
  "02": { name: "要求分析・要件定義", requires: ["01"], gate: "G0", skippable: false },
  "03": { name: "基本設計", requires: ["02"], gate: "G1", skippable: false },
  "04": { name: "詳細設計", requires: ["03"], gate: "G1", skippable: true },
  "05": { name: "実装・開発", requires: ["04"], gate: "G2", skippable: false },
  "06": { name: "単体テスト", requires: ["04"], finishAfter: ["05"], gate: "G2", skippable: false },
  "07": { name: "内部結合テスト", requires: ["05", "06"], gate: "G3", skippable: true },
  "08": { name: "外部結合テスト", requires: ["07"], gate: "G3", skippable: true },
  "09": { name: "性能テスト", requires: ["07"], gate: "G3", skippable: true },
  "10": { name: "脆弱性テスト", requires: ["07"], gate: "G3", skippable: false },
  "11": { name: "システム統合テスト", requires: ["08"], gate: "G3", skippable: false },
  "12": { name: "リリース", requires: ["09", "10", "11"], gate: "G4", skippable: false },
  "13": { name: "運用", requires: ["12"], gate: "G5", skippable: true },
};

/** 工程の順番。"10" のようなキーは先に列挙されるので、並べ直す。 */
export const PHASE_IDS = Object.keys(PHASES).sort();

/** closes: 終わっている必要がある工程 / during: 着手していればよい工程 / canDelegate: AI の判定に委任できるか */
export const GATES = {
  G0: { name: "構想承認", closes: ["01"], during: [], canDelegate: false, skippable: false },
  G1: { name: "要件ベースライン", closes: ["02"], during: [], canDelegate: false, skippable: false },
  G2: { name: "設計ベースライン", closes: ["03", "04"], during: [], canDelegate: true, skippable: true },
  G3: { name: "製造完了", closes: ["05", "06"], during: [], canDelegate: true, skippable: true },
  G4: {
    name: "テスト完了",
    closes: ["07", "08", "09", "10", "11"],
    during: [],
    canDelegate: true,
    skippable: true,
  },
  // G5 は 12 リリースの中で、本番移行の前に判定する
  G5: { name: "本番稼働判定", closes: [], during: ["12"], canDelegate: false, skippable: false },
  G6: { name: "プロジェクト終結", closes: ["12"], during: ["13"], canDelegate: false, skippable: true },
};

export const DECISIONS = ["go", "conditional_go", "hold", "stop"];
export const ITEM_STATUSES = ["todo", "in_progress", "in_review", "blocked", "done", "cancelled"];

export const isPhaseClosed = (state, id) => ["done", "skipped"].includes(state.phases[id].status);
export const isGatePassed = (state, id) =>
  ["go", "conditional_go", "skipped"].includes(state.gates[id].status);

/** このゲートより手前にあり、まだ通過していないゲート。 */
function earlierOpenGates(state, gateId) {
  const ids = Object.keys(GATES);
  return ids.slice(0, ids.indexOf(gateId)).filter((id) => !isGatePassed(state, id));
}

/** 省略した工程は、その前提の工程に置き換える。省略で順序を飛ばせないようにするため。 */
function effectiveRequires(state, id) {
  const expanded = PHASES[id].requires.flatMap((p) =>
    state.phases[p].status === "skipped" ? effectiveRequires(state, p) : [p],
  );
  return [...new Set(expanded)];
}

export const stoppedGates = (state) =>
  Object.keys(GATES).filter((g) => state.gates[g].status === "stop");

export function phaseBlockers(state, id) {
  const { gate } = PHASES[id];
  return [
    ...stoppedGates(state).map((g) => `${g} で中止と判定されています`),
    ...effectiveRequires(state, id)
      .filter((p) => !isPhaseClosed(state, p))
      .map((p) => `工程 ${p} が終わっていません`),
    ...(gate ? [...earlierOpenGates(state, gate), ...(isGatePassed(state, gate) ? [] : [gate])] : []).map(
      (g) => `${g} を通過していません`,
    ),
  ];
}

export function gateBlockers(state, id) {
  const { closes, during } = GATES[id];
  return [
    ...earlierOpenGates(state, id).map((g) => `${g} を通過していません`),
    ...closes.filter((p) => !isPhaseClosed(state, p)).map((p) => `工程 ${p} が終わっていません`),
    ...during
      .filter((p) => !["in_progress", "done", "skipped"].includes(state.phases[p].status))
      .map((p) => `工程 ${p} に着手していません`),
  ];
}

/** id の工程に、直接または間接に依存する工程。 */
export function downstreamPhases(id) {
  const found = new Set();
  const visit = (target) => {
    for (const [phase, { requires, finishAfter = [] }] of Object.entries(PHASES)) {
      if ([...requires, ...finishAfter].includes(target) && !found.has(phase)) {
        found.add(phase);
        visit(phase);
      }
    }
  };
  visit(id);
  return [...found].sort();
}

export const isItemReady = (state, item) =>
  item.status === "todo" &&
  item.dependsOn.every((id) => state.items.find((i) => i.id === id)?.status === "done");

/** 今すぐ進められること。 */
export function nextActions(state) {
  const inBuild = state.phases["05"].status === "in_progress";
  return {
    stopped: stoppedGates(state),
    continuePhases: PHASE_IDS.filter((id) => state.phases[id].status === "in_progress"),
    startPhases: PHASE_IDS.filter(
      (id) =>
        ["not_started", "stale"].includes(state.phases[id].status) &&
        phaseBlockers(state, id).length === 0,
    ),
    judgeGates: Object.keys(GATES).filter(
      (id) => ["pending", "hold"].includes(state.gates[id].status) && gateBlockers(state, id).length === 0,
    ),
    implementItems: inBuild ? state.items.filter((i) => isItemReady(state, i)).map((i) => i.id) : [],
    activeItems: state.items
      .filter((i) => ["in_progress", "in_review", "blocked"].includes(i.status))
      .map(({ id, status, pr }) => ({ id, status, pr })),
    openConditions: Object.keys(GATES).flatMap((gate) =>
      (state.gates[gate].conditions ?? []).flatMap(({ text, evidence }, i) =>
        evidence === null ? [{ gate, number: i + 1, condition: text }] : [],
      ),
    ),
  };
}
