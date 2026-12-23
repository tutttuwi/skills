// HTML の文字の大きさ、明暗差、重なり、枠からのはみ出しの注意を、実際の CLI で確かめる。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { layoutIds, layouts, themeIds } from '../../skills/productivity/marp-slides/scripts/shared.ts';
import { pagesWith, validate } from './helpers.mjs';

const FILLER = '\n\n<div style="height:380px"></div>';
const page = (body) => `## 見出し\n\n${body}${FILLER}`;
// 幅 1100px に広げた、または縮めた SVG の濃い面に HTML を載せる
const svgHtml = (width, html) => `<svg viewBox="0 0 ${width} ${width * 0.3}" width="1100" height="330" ` +
  `xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#112233"/>` +
  `<foreignObject width="100%" height="100%">${html}</foreignObject></svg>`;
const TEXT_NOTE = /文字(が表示時に|と背景の明暗差|どうしが重なって|が枠から)/;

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
    svgHtml(400, '<p style="font-size:12px;margin:0">図の中で広がる文字</p>'),
    svgHtml(2000, '<p style="font-size:24px;margin:0">図の中で縮む文字</p>'),
    `### <!-- fit --> ${'長いフィット見出し'.repeat(14)}`,
    '### <!-- fit --> 短いフィット見出し',
    '<p style="zoom:.5">zoom で縮めた文章</p>',
    // 21px × 0.8。zoom を二重に数えると、16px 未満と誤る
    '<div style="zoom:.8">\n\n```ts\nconst value = 1;\n```\n\n</div>',
    // 幅ではなく高さに合わせて縮む
    `\`\`\`ts\n${'const value = 1;\n'.repeat(60)}\`\`\``,
  ], [1, 2, 3, 9, 10, 12, 14]));

  test('検証を始めた時点でコードの自動縮小が終わっていなくても、はみ出しにしない', async () => {
    // 縮小の処理を、validate.ts が document.fonts.ready を読んだあとの描画まで遅らせる
    const delay = `<script>
const measured = new Promise((resolve) => {
  const { ready } = document.fonts;
  Object.defineProperty(document.fonts, 'ready', { get() { resolve(); return ready; } });
});
const Observer = window.ResizeObserver;
window.ResizeObserver = class extends Observer {
  constructor(callback) { super((...args) => measured.then(() => requestAnimationFrame(() => callback(...args)))); }
};
</script>`;
    const code = `\`\`\`ts\nconst value = { ${'option: 1, '.repeat(80)} };\n\`\`\``;
    const { status, output } = await validate('html-scaling', [`${page(code)}\n\n${delay}`]);
    assert.equal(status, 0, output);
    assert.deepEqual(pagesWith(output, '16px 未満'), [1], output);
  });

  test('背景との明暗差が足りない文字を注意し、背景が決まらない文字は対象にしない', () => expectPages('html-contrast', '明暗差', [
    '<p style="color:#ccd">薄い文字</p>',
    '<p style="opacity:.3">透けた文字</p>',
    '<div style="background:#223"><p style="color:#334">濃い面の濃い文字</p></div>',
    '<p style="color:#888;font-size:20px">通常の文字</p>',
    '<p style="color:#888;font-size:30px">大きい文字</p>',
    '<div style="background:#223"><p style="color:#fff">濃い面の白い文字</p></div>',
    '<div style="position:relative"><img src="cover.svg" style="position:absolute;width:600px;height:90px"><p style="position:relative;color:#fff">写真の上の文字</p></div>',
    '<div style="background:linear-gradient(#000,#111)"><p style="color:#fff">グラデーションの上の文字</p></div>',
    svgHtml(400, '<p style="color:#fff;margin:0">濃い図形の上の文字</p>'),
    '![bg right:30%](cover.svg)\n\n<p style="color:#ddd">画像の隣の薄い文字</p>',
    '![bg right:30%](cover.svg)\n\n<p>画像の隣の文字</p>',
    '![bg](cover.svg)\n\n<p style="color:#ddd">画像の上の文字</p>',
    '<style scoped>section { --paper: #112233; --ink: #fff; }</style>\n\n![bg right:30%](cover.svg)\n\n<p>濃い背景の白い文字</p>',
  ], [1, 2, 3, 4, 10]));

  test('header と footer を付けても、同梱テーマの色のままで明暗差の注意が出ない', async () => {
    const slides = ['<!-- header: 資料名 -->\n<!-- footer: 社外秘 -->\n\n' + page('<p>本文</p>')];
    const outputs = await Promise.all(themeIds().map((theme) => validate(`html-header-${theme}`, slides, { theme })));
    for (const { status, output } of outputs) {
      assert.equal(status, 0, output);
      assert.deepEqual(pagesWith(output, '明暗差'), [], output);
    }
  });

  test('HTML の文字どうしの重なりを注意する', () => expectPages('html-overlap', '重なっています', [
    '<p style="height:0;margin:0">一つ目の文章</p><p>二つ目の文章</p>',
    '<p>一つ目の文章</p><p>二つ目の<strong>文章</strong></p>',
    '<p style="line-height:1">詰めた一行目<br>詰めた二行目</p>',
    '<p style="font-size:40px">今日は<ruby>承<rt>うけたまわ</rt></ruby>る内容です。</p>',
    '### <!-- fit --> 可',
  ], [1]));

  test('枠や面からはみ出した文字を注意し、枠に載せた札は対象にしない', () => expectPages('html-box', '枠からはみ出して', [
    '<div class="card" style="height:40px"><h3>見出し</h3><p>枠の下に出る説明</p></div>',
    '<div style="width:200px;border:1px solid"><p style="white-space:nowrap">枠の右へ長く続いて外に出てしまう説明</p></div>',
    '<div class="card"><h3>見出し</h3><p>収まる説明</p></div>',
    '<div class="card" style="position:relative"><span style="position:absolute;top:-30px">札</span><p>説明</p></div>',
  ], [1, 2]));

  for (const size of ['16:9', '4:3']) {
    test(`${size}: 全レイアウト見本に、HTML の文字の注意が出ない`, async () => {
      const names = layoutIds();
      const slides = names.map((id) => readFileSync(join(layouts, id, 'slide.md'), 'utf8')
        .split(/^---[ \t]*\r?$/m)[2].trim().replaceAll('../cover.svg', './cover.svg'));
      const results = await Promise.all(['corporate', 'dark-tech', 'paper-ink'].map((theme) =>
        validate(`html-layouts-${theme}-${size[0]}`, slides, { size, theme })));
      for (const { status, output } of results) {
        assert.equal(status, 0, output);
        const found = output.split('\n').filter((line) => TEXT_NOTE.test(line) && !line.includes('SVG'))
          .map((line) => `${names[line.match(/(\d+)枚目/)[1] - 1]} ${line}`);
        assert.deepEqual(found, []);
      }
    });
  }
});
