// 本文を行ごとに読み、コードと、それ以外の文章を分ける。
const FENCE = /^[\s>]*(`{3,}|~{3,})\s*([\w-]*)/;

const blank = (text) => text.replace(/[^\n]/g, " ");

/** コードブロックを { language, line, text } の一覧にする。line は 1 行目の番号。 */
export function codeBlocks(markdown) {
  const blocks = [];
  let open = null;
  markdown.split("\n").forEach((line, index) => {
    const fence = line.match(FENCE);
    if (!open && fence) {
      open = { mark: fence[1], language: fence[2].toLowerCase(), line: index + 1, lines: [] };
    } else if (open && new RegExp(`^[\\s>]*${open.mark[0]}{${open.mark.length},}\\s*$`).test(line)) {
      blocks.push({ language: open.language, line: open.line, end: index + 1, text: open.lines.join("\n") });
      open = null;
    } else if (open) {
      open.lines.push(line);
    }
  });
  if (open) blocks.push({ language: open.language, line: open.line, end: Infinity, text: open.lines.join("\n") });
  return blocks;
}

/** コードと HTML コメントを空白に置き換えた行の一覧。行番号は変わらない。 */
export function proseLines(markdown) {
  const blocks = codeBlocks(markdown);
  const inBlock = (number) => blocks.some(({ line, end }) => line <= number && number <= end);
  return markdown
    .split("\n")
    .map((line, index) => (inBlock(index + 1) ? "" : line))
    .join("\n")
    .replace(/<!--[\s\S]*?(-->|$)/g, blank)
    .replace(/(`+)(?!`)([^\n]*?[^`\n])\1(?!`)/g, blank)
    .split("\n");
}

/** 見出しを { level, text, line } の一覧にする。 */
export function headings(markdown) {
  return proseLines(markdown).flatMap((line, index) => {
    const level = line.match(/^ {0,3}(#{1,6})\s+\S/)?.[1].length;
    // 見出しの中のコードも比べられるよう、文字は元の行から取る
    const text = markdown.split("\n")[index].replace(/^\s*#+\s+|\s+#*\s*$/g, "");
    return level ? [{ level, text, line: index + 1 }] : [];
  });
}

/** 箇条書き、表、見出し、引用、HTML を除いた、続いた行のまとまり。 */
export function paragraphs(markdown) {
  const isPlain = (line) => line.trim() !== "" && !/^\s*([-*+]\s|\d+[.)]\s|#{1,6}\s|[|>]|<|\[\^?[^\]]+\]:)/.test(line);
  const found = [];
  let current = null;
  proseLines(markdown).forEach((line, index) => {
    if (!isPlain(line)) {
      current = null;
    } else if (current) {
      current.lines.push(line);
    } else {
      current = { line: index + 1, lines: [line] };
      found.push(current);
    }
  });
  return found;
}
