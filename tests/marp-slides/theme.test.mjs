// base.css の目次・ステップ・カードの画像を、描画結果の寸法で確かめる。
import assert from 'node:assert/strict';
import { copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { inspect, skill, work } from './helpers.mjs';

test('目次の入れ子の項目に、章番号・3列配置・下線が当たらない', async () => {
  const result = await inspect(['agenda', [`## 目次

<ol class="agenda">
  <li>現状<ul><li>来場者数</li><li>待ち時間</li></ul></li>
  <li><span class="name">課題</span><small>5分</small><ol><li>受付</li></ol></li>
  <li>提案</li>
</ol>`]], () => {
    const style = (element, pseudo) => getComputedStyle(element, pseudo);
    const list = document.querySelector('.agenda');
    return {
      top: [...list.children].map((item) => [style(item).display, style(item, '::before').counterIncrement,
        style(item).counterIncrement, style(item, '::before').content]),
      nested: [...list.querySelectorAll('li li')].map((item) => [style(item).display, style(item).counterIncrement,
        style(item, '::before').content, style(item).borderBottomStyle]),
      nameLeft: list.querySelector('.name').getBoundingClientRect().left,
      nestedLeft: [...list.querySelectorAll('li > ul, li > ol')].map((item) => item.getBoundingClientRect().left),
    };
  });
  assert.deepEqual(result.top, Array(3).fill(['grid', 'none', 'agenda 1', 'counter(agenda, decimal-leading-zero)']));
  assert.deepEqual(result.nested, Array(3).fill(['list-item', 'none', 'none', 'none']));
  for (const left of result.nestedLeft) assert.ok(Math.abs(left - result.nameLeft) < 1, `${left} / ${result.nameLeft}`);
});

test('ステップの入れ子の項目に、段の見た目が当たらない', async () => {
  const item = '<li><h3>段</h3><ul><li>子</li><li>子</li></ul></li>';
  const lists = ['steps-arrow', 'steps-icon', 'steps-rise'].map((name) => `## 手順\n\n<ol class="${name}">${item.repeat(3)}</ol>`);
  const chapter = `<!-- _class: "chapter" -->\n\n# 章\n\n<ol class="steps">${item.repeat(3)}</ol>`;
  const result = await inspect(['steps', [...lists, chapter]], () =>
    [...document.querySelectorAll('li li')].map((element) => {
      const { position, textAlign, borderTopStyle, paddingTop, paddingRight, backgroundColor } = getComputedStyle(element);
      return [element.closest('ol').className, position, borderTopStyle, paddingTop, paddingRight, backgroundColor,
        getComputedStyle(element, '::after').content];
    }));
  assert.equal(result.length, 24);
  for (const [name, ...style] of result) {
    assert.deepEqual(style, ['static', 'none', '0px', '0px', 'rgba(0, 0, 0, 0)', 'none'], name);
  }
});

test('fill のカード直下の画像を、固有寸法より拡大しない', async () => {
  copyFileSync(join(skill, 'assets/icons/lucide/check.svg'), join(work, 'check.svg'));
  const card = (attributes) => `<article class="card"><img src="check.svg" ${attributes}><h3>確認</h3></article>`;
  const wide = `<article class="card"><img src="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="500"/>')}"><h3>確認</h3></article>`;
  const layouts = {
    'grid three': [card(''), wide, card('width="64" height="64"')],
    axis: [card(''), '<div class="arrow">→</div>', wide],
  };
  for (const [layout, items] of Object.entries(layouts)) {
    const [icon, large, sized] = await inspect([`icon-${layout[0]}`,
      [`<!-- _class: "fill" -->\n\n## 確認\n\n<div class="${layout}">${items.join('')}</div>`]], () =>
      [...document.querySelectorAll('.card > img')].map((image) => {
        const { paddingLeft, paddingRight } = getComputedStyle(image.parentElement);
        const inner = image.parentElement.clientWidth - Number.parseFloat(paddingLeft) - Number.parseFloat(paddingRight);
        return { width: image.offsetWidth, height: image.offsetHeight, inner };
      }));
    assert.deepEqual([icon.width, icon.height], [24, 24], layout);
    assert.ok(Math.abs(large.width - large.inner) <= 1, `${layout}: ${JSON.stringify(large)}`);
    if (sized) assert.deepEqual([sized.width, sized.height], [64, 64], layout);
  }
});
