import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';

const MAX_COLUMNS = 4;
const THUMBNAIL_WIDTH = 480;
const GAP = 24;

function sheetHtml(images: string[], columns: number) {
  const items = images.map((file, index) =>
    `<figure><img src="${pathToFileURL(file).href.replaceAll('&', '&amp;')}" alt=""><figcaption>${index + 1}</figcaption></figure>`);
  return `<!doctype html><meta charset="utf-8"><style>
    body { margin: 0; padding: ${GAP}px; background: #d9dce1; font: 600 18px/1.4 sans-serif; color: #20242b; }
    main { display: grid; grid-template-columns: repeat(${columns}, ${THUMBNAIL_WIDTH}px); gap: ${GAP}px; }
    figure { margin: 0; }
    img { display: block; width: 100%; }
    figcaption { margin-top: 6px; }
  </style><main>${items.join('')}</main>`;
}

export async function renderContactSheet(images: string[], output: string, executablePath: string) {
  const columns = Math.min(MAX_COLUMNS, images.length);
  const work = mkdtempSync(join(tmpdir(), 'marp-contact-sheet-'));
  try {
    const html = join(work, 'sheet.html');
    writeFileSync(html, sheetHtml(images, columns));
    const browser = await puppeteer.launch({ executablePath, headless: true });
    try {
      const page = await browser.newPage();
      await page.setViewport({ width: columns * THUMBNAIL_WIDTH + (columns + 1) * GAP, height: 720 });
      await page.goto(pathToFileURL(html).href, { waitUntil: 'load' });
      const missing = await page.evaluate(() => [...document.images].filter((image) => !image.naturalWidth).length);
      if (missing) throw new Error(`一覧画像に読み込めない PNG が${missing}枚あります。`);
      await page.screenshot({ path: output as `${string}.png`, fullPage: true });
    } finally {
      await browser.close();
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
