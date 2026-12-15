import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import {
  DEFAULT_EN_LAYOUT,
  DEFAULT_KN_LAYOUT,
  type PosterFormat,
  type PosterLanguage,
  type PosterLayoutConfig,
} from '../types/domain';

export interface PosterFormatSpec {
  key: PosterFormat;
  label: string;
  widthPx: number;
  heightPx: number;
  widthMm: number;
  heightMm: number;
  mimeType: 'application/pdf' | 'image/png';
  ext: 'pdf' | 'png';
}

// 300-DPI print dimensions
export const POSTER_FORMAT_SPECS: Record<PosterFormat, PosterFormatSpec> = {
  a4: {
    key: 'a4',
    label: 'A4 Portrait PDF (210 × 297 mm · 300 DPI)',
    widthPx: 2480,
    heightPx: 3508,
    widthMm: 210,
    heightMm: 297,
    mimeType: 'application/pdf',
    ext: 'pdf',
  },
  a5: {
    key: 'a5',
    label: 'A5 Portrait PDF (148 × 210 mm · 300 DPI)',
    widthPx: 1748,
    heightPx: 2480,
    widthMm: 148,
    heightMm: 210,
    mimeType: 'application/pdf',
    ext: 'pdf',
  },
  square: {
    key: 'square',
    label: 'Square Counter PDF (150 × 150 mm · 300 DPI)',
    widthPx: 1772,
    heightPx: 1772,
    widthMm: 150,
    heightMm: 150,
    mimeType: 'application/pdf',
    ext: 'pdf',
  },
  '4x5': {
    key: '4x5',
    label: '4:5 Full Poster PDF (200 × 250 mm · 300 DPI)',
    widthPx: 2362,
    heightPx: 2953,
    widthMm: 200,
    heightMm: 250,
    mimeType: 'application/pdf',
    ext: 'pdf',
  },
  png: {
    key: 'png',
    label: 'High-Resolution PNG (2400 × 3000 px)',
    widthPx: 2400,
    heightPx: 3000,
    widthMm: 203.2,
    heightMm: 254,
    mimeType: 'image/png',
    ext: 'png',
  },
};

export interface PosterRenderInput {
  shopName: string;
  shopNameKn?: string;
  sellerCode: string;
  area: string;
  city: string;
  trackingUrl: string;
  language: PosterLanguage;
  format: PosterFormat;
  masterImageUrl?: string | null;
  brandLogoUrl?: string | null;
  layoutConfig?: PosterLayoutConfig;
  previewScale?: number; // e.g., 0.35 for fast live canvas preview, 1.0 for 300-DPI export
}

export function getDisplayShopName(input: Pick<PosterRenderInput, 'shopName' | 'shopNameKn' | 'language'>): string {
  if (input.language === 'kn' && input.shopNameKn?.trim()) {
    return input.shopNameKn.trim();
  }
  return input.shopName.trim();
}

export function getDefaultLayout(language: PosterLanguage): PosterLayoutConfig {
  return language === 'kn' ? DEFAULT_KN_LAYOUT : DEFAULT_EN_LAYOUT;
}

export function computeContainedRect(
  containerW: number,
  containerH: number,
  sourceW: number,
  sourceH: number
): { x: number; y: number; w: number; h: number } {
  const scale = Math.min(containerW / sourceW, containerH / sourceH);
  const w = sourceW * scale;
  const h = sourceH * scale;
  return {
    x: (containerW - w) / 2,
    y: (containerH - h) / 2,
    w,
    h,
  };
}

export function wrapTextToLines(
  text: string,
  maxWidthPx: number,
  measureWidth: (str: string) => number,
  maxLines = 2
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (measureWidth(candidate) <= maxWidthPx) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        const rest = words.slice(i).join(' ');
        current = rest;
        break;
      }
    }
  }
  lines.push(current);
  return lines.slice(0, maxLines);
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
) {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export async function renderPosterToCanvas(
  canvas: HTMLCanvasElement,
  input: PosterRenderInput
): Promise<{ usedMasterArtwork: boolean }> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // continue
    }
  }

  const spec = POSTER_FORMAT_SPECS[input.format];
  const scale = input.previewScale ?? 1;
  const width = Math.round(spec.widthPx * scale);
  const height = Math.round(spec.heightPx * scale);

  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  // Ivory base canvas
  ctx.fillStyle = '#FAF8F3';
  ctx.fillRect(0, 0, width, height);

  const layout = input.layoutConfig || getDefaultLayout(input.language);

  // Attempt to load approved master artwork (signed Supabase Storage URL or official public v2 path)
  const masterCandidates = [
    input.masterImageUrl,
    input.language === 'kn'
      ? '/assets/aistudio/namma_stores_kn_master_v2.png'
      : '/assets/aistudio/namma_stores_en_master_v2.png',
  ].filter((u): u is string => Boolean(u));

  let masterImg: HTMLImageElement | null = null;
  for (const candidate of masterCandidates) {
    masterImg = await loadImage(candidate);
    if (masterImg && masterImg.naturalWidth > 0) break;
  }

  let frame = { x: 0, y: 0, w: width, h: height };
  let usedMasterArtwork = false;

  if (masterImg && masterImg.naturalWidth > 0) {
    // Preserve exact aspect ratio of approved artwork without stretching
    frame = computeContainedRect(width, height, masterImg.naturalWidth, masterImg.naturalHeight);
    ctx.drawImage(masterImg, frame.x, frame.y, frame.w, frame.h);
    usedMasterArtwork = true;
  } else {
    // Crisp official geometric Namma Stores layout frame when master PNG is not yet uploaded
    const pad = Math.round(Math.min(width, height) * 0.045);
    ctx.strokeStyle = '#143D2B';
    ctx.lineWidth = Math.max(2, Math.round(width * 0.004));
    drawRoundedRect(ctx, pad, pad, width - pad * 2, height - pad * 2, Math.round(width * 0.02));
    ctx.stroke();

    // Top brand header band
    const bandH = Math.round(height * 0.13);
    ctx.fillStyle = '#143D2B';
    drawRoundedRect(ctx, pad, pad, width - pad * 2, bandH, Math.round(width * 0.018));
    ctx.fill();

    const logoCandidates = [input.brandLogoUrl, '/assets/namma-stores-logo.png'].filter(
      (u): u is string => Boolean(u)
    );
    let logoImg: HTMLImageElement | null = null;
    for (const candidate of logoCandidates) {
      logoImg = await loadImage(candidate);
      if (logoImg && logoImg.naturalWidth > 0) break;
    }

    if (logoImg && logoImg.naturalWidth > 0) {
      const logoBox = computeContainedRect(
        width * 0.45,
        bandH * 0.62,
        logoImg.naturalWidth,
        logoImg.naturalHeight
      );
      ctx.drawImage(
        logoImg,
        (width - logoBox.w) / 2,
        pad + (bandH - logoBox.h) / 2,
        logoBox.w,
        logoBox.h
      );
    } else {
      ctx.fillStyle = '#FAF8F3';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const titleFont = input.language === 'kn' ? 'Noto Sans Kannada' : 'Plus Jakarta Sans';
      ctx.font = `700 ${Math.round(height * 0.036)}px "${titleFont}", sans-serif`;
      ctx.fillText(
        input.language === 'kn' ? 'ನಮ್ಮ ಸ್ಟೋರ್ಸ್ · NAMMA STORES' : 'NAMMA STORES',
        width / 2,
        pad + bandH / 2
      );
    }

    // Bottom prompt copy
    ctx.fillStyle = '#143D2B';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const subFont = input.language === 'kn' ? 'Noto Sans Kannada' : 'Plus Jakarta Sans';
    ctx.font = `600 ${Math.round(height * 0.022)}px "${subFont}", sans-serif`;
    ctx.fillText(
      input.language === 'kn'
        ? 'ಆರ್ಡರ್ ಮಾಡಲು QR ಕೋಡ್ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ'
        : 'SCAN QR TO ORDER FROM THIS STORE',
      width / 2,
      height - pad - Math.round(height * 0.045)
    );
  }

  // Scale reference relative to 1000px base artwork width
  const unitScale = frame.w / 1000;

  // 1. Dynamic Shop Name (auto-fit font size + multi-line wrap to avoid overflow/overlap)
  const displayShop = getDisplayShopName(input);
  const nameCfg = layout.shopName;
  const maxNameWidth = frame.w * nameCfg.maxWidth;
  let computedFontSize = Math.round(nameCfg.fontSize * unitScale);
  const minFontSize = Math.max(14, Math.round(22 * unitScale));
  const shopFontFamily =
    input.language === 'kn'
      ? `"${nameCfg.fontFamily || 'Noto Sans Kannada'}", "Plus Jakarta Sans", sans-serif`
      : `"${nameCfg.fontFamily || 'Plus Jakarta Sans'}", sans-serif`;

  let wrappedLines: string[] = [displayShop];
  while (computedFontSize >= minFontSize) {
    ctx.font = `700 ${computedFontSize}px ${shopFontFamily}`;
    wrappedLines = wrapTextToLines(displayShop, maxNameWidth, (s) => ctx.measureText(s).width, 2);
    const widest = Math.max(...wrappedLines.map((l) => ctx.measureText(l).width), 0);
    if (widest <= maxNameWidth) break;
    computedFontSize = Math.round(computedFontSize * 0.9);
  }

  const nameCenterX = frame.x + frame.w * nameCfg.x;
  const nameCenterY = frame.y + frame.h * nameCfg.y;
  const lineHeight = Math.round(computedFontSize * 1.24);
  const totalNameH = wrappedLines.length * lineHeight;

  if (usedMasterArtwork && nameCfg.maskColor) {
    ctx.fillStyle = nameCfg.maskColor;
    drawRoundedRect(
      ctx,
      nameCenterX - maxNameWidth / 2 - 12 * unitScale,
      nameCenterY - totalNameH / 2 - 10 * unitScale,
      maxNameWidth + 24 * unitScale,
      totalNameH + 20 * unitScale,
      10 * unitScale
    );
    ctx.fill();
  }

  ctx.fillStyle = nameCfg.color || '#143D2B';
  ctx.textAlign = nameCfg.align || 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${computedFontSize}px ${shopFontFamily}`;
  wrappedLines.forEach((line, idx) => {
    const lineY = nameCenterY - totalNameH / 2 + lineHeight * (idx + 0.5);
    ctx.fillText(line, nameCenterX, lineY, maxNameWidth);
  });

  // 2. High-contrast Seller QR Code (Deep Forest Green #143D2B, White BG, EC Level H, 4-module quiet zone)
  const qrCfg = layout.qrBox;
  const qrOuterSize = Math.round(Math.min(frame.w, frame.h) * qrCfg.size);
  const qrPadding = Math.round(qrOuterSize * (qrCfg.padding || 0.03) * 2.2);
  const qrX = Math.round(frame.x + frame.w * qrCfg.x - qrOuterSize / 2);
  const qrY = Math.round(frame.y + frame.h * qrCfg.y - qrOuterSize / 2);

  // White backing plate with subtle hairline border
  ctx.fillStyle = qrCfg.bgColor || '#FFFFFF';
  drawRoundedRect(ctx, qrX, qrY, qrOuterSize, qrOuterSize, Math.round(qrOuterSize * 0.04));
  ctx.fill();
  ctx.strokeStyle = '#D9D3C7';
  ctx.lineWidth = Math.max(1, Math.round(2 * unitScale));
  ctx.stroke();

  const qrRenderSize = Math.max(120, qrOuterSize - qrPadding * 2);
  const qrDataUrl = await QRCode.toDataURL(input.trackingUrl, {
    errorCorrectionLevel: 'H',
    margin: 4,
    width: Math.max(600, qrRenderSize),
    color: {
      dark: qrCfg.fgColor || '#143D2B',
      light: qrCfg.bgColor || '#FFFFFF',
    },
  });

  const qrImg = await loadImage(qrDataUrl);
  if (qrImg) {
    ctx.drawImage(qrImg, qrX + qrPadding, qrY + qrPadding, qrRenderSize, qrRenderSize);
  }

  // 3. Store Location & Seller Code
  const locCfg = layout.location;
  const locText = `${input.area}, ${input.city} · ${input.sellerCode}`;
  const locFontSize = Math.max(12, Math.round(locCfg.fontSize * unitScale));
  const locFontFamily =
    input.language === 'kn'
      ? `"${locCfg.fontFamily || 'Noto Sans Kannada'}", "Plus Jakarta Sans", sans-serif`
      : `"${locCfg.fontFamily || 'Plus Jakarta Sans'}", sans-serif`;
  const locMaxWidth = frame.w * locCfg.maxWidth;
  const locX = frame.x + frame.w * locCfg.x;
  const locY = Math.max(
    qrY + qrOuterSize + locFontSize * 1.5,
    frame.y + frame.h * locCfg.y
  );

  if (usedMasterArtwork && locCfg.maskColor) {
    ctx.fillStyle = locCfg.maskColor;
    drawRoundedRect(
      ctx,
      locX - locMaxWidth / 2,
      locY - locFontSize,
      locMaxWidth,
      locFontSize * 2,
      8 * unitScale
    );
    ctx.fill();
  }

  ctx.fillStyle = locCfg.color || '#2E4539';
  ctx.textAlign = locCfg.align || 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `500 ${locFontSize}px ${locFontFamily}`;
  ctx.fillText(locText, locX, locY, locMaxWidth);

  return { usedMasterArtwork };
}

export async function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to encode PNG poster image.'));
        return;
      }
      resolve(blob);
    }, 'image/png');
  });
}

export function buildPdfFromImageData(
  imageDataUrl: string,
  format: Exclude<PosterFormat, 'png'>
): Uint8Array {
  const spec = POSTER_FORMAT_SPECS[format];
  const pdf = new jsPDF({
    orientation: spec.widthMm > spec.heightMm ? 'landscape' : 'portrait',
    unit: 'mm',
    format: [spec.widthMm, spec.heightMm],
    compress: true,
  });

  pdf.addImage(imageDataUrl, 'PNG', 0, 0, spec.widthMm, spec.heightMm, undefined, 'FAST');
  const buf = pdf.output('arraybuffer');
  return new Uint8Array(buf);
}

export async function exportPosterFile(
  input: PosterRenderInput
): Promise<{ blob: Blob; fileName: string; mimeType: string }> {
  const offscreen = document.createElement('canvas');
  await renderPosterToCanvas(offscreen, { ...input, previewScale: 1 });

  const safeCode = input.sellerCode.replace(/[^A-Za-z0-9_-]/g, '');
  const spec = POSTER_FORMAT_SPECS[input.format];

  if (input.format === 'png') {
    const blob = await canvasToPngBlob(offscreen);
    return {
      blob,
      fileName: `${safeCode}-${input.language}-poster.png`,
      mimeType: 'image/png',
    };
  }

  const pngDataUrl = offscreen.toDataURL('image/png');
  const pdfBytes = buildPdfFromImageData(pngDataUrl, input.format);
  const blob = new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
  return {
    blob,
    fileName: `${safeCode}-${input.language}-${spec.key}.pdf`,
    mimeType: 'application/pdf',
  };
}
