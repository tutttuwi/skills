// 図の見本のうち、フォントに左右されない性質 (文字と面のコントラスト、量と高さの比例) を確かめる。
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { brandStyle, brands, contrasts, modes, resolvePalette } from '../../skills/productivity/marp-slides/scripts/design.ts';
import { ids, layouts, themeIds } from '../../skills/productivity/marp-slides/scripts/shared.ts';
import { inspect, pagesWith, validate } from './helpers.mjs';

const body = (id) => readFileSync(join(layouts, id, 'slide.md'), 'utf8').split(/^---[ \t]*$/m)[2].trim();
const palettes = [
  ...themeIds().map((theme) => ({ name: theme, theme })),
  ...ids(brands, '.yaml').flatMap((brand) => modes.flatMap((mode) => contrasts.map((contrast) => ({
    name: `${brand}-${mode}-${contrast}`,
    theme: 'modern',
    style: brandStyle(resolvePalette(join(brands, `${brand}.yaml`), mode, contrast), mode),
  })))),
];

// 文字の中心にある面を描画順に重ね、文字との対比を求める
function measureContrast() {
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (color) => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const luminance = (rgb) => {
    const [r, g, b] = rgb.map((value) => {
      const s = value / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  return [...document.querySelectorAll('section svg text')].map((text) => {
    const box = text.getBoundingClientRect();
    const center = new DOMPoint(box.x + box.width / 2, box.y + box.height / 2);
    const paper = rgba(getComputedStyle(text.closest('section')).backgroundColor).slice(0, 3);
    const shapes = [...text.closest('svg').querySelectorAll('rect, path')].filter((shape) =>
      shape.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING &&
      shape.isPointInFill(center.matrixTransform(shape.getScreenCTM().inverse())));
    const background = shapes.reduce((under, shape) => {
      const { fill, fillOpacity, opacity } = getComputedStyle(shape);
      if (fill === 'none') return under;
      const [r, g, b, a] = rgba(fill);
      const alpha = a * fillOpacity * opacity;
      return [r, g, b].map((value, index) => value * alpha + under[index] * (1 - alpha));
    }, paper);
    const [light, dark] = [luminance(rgba(getComputedStyle(text).fill).slice(0, 3)), luminance(background)]
      .sort((a, b) => b - a);
    return { text: text.textContent, onShape: shapes.length > 0, ratio: (light + 0.05) / (dark + 0.05) };
  });
}

test('S11・D11・D14 の文字は、全テーマと全ブランドで 4.5:1 以上', async (t) => {
  assert.equal(palettes.length, 23);
  let lowest = { ratio: Infinity };
  for (const { name, theme, style } of palettes) {
    const texts = await inspect([`contrast-${name}`, ['S11', 'D11', 'D14'].map(body), { theme, style }], measureContrast);
    assert.equal(texts.filter(({ onShape }) => onShape).length, 4 + 9 + 4, name);
    for (const { text, ratio } of texts) {
      assert.ok(ratio >= 4.5, `${name} の「${text}」は ${ratio.toFixed(2)}:1`);
      if (ratio < lowest.ratio) lowest = { name, text, ratio };
    }
  }
  t.diagnostic(`最低 ${lowest.ratio.toFixed(2)}:1 (${lowest.name} の「${lowest.text}」)`);
});

test('D13 の棒と帯の高さが件数に比例し、図の中に収まる', async () => {
  const { bar, bands, height } = await inspect(['sankey', [body('D13')], { theme: 'scientific' }], () => {
    const svg = document.querySelector('section svg');
    const inside = (path, x, y) => path.isPointInFill(new DOMPoint(x, y));
    const thickness = (path, x) => {
      let count = 0;
      for (let y = -100; y < svg.viewBox.baseVal.height + 100; y += 0.25) count += inside(path, x, y);
      return count / 4;
    };
    return {
      height: svg.viewBox.baseVal.height,
      bar: svg.querySelector('rect').getBBox().height,
      bands: [...svg.querySelectorAll('path')].map((path) => {
        const { x, y, width, height } = path.getBBox();
        return { top: y, bottom: y + height, heights: [0.01, 0.25, 0.5, 0.75, 0.99].map((rate) => thickness(path, x + width * rate)) };
      }),
    };
  });
  const unit = bar / 100;
  assert.equal(bands.length, 3);
  [72, 20, 8].forEach((count, index) => {
    const { top, bottom, heights } = bands[index];
    assert.ok(top >= 0 && bottom <= height);
    for (const value of heights) assert.ok(Math.abs(value - count * unit) <= 0.5, `${count}件: ${heights}`);
  });
});

test('T08 の段は、右へ進むほど高くなる', async () => {
  const tops = await inspect(['steps', [body('T08')]], () =>
    [...document.querySelectorAll('.steps-rise > li')].map((step) => step.getBoundingClientRect().top));
  assert.equal(tops.length, 4);
  for (let index = 1; index < tops.length; index++) assert.ok(tops[index] < tops[index - 1], tops.join(', '));
});

test('全見本の文字は、4:3 で表示しても 16px 以上', async () => {
  const samples = readdirSync(layouts).filter((id) => existsSync(join(layouts, id, 'slide.md'))).sort();
  const slides = samples.map((id) => body(id).replaceAll('../cover.svg', 'cover.svg'));
  const { status, output } = await validate('samples-4-3', slides, { size: '4:3' });
  assert.equal(status, 0, output);
  assert.match(output, new RegExp(`^${samples.length}枚を検証しました`, 'm'));
  assert.deepEqual([...new Set(pagesWith(output, '16px 未満').map((page) => samples[page - 1]))], []);
});
