// 本文を行ごとに読み、コードと、それ以外の文章を分ける。
const CONTAINER = "[\\s>]*(?:(?:[-*+]|\\d+[.)])\\s+)*";
// ``` の行の残りにバッククォートがあれば、コードブロックではなく文中のコード
const FENCE = new RegExp(`^(${CONTAINER})(?:(\`{3,})([^\`]*)|(~{3,})(.*))$`);
const COMMENT_OR_CODE = /<!--[\s\S]*?(?:-->|$)|(?<!`)(`+)(?!`)(?:(?!\n\s*\n)[\s\S])*?[^`]\1(?!`)/g;
/** 文中のコードを置き換える文字。空白にすると、行末や中身の有無を取り違える。 */
export const CODE_MARK = "\u2423";

/** コードブロックを { language, line, end, text } の一覧にする。line は 1 行目の番号。 */
export function codeBlocks(markdown) {
  const blocks = [];
  let open = null;
  const close = (end) => {
    blocks.push({ language: open.language, line: open.line, end, text: open.lines.join("\n") });
    open = null;
  };
  markdown.split("\n").forEach((line, index) => {
    const fence = line.match(FENCE);
    if (!open && fence) {
      const [, container, ticks, tickInfo, tildes, tildeInfo] = fence;
      const quotes = container.split(">").length - 1;
      open = {
        mark: ticks ?? tildes, line: index + 1, lines: [], quote: new RegExp(`^(?:\\s*>\\s?){0,${quotes}}`),
        language: (tickInfo ?? tildeInfo).trim().split(/\s/)[0].toLowerCase(),
      };
    } else if (open && new RegExp(`^[\\s>]*${open.mark[0]}{${open.mark.length},}\\s*$`).test(line)) {
      close(index + 1);
    } else if (open) {
      open.lines.push(line.replace(open.quote, ""));
    }
  });
  if (open) close(Infinity);
  return blocks;
}

/** コードブロックと HTML コメントを空白に、文中のコードを印に置き換えた行の一覧。行番号は変わらない。 */
export function proseLines(markdown) {
  const blocks = codeBlocks(markdown);
  const inBlock = (number) => blocks.some(({ line, end }) => line <= number && number <= end);
  return markdown
    .split("\n")
    .map((line, index) => (inBlock(index + 1) ? "" : line))
    .join("\n")
    .replace(COMMENT_OR_CODE, (found, ticks) => found.replace(/[^\n]/g, ticks ? CODE_MARK : " "))
    .split("\n");
}

/** 記入の説明として書かれたコメントを除いた、1 行の文字。 */
const label = (line) => line.replace(/<!--.*?(-->|$)/g, "").trim();

/** 見出しを { level, text, line } の一覧にする。 */
export function headings(markdown) {
  const raw = markdown.split("\n");
  return proseLines(markdown).flatMap((line, index) => {
    const level = line.match(/^ {0,3}(#{1,6})\s+\S/)?.[1].length;
    // 見出しの中のコードも比べられるよう、文字は元の行から取る
    return level ? [{ level, text: label(raw[index]).replace(/^#+\s+|\s+#+$/g, ""), line: index + 1 }] : [];
  });
}

/** チェック項目の文字の一覧。 */
export function checkboxes(markdown) {
  const raw = markdown.split("\n");
  const pattern = /^\s*[-*+]\s+\[[ xX]\]\s*/;
  return proseLines(markdown)
    .flatMap((line, index) => (pattern.test(line) ? [label(raw[index].replace(pattern, ""))] : []))
    .filter((text) => text !== "");
}

/** 続いた行のまとまり。箇条書きは項目ごと、引用は記号を除いて数える。見出し、表、HTML は除く。 */
export function paragraphs(markdown) {
  const found = [];
  let current = null;
  proseLines(markdown).forEach((line, index) => {
    const text = line.replace(/^[\s>]*>\s?/, "");
    const item = text.match(/^\s*(?:[-*+]|\d+[.)])\s+(.*)$/);
    if (text.trim() === "" || /^\s*(#{1,6}\s|\||<|\[\^?[^\]]+\]:|\[!\w+\]\s*$)/.test(text)) {
      current = null;
    } else if (current && !item) {
      current.lines.push(text);
    } else {
      current = { line: index + 1, lines: [item ? item[1] : text] };
      found.push(current);
    }
  });
  return found;
}
