// mode: dark のデッキと設定 YAML の照合を、実際の CLI で確かめる。
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { deckFrontmatter, resolveConfig } from '../../skills/productivity/marp-slides/scripts/config.ts';
import { run, skill, work, writeDeck } from './helpers.mjs';

test('mode: dark の照合は、color-scheme の有無によらず通り、色が違えば失敗する', async () => {
  const config = join(work, 'dark.yaml');
  writeFileSync(config, 'presentation:\n  purpose: technical-design\n  brand: teal\n  mode: dark\n');
  const { theme, style } = deckFrontmatter(resolveConfig(config));
  assert.match(style, /color-scheme: dark;/);
  const check = (name, css) => run(join(skill, 'scripts/validate.ts'),
    writeDeck(name, ['## 見出し\n\n本文'], { theme, style: css }), '--config', config);
  const [current, older, changed] = await Promise.all([
    check('dark-current', style),
    check('dark-older', style.replace(/^ *color-scheme: dark;\n/m, '')),
    check('dark-changed', style.replace(/--paper: #\w+/, '--paper: #000000')),
  ]);
  assert.equal(current.status, 0, current.output);
  assert.equal(older.status, 0, older.output);
  assert.equal(changed.status, 1, changed.output);
  assert.match(changed.output, /一致していません/);
});
