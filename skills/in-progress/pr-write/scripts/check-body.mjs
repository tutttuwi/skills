#!/usr/bin/env node
// PR / MR の本文を、投稿する前に調べる。
// 使い方: node check-body.mjs 本文.md --host github|gitlab|forgejo [--template テンプレート.md]
// 誤りがあれば終了コード 1。注意は、読み手のためになるかを書き手が判断する。
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { findErrors, findWarnings } from "./lib/rules.mjs";

const HOSTS = ["github", "gitlab", "forgejo"];

/** 改行の違いをそろえて読む。 */
const read = (path) => readFileSync(path, "utf8").replaceAll("\r\n", "\n");

function readTemplate(path) {
  if (/\.ya?ml$/i.test(path)) {
    throw new Error(`テンプレートがフォーム形式です。各欄を「### 欄の名前」、選択肢を「- [ ] 項目」にした .md を作って渡してください: ${path}`);
  }
  const text = read(path);
  if (/^\s*(\[\s*(\{|\])|\{\s*")/.test(text)) {
    throw new Error(`テンプレートが JSON のままです。中身だけを取り出して保存してください: ${path}`);
  }
  return text;
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { host: { type: "string" }, template: { type: "string" } },
  });
  if (positionals.length !== 1 || !HOSTS.includes(values.host)) {
    throw new Error(`使い方: node check-body.mjs 本文.md --host ${HOSTS.join("|")} [--template テンプレート.md]`);
  }
  const body = read(positionals[0]);
  const template = values.template ? readTemplate(values.template) : "";
  const errors = findErrors(body, template);
  const warnings = findWarnings(body, template, values.host);
  for (const message of errors) console.log(`誤り: ${message}`);
  for (const message of warnings) console.log(`注意: ${message}`);
  console.log(`誤り ${errors.length} 件、注意 ${warnings.length} 件`);
  return errors.length > 0 ? 1 : 0;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(`error: ${error.message}`);
  process.exitCode = 2;
}
