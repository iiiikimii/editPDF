import type { DetectedTextBlock, DocumentFontProfile } from "@/types/editor";

export interface FontPreset {
  id: string;
  label: string;
  pdfFamily: "Helvetica" | "Times-Roman" | "Courier";
  cssStack: string;
}

export const FONT_PRESETS: FontPreset[] = [
  {
    id: "Arial",
    label: "Arial / Sans-Serif",
    pdfFamily: "Helvetica",
    cssStack: 'Arial, Helvetica, "Helvetica Neue", sans-serif',
  },
  {
    id: "Calibri",
    label: "Calibri",
    pdfFamily: "Helvetica",
    cssStack: 'Calibri, "Segoe UI", Arial, sans-serif',
  },
  {
    id: "Times New Roman",
    label: "Times New Roman",
    pdfFamily: "Times-Roman",
    cssStack: '"Times New Roman", Times, Georgia, serif',
  },
  {
    id: "Georgia",
    label: "Georgia / Cambria",
    pdfFamily: "Times-Roman",
    cssStack: 'Georgia, Cambria, "Times New Roman", serif',
  },
  {
    id: "Verdana",
    label: "Verdana / Tahoma",
    pdfFamily: "Helvetica",
    cssStack: 'Verdana, Tahoma, Geneva, sans-serif',
  },
  {
    id: "Courier New",
    label: "Courier New (Mono)",
    pdfFamily: "Courier",
    cssStack: '"Courier New", Consolas, ui-monospace, monospace',
  },
];

export function resolveCssFontStack(
  pdfFamily: "Helvetica" | "Times-Roman" | "Courier",
  displayFont?: string
): string {
  if (displayFont) {
    const preset = FONT_PRESETS.find((f) => f.id.toLowerCase() === displayFont.toLowerCase());
    if (preset) return preset.cssStack;
    // Use the exact uploaded PDF font name first, falling back to the matching PDF core stack
    const baseStack =
      pdfFamily === "Times-Roman"
        ? '"Times New Roman", Georgia, serif'
        : pdfFamily === "Courier"
          ? '"Courier New", ui-monospace, monospace'
          : 'Arial, Helvetica, sans-serif';
    return `"${displayFont.replace(/"/g, "")}", ${baseStack}`;
  }
  if (pdfFamily === "Times-Roman") return '"Times New Roman", Georgia, serif';
  if (pdfFamily === "Courier") return '"Courier New", ui-monospace, monospace';
  return 'Arial, Helvetica, "Helvetica Neue", sans-serif';
}

export function resolvePdfFamilyFromDisplay(
  displayFont: string
): "Helvetica" | "Times-Roman" | "Courier" {
  const preset = FONT_PRESETS.find((f) => f.id.toLowerCase() === displayFont.toLowerCase());
  if (preset) return preset.pdfFamily;
  const lower = displayFont.toLowerCase();
  if (
    lower.includes("times") ||
    lower.includes("georgia") ||
    lower.includes("cambria") ||
    lower.includes("garamond") ||
    (lower.includes("serif") && !lower.includes("sans"))
  ) {
    return "Times-Roman";
  }
  if (lower.includes("courier") || lower.includes("mono") || lower.includes("consolas")) {
    return "Courier";
  }
  return "Helvetica";
}

interface RawSpan {
  str: string;
  x: number;
  yTop: number;
  width: number;
  height: number;
  fontSize: number;
  fontFamily: "Helvetica" | "Times-Roman" | "Courier";
  displayFont: string;
  rawFontName: string;
  bold: boolean;
  italic: boolean;
}

function classifyFont(
  fontName: string,
  styleFamily?: string
): {
  fontFamily: "Helvetica" | "Times-Roman" | "Courier";
  displayFont: string;
  rawFontName: string;
  bold: boolean;
  italic: boolean;
} {
  const cleanedRaw = (fontName || "").replace(/^[A-Z]{6}\+/, "").trim();
  const combined = `${cleanedRaw} ${styleFamily ?? ""}`.toLowerCase();

  let fontFamily: "Helvetica" | "Times-Roman" | "Courier" = "Helvetica";
  let displayFont = "Arial";

  if (combined.includes("calibri")) {
    fontFamily = "Helvetica";
    displayFont = "Calibri";
  } else if (combined.includes("verdana") || combined.includes("tahoma")) {
    fontFamily = "Helvetica";
    displayFont = "Verdana";
  } else if (
    combined.includes("georgia") ||
    combined.includes("cambria") ||
    combined.includes("palatino") ||
    combined.includes("garamond")
  ) {
    fontFamily = "Times-Roman";
    displayFont = "Georgia";
  } else if (
    combined.includes("times") ||
    (combined.includes("serif") && !combined.includes("sans"))
  ) {
    fontFamily = "Times-Roman";
    displayFont = "Times New Roman";
  } else if (
    combined.includes("courier") ||
    combined.includes("mono") ||
    combined.includes("consolas") ||
    combined.includes("menlo")
  ) {
    fontFamily = "Courier";
    displayFont = "Courier New";
  } else {
    fontFamily = "Helvetica";
    displayFont = "Arial";
  }

  const bold = /bold|black|heavy|demi|semibold|\b700\b|\b800\b|-bd\b/i.test(combined);
  const italic = /italic|oblique|-it\b/i.test(combined);
  return {
    fontFamily,
    displayFont,
    rawFontName: cleanedRaw || displayFont,
    bold,
    italic,
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

let measureCanvas: HTMLCanvasElement | null = null;

/**
 * Measures rendered single-line text pixel width accurately so inline PDF text
 * boxes expand horizontally when typing instead of wrapping downward over lines below.
 */
export function measureInlineTextWidthPx(
  text: string,
  fontSizePx: number,
  cssFont: string,
  bold: boolean,
  italic: boolean
): number {
  if (typeof document === "undefined") return text.length * fontSizePx * 0.56;
  if (!measureCanvas) measureCanvas = document.createElement("canvas");
  const ctx = measureCanvas.getContext("2d");
  if (!ctx) return text.length * fontSizePx * 0.56;
  ctx.font = `${italic ? "italic " : ""}${bold ? "700 " : "400 "}${fontSizePx}px ${cssFont}`;
  return ctx.measureText(text).width;
}

/**
 * Analyzes all extracted text lines of an uploaded PDF page to determine
 * the document's dominant font family & size so edits automatically match the file.
 */
export function analyzeDocumentFontProfile(
  blocks: DetectedTextBlock[]
): DocumentFontProfile | null {
  if (blocks.length === 0) return null;

  const displayWeights = new Map<string, number>();
  const sizeWeights = new Map<number, number>();
  const detectedSet = new Set<string>();

  for (const b of blocks) {
    const weight = Math.max(1, b.text.trim().length);
    const disp = b.displayFont || (b.fontFamily === "Times-Roman" ? "Times New Roman" : b.fontFamily === "Courier" ? "Courier New" : "Arial");
    displayWeights.set(disp, (displayWeights.get(disp) ?? 0) + weight);
    const roundedSize = Math.round(b.fontSize);
    sizeWeights.set(roundedSize, (sizeWeights.get(roundedSize) ?? 0) + weight);
    detectedSet.add(disp);
  }

  let dominantDisplayFont = "Arial";
  let maxDispWeight = -1;
  for (const [disp, w] of displayWeights.entries()) {
    if (w > maxDispWeight) {
      maxDispWeight = w;
      dominantDisplayFont = disp;
    }
  }

  let dominantSize = 12;
  let maxSizeWeight = -1;
  for (const [sz, w] of sizeWeights.entries()) {
    if (w > maxSizeWeight) {
      maxSizeWeight = w;
      dominantSize = sz;
    }
  }

  return {
    dominantFamily: resolvePdfFamilyFromDisplay(dominantDisplayFont),
    dominantDisplayFont,
    dominantSize,
    detectedFonts: Array.from(detectedSet),
  };
}

/**
 * Samples the actual background color and text ink color of a detected PDF text block
 * directly from the rendered canvas so editing text on colored headers, tables, or
 * tinted cards blends seamlessly without leaving white patches.
 */
export function sampleBlockColorsFromCanvas(
  canvas: HTMLCanvasElement | null,
  block: Pick<DetectedTextBlock, "x" | "y" | "width" | "height">
): { bgColor: string; textColor: string } {
  const fallback = { bgColor: "#ffffff", textColor: "#0f172a" };
  if (!canvas || canvas.width === 0 || canvas.height === 0) return fallback;

  try {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return fallback;

    const px = Math.max(0, Math.floor(block.x * canvas.width) - 2);
    const py = Math.max(0, Math.floor(block.y * canvas.height) - 2);
    const pw = Math.max(4, Math.min(canvas.width - px, Math.ceil(block.width * canvas.width) + 4));
    const ph = Math.max(4, Math.min(canvas.height - py, Math.ceil(block.height * canvas.height) + 4));

    const { data } = ctx.getImageData(px, py, pw, ph);

    const readPixel = (lx: number, ly: number): [number, number, number] => {
      const cx = Math.max(0, Math.min(pw - 1, lx));
      const cy = Math.max(0, Math.min(ph - 1, ly));
      const i = (cy * pw + cx) * 4;
      return [data[i], data[i + 1], data[i + 2]];
    };

    const borderSamples: Array<[number, number, number]> = [];
    const stepX = Math.max(1, Math.floor(pw / 8));
    for (let lx = 0; lx < pw; lx += stepX) {
      borderSamples.push(readPixel(lx, 0));
      borderSamples.push(readPixel(lx, ph - 1));
    }
    borderSamples.push(readPixel(0, Math.floor(ph / 2)));
    borderSamples.push(readPixel(pw - 1, Math.floor(ph / 2)));

    const sortedR = borderSamples.map((p) => p[0]).sort((a, b) => a - b);
    const sortedG = borderSamples.map((p) => p[1]).sort((a, b) => a - b);
    const sortedB = borderSamples.map((p) => p[2]).sort((a, b) => a - b);
    const mid = Math.floor(borderSamples.length / 2);
    const bgR = sortedR[mid] ?? 255;
    const bgG = sortedG[mid] ?? 255;
    const bgB = sortedB[mid] ?? 255;

    let bestDist = 0;
    let fgR = bgR > 128 ? 15 : 255;
    let fgG = bgG > 128 ? 23 : 255;
    let fgB = bgB > 128 ? 42 : 255;

    const strideX = Math.max(1, Math.floor(pw / 32));
    const strideY = Math.max(1, Math.floor(ph / 12));
    for (let ly = 1; ly < ph - 1; ly += strideY) {
      for (let lx = 1; lx < pw - 1; lx += strideX) {
        const [r, g, b] = readPixel(lx, ly);
        const dist = Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB);
        if (dist > bestDist) {
          bestDist = dist;
          fgR = r;
          fgG = g;
          fgB = b;
        }
      }
    }

    const bgLuminance = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;
    const textColor =
      bestDist > 70 ? rgbToHex(fgR, fgG, fgB) : bgLuminance > 140 ? "#0f172a" : "#ffffff";

    return {
      bgColor: rgbToHex(bgR, bgG, bgB),
      textColor,
    };
  } catch {
    return fallback;
  }
}

/**
 * Extracts clickable, directly editable text lines from a rendered PDF.js page
 * using normalized (0..1) top-left coordinates so edits align seamlessly at any zoom level.
 */
export async function extractDetectedTextBlocks(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pdfjs: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  page: any,
  pageNumber: number
): Promise<DetectedTextBlock[]> {
  const viewport = page.getViewport({ scale: 1 });
  const textContent = await page.getTextContent();
  const styles = (textContent.styles ?? {}) as Record<string, { fontFamily?: string }>;

  const spans: RawSpan[] = [];
  for (const item of textContent.items) {
    if (!item || typeof item.str !== "string") continue;
    if (item.str.trim().length === 0) continue;

    const tx = pdfjs.Util.transform(viewport.transform, item.transform) as number[];
    const fontHeight = Math.max(6, Math.hypot(tx[2], tx[3]) || Math.hypot(tx[0], tx[1]) || 12);
    const width = Math.max(fontHeight * 0.35, (item.width || 0) * viewport.scale);
    const height = fontHeight * 1.16;
    const x = tx[4];
    const yTop = tx[5] - fontHeight * 0.88;

    const { fontFamily, displayFont, rawFontName, bold, italic } = classifyFont(
      item.fontName ?? "",
      styles[item.fontName]?.fontFamily
    );

    spans.push({
      str: item.str,
      x,
      yTop,
      width,
      height,
      fontSize: Math.round(fontHeight * 10) / 10,
      fontFamily,
      displayFont,
      rawFontName,
      bold,
      italic,
    });
  }

  if (spans.length === 0) return [];

  spans.sort((a, b) => {
    const dy = a.yTop - b.yTop;
    if (Math.abs(dy) > Math.min(a.fontSize, b.fontSize) * 0.45) return dy;
    return a.x - b.x;
  });

  const grouped: RawSpan[] = [];
  for (const span of spans) {
    const prev = grouped[grouped.length - 1];
    if (prev) {
      const sameLine = Math.abs(span.yTop - prev.yTop) <= Math.max(prev.fontSize, span.fontSize) * 0.48;
      const similarSize =
        Math.abs(span.fontSize - prev.fontSize) <= Math.max(prev.fontSize, span.fontSize) * 0.28;
      const gap = span.x - (prev.x + prev.width);
      const closeHorizontally = gap >= -prev.fontSize * 0.4 && gap <= prev.fontSize * 2.1;

      if (sameLine && similarSize && closeHorizontally) {
        const needsSpace =
          gap > prev.fontSize * 0.16 &&
          !prev.str.endsWith(" ") &&
          !span.str.startsWith(" ");
        prev.str += (needsSpace ? " " : "") + span.str;
        const right = Math.max(prev.x + prev.width, span.x + span.width);
        prev.x = Math.min(prev.x, span.x);
        prev.width = right - prev.x;
        prev.yTop = Math.min(prev.yTop, span.yTop);
        prev.height = Math.max(prev.height, span.height);
        continue;
      }
    }
    grouped.push({ ...span });
  }

  const vw = Math.max(1, viewport.width);
  const vh = Math.max(1, viewport.height);

  return grouped.map((g, idx) => {
    const normX = Math.max(0, Math.min(0.98, g.x / vw));
    const normY = Math.max(0, Math.min(0.98, g.yTop / vh));
    const normW = Math.max(0.03, Math.min(1 - normX, (g.width + 6) / vw));
    const normH = Math.max(0.016, Math.min(1 - normY, (g.height + 1) / vh));
    return {
      id: `p${pageNumber}_txt_${idx}`,
      page: pageNumber,
      text: g.str,
      x: normX,
      y: normY,
      width: normW,
      height: normH,
      fontSize: Math.max(8, Math.min(72, Math.round(g.fontSize))),
      fontFamily: g.fontFamily,
      displayFont: g.displayFont,
      rawFontName: g.rawFontName,
      bold: g.bold,
      italic: g.italic,
    };
  });
}
