import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  PageBreak,
  Paragraph,
  TextRun,
} from "docx";
import mammoth from "mammoth";

import type { CanvasAnnotation, RichBlock, RichDocumentSpec } from "@/types/editor";
import {
  applyAnnotations,
  createBlankPdf,
  createDocumentPdf,
  extractAllText,
} from "@/lib/wasm/pdf-engine";

function makeBlockId(): string {
  return `blk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createDefaultRichDocument(title = "Untitled Document"): RichDocumentSpec {
  return {
    title,
    author: "",
    pageWidth: 595.28,
    pageHeight: 841.89,
    margin: 56,
    fontFamily: "Helvetica",
    bodyFontSize: 11.5,
    lineHeight: 1.5,
    showPageNumbers: true,
    headerText: title,
    footerText: "Created with EditPDF Studio",
    blocks: [
      {
        id: makeBlockId(),
        kind: "heading1",
        text: title,
        bold: true,
        italic: false,
        align: "left",
        color: "#0f172a",
      },
      {
        id: makeBlockId(),
        kind: "paragraph",
        text: "Start writing your document here with Word-like formatting, then export directly to a vector PDF or Microsoft Word (.docx) file.",
        bold: false,
        italic: false,
        align: "left",
        color: "#1e293b",
      },
    ],
  };
}

/**
 * Converts a .docx file into both an editable Word-like RichDocumentSpec
 * and a rendered PDF using our Rust/WASM document generator.
 */
export async function importDocxToRichDocAndPdf(file: File): Promise<{
  richDoc: RichDocumentSpec;
  pdfBytes: Uint8Array;
}> {
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.convertToHtml({ arrayBuffer });
  const html = result.value || "";

  const parser = new DOMParser();
  const parsed = parser.parseFromString(html, "text/html");
  const blocks: RichBlock[] = [];

  const pushText = (kind: RichBlock["kind"], text: string, bold = false, italic = false) => {
    const cleaned = text.replace(/\s+/g, " ").trim();
    if (!cleaned) return;
    blocks.push({
      id: makeBlockId(),
      kind,
      text: cleaned,
      bold,
      italic,
      align: "left",
      color: "#0f172a",
    });
  };

  const walk = (node: Element) => {
    const tag = node.tagName.toLowerCase();
    if (tag === "h1") {
      pushText("heading1", node.textContent ?? "", true);
    } else if (tag === "h2") {
      pushText("heading2", node.textContent ?? "", true);
    } else if (tag === "h3" || tag === "h4") {
      pushText("heading3", node.textContent ?? "", true);
    } else if (tag === "ul") {
      node.querySelectorAll(":scope > li").forEach((li) => {
        pushText("bullet", li.textContent ?? "");
      });
    } else if (tag === "ol") {
      node.querySelectorAll(":scope > li").forEach((li) => {
        pushText("numbered", li.textContent ?? "");
      });
    } else if (tag === "blockquote") {
      pushText("quote", node.textContent ?? "", false, true);
    } else if (tag === "hr") {
      blocks.push({
        id: makeBlockId(),
        kind: "divider",
        text: "",
        bold: false,
        italic: false,
        align: "left",
        color: "#cbd5e1",
      });
    } else if (tag === "p") {
      const hasStrong = Boolean(node.querySelector("strong, b"));
      const hasEm = Boolean(node.querySelector("em, i"));
      pushText("paragraph", node.textContent ?? "", hasStrong && node.children.length === 1, hasEm && node.children.length === 1);
    } else if (tag === "table") {
      node.querySelectorAll("tr").forEach((tr) => {
        const cells = Array.from(tr.querySelectorAll("th, td"))
          .map((c) => (c.textContent ?? "").trim())
          .filter(Boolean);
        if (cells.length > 0) {
          pushText("paragraph", cells.join("  |  "));
        }
      });
    } else {
      Array.from(node.children).forEach(walk);
    }
  };

  Array.from(parsed.body.children).forEach(walk);

  if (blocks.length === 0) {
    const raw = await mammoth.extractRawText({ arrayBuffer });
    for (const line of raw.value.split(/\r?\n/)) {
      pushText("paragraph", line);
    }
  }

  const baseName = file.name.replace(/\.docx?$/i, "");
  const richDoc: RichDocumentSpec = {
    ...createDefaultRichDocument(baseName),
    blocks: blocks.length > 0 ? blocks : createDefaultRichDocument(baseName).blocks,
  };
  const pdfBytes = await createDocumentPdf(richDoc);
  return { richDoc, pdfBytes };
}

/**
 * Converts a Markdown or plain-text file into an editable RichDocumentSpec and PDF.
 */
export async function importTextOrMarkdownToPdf(
  fileName: string,
  content: string
): Promise<{ richDoc: RichDocumentSpec; pdfBytes: Uint8Array }> {
  const blocks: RichBlock[] = [];
  const lines = content.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line === "---" || line === "***") {
      blocks.push({
        id: makeBlockId(),
        kind: "divider",
        text: "",
        bold: false,
        italic: false,
        align: "left",
        color: "#cbd5e1",
      });
    } else if (line.startsWith("### ")) {
      blocks.push({
        id: makeBlockId(),
        kind: "heading3",
        text: line.slice(4),
        bold: true,
        italic: false,
        align: "left",
        color: "#0f172a",
      });
    } else if (line.startsWith("## ")) {
      blocks.push({
        id: makeBlockId(),
        kind: "heading2",
        text: line.slice(3),
        bold: true,
        italic: false,
        align: "left",
        color: "#0f172a",
      });
    } else if (line.startsWith("# ")) {
      blocks.push({
        id: makeBlockId(),
        kind: "heading1",
        text: line.slice(2),
        bold: true,
        italic: false,
        align: "left",
        color: "#0f172a",
      });
    } else if (line.startsWith("- ") || line.startsWith("* ")) {
      blocks.push({
        id: makeBlockId(),
        kind: "bullet",
        text: line.slice(2),
        bold: false,
        italic: false,
        align: "left",
        color: "#1e293b",
      });
    } else if (/^\d+\.\s+/.test(line)) {
      blocks.push({
        id: makeBlockId(),
        kind: "numbered",
        text: line.replace(/^\d+\.\s+/, ""),
        bold: false,
        italic: false,
        align: "left",
        color: "#1e293b",
      });
    } else if (line.startsWith("> ")) {
      blocks.push({
        id: makeBlockId(),
        kind: "quote",
        text: line.slice(2),
        bold: false,
        italic: true,
        align: "left",
        color: "#475569",
      });
    } else {
      blocks.push({
        id: makeBlockId(),
        kind: "paragraph",
        text: line.replace(/\*\*(.*?)\*\*/g, "$1").replace(/\*(.*?)\*/g, "$1"),
        bold: false,
        italic: false,
        align: "left",
        color: "#1e293b",
      });
    }
  }

  const baseName = fileName.replace(/\.(md|markdown|txt)$/i, "");
  const richDoc: RichDocumentSpec = {
    ...createDefaultRichDocument(baseName),
    blocks: blocks.length > 0 ? blocks : createDefaultRichDocument(baseName).blocks,
  };
  const pdfBytes = await createDocumentPdf(richDoc);
  return { richDoc, pdfBytes };
}

/**
 * Converts any browser-supported image (PNG, JPEG, WebP) to normalized RGB JPEG bytes
 * suitable for direct PDF XObject embedding in Rust/WASM.
 */
export async function imageToJpegPayload(
  source: File | string,
  backgroundColor = "#ffffff"
): Promise<{ dataUrl: string; jpegBytes: number[]; widthPx: number; heightPx: number }> {
  const srcUrl =
    typeof source === "string" ? source : await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(source);
    });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Could not decode image"));
    el.src = srcUrl;
  });

  // Cap huge photos to keep PDF size & RAM usage SSD/memory-friendly
  const maxDim = 1800;
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
  const widthPx = Math.max(1, Math.round(img.width * scale));
  const heightPx = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  ctx.fillStyle = backgroundColor;
  ctx.fillRect(0, 0, widthPx, heightPx);
  ctx.drawImage(img, 0, 0, widthPx, heightPx);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Failed encoding JPEG"))),
      "image/jpeg",
      0.9
    );
  });
  const buf = new Uint8Array(await blob.arrayBuffer());
  const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
  return { dataUrl, jpegBytes: Array.from(buf), widthPx, heightPx };
}

/**
 * Converts an uploaded signature file — supporting PNG, JPEG, WebP, AND PDF (.pdf) —
 * into a crisp, auto-cropped JPEG payload ready for the Saved Signatures vault and PDF embedding.
 * For PDF files, page 1 is rendered at high resolution via PDF.js and empty white margins
 * around the signature ink are automatically trimmed so it stamps cleanly onto any document.
 */
export async function signatureFileToJpegPayload(
  file: File,
  backgroundColor = "#ffffff"
): Promise<{ dataUrl: string; jpegBytes: number[]; widthPx: number; heightPx: number }> {
  const isPdf =
    file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  if (!isPdf) {
    return imageToJpegPayload(file, backgroundColor);
  }

  const pdfBytes = new Uint8Array(await file.arrayBuffer());
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const loadingTask = pdfjs.getDocument({ data: pdfBytes });
  const pdf = await loadingTask.promise;

  try {
    const page = await pdf.getPage(1);
    const baseVp = page.getViewport({ scale: 1 });
    const longestSide = Math.max(baseVp.width, baseVp.height, 1);
    // Render crisp high-DPI (~1600px longest side, capped to stay RAM/SSD friendly)
    const scale = Math.max(1.5, Math.min(3.0, 1600 / longestSide));
    const vp = page.getViewport({ scale });

    const renderCanvas = document.createElement("canvas");
    renderCanvas.width = Math.max(1, Math.floor(vp.width));
    renderCanvas.height = Math.max(1, Math.floor(vp.height));
    const renderCtx = renderCanvas.getContext("2d", { willReadFrequently: true });
    if (!renderCtx) throw new Error("Canvas 2D context unavailable");

    renderCtx.fillStyle = backgroundColor;
    renderCtx.fillRect(0, 0, renderCanvas.width, renderCanvas.height);

    await page.render({ canvasContext: renderCtx, viewport: vp }).promise;

    // Auto-trim surrounding white margins around the actual signature/stamp ink
    const w = renderCanvas.width;
    const h = renderCanvas.height;
    const imgData = renderCtx.getImageData(0, 0, w, h).data;

    let minX = w;
    let minY = h;
    let maxX = -1;
    let maxY = -1;
    const threshold = 244;

    for (let y = 0; y < h; y++) {
      const rowOffset = y * w * 4;
      for (let x = 0; x < w; x++) {
        const i = rowOffset + x * 4;
        if (imgData[i] < threshold || imgData[i + 1] < threshold || imgData[i + 2] < threshold) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    let outCanvas = renderCanvas;
    if (maxX > minX && maxY > minY) {
      const pad = Math.max(10, Math.round(Math.min(w, h) * 0.015));
      const cropX = Math.max(0, minX - pad);
      const cropY = Math.max(0, minY - pad);
      const cropW = Math.min(w - cropX, maxX - minX + 1 + pad * 2);
      const cropH = Math.min(h - cropY, maxY - minY + 1 + pad * 2);

      // Cap final cropped dimensions to 1400px max
      const outScale = Math.min(1, 1400 / Math.max(cropW, cropH, 1));
      const outW = Math.max(1, Math.round(cropW * outScale));
      const outH = Math.max(1, Math.round(cropH * outScale));

      outCanvas = document.createElement("canvas");
      outCanvas.width = outW;
      outCanvas.height = outH;
      const outCtx = outCanvas.getContext("2d");
      if (outCtx) {
        outCtx.fillStyle = backgroundColor;
        outCtx.fillRect(0, 0, outW, outH);
        outCtx.drawImage(renderCanvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH);
      }
    }

    const blob = await new Promise<Blob>((resolve, reject) => {
      outCanvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Gagal mengonversi PDF tanda tangan"))),
        "image/jpeg",
        0.92
      );
    });
    const buf = new Uint8Array(await blob.arrayBuffer());
    const dataUrl = outCanvas.toDataURL("image/jpeg", 0.92);
    return {
      dataUrl,
      jpegBytes: Array.from(buf),
      widthPx: outCanvas.width,
      heightPx: outCanvas.height,
    };
  } finally {
    await pdf.destroy();
  }
}

/**
 * Creates a PDF from an uploaded image file, centered cleanly on an A4 page.
 */
export async function importImageToPdf(file: File): Promise<Uint8Array> {
  const { jpegBytes, widthPx, heightPx } = await imageToJpegPayload(file);
  const landscape = widthPx > heightPx;
  const pageW = landscape ? 841.89 : 595.28;
  const pageH = landscape ? 595.28 : 841.89;
  const blank = await createBlankPdf(pageW, pageH, 1, file.name);

  const marginFrac = 0.06;
  const availW = 1 - marginFrac * 2;
  const availH = 1 - marginFrac * 2;
  const imgAspect = widthPx / heightPx;
  const pageAspect = pageW / pageH;

  let normW = availW;
  let normH = normW * (pageAspect / imgAspect);
  if (normH > availH) {
    normH = availH;
    normW = normH * (imgAspect / pageAspect);
  }

  const ann: CanvasAnnotation = {
    id: "img_import",
    page: 1,
    kind: "image",
    x: (1 - normW) / 2,
    y: (1 - normH) / 2,
    width: normW,
    height: normH,
    text: "",
    fontFamily: "Helvetica",
    fontSize: 12,
    bold: false,
    italic: false,
    color: "#000000",
    fillColor: "",
    opacity: 1,
    strokeWidth: 0,
    points: [],
    imageJpegBytes: jpegBytes,
    imageWidthPx: widthPx,
    imageHeightPx: heightPx,
  };

  return applyAnnotations(blank, [ann]);
}

/**
 * Extracts per-page text using PDF.js (highest accuracy across embedded fonts/CMap)
 * with automatic fallback to Rust/WASM `extractAllText`.
 */
export async function extractPdfPagesText(
  pdfBytes: Uint8Array
): Promise<Array<{ page: number; lines: string[] }>> {
  try {
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    const loadingTask = pdfjs.getDocument({ data: pdfBytes.slice() });
    const pdf = await loadingTask.promise;
    const pages: Array<{ page: number; lines: string[] }> = [];

    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      const lines: string[] = [];
      let currentLine = "";
      let lastY: number | null = null;

      for (const item of tc.items) {
        if (!("str" in item)) continue;
        const str = item.str;
        const y = Array.isArray(item.transform) ? Math.round(item.transform[5]) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
          if (currentLine.trim()) lines.push(currentLine.trim());
          currentLine = str;
        } else {
          currentLine += (currentLine && !currentLine.endsWith(" ") && !str.startsWith(" ") ? " " : "") + str;
        }
        lastY = y;
      }
      if (currentLine.trim()) lines.push(currentLine.trim());
      pages.push({ page: p, lines });
    }
    await pdf.destroy();
    return pages;
  } catch {
    const fallback = await extractAllText(pdfBytes);
    return fallback.map((p) => ({
      page: p.page,
      lines: p.text.split(/\r?\n/).filter((l) => l.trim().length > 0),
    }));
  }
}

/**
 * Exports a PDF (or RichDocumentSpec) to a real Microsoft Word (.docx) Blob in-browser.
 */
export async function exportToDocxBlob(
  title: string,
  pdfBytes: Uint8Array,
  richDoc?: RichDocumentSpec
): Promise<Blob> {
  const children: Paragraph[] = [];

  if (richDoc && richDoc.blocks.length > 0) {
    for (const block of richDoc.blocks) {
      if (block.kind === "divider") {
        children.push(new Paragraph({ text: "" }));
        continue;
      }
      const alignment =
        block.align === "center"
          ? AlignmentType.CENTER
          : block.align === "right"
            ? AlignmentType.RIGHT
            : AlignmentType.LEFT;

      const heading =
        block.kind === "heading1"
          ? HeadingLevel.HEADING_1
          : block.kind === "heading2"
            ? HeadingLevel.HEADING_2
            : block.kind === "heading3"
              ? HeadingLevel.HEADING_3
              : undefined;

      children.push(
        new Paragraph({
          heading,
          alignment,
          bullet: block.kind === "bullet" ? { level: 0 } : undefined,
          children: [
            new TextRun({
              text: block.text,
              bold: block.bold || Boolean(heading),
              italics: block.italic || block.kind === "quote",
            }),
          ],
          spacing: { after: 140 },
        })
      );
    }
  } else {
    const pages = await extractPdfPagesText(pdfBytes);
    pages.forEach((p, idx) => {
      if (idx > 0) {
        children.push(new Paragraph({ children: [new PageBreak()] }));
      }
      if (p.lines.length === 0) {
        children.push(
          new Paragraph({
            children: [new TextRun({ text: `[Page ${p.page} — visual/scanned content]`, italics: true })],
          })
        );
      } else {
        p.lines.forEach((line, lineIdx) => {
          const isShortTitle = lineIdx === 0 && line.length < 75 && idx === 0;
          children.push(
            new Paragraph({
              heading: isShortTitle ? HeadingLevel.HEADING_1 : undefined,
              children: [new TextRun({ text: line, bold: isShortTitle })],
              spacing: { after: 120 },
            })
          );
        });
      }
    });
  }

  const doc = new Document({
    title,
    creator: "EditPDF Studio",
    sections: [{ children }],
  });

  return Packer.toBlob(doc);
}

/**
 * Exports a PDF to Markdown text.
 */
export async function exportPdfToMarkdown(
  title: string,
  pdfBytes: Uint8Array,
  richDoc?: RichDocumentSpec
): Promise<string> {
  if (richDoc && richDoc.blocks.length > 0) {
    return richDoc.blocks
      .map((b) => {
        switch (b.kind) {
          case "heading1":
            return `# ${b.text}`;
          case "heading2":
            return `## ${b.text}`;
          case "heading3":
            return `### ${b.text}`;
          case "bullet":
            return `- ${b.text}`;
          case "numbered":
            return `1. ${b.text}`;
          case "quote":
            return `> ${b.text}`;
          case "divider":
            return `---`;
          default:
            return b.text;
        }
      })
      .join("\n\n");
  }

  const pages = await extractPdfPagesText(pdfBytes);
  return (
    `# ${title}\n\n` +
    pages
      .map((p) => `## Page ${p.page}\n\n${p.lines.join("\n\n")}`)
      .join("\n\n---\n\n")
  );
}
