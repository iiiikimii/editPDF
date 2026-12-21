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
    combined.includes("serif") && !combined.includes("sans") ||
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
    const height = fontHeight * 1.2;
    const x = tx[4];
    const yTop = tx[5] - fontHeight * 0.92;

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
