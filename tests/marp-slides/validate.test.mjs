// validate.ts の寸法と SVG の文字の判定を、実際の CLI で確かめる。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from './helpers.mjs';

const TEXT = '## 見出しの文\n\n- 項目\n- 項目\n- 項目\n\n本文\n\n本文';
const image = (...options) => options.map((option) => `![bg ${option}](cover.svg)`).join('\n') + `\n\n${TEXT}`;
const figure = (content, width = 1000) =>
  `## 図\n\n<div class="figure"><svg width="1000" height="400" viewBox="0 0 ${width} ${width * 0.4}" xmlns="http://www.w3.org/2000/svg">${content}</svg></div>`;

for (const size of ['16:9', '4:3']) {
  test(`${size}: 背景の有無と分割の割合によらず、規定の寸法のページが通る`, async () => {
    const slides = [TEXT, image(''), image('left'), image('right'), image('right:45%'), image('left:33%'),
      image('right:33.33%'), image('left:37%'), image('right:300px'), image('', ''),
      image('left:30%', 'left:30% vertical')];
    const { status, output } = await validate(`pass-${size[0]}`, slides, { size });
    assert.equal(status, 0, output);
    assert.match(output, new RegExp(`${slides.length}枚を検証しました`));
  });

  test(`${size}: section の寸法を変えたページは、分割背景の有無によらず失敗する`, async () => {
    const changes = ['width: 700px', 'height: 600px', 'max-width: 300px', 'min-height: 760px'];
    const slides = changes.flatMap((css) => [TEXT, image(''), image('right:45%')]
      .map((body) => `<style scoped>section { ${css} !important; }</style>\n\n${body}`));
    const { status, output } = await validate(`fail-${size[0]}`, slides, { size });
    assert.equal(status, 1, output);
    slides.forEach((slide, index) =>
      assert.ok(output.includes(`${index + 1}枚目: 寸法が一致しません`), `${slide}\n${output}`));
  });

  test(`${size}: デッキ全体の style で寸法を変えても失敗する`, async () => {
    // 分割背景のページでは、Marp が !important のない寸法の指定を打ち消すため、1枚目だけが変わる
    const styles = [
      ['section { width: 1000px; }', [1]],
      ['section { height: 600px; }', [1]],
      [':root { width: 1000px; }', [1]],
      ['section { width: 1000px !important; }', [1, 2]],
      ['section { height: 600px !important; }', [1, 2]],
    ];
    await Promise.all(styles.map(async ([style, pages], index) => {
      const { status, output } = await validate(`style-${size[0]}-${index}`, [TEXT, image('right:45%')], { size, style });
      assert.equal(status, 1, `${style}\n${output}`);
      for (const page of pages) assert.ok(output.includes(`${page}枚目: 寸法が一致しません`), `${style}\n${output}`);
    }));
  });
}

test('SVG の文字が表示時に 16px 未満なら、終了コードを変えずに注意する', async () => {
  const { status, output } = await validate('small', [
    figure('<text x="100" y="100" font-size="24">縮んだ文字</text>', 2000),
    figure('<text x="100" y="100" font-size="24"><tspan font-size="12">小さい一部</tspan></text>'),
    figure('<text x="100" y="100" font-size="16">十分な文字</text>'),
    figure('<text x="100" y="100" font-size="12" visibility="hidden">見えない文字</text>'),
    figure('<text x="100" y="100" font-size="24">見える文字<tspan font-size="9" visibility="hidden">隠し</tspan></text>'),
  ]);
  assert.equal(status, 0, output);
  assert.match(output, /注意 1枚目: .*16px.*縮んだ文字/);
  assert.match(output, /注意 2枚目: .*16px.*小さい一部/);
  assert.doesNotMatch(output, /[345]枚目: .*16px/);
});

test('SVG の文字どうしが重なれば、終了コードを変えずに注意する', async () => {
  const { status, output } = await validate('overlap', [
    figure('<text x="100" y="100" font-size="40">AAAA</text><text x="130" y="110" font-size="40">BBBB</text>'),
    figure('<text x="100" y="100" font-size="40">AAAA</text><text x="100" y="200" font-size="40">BBBB</text>'),
    figure('<text x="100" y="100" font-size="40">AAAA<tspan x="110">BBBB</tspan></text>'),
    figure('<g transform="rotate(-90 300 200)" font-size="40"><text x="250" y="200">AAAA</text><text x="280" y="210">BBBB</text></g>'),
    figure('<g transform="rotate(-90 300 200)" font-size="40"><text x="250" y="200">AAAA</text><text x="250" y="260">BBBB</text></g>'),
  ]);
  assert.equal(status, 0, output);
  assert.match(output, /注意 1枚目: .*重なっています.*AAAA.*BBBB/);
  assert.match(output, /注意 4枚目: .*重なっています.*AAAA.*BBBB/);
  assert.doesNotMatch(output, /[235]枚目: .*重なっています/);
});

test('行の高さが大きいフォントの2行ラベルと、斜めの平行なラベルは、重なりとみなさない', async () => {
  // Noto Sans CJK JP と同じ ascent / descent を、手元にあるフォントで再現する
  const local = ['Hiragino Sans', 'Arial', 'Liberation Sans', 'DejaVu Sans'].map((name) => `local("${name}")`).join(', ');
  const font = `<style>@font-face { font-family: Tall; src: ${local}; ascent-override: 116%; descent-override: 28.8%; }</style>`;
  const { status, output } = await validate('apart', [
    font + figure('<g font-family="Tall" font-size="24"><text x="100" y="100">AAAA</text><text x="100" y="130">BBBB</text></g>'),
    figure('<g transform="rotate(-45 300 200)" font-size="24"><text x="200" y="200">AAAAAAAA</text><text x="200" y="250">BBBBBBBB</text></g>'),
    font + figure('<g font-family="Tall" font-size="24"><text x="100" y="100">AAAA</text><text x="100" y="110">BBBB</text></g>'),
  ]);
  assert.equal(status, 0, output);
  assert.doesNotMatch(output, /[12]枚目: .*重なっています/);
  assert.match(output, /注意 3枚目: .*重なっています/);
});
