// marp-slides のテストで共有する部品。Chrome が見つからなければ chromePath() が失敗する。
import { spawn } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromePath, layouts, render } from '../../skills/productivity/marp-slides/scripts/shared.ts';

export const skill = fileURLToPath(new URL('../../skills/productivity/marp-slides/', import.meta.url));
export const work = mkdtempSync(join(tmpdir(), 'marp-test-'));
copyFileSync(join(layouts, 'cover.svg'), join(work, 'cover.svg'));

let browser;
after(async () => {
  await browser?.close();
  rmSync(work, { recursive: true, force: true });
});

export function run(script, ...args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, output }));
  });
}

export function writeDeck(name, slides, { size = '16:9', theme = 'corporate', style = '' } = {}) {
  const file = join(work, `${name}.md`);
  const css = style && `style: |\n${style.replace(/^/gm, '  ')}\n`;
  const header = `---\nmarp: true\ntheme: ${theme}\nsize: ${size}\nlang: ja\n${css}---\n\n`;
  writeFileSync(file, `${header}${slides.join('\n\n---\n\n')}\n`);
  return file;
}

export const validate = (...deck) => run(join(skill, 'scripts/validate.ts'), writeDeck(...deck));

// message を含む注意が出たページの番号
export function pagesWith(output, message) {
  return output.split('\n').filter((line) => line.startsWith('注意 ') && line.includes(message))
    .map((line) => Number(line.match(/(\d+)枚目/)[1]));
}

// デッキをブラウザで開き、ページ内で measure を実行した結果を返す
export async function inspect(deck, measure) {
  const file = writeDeck(...deck);
  const html = `${file}.html`;
  await render(file, html, ['--template', 'bare']);
  if (!browser) {
    const { default: puppeteer } = await import(
      pathToFileURL(createRequire(join(skill, 'package.json')).resolve('puppeteer-core')).href);
    browser = await puppeteer.launch({ executablePath: chromePath(), headless: true });
  }
  const page = await browser.newPage();
  try {
    await page.setViewport({ width: 1280, height: 720 });
    await page.goto(pathToFileURL(html).href, { waitUntil: 'load' });
    return await page.evaluate(measure);
  } finally {
    await page.close();
  }
}
