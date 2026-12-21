import type { DetectedTextBlock } from "@/types/editor";

interface RawSpan {
  str: string;
  x: number;
  yTop: number;
  width: number;
  height: number;
  fontSize: number;
  fontFamily: "Helvetica" | "Times-Roman" | "Courier";
  bold: boolean;
  italic: boolean;
}

function classifyFont(
  fontName: string,
  styleFamily?: string
): { fontFamily: "Helvetica" | "Times-Roman" | "Courier"; bold: boolean; italic: boolean } {
  const combined = `${fontName} ${styleFamily ?? ""}`.toLowerCase();
  let fontFamily: "Helvetica" | "Times-Roman" | "Courier" = "Helvetica";
  if (
    combined.includes("times") ||
    (combined.includes("serif") && !combined.includes("sans")) ||
    combined.includes("georgia") ||
    combined.includes("garamond")
  ) {
    fontFamily = "Times-Roman";
  } else if (
    combined.includes("courier") ||
    combined.includes("mono") ||
    combined.includes("consolas")
  ) {
    fontFamily = "Courier";
  }

  const bold = /bold|black|heavy|demi|semibold|\b700\b|\b800\b/i.test(combined);
  const italic = /italic|oblique/i.test(combined);
  return { fontFamily, bold, italic };
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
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

    // Sample perimeter pixels to determine background color cleanly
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

    // Sample interior to find the strongest contrasting ink pixel (actual text color)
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
    const height = fontHeight * 1.22;
    const x = tx[4];
    const yTop = tx[5] - fontHeight * 0.9;

    const { fontFamily, bold, italic } = classifyFont(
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
      bold,
      italic,
    });
  }

  if (spans.length === 0) return [];

  // Sort top-to-bottom, then left-to-right
  spans.sort((a, b) => {
    const dy = a.yTop - b.yTop;
    if (Math.abs(dy) > Math.min(a.fontSize, b.fontSize) * 0.45) return dy;
    return a.x - b.x;
  });

  // Group adjacent spans on the same baseline into natural editable lines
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
    const normH = Math.max(0.018, Math.min(1 - normY, (g.height + 2) / vh));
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
      bold: g.bold,
      italic: g.italic,
    };
  });
}
