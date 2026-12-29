#!/usr/bin/env node
// 本文の Mermaid の図を 1 つずつ画像にする。書き誤りがあれば、図の場所と理由を示す。
// 使い方: node render-mermaid.mjs 本文.md --out ディレクトリ
// 終了コード: 0 = すべて画像にできた (図がないときも)、1 = 図に誤りがある、2 = 確かめられなかった
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { codeBlocks } from "./lib/markdown.mjs";

const PACKAGE = "@mermaid-js/mermaid-cli@11";
const TIMEOUT_MS = 180_000;
const BROWSERS = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
];

function render(source, image, config, cwd) {
  const args = ["-y", "-p", PACKAGE, "mmdc", "--quiet", "-p", config, "-i", source, "-o", image, "-s", "2"];
  const options = {
    // 対象のリポジトリの .npmrc で取得先が変わらないよう、作業用の場所で動かす
    cwd, timeout: TIMEOUT_MS, encoding: "utf8", shell: process.platform === "win32",
    env: { ...process.env, PUPPETEER_SKIP_DOWNLOAD: "1" },
  };
  return new Promise((done) => {
    execFile("npx", args, options, (error, stdout, stderr) => {
      done({ ok: !error && existsSync(image), output: `${stderr}\n${stdout}\n${error?.message ?? ""}` });
    });
  });
}

/** 図の書き誤りなら、その説明。ブラウザや npx の失敗なら null。 */
function syntaxError(output) {
  const start = output.search(/(Parse|Lexical|Syntax) error|UnknownDiagramError|No diagram type detected/i);
  return start < 0 ? null : output.slice(start).split("\n").filter((line) => !/^\s+at |https?:\/\//.test(line)).slice(0, 5).join("\n");
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: "string" } } });
  if (positionals.length !== 1 || !values.out) throw new Error("使い方: node render-mermaid.mjs 本文.md --out ディレクトリ");
  const diagrams = codeBlocks(readFileSync(positionals[0], "utf8").replaceAll("\r\n", "\n")).filter(({ language }) => language === "mermaid");
  if (diagrams.length === 0) {
    console.log("図はありません");
    return 0;
  }
  const browser = BROWSERS.find((path) => path && existsSync(path));
  if (!browser) throw new Error("Chrome が見つかりません。場所を CHROME_PATH に指定してください。図の見た目は未確認です");
  const out = resolve(values.out);
  mkdirSync(out, { recursive: true });
  const work = mkdtempSync(join(tmpdir(), "pr-write-"));
  try {
    const config = join(work, "puppeteer.json");
    writeFileSync(config, JSON.stringify({ executablePath: browser }));
    let status = 0;
    // 同時に動かすと npx の取得が競合するので、順に処理する
    for (const [index, { line, text }] of diagrams.entries()) {
      const source = join(work, `${index + 1}.mmd`);
      const image = join(out, `diagram-${index + 1}.png`);
      rmSync(image, { force: true });
      writeFileSync(source, text);
      const { ok, output } = await render(source, image, config, work);
      const reason = ok ? null : syntaxError(output);
      if (!ok && !reason) throw new Error(`図を画像にできませんでした。見た目は未確認です\n${output.trim().slice(0, 600)}`);
      console.log(ok ? `${line} 行目の図: ${image}` : `誤り: ${line} 行目の図は表示されません\n${reason}`);
      if (!ok) status = 1;
    }
    return status;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

main().then(
  (status) => { process.exitCode = status; },
  (error) => {
    console.error(`error: ${error.message}`);
    process.exitCode = 2;
  },
);
