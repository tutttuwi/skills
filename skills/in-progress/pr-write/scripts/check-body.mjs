#!/usr/bin/env node
// PR / MR の本文を、投稿する前に調べる。
// 使い方: node check-body.mjs 本文.md --host github|gitlab [--template テンプレート.md]
// 誤りがあれば終了コード 1。注意は、読み手のためになるかを書き手が判断する。
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { findErrors, findWarnings } from "./lib/rules.mjs";

const HOSTS = ["github", "gitlab"];

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { host: { type: "string" }, template: { type: "string" } },
  });
  if (positionals.length !== 1 || !HOSTS.includes(values.host)) {
    throw new Error("使い方: node check-body.mjs 本文.md --host github|gitlab [--template テンプレート.md]");
  }
  const body = readFileSync(positionals[0], "utf8");
  const template = values.template ? readFileSync(values.template, "utf8") : "";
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
