#!/usr/bin/env node
// 議事録の JSON を原文と照合し、Markdown の議事録にする。
//
// 使い方: node build_minutes.mjs <minutes.json> <原文 (.txt / .md / .vtt / .srt)> <出力.md>
//
// 引用が原文にない、担当者が名簿にない、期限の根拠がない、といった誤りがあれば、
// 全部を一度に示して止まる。そのとき議事録は書き出さない。
import { existsSync, readFileSync, writeFileSync } from "node:fs";

// 短い引用は「はい」のようにどこにでも一致し、根拠にならない
const MIN_QUOTE_LENGTH = 8;
const MIN_SPOKEN_LENGTH = 4;
const UNDECIDED = "未定";
const NO_DUE_SORT_KEY = "9999-99-99";
const TEXT_LISTS = ["attendees", "summary", "uncertain"];
const QUOTED_LISTS = ["decisions", "open_items"];

const squash = (text) => text.normalize("NFKC").replace(/\s+/g, "");
const isText = (value) => typeof value === "string";
const isFilled = (value) => isText(value) && value.trim() !== "";
const personKey = (name) => squash(name).replace(/(さん|様|氏|くん|君)$/, "");
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const ownersOf = (owner) => owner.split(/[、,，・/／]/).map((name) => name.trim()).filter(Boolean);

function isDay(text) {
  if (!isText(text) || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const time = Date.parse(`${text}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text);
}

/** 字幕なら発言だけを取り出す。キュー ID、時刻、NOTE、STYLE、タグは発言ではない。 */
function subtitleCues(source) {
  return source.split(/\r?\n[ \t]*\r?\n/).flatMap((block) => {
    const lines = block.split(/\r?\n/);
    const timing = lines.findIndex((line) => /^\s*[\d:.,]+\s+-->\s/.test(line));
    return timing < 0 ? [] : [lines.slice(timing + 1).join("\n").replace(/<[^>]*>/g, "")];
  });
}

const dropSpeaker = (text) => text.replace(/^\s*[^:：。、\n]{1,40}[:：]\s*/, "");

/** 引用と照らし合わせる文章。字幕は、キューごとに付く話者名を外した形とも照合する。 */
function searchableTexts(source) {
  const cues = subtitleCues(source);
  const variants = cues.length > 0 ? [cues, cues.map(dropSpeaker)] : [[source]];
  return variants.map((parts) => squash(parts.join("\n")));
}

const appearsIn = (texts, quote) => texts.some((text) => text.includes(squash(quote)));

function checkQuote(where, quote, spoken) {
  if (!isFilled(quote)) return [`${where} がありません`];
  // 話者名や時刻だけの引用は、長さが足りていても根拠にならない
  if (squash(quote).length < MIN_QUOTE_LENGTH || squash(dropSpeaker(quote)).length < MIN_SPOKEN_LENGTH) {
    return [`${where} が短すぎます。前後の発言を含めて ${MIN_QUOTE_LENGTH} 文字以上にしてください: ${quote}`];
  }
  return appearsIn(spoken, quote) ? [] : [`${where} が原文に見つかりません: ${quote}`];
}

function checkQuoted(where, item, spoken) {
  if (!isObject(item)) return [`${where}: オブジェクトではありません`];
  return [
    ...(isFilled(item.text) ? [] : [`${where}: text がありません`]),
    ...checkQuote(`${where}: quote`, item.quote, spoken),
  ];
}

function checkDue(where, todo, { minutes, spoken }) {
  const { due, due_text: dueText, due_quote: dueQuote = "" } = todo;
  if (!isText(due) || !isText(dueText) || !isText(dueQuote)) {
    return [`${where}: due、due_text、due_quote は文字列にしてください`];
  }
  const quoteProblems = isFilled(dueQuote) ? checkQuote(`${where}: due_quote`, dueQuote, spoken) : [];
  if (quoteProblems.length > 0) return quoteProblems;
  const sources = [todo.quote, dueQuote].filter(isFilled).map(squash);
  if (isFilled(dueText) && !appearsIn(sources, dueText)) {
    return [`${where}: due_text が quote にも due_quote にもありません: ${dueText}`];
  }
  if (due === "") return [];
  if (!isDay(due)) return [`${where}: due が正しい日付ではありません: ${due}`];
  if (due < minutes.date) return [`${where}: due が会議の日より前です: ${due}`];
  return isFilled(dueText) ? [] : [`${where}: due の根拠になる due_text がありません`];
}

function checkOwner(where, owner, { attendees, others = [] }) {
  if (!isText(owner)) return [`${where}: owner は文字列にしてください (不明なら空文字)`];
  const known = new Set([...attendees, ...others].map(personKey));
  return ownersOf(owner)
    .filter((name) => !known.has(personKey(name)))
    .map((name) => `${where}: 担当の「${name}」が attendees にも others にもありません`);
}

function checkTodo(where, todo, context) {
  if (!isObject(todo)) return [`${where}: オブジェクトではありません`];
  return [
    ...(isFilled(todo.task) ? [] : [`${where}: task がありません`]),
    ...checkOwner(where, todo.owner, context.minutes),
    ...checkDue(where, todo, context),
    ...checkQuote(`${where}: quote`, todo.quote, context.spoken),
  ];
}

function checkTopic(where, topic, spoken) {
  if (!isObject(topic) || !isFilled(topic.title) || !Array.isArray(topic.points)) {
    return [`${where}: title と points が必要です`];
  }
  return topic.points.flatMap((point, i) => checkQuoted(`${where}.points[${i}]`, point, spoken));
}

function checkShape(minutes) {
  if (!isObject(minutes)) return ["JSON の一番外側がオブジェクトではありません"];
  const lists = [...QUOTED_LISTS, "topics", "todos"].filter((key) => !Array.isArray(minutes[key]));
  const required = "others" in minutes ? [...TEXT_LISTS, "others"] : TEXT_LISTS;
  const texts = required.filter((key) => !Array.isArray(minutes[key]) || !minutes[key].every(isFilled));
  return [
    ...(isFilled(minutes.title) ? [] : ["title がありません"]),
    ...(isDay(minutes.date) ? [] : [`date が正しい日付ではありません: ${minutes.date}`]),
    ...lists.map((key) => `${key} は配列にしてください (なければ [])`),
    ...texts.map((key) => `${key} は空でない文字列の配列にしてください (なければ [])`),
  ];
}

function validate(minutes, source) {
  const shape = checkShape(minutes);
  if (shape.length > 0) return shape;
  const spoken = searchableTexts(source);
  const context = { minutes, spoken };
  return [
    ...QUOTED_LISTS.flatMap((key) =>
      minutes[key].flatMap((item, i) => checkQuoted(`${key}[${i}]`, item, spoken)),
    ),
    ...minutes.topics.flatMap((topic, i) => checkTopic(`topics[${i}]`, topic, spoken)),
    ...minutes.todos.flatMap((todo, i) => checkTodo(`todos[${i}]`, todo, context)),
  ];
}

const oneLine = (text) => text.replace(/\s*\r?\n\s*/g, " ").trim();
const cell = (text) => oneLine(text).replaceAll("|", "\\|");
const bullets = (texts) => (texts.length > 0 ? texts.map((t) => `- ${oneLine(t)}`).join("\n") : "なし");

function dueLabel({ due, due_text: dueText }) {
  if (due !== "") return `${due} (${dueText})`;
  return dueText.trim() === "" ? UNDECIDED : `${UNDECIDED} (${dueText})`;
}

function todoTable(todos) {
  if (todos.length === 0) return "なし";
  const sorted = todos.toSorted((a, b) =>
    (a.due || NO_DUE_SORT_KEY).localeCompare(b.due || NO_DUE_SORT_KEY),
  );
  const rows = sorted.map(
    (todo, i) => `| ${i + 1} | ${cell(todo.task)} | ${cell(todo.owner) || UNDECIDED} | ${cell(dueLabel(todo))} |`,
  );
  return ["| # | すること | 担当 | 期限 |", "| --- | --- | --- | --- |", ...rows].join("\n");
}

function render(minutes) {
  const textsOf = (items) => items.map((item) => item.text);
  const about = [
    `- 日時: ${minutes.date}${isFilled(minutes.time) ? ` ${minutes.time}` : ""}`,
    ...(isFilled(minutes.place) ? [`- 場所: ${minutes.place}`] : []),
    ...(minutes.attendees.length > 0 ? [`- 出席: ${minutes.attendees.join("、")}`] : []),
    ...(minutes.others?.length > 0 ? [`- 出席者以外の担当: ${minutes.others.join("、")}`] : []),
  ];
  const topics = minutes.topics.map((t) => `### ${oneLine(t.title)}\n\n${bullets(textsOf(t.points))}`);
  const sections = [
    `# ${oneLine(minutes.title)}`,
    about.join("\n"),
    ...(minutes.summary.length > 0 ? [`## まとめ\n\n${bullets(minutes.summary)}`] : []),
    `## 決定事項\n\n${bullets(textsOf(minutes.decisions))}`,
    `## TODO\n\n${todoTable(minutes.todos)}`,
    `## 未決・持ち越し\n\n${bullets(textsOf(minutes.open_items))}`,
    ...(topics.length > 0 ? [`## 議論の内容\n\n${topics.join("\n\n")}`] : []),
    ...(minutes.uncertain.length > 0 ? [`## 確認が必要な箇所\n\n${bullets(minutes.uncertain)}`] : []),
  ];
  return `${sections.join("\n\n")}\n`;
}

function readJson(path) {
  const text = readFileSync(path, "utf8");
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`JSON として読めません: ${path} (${error.message})`);
  }
}

function main([jsonPath, sourcePath, outPath, ...extra]) {
  if (!outPath || extra.length > 0) {
    throw new Error("使い方: build_minutes.mjs <minutes.json> <原文> <出力.md>");
  }
  const minutes = readJson(jsonPath);
  const problems = validate(minutes, readFileSync(sourcePath, "utf8"));
  if (problems.length > 0) {
    const stale = existsSync(outPath) ? `\n${outPath} は前回のままで、今の JSON とは合っていません。` : "";
    throw new Error(`${problems.length} 件の誤りがあります。\n${problems.map((p) => `- ${p}`).join("\n")}${stale}`);
  }
  writeFileSync(outPath, render(minutes));
  const { decisions, todos, open_items: openItems } = minutes;
  console.log(`${outPath} を作りました (決定 ${decisions.length} / TODO ${todos.length} / 未決 ${openItems.length})`);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(`error: ${error.message}`);
  process.exit(1);
}
