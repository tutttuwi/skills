// 言語を指定したコードの色が、同梱の全テーマとブランドの面の上で読めることを確かめる。
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { brandStyle, brands, contrasts, modes, resolvePalette } from '../../skills/productivity/marp-slides/scripts/design.ts';
import { ids, themeIds } from '../../skills/productivity/marp-slides/scripts/shared.ts';
import { pagesWith, validate } from './helpers.mjs';

test('全テーマとブランドの全モードで、言語を指定したコードの色に明暗差の注意が出ない', async () => {
  const codes = {
    ts: '// 説明\nconst value: string = `a${1}`;\nexport class Item { run() { return null; } }',
    diff: '- old\n+ new',
    html: '<!-- 説明 -->\n<a href="x">link</a>',
    css: '/* 説明 */\n.item { color: #fff; }',
    bash: '# 説明\nexport NAME="x" && echo $NAME',
    ini: '; 説明\n[section]\nname = "x"',
    markdown: '# 見出し\n\n- **項目** `code`',
  };
  const slides = Object.entries(codes).map(([language, code]) => `## 見出し\n\n\`\`\`${language}\n${code}\n\`\`\``);
  const queue = [
    ...themeIds().map((theme) => [theme, { theme }]),
    ...ids(brands, '.yaml').flatMap((brand) => modes.flatMap((mode) => contrasts.map((contrast) =>
      [`${brand}-${mode}-${contrast}`, {
        theme: 'modern',
        style: brandStyle(resolvePalette(join(brands, `${brand}.yaml`), mode, contrast), mode),
      }]))),
    // 暗いテーマに明るいブランドを重ねる
    ...['bold', 'dark-tech'].map((theme) => [`teal-light-${theme}`, {
      theme,
      style: brandStyle(resolvePalette(join(brands, 'teal.yaml'), 'light', 'standard'), 'light'),
    }]),
  ];
  // Chrome を一度に起動しすぎないよう、4個ずつ進める
  const failed = [];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let deck = queue.shift(); deck; deck = queue.shift()) {
      const [name, options] = deck;
      const { status, output } = await validate(`html-code-${name}`, slides, options);
      if (status || pagesWith(output, '明暗差').length) failed.push(`${name}\n${output}`);
    }
  }));
  assert.deepEqual(failed, []);
});
