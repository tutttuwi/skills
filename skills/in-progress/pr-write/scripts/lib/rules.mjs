// 本文の決まり。findErrors は投稿してはいけない誤り、findWarnings は読みにくくなりそうな箇所。
import { checkboxes, CODE_MARK, codeBlocks, headings, paragraphs, proseLines } from "./markdown.mjs";

// 改行 1 つが、そのまま改行として表示される投稿先
const HARD_BREAK_HOSTS = new Set(["github", "forgejo"]);
const MAX_SENTENCE = 100;
const MAX_PARAGRAPH = 250;
const MAX_BODY = 2500;
const MAX_DIAGRAMS = 2;
// GitHub の図で、箱の文字が折り返される幅 (半角で数える)
const MAX_LABEL = 14;
const SNIPPET = 40;

const SECRETS = [
  /\bgh[pousr]_[A-Za-z0-9]{20,}/, /\bgithub_pat_\w{20,}/, /\bglpat-[\w-]{20,}/, /\bAKIA[0-9A-Z]{16}\b/,
  /\bxox[abprs]-[\w-]{10,}/, /\bsk-[\w-]{20,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  // Forgejo のトークン。コミットの番号と同じ形なので、認証の書き方のときだけ拒む
  /\bAuthorization:\s*(?:token|bearer)\s+[0-9a-f]{40}\b/i,
];
const LOCAL_PATH =
  /(?<![\w.-])(?:\/Users\/\w[^\s/`]*|\/Volumes\/\w[^\s/`]*|\/private\/(?:tmp|var)\/|\/var\/folders\/|[A-Z]:\\Users\\\w[^\s\\`]*|file:\/\/\/)/;
// コンテナの中のパスとしても使われるので、止めずに知らせる
const HOME_PATH = /(?<![\w.-])\/home\/\w[^\s/`]*/;
const HTML_TAGS = new Set(
  ("a b blockquote br code dd del details div dl dt em h1 h2 h3 h4 h5 h6 hr i img ins kbd li ol p picture pre q s samp " +
    "source span strike strong sub summary sup table tbody td tfoot th thead tr tt ul var").split(" "),
);
// 説明がなくても通じる略語
const KNOWN = new Set(
  ("AI API APIS ASCII AWS CD CI CLI CPU CSS CSV DB DNS EOF GCP GPU HTML HTTP HTTPS ID IDE IDS IP IT JPEG JS JSON JST " +
    "LGTM MP3 MP4 MB GB KB MR MRS NG OK OS PC PDF PNG PR PRS RAM README SDK SQL SSH SVG TODO TS UI URI URL URLS USB UTC UTF UX " +
    "XML YAML ZIP GET POST PUT PATCH DELETE HEAD NOTE TIP IMPORTANT WARNING CAUTION").split(" "),
);
const ABBREVIATION = /(?<![\w\-/.@#])[A-Z][A-Z0-9]{1,6}s?(?![\w\-/@]|\.\w)/g;
// D08 や F15 のような、項目に振った番号。P95 (値の小さいほうから 95% の位置) は用語なので除かない
const ITEM_NUMBER = /^(?!P\d)[A-Z]\d+$/;
const JAPANESE = /[ぁ-んァ-ヶ一-龠]/;

const snippet = (text) => text.replaceAll(new RegExp(`${CODE_MARK}+`, "g"), "`…`").trim().slice(0, SNIPPET);
const unique = (items) => [...new Set(items)];
/** テンプレートの先頭の設定 (フロントマター) は本文に入れない。 */
const withoutFrontMatter = (markdown) => markdown.replace(/^\s*---\n[\s\S]*?\n---\n/, "");

export function findErrors(body, template) {
  if (body.trim() === "") return ["本文が空です"];
  return [
    ...secretErrors(body), ...placeholderErrors(body), ...vanishingTagErrors(body), ...templateErrors(body, template),
  ];
}

export function findWarnings(body, template, host) {
  return [
    ...homePathWarnings(body), ...plainTemplateWarnings(template), ...leftoverWarnings(body, template),
    ...emptySectionWarnings(body), ...abbreviationWarnings(body),
    ...lineBreakWarnings(body, host), ...lengthWarnings(body), ...imageWarnings(body), ...diagramWarnings(body),
  ];
}

function secretErrors(body) {
  return body.split("\n").flatMap((line, index) => [
    // 値そのものは出さない
    ...(SECRETS.some((pattern) => pattern.test(line)) ? [`秘密情報のような文字列があります (${index + 1} 行目)`] : []),
    ...(LOCAL_PATH.test(line) ? [`手元のパスがあります (${index + 1} 行目): ${line.match(LOCAL_PATH)[0]}`] : []),
  ]);
}

function placeholderErrors(body) {
  return proseLines(body).flatMap((line, index) =>
    (line.match(/\{\{.*?\}\}|%\{\w+\}|<[^\x00-\x7F][^<>\n]*>/g) ?? []).map(
      (found) => `書きかけの箇所が残っています (${index + 1} 行目): ${found}`,
    ),
  );
}

function vanishingTagErrors(body) {
  return proseLines(body).flatMap((line, index) =>
    [...line.matchAll(/<\/?([A-Za-z][\w-]*)(?:\s[^<>]*)?\/?>/g)]
      .filter(([, name]) => !HTML_TAGS.has(name.toLowerCase()))
      .map(([tag]) => `表示から消えます。文字として書くなら \` で囲んでください (${index + 1} 行目): ${tag}`),
  );
}

/** 同じものが複数あれば数も比べて、present に足りないものを返す。 */
function lacking(expected, present, matches) {
  const rest = [...present];
  return expected.filter((text) => {
    const index = rest.findIndex((item) => matches(item, text));
    if (index >= 0) rest.splice(index, 1);
    return index < 0;
  });
}

function templateErrors(body, template) {
  const present = headings(body).map(({ text }) => text);
  const expected = headings(withoutFrontMatter(template)).map(({ text }) => text);
  const missing = lacking(expected, present, (item, text) => item === text);
  // 項目のあとに補足を書き足すのはよい
  const unchecked = lacking(checkboxes(withoutFrontMatter(template)), checkboxes(body), (item, text) => item.startsWith(text));
  let position = 0;
  for (const text of present) if (text === expected[position]) position += 1;
  return [
    ...missing.map((text) => `テンプレートの見出しがありません。該当しなければ「なし」と書いてください: ${text}`),
    ...(missing.length === 0 && position < expected.length ? ["見出しの順番がテンプレートと違います"] : []),
    ...unchecked.map((text) => `テンプレートのチェック項目がありません: ${snippet(text)}`),
  ];
}

function homePathWarnings(body) {
  return body.split("\n").flatMap((line, index) =>
    HOME_PATH.test(line) ? [`手元のパスなら消してください (${index + 1} 行目): ${line.match(HOME_PATH)[0]}`] : [],
  );
}

function plainTemplateWarnings(template) {
  const isPlain = template.trim() !== "" && headings(template).length === 0 && checkboxes(template).length === 0;
  return isPlain ? ["テンプレートに見出しもチェック項目もありません。中身だけを保存したファイルか確かめてください"] : [];
}

function leftoverWarnings(body, template) {
  const examples = new Set(
    proseLines(withoutFrontMatter(template))
      .map((line) => line.trim())
      .filter((line) => /[\p{L}\p{N}]/u.test(line) && !/^#|^[-*+]\s+\[[ xX]\]|^\|/.test(line)),
  );
  return proseLines(body).flatMap((line, index) =>
    examples.has(line.trim()) ? [`テンプレートの文がそのまま残っています (${index + 1} 行目): ${snippet(line)}`] : [],
  );
}

function emptySectionWarnings(body) {
  const lines = proseLines(body);
  const blocks = codeBlocks(body);
  const found = headings(body);
  return found.flatMap(({ level, text, line }, index) => {
    const next = found[index + 1];
    const end = next ? next.line - 1 : lines.length;
    const hasContent =
      lines.slice(line, end).some((content) => content.trim() !== "") ||
      blocks.some((block) => block.line > line && block.line <= end);
    return hasContent || (next && next.level > level) ? [] : [`見出しの中身が空です (${line} 行目): ${text}`];
  });
}

function abbreviationWarnings(body) {
  const text = proseLines(body)
    .map((line) => line.replace(/\]\([^)]*\)|https?:\/\/[^\s)）」、。]+/g, "]").replace(/<[^>]*>/g, " "))
    .join("\n");
  const isExplained = (word) =>
    new RegExp(`(?<![A-Za-z0-9])${word}\\*{0,2}\\s*[(（]|[(（]${word}[)）、,:]|^\\s*(?:\\||[-*+])\\s*\\*{0,2}${word}\\*{0,2}\\s*[|:：]`, "m")
      .test(text);
  const words = unique(text.match(ABBREVIATION) ?? []).filter((word) => !KNOWN.has(word.toUpperCase()) && !ITEM_NUMBER.test(word));
  const unexplained = words.filter((word) => !isExplained(word));
  return unexplained.length === 0
    ? []
    : [`説明のない略語があります。読み手が知らなければ、最初の箇所で「略語（何をするものか）」と添えてください: ${unexplained.join("、")}`];
}

function lineBreakWarnings(body, host) {
  const isHardBreak = HARD_BREAK_HOSTS.has(host);
  return paragraphs(body).flatMap(({ line, lines }) =>
    lines.slice(0, -1).flatMap((text, index) => {
      if (/( {2}|\\|<br\s*\/?>)$/.test(text)) return [];
      const endsSentence = /[。．.!?！？:：」）)]["'*_\s]*$/.test(text);
      const where = `(${line + index} 行目): ${snippet(text)}`;
      if (isHardBreak && !endsSentence) return [`文の途中で改行されて表示されます ${where}`];
      if (!isHardBreak && endsSentence) return [`次の行とつながって表示されます。分けるなら空行を入れてください ${where}`];
      return [];
    }),
  );
}

function lengthWarnings(body) {
  const lines = proseLines(body);
  // 文中のコードは、長さによらず 1 字と数える
  const readable = (line) => line.replace(/\]\([^)]*\)/g, "]").replace(/https?:\/\/\S+/g, "").replaceAll(new RegExp(`${CODE_MARK}+`, "g"), CODE_MARK);
  const sentences = lines.flatMap((line, index) =>
    /^\s*\|/.test(line) || !JAPANESE.test(line)
      ? []
      : readable(line).split(/(?<=[。！？])/).map((text) => ({ text: text.trim(), line: index + 1 })),
  );
  const outside = lines.join("\n").replace(/<details[\s\S]*?<\/details>/gi, "").replace(/\s/g, "");
  return [
    ...sentences
      .filter(({ text }) => text.length > MAX_SENTENCE)
      .map(({ text, line }) => `一文が長すぎます (${line} 行目、${text.length} 字): ${snippet(text)}`),
    ...paragraphs(body)
      .map(({ line, lines: rows }) => ({ line, text: readable(rows.join("")) }))
      .filter(({ text }) => JAPANESE.test(text) && text.length > MAX_PARAGRAPH)
      .map(({ line, text }) => `段落が長すぎます (${line} 行目、${text.length} 字): ${snippet(text)}`),
    ...(outside.length > MAX_BODY
      ? [`本文が長すぎます (${outside.length} 字)。細かい経緯やログは <details> に入れるか削ってください`] : []),
  ];
}

function imageWarnings(body) {
  return proseLines(body).flatMap((line, index) =>
    [...line.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)|<img[^>]*\ssrc=["']([^"']+)/gi)]
      .map((match) => match[1] ?? match[2])
      .filter((target) => !/^https?:\/\/|^\/uploads\//.test(target))
      .map((target) => `手元の画像は表示されません。投稿した後に画面から貼ってください (${index + 1} 行目): ${target}`),
  );
}

/** GitHub で単語の途中から折り返される、流れ図の箱の文字。 */
function longLabels({ text }) {
  if (!/^\s*(flowchart|graph)\b/m.test(text)) return [];
  const width = (part) => [...part.trim()].reduce((sum, char) => sum + (char.charCodeAt(0) > 0xff ? 2 : 1), 0);
  return [...text.matchAll(/[[({]"([^"]+)"[\])}]/g)]
    .map(([, label]) => label)
    .filter((label) => label.split(/<br\s*\/?>/i).some((part) => width(part) > MAX_LABEL && /[^\x00-\xff]/.test(part)));
}

function diagramWarnings(body) {
  const lines = body.split("\n");
  const diagrams = codeBlocks(body).filter(({ language }) => language === "mermaid");
  const lead = ({ line }) => lines.slice(0, line - 1).findLast((text) => text.trim() !== "") ?? "#";
  return [
    ...(diagrams.length > MAX_DIAGRAMS ? [`図が ${diagrams.length} 個あります。${MAX_DIAGRAMS} 個までに絞ってください`] : []),
    ...diagrams
      .filter((diagram) => /^\s*(#|```|~~~|<)/.test(lead(diagram)))
      .map(({ line }) => `図の直前に、何の図かを説明する文がありません (${line} 行目)`),
    ...diagrams.flatMap((diagram) =>
      longLabels(diagram).map((label) => `箱の文字が途中で折り返されます。全角 7 字までで <br> を入れてください (${diagram.line} 行目の図): ${label}`)),
  ];
}
