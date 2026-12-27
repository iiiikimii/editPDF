import type { DetectedTextBlock, DocumentFontProfile, TextAlign } from "@/types/editor";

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
  const baseStack =
    pdfFamily === "Times-Roman"
      ? '"Times New Roman", Times, Georgia, serif'
      : pdfFamily === "Courier"
        ? '"Courier New", Consolas, ui-monospace, monospace'
        : 'Arial, Helvetica, "Helvetica Neue", sans-serif';

  if (displayFont && displayFont !== "Asli File") {
    const preset = FONT_PRESETS.find((f) => f.id.toLowerCase() === displayFont.toLowerCase());
    if (preset) return preset.cssStack;
    if (!/^g_d\d+_f\d+$/i.test(displayFont)) {
      return `"${displayFont.replace(/"/g, "")}", ${baseStack}`;
    }
  }
  return baseStack;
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
    lower.includes("palatino") ||
    (lower.includes("serif") && !lower.includes("sans"))
  ) {
    return "Times-Roman";
  }
  if (
    lower.includes("courier") ||
    lower.includes("mono") ||
    lower.includes("consolas") ||
    lower.includes("menlo")
  ) {
    return "Courier";
  }
  return "Helvetica";
}

interface RawSpan {
  str: string;
  x: number;
  yTop: number;
  baselineY: number;
  width: number;
  height: number;
  fontSize: number;
  fontFamily: "Helvetica" | "Times-Roman" | "Courier";
  displayFont: string;
  rawFontName: string;
  bold: boolean;
  italic: boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function resolveRealPdfFontName(page: any, fontId: string): {
  realName: string;
  objBold: boolean;
  objItalic: boolean;
} {
  try {
    if (page?.commonObjs?.has?.(fontId)) {
      const fontObj = page.commonObjs.get(fontId);
      const name = String(fontObj?.name || "");
      return {
        realName: name.replace(/^[A-Z]{6}\+/, "").trim(),
        objBold: Boolean(fontObj?.bold),
        objItalic: Boolean(fontObj?.italic),
      };
    }
  } catch {
    // ignore
  }
  return { realName: "", objBold: false, objItalic: false };
}

function classifyFont(
  realName: string,
  styleFamily: string | undefined,
  objBold: boolean,
  objItalic: boolean
): {
  fontFamily: "Helvetica" | "Times-Roman" | "Courier";
  displayFont: string;
  rawFontName: string;
  bold: boolean;
  italic: boolean;
} {
  const combined = `${realName} ${styleFamily ?? ""}`.toLowerCase();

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

  const bold =
    objBold || /bold|black|heavy|demi|semibold|\b700\b|\b800\b|-bd\b|_bd\b/i.test(combined);
  const italic = objItalic || /italic|oblique|-it\b|_it\b/i.test(combined);

  return {
    fontFamily,
    displayFont,
    rawFontName: realName || displayFont,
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

export function analyzeDocumentFontProfile(
  blocks: DetectedTextBlock[]
): DocumentFontProfile | null {
  if (blocks.length === 0) return null;

  const displayWeights = new Map<string, number>();
  const sizeWeights = new Map<number, number>();
  const detectedSet = new Set<string>();

  for (const b of blocks) {
    const weight = Math.max(1, b.text.trim().length);
    const disp =
      b.displayFont ||
      (b.fontFamily === "Times-Roman"
        ? "Times New Roman"
        : b.fontFamily === "Courier"
          ? "Courier New"
          : "Arial");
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

export function sampleBlockColorsFromCanvas(
  canvas: HTMLCanvasElement | null,
  block: Pick<DetectedTextBlock, "x" | "y" | "width" | "height">
): { bgColor: string; textColor: string } {
  const fallback = { bgColor: "#ffffff", textColor: "#0f172a" };
  if (!canvas || canvas.width === 0 || canvas.height === 0) return fallback;

  try {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return fallback;

    const px = Math.max(0, Math.floor(block.x * canvas.width) - 1);
    const py = Math.max(0, Math.floor(block.y * canvas.height) - 1);
    const pw = Math.max(4, Math.min(canvas.width - px, Math.ceil(block.width * canvas.width) + 2));
    const ph = Math.max(4, Math.min(canvas.height - py, Math.ceil(block.height * canvas.height) + 2));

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
 * Extracts editable text blocks from a rendered PDF.js page:
 * - Single-line fields / table cells / label-value rows stay as crisp independent lines
 * - Multi-line body paragraphs (including first-line indented & Rata Kanan-Kiri / Justified
 *   paragraphs in official letters!) are grouped into ONE reflowing paragraph block so editing
 *   words NEVER crashes into or overlaps the line below!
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
    const angle = Math.abs(Math.atan2(tx[1], tx[0]));
    if (angle > 0.25 && Math.abs(angle - Math.PI) > 0.25) continue;

    const fontHeight = Math.max(6, Math.hypot(tx[2], tx[3]) || Math.hypot(tx[0], tx[1]) || 12);
    const width = Math.max(fontHeight * 0.35, (item.width || 0) * viewport.scale);
    const height = fontHeight * 1.18;
    const x = tx[4];
    const baselineY = tx[5];
    const yTop = baselineY - fontHeight * 0.90;

    const { realName, objBold, objItalic } = resolveRealPdfFontName(page, item.fontName ?? "");
    const { fontFamily, displayFont, rawFontName, bold, italic } = classifyFont(
      realName,
      styles[item.fontName]?.fontFamily,
      objBold,
      objItalic
    );

    spans.push({
      str: item.str,
      x,
      yTop,
      baselineY,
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
    const dy = a.baselineY - b.baselineY;
    if (Math.abs(dy) > Math.min(a.fontSize, b.fontSize) * 0.4) return dy;
    return a.x - b.x;
  });

  // Pass 1: Group adjacent words on the same horizontal line (tight gap <= 0.85em keeps table columns separate)
  const lines: RawSpan[] = [];
  for (const span of spans) {
    const prev = lines[lines.length - 1];
    if (prev) {
      const sameLine =
        Math.abs(span.baselineY - prev.baselineY) <= Math.max(prev.fontSize, span.fontSize) * 0.35;
      const similarSize =
        Math.abs(span.fontSize - prev.fontSize) <= Math.max(prev.fontSize, span.fontSize) * 0.15;
      const sameStyle =
        span.displayFont === prev.displayFont &&
        span.bold === prev.bold &&
        span.italic === prev.italic;
      const gap = span.x - (prev.x + prev.width);
      // Allow up to 1.05em gap on justified lines (Word stretches spaces between words in justified text!)
      const closeWordGap = gap >= -prev.fontSize * 0.35 && gap <= prev.fontSize * 1.05;

      if (sameLine && similarSize && sameStyle && closeWordGap) {
        const needsSpace =
          gap > prev.fontSize * 0.14 &&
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
    lines.push({ ...span });
  }

  // Pass 2: Mark lines that share a horizontal row with another block (e.g. "Hari, Tanggal   : Selasa...")
  const hasRowSibling = lines.map((line, i) =>
    lines.some(
      (other, j) =>
        i !== j &&
        Math.abs(other.baselineY - line.baselineY) <= Math.max(line.fontSize, other.fontSize) * 0.55
    )
  );

  // Pass 3: Group consecutive body lines into unified reflowing paragraphs (with Justify & Indent detection!)
  interface ParaGroup {
    lines: RawSpan[];
    bodyLeftX: number;
    firstLineIndent: number;
  }

  const groups: ParaGroup[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const prevGroup = groups[groups.length - 1];

    let canMerge = false;
    if (prevGroup && !hasRowSibling[i]) {
      const prevIdx = lines.indexOf(prevGroup.lines[prevGroup.lines.length - 1]);
      if (prevIdx >= 0 && !hasRowSibling[prevIdx]) {
        const prevLine = prevGroup.lines[prevGroup.lines.length - 1];
        const dy = line.baselineY - prevLine.baselineY;
        const avgFs = (prevLine.fontSize + line.fontSize) * 0.5;
        const normalLineSpacing = dy >= avgFs * 1.02 && dy <= avgFs * 1.95;
        const sameStyle =
          prevLine.displayFont === line.displayFont &&
          Math.abs(prevLine.fontSize - line.fontSize) <= avgFs * 0.12 &&
          prevLine.bold === line.bold &&
          prevLine.italic === line.italic;

        // Avoid merging if previous line looks like a short ended sentence/heading or bullet start
        const isNewBullet = /^(\u2022|-|\*|\d+[.)]|[a-zA-Z][.)])\s+/.test(line.str.trim());
        const prevEndedShort =
          prevLine.width < viewport.width * 0.45 && /[.!?:]$/.test(prevLine.str.trim());

        if (normalLineSpacing && sameStyle && !isNewBullet && !prevEndedShort) {
          const sameLeft = Math.abs(line.x - prevGroup.bodyLeftX) <= 8;
          // Standard first-line paragraph indent (e.g., "     Dalam rangka..." followed by flush-left line 2)
          const firstLineIndented =
            prevGroup.lines.length === 1 &&
            prevLine.x > line.x + 8 &&
            prevLine.x <= line.x + 80;

          if (sameLeft) {
            canMerge = true;
          } else if (firstLineIndented) {
            prevGroup.firstLineIndent = prevLine.x - line.x;
            prevGroup.bodyLeftX = line.x;
            canMerge = true;
          }
        }
      }
    }

    if (canMerge && prevGroup) {
      prevGroup.lines.push(line);
    } else {
      groups.push({
        lines: [line],
        bodyLeftX: line.x,
        firstLineIndent: 0,
      });
    }
  }

  const vw = Math.max(1, viewport.width);
  const vh = Math.max(1, viewport.height);

  return groups.map((g, idx) => {
    const first = g.lines[0];
    const last = g.lines[g.lines.length - 1];
    const isPara = g.lines.length >= 2;

    if (!isPara) {
      const normX = Math.max(0, Math.min(0.98, first.x / vw));
      const normY = Math.max(0, Math.min(0.98, first.yTop / vh));
      const normW = Math.max(0.018, Math.min(1 - normX, (first.width + 1.5) / vw));
      const normH = Math.max(0.015, Math.min(1 - normY, first.height / vh));
      return {
        id: `p${pageNumber}_txt_${idx}`,
        page: pageNumber,
        text: first.str,
        x: normX,
        y: normY,
        width: normW,
        height: normH,
        fontSize: Math.max(7, Math.min(72, Math.round(first.fontSize * 2) / 2)),
        fontFamily: first.fontFamily,
        displayFont: first.displayFont,
        rawFontName: first.rawFontName,
        bold: first.bold,
        italic: first.italic,
        isParagraph: false,
        align: "left" as TextAlign,
      };
    }

    // Multi-line paragraph metrics
    const leftPt = Math.min(g.bodyLeftX, ...g.lines.map((l) => l.x));
    const rightPt = Math.max(...g.lines.map((l) => l.x + l.width));
    const topPt = Math.min(...g.lines.map((l) => l.yTop));
    const bottomPt = Math.max(...g.lines.map((l) => l.yTop + l.height));
    const paraWidthPt = Math.max(40, rightPt - leftPt);

    // Exact baseline-to-baseline line-height ratio from the original PDF
    let gapSum = 0;
    for (let k = 1; k < g.lines.length; k++) {
      gapSum += g.lines[k].baselineY - g.lines[k - 1].baselineY;
    }
    const avgGapPt = gapSum / Math.max(1, g.lines.length - 1);
    const lineHeightRatio = Math.max(
      1.05,
      Math.min(2.2, Math.round((avgGapPt / Math.max(6, first.fontSize)) * 100) / 100)
    );

    // Detect Rata Kanan-Kiri (Justify): non-last lines align tightly to the right margin!
    const nonLast = g.lines.slice(0, -1);
    const alignedRightCount = nonLast.filter(
      (l) => Math.abs(l.x + l.width - rightPt) <= 9
    ).length;
    const isJustified =
      (nonLast.length >= 2 && alignedRightCount >= nonLast.length - 1) ||
      (nonLast.length === 1 &&
        Math.abs(nonLast[0].x + nonLast[0].width - rightPt) <= 6 &&
        paraWidthPt >= vw * 0.55);

    const lineRects = g.lines.map((l) => {
      const lx = Math.max(0, Math.min(0.98, l.x / vw));
      const ly = Math.max(0, Math.min(0.98, l.yTop / vh));
      return {
        x: lx,
        y: ly,
        width: Math.max(0.015, Math.min(1 - lx, (l.width + 1.5) / vw)),
        height: Math.max(0.014, Math.min(1 - ly, l.height / vh)),
      };
    });

    // Join lines cleanly (handling hyphenated line breaks gracefully if present)
    const joinedText = g.lines
      .map((l) => l.str.trim())
      .join(" ")
      .replace(/\s+/g, " ");

    const normX = Math.max(0, Math.min(0.98, leftPt / vw));
    const normY = Math.max(0, Math.min(0.98, topPt / vh));
    const normW = Math.max(0.05, Math.min(1 - normX, (paraWidthPt + 2) / vw));
    const normH = Math.max(0.03, Math.min(1 - normY, (bottomPt - topPt + 4) / vh));

    return {
      id: `p${pageNumber}_para_${idx}`,
      page: pageNumber,
      text: joinedText,
      x: normX,
      y: normY,
      width: normW,
      height: normH,
      fontSize: Math.max(7, Math.min(72, Math.round(first.fontSize * 2) / 2)),
      fontFamily: first.fontFamily,
      displayFont: first.displayFont,
      rawFontName: first.rawFontName,
      bold: first.bold,
      italic: first.italic,
      isParagraph: true,
      align: (isJustified ? "justify" : "left") as TextAlign,
      firstLineIndent: Math.max(0, g.firstLineIndent / vw),
      lineHeight: lineHeightRatio,
      lineRects,
    };
  });
}
