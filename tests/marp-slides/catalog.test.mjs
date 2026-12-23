// 属性の重複の検査を、関数と `npm run check` の両方で確かめる。
import assert from 'node:assert/strict';
import { cpSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { duplicateAttributes } from '../../skills/productivity/marp-slides/scripts/markup.ts';
import { run, skill, work } from './helpers.mjs';

test('1つのタグに同じ属性が2回あれば、タグと属性を返す', () => {
  for (const [markup, expected] of [
    ['<text x="1" text-anchor="middle" text-anchor="start">A</text>', ['<text> の text-anchor']],
    ['<div\n  class="a"\n  CLASS=b>', ['<div> の class']],
    ["<rect x='1' y=\"2\" x='3' y=\"4\"/>", ['<rect> の x', '<rect> の y']],
    ['<input disabled disabled>', ['<input> の disabled']],
  ]) assert.deepEqual(duplicateAttributes(markup), expected, markup);
});

test('別のタグ、属性の値、コメント、コード例は重複とみなさない', () => {
  for (const markup of [
    '<text x="1">A</text><text x="2">B</text>',
    '<img alt="a > b x=1 x=2" x="1">',
    '<path stroke="red" stroke-width="2" d="M0 0"/>',
    '<!-- <a href="1" href="2"> -->',
    '```html\n<a href="1" href="2">\n```',
    '`<a href="1" href="2">`',
    'a < b かつ b > c',
  ]) assert.deepEqual(duplicateAttributes(markup), [], markup);
});

test('npm run check は、見本に属性の重複があれば失敗する', async () => {
  const copy = join(work, 'skill');
  for (const name of ['scripts', 'references', 'package.json']) cpSync(join(skill, name), join(copy, name), { recursive: true });
  symlinkSync(join(skill, 'node_modules'), join(copy, 'node_modules'));
  const check = () => run(join(copy, 'scripts/catalog.ts'), '--check');

  const before = await check();
  assert.equal(before.status, 0, before.output);

  const slide = join(copy, 'references/layouts/D07/slide.md');
  writeFileSync(slide, readFileSync(slide, 'utf8').replace('text-anchor="middle"', '$& text-anchor="start"'));
  const after = await check();
  assert.equal(after.status, 1, after.output);
  assert.match(after.output, /D07.*<text> の text-anchor/);
});
