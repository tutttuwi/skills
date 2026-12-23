// HTML の文字の大きさ、明暗差、重なり、枠からのはみ出しの注意を、実際の CLI で確かめる。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { layoutIds, layouts } from '../../skills/productivity/marp-slides/scripts/shared.ts';
import { validate } from './helpers.mjs';

const FILLER = '\n\n<div style="height:380px"></div>';
const page = (body) => `## 見出し\n\n${body}${FILLER}`;
const TEXT_NOTE = /文字(が表示時に|と背景の明暗差|どうしが重なって|が枠から)/;

function pagesWith(output, message) {
  return output.split('\n').filter((line) => line.startsWith('注意 ') && line.includes(message))
    .map((line) => Number(line.match(/(\d+)枚目/)[1]));
}

async function expectPages(name, message, bodies, expected) {
  const { status, output } = await validate(name, bodies.map(page));
  assert.equal(status, 0, output);
  assert.deepEqual(pagesWith(output, message), expected, output);
}

describe('HTML の文字の検査', { concurrency: 3 }, () => {
  test('表示時に 16px 未満の文字と、自動で縮んだコードを注意する', () => expectPages('html-small', '16px 未満', [
    '<p style="font-size:12px">小さい注釈</p>',
    `\`\`\`ts\nconst value = await client.fetch({ ${'option: 1, '.repeat(12)} });\n\`\`\``,
    '<p style="transform:scale(.5)">縮めた文章</p>',
    '<p style="font-size:16px">ちょうどの注釈</p>',
    '```ts\nconst value = 1;\n```',
    '<p style="font-size:12px;visibility:hidden">見えない注釈</p>',
    '<p style="font-size:12px;width:300px;transform:scale(2);transform-origin:0 0">広げた注釈</p>',
  ], [1, 2, 3]));

  test('背景との明暗差が足りない文字を注意し、背景が決まらない文字は対象にしない', () => expectPages('html-contrast', '明暗差', [
    '<p style="color:#ccd">薄い文字</p>',
    '<p style="opacity:.3">透けた文字</p>',
    '<div style="background:#223"><p style="color:#334">濃い面の濃い文字</p></div>',
    '<p style="color:#888;font-size:20px">通常の文字</p>',
    '<p style="color:#888;font-size:30px">大きい文字</p>',
    '<div style="background:#223"><p style="color:#fff">濃い面の白い文字</p></div>',
    '<div style="position:relative"><img src="cover.svg" style="position:absolute;width:600px;height:90px"><p style="position:relative;color:#fff">写真の上の文字</p></div>',
    '<div style="background:linear-gradient(#000,#111)"><p style="color:#fff">グラデーションの上の文字</p></div>',
  ], [1, 2, 3, 4]));

  test('HTML の文字どうしの重なりを注意する', () => expectPages('html-overlap', '重なっています', [
    '<p style="height:0;margin:0">一つ目の文章</p><p>二つ目の文章</p>',
    '<p>一つ目の文章</p><p>二つ目の<strong>文章</strong></p>',
    '<p style="line-height:1">詰めた一行目<br>詰めた二行目</p>',
  ], [1]));

  test('枠や面からはみ出した文字を注意し、枠に載せた札は対象にしない', () => expectPages('html-box', '枠からはみ出して', [
    '<div class="card" style="height:40px"><h3>見出し</h3><p>枠の下に出る説明</p></div>',
    '<div style="width:200px;border:1px solid"><p style="white-space:nowrap">枠の右へ長く続いて外に出てしまう説明</p></div>',
    '<div class="card"><h3>見出し</h3><p>収まる説明</p></div>',
    '<div class="card" style="position:relative"><span style="position:absolute;top:-30px">札</span><p>説明</p></div>',
  ], [1, 2]));

  for (const size of ['16:9', '4:3']) {
    test(`${size}: 全レイアウト見本に、HTML の文字の注意が出ない`, async () => {
      const ids = layoutIds();
      const slides = ids.map((id) => readFileSync(join(layouts, id, 'slide.md'), 'utf8')
        .split(/^---[ \t]*\r?$/m)[2].trim().replaceAll('../cover.svg', './cover.svg'));
      const results = await Promise.all(['corporate', 'dark-tech', 'paper-ink'].map((theme) =>
        validate(`html-layouts-${theme}-${size[0]}`, slides, { size, theme })));
      for (const { status, output } of results) {
        assert.equal(status, 0, output);
        const found = output.split('\n').filter((line) => TEXT_NOTE.test(line) && !line.includes('SVG'))
          .map((line) => `${ids[line.match(/(\d+)枚目/)[1] - 1]} ${line}`);
        assert.deepEqual(found, []);
      }
    });
  }
});
