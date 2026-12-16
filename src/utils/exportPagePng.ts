import type { GeneratedAsset, PageData, TextElement } from '../shared/types.ts';
import { assetSrc } from '../store/studioApi.ts';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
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
      if (ctx.measureText(candidate).width <= maxWidth) {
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

function strokeLetteringOutline(ctx: CanvasRenderingContext2D, fontSize: number) {
  ctx.strokeStyle = '#111318';
  ctx.lineWidth = Math.max(2, fontSize * 0.12);
  ctx.lineJoin = 'round';
}

function applyLetteringShadow(ctx: CanvasRenderingContext2D, fontSize: number) {
  ctx.shadowColor = 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = Math.max(2, fontSize * 0.22);
  ctx.shadowOffsetX = Math.max(1, fontSize * 0.05);
  ctx.shadowOffsetY = Math.max(1, fontSize * 0.07);
}

function drawTextElement(ctx: CanvasRenderingContext2D, el: TextElement, canvasW: number, canvasH: number) {
  const x = (el.x / 100) * canvasW;
  const y = (el.y / 100) * canvasH;
  const w = (el.width / 100) * canvasW;
  const h = (el.height / 100) * canvasH;
  const fontSize = Math.round(el.fontSize * (canvasW / 900));

  ctx.save();
  if (el.kind === 'prose') {
    if (el.proseBackdrop) {
      ctx.fillStyle = '#FFFFFF';
      ctx.globalAlpha = el.proseBackdropOpacity ?? 0.85;
      ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = letteringFill(el);
    ctx.font = `400 ${fontSize}px Georgia, serif`;
    ctx.textAlign = el.align;
    if (el.textShadow) applyLetteringShadow(ctx, fontSize);
    const lines = wrapText(ctx, el.text, w - 16);
    const lineHeight = fontSize * 1.65;
    let cursorY = y + fontSize;
    for (const line of lines) {
      const tx = el.align === 'center' ? x + w / 2 : el.align === 'right' ? x + w - 8 : x + 8;
      if (el.textColor === 'outline') {
        strokeLetteringOutline(ctx, fontSize);
        ctx.strokeText(line, tx, cursorY);
      }
      ctx.fillText(line, tx, cursorY);
      cursorY += lineHeight;
    }
    ctx.restore();
    return;
  }

  if (el.kind === 'caption') {
    ctx.fillStyle = '#FBF5DC';
    ctx.strokeStyle = '#111318';
    ctx.lineWidth = 3;
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
  } else {
    ctx.fillStyle = el.kind === 'shout' ? '#FFF8DB' : '#FFFFFF';
    ctx.strokeStyle = '#111318';
    ctx.lineWidth = el.kind === 'shout' ? 4 : 3;
    drawRoundedRect(ctx, x, y, w, h, el.kind === 'thought' ? 28 : 20);
    ctx.fill();
    ctx.stroke();

    if (el.tailDirection !== 'none') {
      const isLeft = el.tailDirection.includes('left');
      const isTop = el.tailDirection.includes('top');
      const baseX = isLeft ? x + w * 0.25 : x + w * 0.75;
      const baseY = isTop ? y : y + h;
      const tipX = isLeft ? baseX - 18 : baseX + 18;
      const tipY = isTop ? baseY - 22 : baseY + 22;
      ctx.beginPath();
      ctx.moveTo(baseX - 10, baseY);
      ctx.lineTo(tipX, tipY);
      ctx.lineTo(baseX + 10, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  ctx.fillStyle = letteringFill(el);
  ctx.font = `${el.kind === 'shout' || el.kind === 'caption' ? '700' : '600'} ${fontSize}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = el.align;
  if (el.textShadow) applyLetteringShadow(ctx, fontSize);
  const padX = 16;
  const lines = wrapText(ctx, el.text, Math.max(40, w - padX * 2));
  const lineH = fontSize * 1.35;
  const totalH = lines.length * lineH;
  let startY = y + Math.max(fontSize + 8, (h - totalH) / 2 + fontSize * 0.85);
  for (const line of lines) {
    const tx = el.align === 'center' ? x + w / 2 : el.align === 'right' ? x + w - padX : x + padX;
    if (el.textColor === 'outline') {
      strokeLetteringOutline(ctx, fontSize);
      ctx.strokeText(line, tx, startY);
    }
    ctx.fillText(line, tx, startY);
    startY += lineH;
  }
  ctx.restore();
}

export async function exportPageAsPng(
  page: PageData,
  assetsById: Map<string, GeneratedAsset>,
  projectTitle: string,
): Promise<void> {
  const isSpread = page.mode === 'storybook';
  const width = isSpread ? 1800 : 1200;
  const height = isSpread ? 1200 : 1650;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  ctx.fillStyle = page.backgroundColor || '#F6F3EC';
  ctx.fillRect(0, 0, width, height);

  // Subtle center spine fold for storybook spreads
  if (isSpread) {
    const spineGrad = ctx.createLinearGradient(width / 2 - 28, 0, width / 2 + 28, 0);
    spineGrad.addColorStop(0, 'rgba(0,0,0,0)');
    spineGrad.addColorStop(0.5, 'rgba(0,0,0,0.08)');
    spineGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = spineGrad;
    ctx.fillRect(width / 2 - 28, 0, 56, height);
  }

  const sortedPanels = [...page.panels].sort((a, b) => a.zIndex - b.zIndex);
  for (const panel of sortedPanels) {
    const px = (panel.x / 100) * width;
    const py = (panel.y / 100) * height;
    const pw = (panel.width / 100) * width;
    const ph = (panel.height / 100) * height;

    ctx.save();
    ctx.beginPath();
    ctx.rect(px, py, pw, ph);
    ctx.clip();

    ctx.fillStyle = '#1A1D24';
    ctx.fillRect(px, py, pw, ph);

    const asset = panel.assetId ? assetsById.get(panel.assetId) : undefined;
    const src = asset ? assetSrc(asset) : undefined;
    if (src) {
      try {
        const img = await loadImage(src);
        const coverScale = Math.max(pw / img.naturalWidth, ph / img.naturalHeight);
        const finalScale = coverScale * (panel.imageTransform.scale || 1);
        const drawW = img.naturalWidth * finalScale;
        const drawH = img.naturalHeight * finalScale;
        const dx = px + (pw - drawW) / 2 + (panel.imageTransform.offsetX / 100) * pw;
        const dy = py + (ph - drawH) / 2 + (panel.imageTransform.offsetY / 100) * ph;
        ctx.drawImage(img, dx, dy, drawW, drawH);
      } catch {
        // Fallback filled frame
      }
    }
    ctx.restore();

    if (panel.borderWidth > 0) {
      ctx.strokeStyle = '#111318';
      ctx.lineWidth = panel.borderWidth * 1.6;
      ctx.strokeRect(px, py, pw, ph);
    }
  }

  for (const el of page.textElements) {
    drawTextElement(ctx, el, width, height);
  }

  // Subtle folio page number
  ctx.fillStyle = 'rgba(24,24,27,0.45)';
  ctx.font = '500 22px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(String(page.pageNumber).padStart(2, '0'), width - 36, height - 24);

  const url = canvas.toDataURL('image/png');
  const safeSlug = projectTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const link = document.createElement('a');
  link.href = url;
  link.download = `${safeSlug || 'inkframe'}-page-${page.pageNumber}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
