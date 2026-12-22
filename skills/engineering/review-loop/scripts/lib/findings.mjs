// レビュー結果 JSON の検証と、投稿する Markdown の組み立て。

export const SEVERITIES = ["Critical", "Major", "Minor", "Suggestion"];
const DECISIONS = ["auto", "human"];
const VERIFY_STATUSES = ["fixed", "accepted", "not_fixed"];
const ID_PATTERN = /^R\d+-\d{2,}$/;

const isText = (value) => typeof value === "string" && value.trim() !== "";
const isLine = (value) => Number.isInteger(value) && value > 0;

function findingErrors(finding, index, round) {
  const at = `findings[${index}]`;
  const errors = [];
  if (!ID_PATTERN.test(finding.id ?? "") || !finding.id.startsWith(`R${round}-`)) {
    errors.push(`${at}.id は R${round}-01 の形式にしてください`);
  }
  for (const key of ["path", "title", "body"]) {
    if (!isText(finding[key])) errors.push(`${at}.${key} がありません`);
  }
  if (finding.line !== undefined && !isLine(finding.line)) {
    errors.push(`${at}.line は 1 以上の整数にしてください`);
  }
  if (finding.startLine !== undefined && !(isLine(finding.startLine) && finding.startLine <= finding.line)) {
    errors.push(`${at}.startLine は line 以下の整数にしてください`);
  }
  if (!SEVERITIES.includes(finding.severity)) {
    errors.push(`${at}.severity は ${SEVERITIES.join(" / ")} のいずれかにしてください`);
  }
  if (!DECISIONS.includes(finding.decision)) {
    errors.push(`${at}.decision は ${DECISIONS.join(" / ")} のいずれかにしてください`);
  }
  if (finding.decision === "human" && !isText(finding.question)) {
    errors.push(`${at}.question がありません (decision が human のときは必須)`);
  }
  return errors;
}

function verifiedErrors(entry, index) {
  const at = `verified[${index}]`;
  return [
    ...(isText(entry.threadId) ? [] : [`${at}.threadId がありません`]),
    ...(isText(entry.note) ? [] : [`${at}.note がありません`]),
    ...(VERIFY_STATUSES.includes(entry.status)
      ? []
      : [`${at}.status は ${VERIFY_STATUSES.join(" / ")} のいずれかにしてください`]),
  ];
}

/** 問題があれば全件まとめて投げる。なければ欠けている配列を補った複製を返す。 */
export function validateReview(review) {
  const errors = [];
  if (!isLine(review?.round)) errors.push("round は 1 以上の整数にしてください");
  if (!isText(review?.headSha)) errors.push("headSha がありません");
  if (!isText(review?.summary)) errors.push("summary がありません");
  if (!Array.isArray(review?.findings)) errors.push("findings は配列にしてください");
  const findings = Array.isArray(review?.findings) ? review.findings : [];
  const verified = Array.isArray(review?.verified) ? review.verified : [];
  findings.forEach((f, i) => errors.push(...findingErrors(f, i, review?.round)));
  verified.forEach((v, i) => errors.push(...verifiedErrors(v, i)));
  if (new Set(findings.map((f) => f.id)).size !== findings.length) {
    errors.push("findings の id が重複しています");
  }
  if (errors.length > 0) throw new Error(`レビュー結果が不正です:\n- ${errors.join("\n- ")}`);
  return { ...review, findings, verified };
}

export const markers = {
  summary: (round) => `<!-- review-loop:summary:${round} -->`,
  finding: (id) => `<!-- review-loop:finding:${id} -->`,
  verify: (round) => `<!-- review-loop:verify:${round} -->`,
};

/** 本文に含まれるバッククォートの連なりより長い囲みを使う。 */
function fenced(code, info) {
  const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return `${fence}${info}\n${code.replace(/\n$/, "")}\n${fence}`;
}

const locationText = (f) => `\`${f.path}${f.line ? `:${f.line}` : ""}\``;

/** suggestionInfo は、GitHub / GitLab で違う置換提案ブロックの情報文字列。 */
export function findingBody(finding, place, suggestionInfo) {
  const isInline = place.kind === "line";
  const canApply = isInline && place.isExact;
  const parts = [
    `**[${finding.severity}] ${finding.title}** (${finding.id})`,
    isInline ? null : `対象: ${locationText(finding)}${place.kind === "outside" ? " (差分の外)" : ""}`,
    finding.body,
    finding.suggestion === undefined
      ? null
      : `修正案:\n\n${fenced(finding.suggestion, canApply ? suggestionInfo : "")}`,
    finding.decision === "human"
      ? `> [!IMPORTANT]\n> **人間の確認が必要です**: ${finding.question.replace(/\n/g, "\n> ")}`
      : null,
    [finding.category && `種別: ${finding.category}`, finding.checkId && `観点: ${finding.checkId}`]
      .filter(Boolean)
      .join(" / ") || null,
    markers.finding(finding.id),
  ];
  return parts.filter((part) => part !== null).join("\n\n");
}

const oneCell = (text) => text.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");

export function summaryBody(review) {
  const count = (test) => review.findings.filter(test).length;
  const human = count((f) => f.decision === "human");
  const table = [
    "| ID | 重大度 | 箇所 | 指摘 | 対応 |",
    "| --- | --- | --- | --- | --- |",
    ...review.findings.map(
      (f) =>
        `| ${f.id} | ${f.severity} | ${oneCell(locationText(f))} | ${oneCell(f.title)} | ${f.decision === "human" ? "**要確認**" : "自動対応"} |`,
    ),
  ].join("\n");
  const verified = VERIFY_STATUSES.map((s) => review.verified.filter((v) => v.status === s).length);
  return [
    `## 自動レビュー サマリ (${review.round} 回目)`,
    `対象コミット: ${review.headSha}`,
    review.summary,
    `新しい指摘: ${review.findings.length} 件 (${SEVERITIES.map((s) => `${s} ${count((f) => f.severity === s)}`).join(" / ")})、うち人間の確認が必要: ${human} 件`,
    review.findings.length > 0 ? table : null,
    review.verified.length > 0
      ? `前回までの指摘の確認: 修正済み ${verified[0]} / 説明を了承 ${verified[1]} / 未解消 ${verified[2]}`
      : null,
    "実装とは別のエージェントによるレビューです。指摘は 1 件ずつ別のスレッドに分けています。",
    markers.summary(review.round),
  ]
    .filter((part) => part !== null)
    .join("\n\n");
}

export function verifyBody(entry, round) {
  const label = { fixed: "修正を確認しました", accepted: "説明を了承しました", not_fixed: "未解消です" };
  return `**${label[entry.status]}** (${round} 回目のレビュー)\n\n${entry.note}\n\n${markers.verify(round)}`;
}
