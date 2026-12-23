// グラフの系列色のコントラストと、見本の棒の比例を、CSS と SVG を読んで確かめる。表の .num だけ描画して確かめる。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { brands, contrasts, modes, resolvePalette } from '../../skills/productivity/marp-slides/scripts/design.ts';
import { ids, layouts, themeIds, themes } from '../../skills/productivity/marp-slides/scripts/shared.ts';
import { inspect } from './helpers.mjs';

// @import をたどり、section の変数を読む側の宣言で上書きする
function themeTokens(id) {
  const css = readFileSync(join(themes, `${id === 'personal-base' ? 'base' : id}.css`), 'utf8');
  const parent = css.match(/@import '([^']+)'/)[1];
  const own = [...css.matchAll(/^section\s*\{([^}]*)\}/gm)].flatMap(([, block]) =>
    [...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
  return { ...(parent === 'default' ? {} : themeTokens(parent)), ...Object.fromEntries(own) };
}

function resolveColor(value, tokens) {
  const variable = value.match(/^var\(--([\w-]+)\)$/);
  if (variable) return resolveColor(tokens[variable[1]], tokens);
  const mix = value.match(/^color-mix\(in srgb, (var\([^)]+\)) (\d+)%, (var\([^)]+\))\)$/);
  if (mix) {
    const [first, second] = [mix[1], mix[3]].map((part) => resolveColor(part, tokens));
    return first.map((channel, index) => channel * mix[2] / 100 + second[index] * (1 - mix[2] / 100));
  }
  const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  assert.ok(hex, `色を読めません: ${value}`);
  const full = hex[1].length === 3 ? hex[1].replace(/./g, '$&$&') : hex[1];
  return [0, 2, 4].map((start) => Number.parseInt(full.slice(start, start + 2), 16));
}

function contrast(...colors) {
  const [light, dark] = colors.map((rgb) => {
    const [r, g, b] = rgb.map((channel) => {
      const s = channel / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }).sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

test('系列の色は背景と 3:1 以上、主役の面の文字は 4.5:1 以上 (全テーマ・全ブランド)', (t) => {
  const palettes = [
    ...themeIds().map((id) => [id, themeTokens(id)]),
    ...ids(brands, '.yaml').flatMap((brand) => modes.flatMap((mode) => contrasts.map((level) => [
      `${brand}-${mode}-${level}`,
      { ...themeTokens('modern'), ...resolvePalette(join(brands, `${brand}.yaml`), mode, level) },
    ]))),
  ];
  assert.equal(palettes.length, themeIds().length + ids(brands, '.yaml').length * 4);
  let lowest = { ratio: Infinity };
  for (const [name, tokens] of palettes) {
    const color = (token) => resolveColor(`var(--${token})`, tokens);
    for (const series of ['series-1', 'series-2', 'series-rest']) {
      for (const background of ['paper', 'surface']) {
        const ratio = contrast(color(series), color(background));
        assert.ok(ratio >= 3, `${name} の ${series} と ${background} は ${ratio.toFixed(2)}:1`);
        if (ratio < lowest.ratio) lowest = { name, series, background, ratio };
      }
    }
    const label = contrast(color('on-accent'), color('series-1'));
    assert.ok(label >= 4.5, `${name} の主役の面の文字は ${label.toFixed(2)}:1`);
  }
  t.diagnostic(`最低 ${lowest.ratio.toFixed(2)}:1 (${lowest.name} の ${lowest.series} と ${lowest.background})`);
});

const sample = (id) => readFileSync(join(layouts, id, 'slide.md'), 'utf8');
const bars = (id, side) => [...sample(id).matchAll(/<rect [^>]*fill="var\(--series-[^>]*>/g)].map(([rect]) =>
  Number(rect.match(new RegExp(` ${side}="([\\d.]+)"`))[1]));

test('D02・D04・D07・D12・D19 は系列用の変数で塗る', () => {
  for (const id of ['D02', 'D04', 'D07', 'D12', 'D19']) {
    assert.match(sample(id), /var\(--series-1\)/, id);
    assert.match(sample(id), /var\(--series-rest\)/, id);
    assert.doesNotMatch(sample(id), /(fill|stroke)="var\(--accent\)"|fill="var\(--line\)"/, id);
  }
});

test('棒の長さは表示した値に比例する', () => {
  // 積み上げの上の段は、段の間の隙間 3px を引いて描く
  for (const [id, side, values, gap = 0] of [
    ['D02', 'width', [36, 6]],
    ['D03', 'height', [20, 12, 8]],
    ['D04', 'height', [12, 6, 18, 8, 20, 12], 3],
    ['D12', 'height', [40, 20, 52]],
    ['D20', 'height', [40, 80]],
    ['D21', 'width', [36, 24, 20, 16, 10, 14]],
  ]) {
    const lengths = bars(id, side);
    assert.equal(lengths.length, values.length, id);
    const unit = lengths[0] / values[0];
    values.forEach((value, index) => {
      assert.match(sample(id), new RegExp(`>[+−]?${value}<`), `${id} の ${value}`);
      const space = index % 2 ? gap : 0;
      assert.ok(Math.abs(lengths[index] + space - value * unit) < 0.5, `${id} の ${value}: ${lengths[index]}`);
    });
  }
});

test('D12 の枠だけの棒は、枠の外側までの高さが減少の値に比例する', () => {
  const [start] = bars('D12', 'height');
  const [, height, border] = sample('D12').match(/<rect [^>]*height="([\d.]+)"[^>]*stroke-width="(\d+)"/).map(Number);
  assert.match(sample('D12'), />−8</);
  assert.ok(Math.abs(height + border - 8 * start / 40) < 0.5, `${height} + ${border}`);
});

test('折れ線の点の高さは表示した値に比例し、線は点を通る', () => {
  for (const [id, baseline, values] of [
    ['D02', 286, [8, 11, 9, 14]],
    ['D05', 412, [12, 18, 17, 25]],
    ['D06', 412, [12, 18, 21, 25]],
  ]) {
    const points = [...sample(id).matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)"/g)].map(([, x, y]) => [Number(x), Number(y)]);
    assert.equal(points.length, values.length, id);
    const unit = (baseline - points[0][1]) / values[0];
    values.forEach((value, index) => {
      assert.match(sample(id), new RegExp(`>${value}<`), `${id} の ${value}`);
      assert.ok(Math.abs(baseline - points[index][1] - value * unit) < 0.5, `${id} の ${value}: ${points[index][1]}`);
    });
    // 主役の区間だけ別の線にした D05 は、つなぎ目の点が2本の線に出る
    const vertices = [...sample(id).matchAll(/<polyline points="([^"]+)"/g)].flatMap(([, line]) => line.split(' '));
    assert.deepEqual([...new Set(vertices)], points.map((point) => point.join(',')), id);
  }
});

test('D07 の円弧は表示した割合と一致し、順に並ぶ', () => {
  const gap = 0.4;
  const arcs = [...sample('D07').matchAll(/stroke-dasharray="([\d.]+) [\d.]+" stroke-dashoffset="-([\d.]+)"/g)];
  const values = [60, 25, 15];
  assert.equal(arcs.length, values.length);
  values.forEach((value, index) => {
    const [, length, offset] = arcs[index].map(Number);
    const start = values.slice(0, index).reduce((sum, part) => sum + part, 0);
    assert.match(sample('D07'), new RegExp(`>${value}[%<]`), String(value));
    assert.ok(Math.abs(length + gap - value) < 0.01, `${value}: ${length}`);
    assert.ok(Math.abs(offset - gap / 2 - start) < 0.01, `${value}: ${offset}`);
  });
});

test('.num を付けた見出しと数値だけが右揃えになり、数字は等幅になる', async () => {
  const table = (name) => `<table class="${name}"><thead><tr><th>項目</th><th class="num">件数</th><th>備考</th></tr></thead>
<tbody><tr><th>申請</th><td class="num">42</td><td>12</td></tr></tbody></table>`;
  const cells = await inspect(['num', [table('plain'), table('compare')]], () =>
    [...document.querySelectorAll('table :is(th, td)')].map((cell) => {
      const { textAlign, fontVariantNumeric } = getComputedStyle(cell);
      return [cell.closest('table').className, cell.className, textAlign, fontVariantNumeric];
    }));
  assert.equal(cells.length, 12);
  for (const [kind, name, align, numeric] of cells) {
    if (name === 'num') assert.deepEqual([align, numeric], ['right', 'tabular-nums'], kind);
    else assert.notEqual(align, 'right', kind);
  }
});
