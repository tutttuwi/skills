import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { chromePath, readDeck } from "../../skills/productivity/marp-slides/scripts/shared.ts";
import { resolveConfig } from "../../skills/productivity/marp-slides/scripts/config.ts";

const marp = fileURLToPath(new URL("../../skills/productivity/marp-slides/", import.meta.url));
const require = createRequire(join(marp, "package.json"));
const puppeteer = require("puppeteer-core");
const fixture = fileURLToPath(new URL("fixtures/", import.meta.url));
const comparisons = new URL("../../skills/productivity/design-fundamentals/examples/before-after/index.html",
  import.meta.url);
const keyboard = new URL("fixtures/keyboard.html", import.meta.url);
const output = mkdtempSync(join(tmpdir(), "design-skills-"));

function runMarp(script, args) {
  const execution = spawnSync(process.execPath, [join(marp, "scripts", script), ...args], { stdio: "inherit" });
  if (execution.error) throw execution.error;
  assert.equal(execution.status, 0, script);
}

function materializeDeck(name, source, configSource) {
  const directory = join(output, name);
  mkdirSync(directory);
  const deck = join(directory, "deck.md");
  const config = join(directory, "presentation.yaml");
  copyFileSync(source, deck);
  copyFileSync(configSource, config);

  const resolved = resolveConfig(config);
  const parsed = readDeck(deck);
  assert.equal(parsed.directives.theme, resolved.theme);
  assert.equal(parsed.size, resolved.aspect_ratio);
  runMarp("render.ts", [deck, "--format", "html,pdf,png"]);
  runMarp("validate.ts", [deck, "--config", config]);
  return join(directory, "deck.html");
}

const config = join(fixture, "presentation.yaml");
const before = materializeDeck("before", join(fixture, "before.md"), config);
const after = materializeDeck("after", join(fixture, "after.md"), config);
const existing = join(marp, "examples", "design-reference");
materializeDeck("marp-regression", join(existing, "deck.md"), join(existing, "presentation.yaml"));

const browser = await puppeteer.launch({ executablePath: chromePath(), headless: true });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720 });
  await page.setRequestInterception(true);
  page.on("request", (request) => {
    if (/^(file|data|blob):/.test(request.url())) void request.continue();
    else void request.abort();
  });

  async function open(url) {
    await page.goto(url, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
  }

  async function measureText(file) {
    await open(pathToFileURL(file).href);
    return page.evaluate(() => [...document.querySelectorAll("svg[data-marpit-svg] > foreignObject > section")]
      .map((slide) => slide.innerText.replace(/\s/g, "")).join(""));
  }

  const beforeText = await measureText(before);
  const afterText = await measureText(after);
  assert.ok(beforeText.length > afterText.length, "The improved slides should move supporting prose off the canvas.");
  for (const fact of ["1.8%", "2.0%以下", "7月22日", "2営業日連続"]) {
    assert.ok(beforeText.includes(fact) && afterText.includes(fact), "Missing on-screen decision fact: " + fact);
  }
  for (const text of [beforeText, afterText]) assert.match(text, /220件(?:のうち|中)[^。]{0,30}4件/);
  const presenterNotes = await page.$eval(".bespoke-marp-note", (note) => note.textContent);
  assert.match(presenterNotes, /電話予約は集計対象外/);
  assert.match(presenterNotes, /手順書は導入の前日まで/);
  console.log(`Slide text (whitespace excluded): ${beforeText.length} → ${afterText.length} characters`);

  await open(comparisons.href);
  const evidence = await page.evaluate(() => {
    const box = (selector) => document.querySelector(selector).getBoundingClientRect();
    const gaps = (variant) => {
      const prefix = `#proximity .${variant}`;
      const label = box(`${prefix} .group:first-child dt`);
      const value = box(`${prefix} .group:first-child dd`);
      const next = box(`${prefix} .group:nth-child(2) dt`);
      return { within: value.top - label.bottom, between: next.top - value.bottom };
    };
    const alignment = (variant) => {
      const prefix = `#alignment .${variant} .sample`;
      return Math.abs(box(`${prefix} p:first-child`).left - box(`${prefix} p:nth-child(2)`).left);
    };
    const button = (variant) => {
      const style = getComputedStyle(document.querySelector(`#color .${variant} button`));
      function luminance(rgb) {
        const [red, green, blue] = rgb.match(/\d+/g).slice(0, 3).map((component) => {
          const s = Number(component) / 255;
          return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      }
      const foreground = luminance(style.color);
      const background = luminance(style.backgroundColor);
      return {
        contrast: (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05),
        borderColor: style.borderTopColor,
      };
    };
    const chart = (variant) => {
      const svg = document.querySelector(`#chart .${variant} svg`);
      return {
        bars: [...svg.querySelectorAll(".bar")].map((bar) => ({
          value: Number(bar.dataset.value),
          length: bar.width.baseVal.value,
          renderedWidth: bar.getBoundingClientRect().width,
          left: bar.x.baseVal.value,
        })),
        origin: svg.querySelector(".axis").getPointAtLength(0).x,
        labels: [...svg.querySelectorAll("text")].map((label) => label.textContent),
      };
    };
    return {
      proximity: { before: gaps("bad"), after: gaps("good") },
      alignment: { before: alignment("bad"), after: alignment("good") },
      button: { before: button("bad"), after: button("good") },
      chart: { before: chart("bad"), after: chart("good") },
      bilingualLanguage: document.querySelector("#typography .good [lang]").lang,
    };
  });

  assert.ok(evidence.proximity.before.within > evidence.proximity.before.between);
  assert.ok(evidence.proximity.after.within < evidence.proximity.after.between);
  assert.ok(evidence.alignment.before > 0);
  assert.equal(evidence.alignment.after, 0);
  assert.ok(evidence.button.before.contrast < 4.5 && evidence.button.after.contrast >= 4.5);
  assert.equal(evidence.button.after.borderColor, "rgb(5, 97, 125)");
  assert.equal(evidence.button.before.borderColor, evidence.button.after.borderColor);
  const [badA, badB] = evidence.chart.before.bars;
  const [goodA, goodB] = evidence.chart.after.bars;
  assert.notEqual(badA.length / badA.value, badB.length / badB.value);
  assert.equal(goodA.length / goodA.value, goodB.length / goodB.value);
  assert.ok(goodA.renderedWidth > 0 && goodB.renderedWidth > 0);
  assert.ok(Math.abs(goodA.renderedWidth / goodB.renderedWidth - goodA.value / goodB.value) < 0.01);
  assert.equal(goodA.left, evidence.chart.after.origin);
  assert.equal(goodB.left, evidence.chart.after.origin);
  assert.deepEqual([goodA.value, goodB.value], [84, 92]);
  assert.deepEqual(evidence.chart.before.labels, ["A", "B", "84", "92", "80件"]);
  assert.deepEqual(evidence.chart.after.labels, ["A", "B", "84", "92", "0件"]);
  assert.equal(evidence.bilingualLanguage, "en");

  for (const section of ["proximity", "alignment", "contrast", "hierarchy", "color", "typography", "chart"]) {
    const element = await page.$(`#${section}`);
    assert.ok(element, section);
    await element.screenshot({ path: join(output, `${section}.png`) });
  }
  await page.setViewport({ width: 375, height: 720 });
  evidence.bilingualWidth = await page.evaluate(() => {
    const measurement = document.querySelector("#typography .good .measure");
    const range = document.createRange();
    range.selectNodeContents(measurement);
    const bounds = measurement.closest(".sample").getBoundingClientRect();
    const textBounds = range.getBoundingClientRect();
    return {
      viewport: innerWidth,
      text: measurement.textContent,
      lines: range.getClientRects().length,
      wrapping: getComputedStyle(measurement).whiteSpace,
      contained: textBounds.left >= bounds.left && textBounds.right <= bounds.right,
    };
  });
  assert.deepEqual(evidence.bilingualWidth, {
    viewport: 375, text: "250 ms", lines: 1, wrapping: "nowrap", contained: true,
  });
  const typography = await page.$("#typography");
  assert.ok(typography);
  await typography.screenshot({ path: join(output, "typography-narrow.png") });

  await open(keyboard.href);
  const ax = await page.createCDPSession();
  try {
    await ax.send("Accessibility.enable");
    async function accessibleElement(role, name) {
      const { nodes } = await ax.send("Accessibility.getFullAXTree");
      return nodes.find((node) => !node.ignored && node.role?.value === role && node.name?.value === name);
    }

    for (const [key, expectedId] of [["Tab", "open"], ["Enter", "close"], ["Escape", "open"]]) {
      await page.keyboard.press(key);
      const focused = await page.evaluate(() => {
        const element = document.activeElement;
        const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        const center = document.elementFromPoint(left + width / 2, top + height / 2);
        const hasOutline = style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0 &&
          style.outlineColor !== "rgba(0, 0, 0, 0)";
        return {
          id: element.id,
          indicatorInViewport: element.matches(":focus-visible") && hasOutline &&
            left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight && element.contains(center),
          width,
          height,
        };
      });
      assert.equal(focused.id, expectedId, `Focus after ${key}`);
      assert.ok(focused.indicatorInViewport && focused.width >= 24 && focused.height >= 24, `Target after ${key}`);
      const modal = await accessibleElement("dialog", "予約の変更");
      assert.equal(Boolean(modal), key === "Enter", `Modal tree after ${key}`);
      const label = expectedId === "open" ? "予約を変更" : "閉じる";
      const button = await accessibleElement("button", label);
      assert.ok(button?.properties?.some(({ name, value }) => name === "focused" && value.value === true),
        `Accessible focus after ${key}`);
      if (modal) {
        assert.ok(modal.properties?.some(({ name, value }) => name === "modal" && value.value === true));
        await page.screenshot({ path: join(output, "keyboard-dialog.png") });
      }
    }
    console.log("Keyboard and AX tree at 375px: Tab → open, Enter → close button, Escape → open");

    await page.setViewport({ width: 375, height: 720, isMobile: true, hasTouch: true });
    await open(keyboard.href);
    await page.tap("#open");
    assert.ok(await accessibleElement("dialog", "予約の変更"), "Modal opens on an emulated tap");
    await page.tap("#close");
    assert.ok(!(await accessibleElement("dialog", "予約の変更")), "Modal closes on an emulated tap");
    console.log("Touch emulation at 375px: open and close");
  } finally {
    await ax.detach();
  }

  console.log(JSON.stringify(evidence, null, 2));
  console.log(`Evidence saved in ${output}`);
} finally {
  await browser.close();
}
