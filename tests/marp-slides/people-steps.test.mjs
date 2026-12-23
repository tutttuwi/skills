// メンバー紹介・縦の手順・受け渡し図・誤解と正解の見本を、描画した寸法と検証の結果で確かめる。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { layouts } from '../../skills/productivity/marp-slides/scripts/shared.ts';
import { inspect, validate } from './helpers.mjs';

const body = (id) => readFileSync(join(layouts, id, 'slide.md'), 'utf8').split(/^---[ \t]*$/m)[2].trim();
const decks = ['paper-ink', 'friendly', 'dark-tech'].flatMap((theme) => ['16:9', '4:3'].map((size) => ({ theme, size })));
const deckName = (kind, { theme, size }) => `${kind}-${theme}-${size[0]}`;

const BIO = '全国五十会場受付運営設計担当歴'; // 全角の漢字15字
const face = '<svg class="face" viewBox="0 0 200 200" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg"><rect width="200" height="200"/></svg>';
const photo = `<img class="face" alt="" src="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="700"/>')}">`;
// layout.yaml に書いた氏名の上限 (空白も数えて、3〜4人は7字、5人以上は9字)。空白のある氏名とない氏名を交互に使う
const nameOf = (count, index) => (index % 2 ? '勅使河原 みどりこ子' : '長谷川小百合子太郎').slice(0, count <= 4 ? 7 : 9);
const member = (picture, name) => `<li>${picture}<p class="role">受付の設計</p><h3>${name}</h3><p class="bio">${BIO}</p></li>`;
const members = (count, picture = (index) => (index % 2 ? photo : face)) =>
  `## 受付の改善を進める人\n\n<ul class="members">${Array.from({ length: count }, (_, index) => member(picture(index), nameOf(count, index))).join('')}</ul>\n\n<p class="source note">架空</p>`;

// 4:3 のページは表示領域に合わせて拡大されるため、ページの幅で割り戻した寸法を返す
function measureMembers() {
  return [...document.querySelectorAll('section')].map((section) => {
    const page = section.getBoundingClientRect();
    const scale = page.width / section.offsetWidth;
    const box = (element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const { left, top, width, height } = (element.matches('.face') ? element : range).getBoundingClientRect();
      return { left: (left - page.left) / scale, top: (top - page.top) / scale, width: width / scale, height: height / scale };
    };
    const all = (selector) => [...section.querySelectorAll(`.members > li > ${selector}`)];
    return {
      width: section.offsetWidth,
      height: section.offsetHeight,
      faces: all('.face').map(box),
      texts: all(':is(.role, h3, .bio)').map((element) => ({ ...box(element), size: Number.parseFloat(getComputedStyle(element).fontSize) })),
      names: all('h3').map((element) => ({ ...box(element), size: Number.parseFloat(getComputedStyle(element).fontSize) })),
      bios: all('.bio').map(box),
      source: box(section.querySelector('.source')),
    };
  });
}

const near = (values, message) => {
  assert.ok(values.length > 1, message);
  assert.ok(Math.max(...values) - Math.min(...values) < 1, `${message}: ${values.join(', ')}`);
};
const columns = (boxes) => new Set(boxes.map(({ left, width }) => Math.round(left + width / 2))).size;

function assertBios(page, count, name) {
  assert.equal(page.bios.length, count, name);
  for (const { size } of page.texts) assert.ok(size >= 20, `${name}: ${size}px`);
  for (const { height, size } of page.names) assert.ok(height < size * 2, `${name}: 氏名が折れました ${height}px`);
  page.bios.forEach((bio, index) => {
    assert.ok(bio.height < 20 * 2, `${name}: 経歴が折れました ${bio.height}px`);
    assert.ok(bio.left >= 20 && bio.left + bio.width <= page.width - 20, `${name}: 端に寄りすぎました ${bio.left}`);
    assert.ok(bio.top + bio.height <= page.source.top, `${name}: 出典に重なりました`);
    const next = page.bios[index + 1];
    if (next && Math.abs(next.top - bio.top) < 1) {
      assert.ok(next.left - bio.left - bio.width >= 12, `${name}: 隣の経歴に近すぎます ${next.left - bio.left - bio.width}px`);
    }
  });
  assert.ok(page.source.top + page.source.height <= page.height - 48, `${name}: 下にはみ出しました`);
}

test('メンバー紹介は3〜8人で経歴が折れず、写真の大きさがそろう', async () => {
  assert.equal(BIO.length, 15);
  const counts = [3, 4, 5, 6, 7, 8];
  for (const deck of decks) {
    const pages = await inspect([deckName('members', deck), counts.map((count) => members(count)), deck], measureMembers);
    counts.forEach((count, index) => {
      const page = pages[index];
      const name = `${deck.theme} ${deck.size} ${count}人`;
      assertBios(page, count, name);
      assert.equal(page.faces.length, count, name);
      near(page.faces.map(({ width }) => width), `${name} の写真の幅`);
      near(page.faces.map(({ height }) => height), `${name} の写真の高さ`);
      assert.equal(columns(page.faces), deck.size === '16:9' && count <= 4 ? count : 2, name);
      // 人数が少ないほど写真を大きくし、最も小さくなる4段でも氏名の3行より低くしない
      assert.ok(page.faces[0].height >= (count <= 4 ? 160 : 90), `${name} の写真: ${page.faces[0].height}px`);
    });
  }
});

test('写真を使わないメンバー紹介も、経歴が折れず2列に収まる', async () => {
  const counts = [3, 4, 5, 8];
  for (const deck of decks) {
    const pages = await inspect([deckName('names', deck), counts.map((count) => members(count, () => '')), deck], measureMembers);
    counts.forEach((count, index) => {
      const name = `${deck.theme} ${deck.size} ${count}人`;
      assertBios(pages[index], count, name);
      assert.equal(new Set(pages[index].bios.map(({ left }) => Math.round(left))).size, 2, name);
    });
  }
});

const steps = (count, description) => `## いまは3番目の手順\n\n<ol class="steps-list">${Array.from({ length: count }, (_, index) =>
  `<li${index === 2 ? ' class="current"' : ''}><h3>${'会場の下見をする'.slice(index % 5)}${index === 2 ? '<span class="badge">いま</span>' : ''}</h3><p>${description}</p></li>`).join('')}</ol>`;

test('縦の手順は5〜7手順で番号・手順名・説明の左端がそろい、ページに収まる', async () => {
  const two = '入口と受付の幅を測る<br>列が延びる方向を決める';
  const slides = [steps(5, two), steps(6, two), steps(7, '入口と受付の幅を測る')];
  for (const deck of decks) {
    const pages = await inspect([deckName('steps', deck), slides, deck], () =>
      [...document.querySelectorAll('section')].map((section) => {
        const page = section.getBoundingClientRect();
        const scale = page.width / section.offsetWidth;
        const rect = (element) => {
          const { left, top, bottom } = element.getBoundingClientRect();
          return { left: (left - page.left) / scale, top: (top - page.top) / scale, bottom: (bottom - page.top) / scale };
        };
        return [...section.querySelectorAll('.steps-list > li')].map((item) => {
          const marker = getComputedStyle(item, '::before');
          return {
            row: rect(item),
            number: rect(item).left + Number.parseFloat(getComputedStyle(item).paddingLeft),
            markerWidth: Number.parseFloat(marker.width),
            counter: marker.content,
            markerFill: marker.backgroundColor,
            name: rect(item.querySelector('h3')),
            text: rect(item.querySelector('p')),
            nameLines: item.querySelector('h3').offsetHeight / Number.parseFloat(getComputedStyle(item.querySelector('h3')).lineHeight),
          };
        });
      }));
    [5, 6, 7].forEach((count, index) => {
      const rows = pages[index];
      const name = `${deck.theme} ${deck.size} ${count}手順`;
      assert.equal(rows.length, count, name);
      near(rows.map(({ number }) => number), `${name} の番号`);
      near(rows.map(({ markerWidth }) => markerWidth), `${name} の番号の幅`);
      near(rows.map((row) => row.name.left), `${name} の手順名`);
      near(rows.map((row) => row.text.left), `${name} の説明`);
      assert.ok(rows[0].number + rows[0].markerWidth < rows[0].name.left && rows[0].name.left + 150 < rows[0].text.left, name);
      rows.forEach((row, position) => {
        assert.match(row.counter, /counter\(/, name);
        assert.ok(row.nameLines < 1.6, `${name}: 手順名が折れました`);
        const bottom = Math.max(row.name.bottom, row.text.bottom);
        assert.ok(Math.min(row.name.top, row.text.top) >= row.row.top && bottom <= row.row.bottom + 0.5, `${name}: 行からはみ出しました`);
        if (rows[position + 1]) assert.ok(row.row.bottom <= rows[position + 1].row.top + 0.5, `${name}: 行が重なりました`);
      });
      const last = rows.at(-1).row.bottom;
      assert.ok(last <= 720 - 47 && last >= 720 * 0.85, `${name}: 下端 ${last}`);
      assert.equal(new Set(rows.map(({ markerFill }) => markerFill)).size, 2, `${name} の現在地の色`);
    });
  }
});

test('メンバー紹介と縦の手順の入れ子の項目に、段の見た目が当たらない', async () => {
  const item = '<li><h3>段</h3><ul><li>子</li><li>子</li></ul></li>';
  const slides = ['members', 'steps-list'].map((name) => `## 一覧\n\n<ol class="${name}">${item.repeat(5)}</ol>`);
  const result = await inspect(['nested-items', slides], () => [...document.querySelectorAll('li li')].map((element) => {
    const { display, position, paddingLeft, borderTopStyle, counterIncrement } = getComputedStyle(element);
    return [display, position, paddingLeft, borderTopStyle, counterIncrement,
      getComputedStyle(element, '::before').content, getComputedStyle(element, '::after').content];
  }));
  assert.equal(result.length, 20);
  for (const style of result) assert.deepEqual(style, ['list-item', 'static', '0px', 'none', 'none', 'none', 'none']);
});

test('F02 の見本は、現在地を色と「いま」の語で示す', () => {
  const items = body('F02').match(/<li[\s\S]*?<\/li>/g);
  assert.ok(items.length >= 5 && items.length <= 7);
  const current = items.filter((item) => item.includes('class="current"'));
  assert.equal(current.length, 1);
  assert.match(current[0], /いま/);
});

test('S16 の見本は、往復する矢印それぞれに番号と渡すものの名前がある', () => {
  const svg = body('S16');
  assert.match(svg, /viewBox="0 0 1100 /);
  const sizes = [...svg.matchAll(/font-size="([\d.]+)"/g)].map(([, size]) => Number(size));
  assert.ok(Math.min(...sizes) >= 22, sizes.join(', '));
  const arrows = [...svg.matchAll(/<path d="M([\d.]+) ([\d.]+)H([\d.]+)"[^>]*marker-end/g)].map((match) => match.slice(1).map(Number));
  const numbers = [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*>(\d)<\/text>\s*<text x="([\d.]+)"[^>]*>([^<]+)<\/text>/g)];
  assert.ok(arrows.length >= 2);
  assert.deepEqual(numbers.map(([, , , number]) => Number(number)).sort(), arrows.map((_, index) => index + 1));
  for (const direction of [1, -1]) assert.ok(arrows.some(([from, , to]) => Math.sign(to - from) === direction));
  for (const [from, y, to] of arrows) {
    const own = numbers.filter(([, x, top]) => Number(x) > Math.min(from, to) && Number(x) < Math.max(from, to) && y - top > 0 && y - top < 50);
    assert.equal(own.length, 1, `${from},${y} → ${to}`);
  }
});

test('K07 の見本は、誤解と正解を SVG の記号と語で区別する', () => {
  const [wrong, right] = body('K07').match(/<article[\s\S]*?<\/article>/g);
  assert.match(wrong, /class="card muted"/);
  assert.match(wrong, /<svg[\s\S]*<\/svg>[\s\S]*誤解/);
  assert.match(right, /class="card featured"/);
  assert.match(right, /<svg[\s\S]*<\/svg>[\s\S]*正解/);
  const [cross, tick] = [wrong, right].map((card) => card.match(/<path d="([^"]+)"/)[1]);
  assert.notEqual(cross, tick);
  assert.doesNotMatch(wrong + right, /[×✕✖✗✘○◯✓✔❌⭕✅]/u);
});

test('O06・F02・S16・K07 の見本は、3テーマの 16:9 と 4:3 でエラーも注意も出ない', async () => {
  const slides = ['O06', 'F02', 'S16', 'K07'].map(body);
  await Promise.all(decks.map(async (deck) => {
    const { status, output } = await validate(deckName('samples', deck), slides, deck);
    assert.equal(status, 0, `${deckName('', deck)}\n${output}`);
    assert.doesNotMatch(output, /注意/, `${deckName('', deck)}\n${output}`);
  }));
});
