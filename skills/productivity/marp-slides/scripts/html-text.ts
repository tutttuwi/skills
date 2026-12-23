type Rgba = [number, number, number, number];
type Limits = { minTextSize: number; minContrast: number; minLargeContrast: number };

export const htmlTextLimits: Limits = { minTextSize: 16, minContrast: 4.5, minLargeContrast: 3 };

// HTML の文字の大きさ、明暗差、重なり、枠からのはみ出しを調べ、ページごとの注意を返す。
// ブラウザ内で実行するため、この関数の外の変数は参照しない
export function inspectHtmlText(limits: Limits): string[] {
  const htmlNamespace = 'http://www.w3.org/1999/xhtml';
  const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 })
    .getContext('2d', { willReadFrequently: true })!;
  const colors = new Map<string, Rgba>();
  function rgba(css: string): Rgba {
    const known = colors.get(css);
    if (known) return known;
    pen.clearRect(0, 0, 1, 1);
    pen.fillStyle = css;
    pen.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
    const color: Rgba = [r, g, b, a / 255];
    colors.set(css, color);
    return color;
  }
  function over(top: Rgba, bottom: Rgba): Rgba {
    const alpha = top[3] + bottom[3] * (1 - top[3]);
    const channel = (i: number) => alpha && (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / alpha;
    return [channel(0), channel(1), channel(2), alpha];
  }
  function luminance(color: Rgba) {
    const [r, g, b] = color.slice(0, 3).map((value) => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const excerpt = (element: Element) => element.textContent!.trim().replace(/\s+/g, ' ').slice(0, 46);

  function inspectSlide(slide: HTMLElement) {
    const notes = new Set<string>();
    const ancestors = (element: Element) => {
      const chain: Element[] = [];
      for (let e: Element | null = element; e && e !== slide; e = e.parentElement) chain.push(e);
      return [...chain, slide];
    };

    // 図 (スライド内の SVG) に埋め込んだ HTML
    const embedIn = (chain: Element[]) =>
      chain.find((element): element is SVGForeignObjectElement => element instanceof SVGForeignObjectElement);

    function textScale(chain: Element[]) {
      const embed = embedIn(chain);
      const matrix = embed?.getScreenCTM();
      const embedScale = matrix ? Math.hypot(matrix.c, matrix.d) : 1;
      const zoom = chain[0].currentCSSZoom / (embed?.currentCSSZoom ?? 1);
      return chain.slice(0, embed ? chain.indexOf(embed) : undefined).reduce((scale, element) => {
        const { transform } = getComputedStyle(element);
        const matrix = transform === 'none' ? null : new DOMMatrix(transform);
        // Marp が自動で伸縮する要素では、shadow DOM の SVG が中身の倍率を決める
        const fit = element.matches('[data-auto-scaling]')
          ? element.shadowRoot?.querySelector('marp-auto-scaling')?.shadowRoot?.querySelector('svg') : null;
        const box = fit?.viewBox.baseVal;
        // 縦横の比を保つので、幅と高さのうち余裕のない側で倍率が決まる
        const fitted = fit && box?.width && box.height && fit.clientWidth && fit.clientHeight
          ? Math.min(fit.clientWidth / box.width, fit.clientHeight / box.height) : 1;
        return scale * (matrix ? Math.hypot(matrix.c, matrix.d) : 1) * fitted;
      }, embedScale * zoom);
    }

    // 文字の下に敷かれた、祖先ではない画像や面。背景の色を決められないので、明暗差は調べない
    const backdrop = slide.closest('svg')?.querySelector('section[data-marpit-advanced-background="background"]');
    const layers = [...slide.querySelectorAll('*'), ...(backdrop?.querySelectorAll('figure') ?? [])].filter((element) => {
      if (backdrop?.contains(element)) return true;
      if (element.matches('img, video, canvas, svg')) return true;
      if (element.namespaceURI !== htmlNamespace) return false;
      const { backgroundImage, backgroundColor, position } = getComputedStyle(element);
      return position !== 'static' && (backgroundImage !== 'none' || rgba(backgroundColor)[3] > 0);
    }).map((element) => ({ element, rect: element.getBoundingClientRect() }));

    function contrast(chain: Element[], rect: DOMRect) {
      if (embedIn(chain)) return null;
      const x = (rect.left + rect.right) / 2;
      const y = (rect.top + rect.bottom) / 2;
      if (layers.some(({ element, rect: layer }) => !element.contains(chain[0]) &&
          layer.left <= x && layer.right >= x && layer.top <= y && layer.bottom >= y)) return null;
      let text = rgba(getComputedStyle(chain[0]).color);
      let behind: Rgba = [0, 0, 0, 0];
      // 背景画像のあるページでは、本文側の面が透明になり、背景側の section に色が付く
      for (const element of backdrop ? [...chain, backdrop] : chain) {
        const { backgroundColor, backgroundImage, opacity } = getComputedStyle(element);
        if (backgroundImage !== 'none' && behind[3] < 1) return null;
        const background = rgba(backgroundColor);
        const fade = ([r, g, b, a]: Rgba): Rgba => [r, g, b, a * Number(opacity)];
        text = fade(over(text, background));
        behind = fade(over(behind, background));
      }
      const [a, b] = [text, behind].map((color) => luminance(over(color, [255, 255, 255, 1])));
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    }

    // 文字を直接含む段落やセルごとにまとめ、同じ段落の注意を1つにする
    const blocks = new Map<Element, { rects: DOMRect[]; size: number; low: { ratio: number; limit: number } | null }>();
    const walker = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!parent || !node.textContent?.trim() || parent.namespaceURI !== htmlNamespace ||
          parent.closest('.katex, script, style, template, [aria-hidden="true"]')) continue;
      const chain = ancestors(parent);
      const { visibility, fontSize, fontWeight } = getComputedStyle(parent);
      if (visibility === 'hidden' || chain.some((element) => getComputedStyle(element).opacity === '0')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const size = Number.parseFloat(fontSize) * textScale(chain);
      // 行の高さはフォントで変わるため、文字の大きさに合わせて縮める
      const rects = [...range.getClientRects()].filter((rect) => rect.width > 1).map((rect) =>
        new DOMRect(rect.left, (rect.top + rect.bottom) / 2 - size * 0.45, rect.width, size * 0.9));
      if (!rects.length) continue;

      const block = chain.find((element) => !/^(inline|ruby)/.test(getComputedStyle(element).display)) ?? slide;
      const entry = blocks.get(block) ?? { rects: [], size: Infinity, low: null };
      const ratio = contrast(chain, rects[0]);
      const isLarge = size >= 24 || (size >= 18.66 && Number(fontWeight) >= 700);
      const limit = isLarge ? limits.minLargeContrast : limits.minContrast;
      const isLow = ratio !== null && ratio < limit && (!entry.low || ratio < entry.low.ratio);
      blocks.set(block, {
        rects: [...entry.rects, ...rects],
        size: Math.min(entry.size, size),
        low: isLow ? { ratio, limit } : entry.low,
      });

      const boxIndex = chain.findIndex((element) => {
        const style = getComputedStyle(element);
        return element !== slide && !style.display.startsWith('inline') && (rgba(style.backgroundColor)[3] > 0 ||
          [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth]
            .every((width) => Number.parseFloat(width) > 0));
      });
      // 枠の角に載せた札のように、位置を指定した文字は意図した配置とみなす
      const isPlaced = chain.slice(0, boxIndex).some((element) =>
        ['absolute', 'fixed'].includes(getComputedStyle(element).position));
      if (boxIndex >= 0 && !isPlaced) {
        const box = chain[boxIndex].getBoundingClientRect();
        if (rects.some((rect) => rect.left < box.left - 2 || rect.right > box.right + 2 ||
            rect.top < box.top - 2 || rect.bottom > box.bottom + 2)) {
          notes.add('文字が枠からはみ出しています ' + excerpt(block));
        }
      }
    }

    const entries = [...blocks];
    entries.forEach(([block, { rects, size, low }], i) => {
      // 縮尺の計算で出る端数は、基準ちょうどとみなす
      if (size < limits.minTextSize - 0.1) {
        notes.add(`文字が表示時に ${limits.minTextSize}px 未満です (${size.toFixed(1)}px) ${excerpt(block)}`);
      }
      if (low) {
        // 基準をわずかに下回る値が、丸めで基準と同じ表示にならないよう切り捨てる
        const shown = (Math.floor(low.ratio * 100) / 100).toFixed(2);
        notes.add(`文字と背景の明暗差が足りません (${shown}:1、目安 ${low.limit}:1) ${excerpt(block)}`);
      }
      for (const [other, { rects: otherRects }] of entries.slice(i + 1)) {
        if (rects.some((a) => otherRects.some((b) =>
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2))) {
          notes.add(`文字どうしが重なっています 「${excerpt(block)}」と「${excerpt(other)}」`);
        }
      }
    });
    return [...notes];
  }

  return [...document.querySelectorAll<HTMLElement>('svg[data-marpit-svg] > foreignObject > section')]
    .filter((section) => ['content', null].includes(section.getAttribute('data-marpit-advanced-background')))
    .flatMap((slide, index) => inspectSlide(slide).map((note) => `${index + 1}枚目: ${note}`));
}
