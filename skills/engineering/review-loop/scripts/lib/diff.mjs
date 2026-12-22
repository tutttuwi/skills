// ファイルごとの patch (`@@` から始まる unified diff) を読み、
// 指摘を diff のどこに付けられるかを決める。

const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** 変更後の行番号 -> { hunk, oldLine } の Map。追加行の oldLine は null。 */
export function commentableLines(patch) {
  const lines = new Map();
  let hunk = -1;
  let oldLine = 0;
  let newLine = 0;
  for (const text of (patch ?? "").split("\n")) {
    const header = text.match(HUNK_HEADER);
    if (header) {
      hunk += 1;
      oldLine = Number(header[1]);
      newLine = Number(header[2]);
    } else if (hunk < 0 || text === "" || text.startsWith("\\")) {
      continue;
    } else if (text.startsWith("+")) {
      lines.set(newLine, { hunk, oldLine: null });
      newLine += 1;
    } else if (text.startsWith("-")) {
      oldLine += 1;
    } else {
      lines.set(newLine, { hunk, oldLine });
      newLine += 1;
      oldLine += 1;
    }
  }
  return lines;
}

/**
 * 指摘の付け先を返す。
 * - line: diff 内の行に付ける
 * - file: ファイルは diff にあるが、行は diff の外
 * - outside: ファイル自体が diff にない
 */
export function locate(finding, files) {
  const file = files.find((f) => f.path === finding.path);
  if (!file) return { kind: "outside" };
  const lines = commentableLines(file.patch);
  const end = lines.get(finding.line);
  if (!end) return { kind: "file", file };
  const start = lines.get(finding.startLine);
  const hasRange =
    finding.startLine < finding.line && start !== undefined && start.hunk === end.hunk;
  return {
    kind: "line",
    file,
    line: finding.line,
    oldLine: end.oldLine,
    startLine: hasRange ? finding.startLine : null,
    // 範囲を指定どおりに付けられたときだけ、置換提案を適用できる
    isExact: finding.startLine === undefined || finding.startLine === finding.line || hasRange,
  };
}
