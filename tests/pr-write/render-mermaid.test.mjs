// ブラウザと npx は使わない。偽の npx で、結果の伝え方だけを確かめる。
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const script = join(dirname(fileURLToPath(import.meta.url)), "../../skills/in-progress/pr-write/scripts/render-mermaid.mjs");
const FAKE_NPX = `#!${process.execPath}
const { readFileSync, writeFileSync } = require("node:fs");
const value = (name) => process.argv[process.argv.lastIndexOf(name) + 1];
const text = readFileSync(value("-i"), "utf8");
// 対象のリポジトリの .npmrc を読ませない
if (require("node:fs").existsSync(".npmrc")) { console.error("read .npmrc"); process.exit(1); }
if (/^>/m.test(text)) { console.error("Error: Parse error on line 1"); process.exit(1); }
if (text.includes("BROKEN")) { console.error("Error: Parse error on line 2:\\nflowchart BROKEN\\n    at x (file:///x)"); process.exit(1); }
if (text.includes("CRASH")) { console.error("Failed to launch the browser process"); process.exit(1); }
writeFileSync(value("-o"), "png");
`;

function render(body, { hasBrowser = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "pr-write-"));
  try {
    mkdirSync(join(dir, "bin"));
    writeFileSync(join(dir, "bin/npx"), FAKE_NPX);
    chmodSync(join(dir, "bin/npx"), 0o755);
    writeFileSync(join(dir, "chrome"), "");
    writeFileSync(join(dir, "body.md"), body);
    writeFileSync(join(dir, ".npmrc"), "registry=https://example.invalid/");
    const env = {
      ...process.env,
      PATH: `${join(dir, "bin")}${delimiter}${process.env.PATH}`,
      CHROME_PATH: hasBrowser ? join(dir, "chrome") : "",
    };
    const { status, stdout, stderr } = spawnSync(
      process.execPath, [script, join(dir, "body.md"), "--out", join(dir, "out")], { encoding: "utf8", env, cwd: dir },
    );
    const images = [1, 2].filter((n) => existsSync(join(dir, `out/diagram-${n}.png`)));
    return { status, out: stdout + stderr, images };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const diagram = (label) => `説明です。\n\n\`\`\`mermaid\nflowchart TD\n  A["${label}"]\n\`\`\`\n`;

test("図ごとに画像を作る。ほかのコードは対象にしない", () => {
  const { status, out, images } = render(`${diagram("受付")}\n\`\`\`bash\nBROKEN\n\`\`\`\n\n${diagram("登録")}`);
  assert.equal(status, 0, out);
  assert.deepEqual(images, [1, 2]);
});

test("書き誤りのある図は、行番号と理由を示して 1 で終わる。残りの図も調べる", () => {
  const { status, out, images } = render(`${diagram("BROKEN")}\n${diagram("登録")}`);
  assert.equal(status, 1, out);
  assert.match(out, /誤り: 3 行目の図/);
  assert.match(out, /Parse error on line 2/);
  assert.ok(!out.includes("file:///"));
  assert.deepEqual(images, [2]);
});

test("ブラウザの失敗は、図の誤りとは言わず、未確認として 2 で終わる", () => {
  const { status, out } = render(diagram("CRASH"));
  assert.equal(status, 2, out);
  assert.match(out, /未確認/);
  assert.ok(!out.includes("誤り:"));
});

test("図がなければ、ブラウザがなくても 0 で終わる", () => {
  assert.equal(render("図のない本文", { hasBrowser: false }).status, 0);
});

test("引用の中の図は、引用の記号を除いて画像にする", () => {
  const quoted = diagram("受付").trimEnd().split("\n").map((line) => `> ${line}`).join("\n");
  const { status, out, images } = render(quoted);
  assert.equal(status, 0, out);
  assert.deepEqual(images, [1]);
});
