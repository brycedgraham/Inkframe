import sharp from 'sharp';
import type { PageData, TextElement, WorkspaceMutation } from '../shared/types.ts';

/**
 * Server-side page compositor. Mirrors the geometry of src/utils/exportPagePng.ts
 * (dimensions, cover-fit, bubble shapes, lettering clamps) so the PNG the agent
 * reviews matches the client canvas.
 */

/** Apply in-turn workspace mutations to a page clone, in order. */
export function applyMutationsToPage(page: PageData, mutations: WorkspaceMutation[]): PageData {
  let next: PageData = {
    ...page,
    panels: page.panels.map((p) => ({ ...p })),
    textElements: page.textElements.map((t) => ({ ...t })),
  };
  for (const m of mutations) {
    switch (m.type) {
      case 'upsert_page':
        if (m.page.id === page.id) next = m.page;
        break;
      case 'assign_panel_asset':
        if (m.pageId !== page.id) break;
        next = {
          ...next,
          panels: next.panels.map((panel) =>
            panel.id === m.panelId
              ? { ...panel, assetId: m.assetId, caption: m.caption ?? panel.caption }
              : panel,
          ),
        };
        break;
      case 'add_text_element':
        if (m.pageId !== page.id) break;
        next = { ...next, textElements: [...next.textElements, m.element] };
        break;
      case 'update_text_element':
        if (m.pageId !== page.id) break;
        next = {
          ...next,
          textElements: next.textElements.map((el) =>
            el.id === m.elementId ? { ...el, ...m.patch } : el,
          ),
        };
        break;
      case 'delete_text_element':
        if (m.pageId !== page.id) break;
        next = {
          ...next,
          textElements: next.textElements.filter((el) => el.id !== m.elementId),
        };
        break;
      case 'update_panel':
        if (m.pageId !== page.id) break;
        next = {
          ...next,
          panels: next.panels.map((panel) =>
            panel.id === m.panelId ? { ...panel, ...m.patch } : panel,
          ),
        };
        break;
      default:
        break; // select_workflow / add_lora_to_subflow: not page state.
    }
  }
  return next;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Greedy word wrap with estimated char width (no canvas measureText server-side). */
function wrapLines(text: string, maxWidth: number, charW: number): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (candidate.length * charW <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function letteringFill(el: TextElement): string {
  switch (el.textColor) {
    case 'white':
    case 'outline':
      return '#FFFFFF';
    case 'gray':
      return '#6B7280';
    default:
      return el.kind === 'prose' ? '#18181B' : '#111318';
  }
}

interface TextSvg {
  defs: string[];
  body: string[];
}

function textElementSvg(el: TextElement, width: number, height: number, idSeq: { n: number }): TextSvg {
  const x = (el.x / 100) * width;
  const y = (el.y / 100) * height;
  const w = (el.width / 100) * width;
  const h = (el.height / 100) * height;
  const fontSize = Math.round(el.fontSize * (width / 900));
  const defs: string[] = [];
  const body: string[] = [];

  const shadowFilter = (): string => {
    const fid = `ts-${idSeq.n++}`;
    defs.push(
      `<filter id="${fid}" x="-30%" y="-30%" width="160%" height="160%">` +
        `<feDropShadow dx="${Math.max(1, fontSize * 0.05).toFixed(2)}" dy="${Math.max(1, fontSize * 0.07).toFixed(2)}" ` +
        `stdDeviation="${Math.max(1, fontSize * 0.11).toFixed(2)}" flood-color="#000000" flood-opacity="0.7"/>` +
        `</filter>`,
    );
    return ` filter="url(#${fid})"`;
  };

  const letteringAttrs = (fill: string, font: string): string => {
    let attrs = `font-family="${font}" font-size="${fontSize}" fill="${fill}"`;
    if (el.textColor === 'outline') {
      attrs += ` paint-order="stroke" stroke="#111318" stroke-width="${Math.max(2, fontSize * 0.12).toFixed(2)}" stroke-linejoin="round"`;
    }
    if (el.textShadow) attrs += shadowFilter();
    return attrs;
  };

  const textSvg = (
    lines: string[],
    attrs: string,
    lineH: number,
    startY: number,
    anchor: string,
    lineX: number,
  ): string => {
    const tspans = lines
      .map((line, i) => `<tspan x="${lineX.toFixed(2)}" dy="${i === 0 ? 0 : lineH.toFixed(2)}">${esc(line)}</tspan>`)
      .join('');
    return `<text ${attrs} x="${lineX.toFixed(2)}" y="${startY.toFixed(2)}" text-anchor="${anchor}">${tspans}</text>`;
  };

  if (el.kind === 'prose') {
    if (el.proseBackdrop) {
      body.push(
        `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="#FFFFFF" opacity="${el.proseBackdropOpacity ?? 0.85}"/>`,
      );
    }
    const lines = wrapLines(el.text, w - 16, fontSize * 0.55);
    const lineH = fontSize * 1.65;
    let attrs = letteringAttrs(letteringFill(el), 'Georgia, serif');
    attrs += ' font-weight="400"';
    const anchor = el.align === 'center' ? 'middle' : el.align === 'right' ? 'end' : 'start';
    const lineX = el.align === 'center' ? x + w / 2 : el.align === 'right' ? x + w - 8 : x + 8;
    body.push(textSvg(lines, attrs, lineH, y + fontSize, anchor, lineX));
    return { defs, body };
  }

  if (el.kind === 'caption') {
    body.push(
      `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="#FBF5DC" stroke="#111318" stroke-width="3"/>`,
    );
  } else {
    const rx = el.kind === 'thought' ? 28 : 20;
    body.push(
      `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${rx}" ` +
        `fill="${el.kind === 'shout' ? '#FFF8DB' : '#FFFFFF'}" stroke="#111318" stroke-width="${el.kind === 'shout' ? 4 : 3}"/>`,
    );
    if (el.tailDirection !== 'none') {
      const isLeft = el.tailDirection.includes('left');
      const isTop = el.tailDirection.includes('top');
      const baseX = isLeft ? x + w * 0.25 : x + w * 0.75;
      const baseY = isTop ? y : y + h;
      const tipX = isLeft ? baseX - 18 : baseX + 18;
      const tipY = isTop ? baseY - 22 : baseY + 22;
      body.push(
        `<polygon points="${(baseX - 10).toFixed(2)},${baseY.toFixed(2)} ${tipX.toFixed(2)},${tipY.toFixed(2)} ${(baseX + 10).toFixed(2)},${baseY.toFixed(2)}" ` +
          `fill="${el.kind === 'shout' ? '#FFF8DB' : '#FFFFFF'}" stroke="#111318" stroke-width="${el.kind === 'shout' ? 4 : 3}" stroke-linejoin="round"/>`,
      );
    }
  }

  const padX = 16;
  const lines = wrapLines(el.text, Math.max(40, w - padX * 2), fontSize * 0.6);
  const lineH = fontSize * 1.35;
  const totalH = lines.length * lineH;
  const startY = y + Math.max(fontSize + 8, (h - totalH) / 2 + fontSize * 0.85);
  const attrs =
    letteringAttrs(letteringFill(el), "'Plus Jakarta Sans', sans-serif") +
    ` font-weight="${el.kind === 'shout' || el.kind === 'caption' ? 700 : 600}"`;
  const anchor = el.align === 'center' ? 'middle' : el.align === 'right' ? 'end' : 'start';
  const lineX = el.align === 'center' ? x + w / 2 : el.align === 'right' ? x + w - padX : x + padX;
  body.push(textSvg(lines, attrs, lineH, startY, anchor, lineX));
  return { defs, body };
}

/**
 * Rasterize a composited page to PNG. resolveAsset returns the raw image bytes
 * for a panel's assetId (or null to fall back to the filled frame).
 */
export async function renderPageToPng(
  page: PageData,
  resolveAsset: (assetId: string) => Buffer | null,
): Promise<{ buf: Buffer; width: number; height: number }> {
  const isSpread = page.mode === 'storybook';
  const width = isSpread ? 1800 : 1200;
  const height = isSpread ? 1200 : 1650;

  const defs: string[] = [];
  const body: string[] = [];
  body.push(`<rect width="${width}" height="${height}" fill="${page.backgroundColor || '#F6F3EC'}"/>`);

  if (isSpread) {
    defs.push(
      `<linearGradient id="spine" gradientUnits="userSpaceOnUse" x1="${width / 2 - 28}" y1="0" x2="${width / 2 + 28}" y2="0">` +
        `<stop offset="0" stop-color="#000000" stop-opacity="0"/>` +
        `<stop offset="0.5" stop-color="#000000" stop-opacity="0.08"/>` +
        `<stop offset="1" stop-color="#000000" stop-opacity="0"/>` +
        `</linearGradient>`,
    );
    body.push(`<rect x="${width / 2 - 28}" y="0" width="56" height="${height}" fill="url(#spine)"/>`);
  }

  const sortedPanels = [...page.panels].sort((a, b) => a.zIndex - b.zIndex);
  for (const [i, panel] of sortedPanels.entries()) {
    const px = (panel.x / 100) * width;
    const py = (panel.y / 100) * height;
    const pw = (panel.width / 100) * width;
    const ph = (panel.height / 100) * height;
    defs.push(
      `<clipPath id="pc-${i}"><rect x="${px.toFixed(2)}" y="${py.toFixed(2)}" width="${pw.toFixed(2)}" height="${ph.toFixed(2)}"/></clipPath>`,
    );
    body.push(
      `<rect x="${px.toFixed(2)}" y="${py.toFixed(2)}" width="${pw.toFixed(2)}" height="${ph.toFixed(2)}" fill="#1A1D24"/>`,
    );
    const assetBuf = panel.assetId ? resolveAsset(panel.assetId) : null;
    if (assetBuf) {
      try {
        const meta = await sharp(assetBuf).metadata();
        const iw = meta.width ?? 0;
        const ih = meta.height ?? 0;
        if (iw > 0 && ih > 0) {
          // librsvg decodes data URLs by declared MIME; mislabeling a JPEG as PNG
          // silently drops the image, so derive the type from sharp's sniffed format.
          const mime =
          meta.format === 'jpeg' ? 'image/jpeg' : meta.format === 'webp' ? 'image/webp' : 'image/png';
          const coverScale = Math.max(pw / iw, ph / ih);
          const finalScale = coverScale * (panel.imageTransform.scale || 1);
          const drawW = iw * finalScale;
          const drawH = ih * finalScale;
          const dx = px + (pw - drawW) / 2 + (panel.imageTransform.offsetX / 100) * pw;
          const dy = py + (ph - drawH) / 2 + (panel.imageTransform.offsetY / 100) * ph;
          body.push(
            `<image href="data:${mime};base64,${assetBuf.toString('base64')}" x="${dx.toFixed(2)}" y="${dy.toFixed(2)}" ` +
              `width="${drawW.toFixed(2)}" height="${drawH.toFixed(2)}" preserveAspectRatio="none" clip-path="url(#pc-${i})"/>`,
          );
        }
      } catch {
        // Fallback filled frame
      }
    }
    if (panel.borderWidth > 0) {
      body.push(
        `<rect x="${px.toFixed(2)}" y="${py.toFixed(2)}" width="${pw.toFixed(2)}" height="${ph.toFixed(2)}" fill="none" stroke="#111318" stroke-width="${(panel.borderWidth * 1.6).toFixed(2)}"/>`,
      );
    }
  }

  const idSeq = { n: 0 };
  for (const el of page.textElements) {
    const svg = textElementSvg(el, width, height, idSeq);
    defs.push(...svg.defs);
    body.push(...svg.body);
  }

  body.push(
    `<text x="${width - 36}" y="${height - 24}" text-anchor="end" font-family="'JetBrains Mono', monospace" ` +
      `font-size="22" font-weight="500" fill="#18181B" fill-opacity="0.45">${esc(String(page.pageNumber).padStart(2, '0'))}</text>`,
  );

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    (defs.length ? `<defs>${defs.join('')}</defs>` : '') +
    body.join('') +
    `</svg>`;

  const buf = await sharp(Buffer.from(svg)).png().toBuffer();
  return { buf, width, height };
}