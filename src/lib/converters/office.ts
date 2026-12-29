import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  PageBreak,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType,
} from "docx";
import mammoth from "mammoth";

import type {
  CanvasAnnotation,
  RichBlock,
  RichDocumentSpec,
  SignaturePayload,
} from "@/types/editor";
import {
  applyAnnotations,
  createBlankPdf,
  createDocumentPdf,
  extractAllText,
} from "@/lib/wasm/pdf-engine";
import { parseDocxToRichSpec } from "./docx-parser";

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
 * Converts a .docx file into both a high-fidelity editable Word-like RichDocumentSpec
 * (preserving exact page size, margins, fonts, sizes, alignment/justify, tabs, blank spacers,
 * numbered lists, and multi-column tables) and an exact vector PDF via Rust/WASM.
 */
export async function importDocxToRichDocAndPdf(file: File): Promise<{
  richDoc: RichDocumentSpec;
  pdfBytes: Uint8Array;
}> {
  const arrayBuffer = await file.arrayBuffer();
  const baseName = file.name.replace(/\.docx?$/i, "");

  try {
    const richDoc = await parseDocxToRichSpec(arrayBuffer, baseName);
    if (richDoc.blocks.length > 0) {
      const pdfBytes = await createDocumentPdf(richDoc);
      return { richDoc, pdfBytes };
    }
  } catch {
    // Fallback to mammoth HTML extraction if an exotic .docx fails native OOXML parsing
  }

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
        const tds = Array.from(tr.querySelectorAll("th, td"));
        if (tds.length > 0) {
          blocks.push({
            id: makeBlockId(),
            kind: "table_row",
            text: "",
            bold: false,
            italic: false,
            align: "left",
            color: "#0f172a",
            showBorders: false,
            cells: tds.map((c) => ({
              text: (c.textContent ?? "").trim(),
              widthFrac: 1 / tds.length,
              align: "left",
              bold: false,
              italic: false,
              color: "#0f172a",
            })),
          });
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

  const richDoc: RichDocumentSpec = {
    ...createDefaultRichDocument(baseName),
    headerText: "",
    footerText: "",
    showPageNumbers: false,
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

function encodeBytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Removes paper / solid background from a signature canvas (supports white scans, PDFs,
 * already-transparent PNGs, and unevenly-lit phone photos of ink on paper), tightly crops
 * around the ink strokes, and outputs:
 *  - transparent PNG `dataUrl` for crisp on-screen overlay & vault preview
 *  - halo-free RGB `jpegBytes` + 8-bit `alphaBase64` mask so the downloaded PDF embeds
 *    a true PDF `/SMask` transparent signature with zero white rectangle!
 */
export async function extractTransparentSignatureFromCanvas(
  srcCanvas: HTMLCanvasElement,
  removeBackground = true
): Promise<SignaturePayload> {
  const w = Math.max(1, srcCanvas.width);
  const h = Math.max(1, srcCanvas.height);

  // Work on a cloned canvas so we never mutate caller state
  const workCanvas = document.createElement("canvas");
  workCanvas.width = w;
  workCanvas.height = h;
  const workCtx = workCanvas.getContext("2d", { willReadFrequently: true });
  if (!workCtx) throw new Error("Canvas 2D context unavailable");
  workCtx.drawImage(srcCanvas, 0, 0);

  if (!removeBackground) {
    // Opaque fallback (preserve original background)
    const maxDim = 900;
    const scale = Math.min(1, maxDim / Math.max(w, h, 1));
    const outW = Math.max(1, Math.round(w * scale));
    const outH = Math.max(1, Math.round(h * scale));
    const outCanvas = document.createElement("canvas");
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext("2d");
    if (!outCtx) throw new Error("Canvas 2D context unavailable");
    outCtx.fillStyle = "#ffffff";
    outCtx.fillRect(0, 0, outW, outH);
    outCtx.drawImage(workCanvas, 0, 0, outW, outH);
    const blob = await new Promise<Blob>((resolve, reject) => {
      outCanvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Gagal mengonversi gambar TTD"))),
        "image/jpeg",
        0.92
      );
    });
    return {
      dataUrl: outCanvas.toDataURL("image/jpeg", 0.92),
      jpegBytes: Array.from(new Uint8Array(await blob.arrayBuffer())),
      widthPx: outW,
      heightPx: outH,
    };
  }

  const imageData = workCtx.getImageData(0, 0, w, h);
  const data = imageData.data;

  // 1. Find the tight bounding box of all non-transparent pixels (alpha > 20)
  //    so we accurately detect whether the image is ALREADY a cut-out transparent signature
  //    OR an opaque paper/white rectangle (even if pasted inside a transparent PDF/DOCX page!).
  let visMinX = w;
  let visMinY = h;
  let visMaxX = -1;
  let visMaxY = -1;
  let opaqueCount = 0;

  for (let y = 0; y < h; y++) {
    const rowOffset = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[rowOffset + x * 4 + 3] > 20) {
        opaqueCount++;
        if (x < visMinX) visMinX = x;
        if (x > visMaxX) visMaxX = x;
        if (y < visMinY) visMinY = y;
        if (y > visMaxY) visMaxY = y;
      }
    }
  }

  const bboxArea =
    visMaxX >= visMinX && visMaxY >= visMinY
      ? Math.max(1, (visMaxX - visMinX + 1) * (visMaxY - visMinY + 1))
      : w * h;
  const opaqueFillRatio = opaqueCount / bboxArea;
  const alreadyCutoutTransparent = opaqueFillRatio < 0.58 && visMaxX > visMinX;

  if (!alreadyCutoutTransparent && visMaxX >= visMinX && visMaxY >= visMinY) {
    // Sample opaque pixels along the perimeter of the visible bounding box to get the exact paper color
    const borderR: number[] = [];
    const borderG: number[] = [];
    const borderB: number[] = [];

    const sampleBorder = (x: number, y: number) => {
      const i = (y * w + x) * 4;
      if (data[i + 3] > 180) {
        borderR.push(data[i]);
        borderG.push(data[i + 1]);
        borderB.push(data[i + 2]);
      }
    };

    const bw = visMaxX - visMinX + 1;
    const bh = visMaxY - visMinY + 1;
    const stepX = Math.max(1, Math.floor(bw / 48));
    const stepY = Math.max(1, Math.floor(bh / 48));
    for (let x = visMinX; x <= visMaxX; x += stepX) {
      sampleBorder(x, visMinY);
      sampleBorder(x, visMaxY);
    }
    for (let y = visMinY; y <= visMaxY; y += stepY) {
      sampleBorder(visMinX, y);
      sampleBorder(visMaxX, y);
    }

    if (borderR.length > 0) {
      borderR.sort((a, b) => a - b);
      borderG.sort((a, b) => a - b);
      borderB.sort((a, b) => a - b);
      const mid = Math.floor(borderR.length / 2);
      const bgR = borderR[mid] ?? 255;
      const bgG = borderG[mid] ?? 255;
      const bgB = borderB[mid] ?? 255;
      const bgLum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;
      const bgChroma = Math.max(bgR, bgG, bgB) - Math.min(bgR, bgG, bgB);

      // Adaptive thresholds: clean white scans/PDFs vs slightly gray/warm phone photos of paper
      const isBrightCleanBg = bgLum > 232 && bgChroma < 18;
      const lowT = isBrightCleanBg ? 22 : 34;
      const highT = isBrightCleanBg ? 74 : 92;
      const span = Math.max(1, highT - lowT);

      for (let i = 0; i < data.length; i += 4) {
        const origA = data[i + 3];
        if (origA < 10) {
          data[i + 3] = 0;
          continue;
        }

        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const dr = r - bgR;
        const dg = g - bgG;
        const db = b - bgB;
        const dist = Math.sqrt(dr * dr + dg * dg + db * db);
        const chroma = Math.max(r, g, b) - Math.min(r, g, b);
        const chromaDiff = Math.max(0, chroma - bgChroma);
        const darkness = Math.max(0, bgLum - lum);

        const inkScore = Math.max(darkness * 1.18, dist * 0.85, chromaDiff * 1.45);
        const t = Math.max(0, Math.min(1, (inkScore - lowT) / span));
        // Smoothstep S-curve for crisp anti-aliased strokes and zero paper-grain speckle
        const smooth = t * t * (3 - 2 * t);
        const finalAlpha = Math.round(smooth * origA);
        data[i + 3] = finalAlpha;

        // Un-premultiply anti-aliased edge pixels to remove white paper fringes
        if (finalAlpha > 8 && finalAlpha < 248) {
          const aNorm = finalAlpha / 255;
          const safeA = Math.max(0.28, aNorm);
          data[i] = Math.max(0, Math.min(255, Math.round((r - bgR * (1 - aNorm)) / safeA)));
          data[i + 1] = Math.max(0, Math.min(255, Math.round((g - bgG * (1 - aNorm)) / safeA)));
          data[i + 2] = Math.max(0, Math.min(255, Math.round((b - bgB * (1 - aNorm)) / safeA)));
        }
      }
    }
  }

  workCtx.putImageData(imageData, 0, 0);

  // 2. Auto-crop tightly around visible ink pixels (alpha > 16)
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    const rowOffset = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[rowOffset + x * 4 + 3] > 16) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  let cropX = 0;
  let cropY = 0;
  let cropW = w;
  let cropH = h;
  if (maxX > minX && maxY > minY) {
    const pad = Math.max(8, Math.round(Math.min(w, h) * 0.015));
    cropX = Math.max(0, minX - pad);
    cropY = Math.max(0, minY - pad);
    cropW = Math.min(w - cropX, maxX - minX + 1 + pad * 2);
    cropH = Math.min(h - cropY, maxY - minY + 1 + pad * 2);
  }

  // Cap output to 720px longest edge (~300+ DPI at normal signature width, super compact SMask)
  const maxDim = 720;
  const outScale = Math.min(1, maxDim / Math.max(cropW, cropH, 1));
  const outW = Math.max(1, Math.round(cropW * outScale));
  const outH = Math.max(1, Math.round(cropH * outScale));

  const pngCanvas = document.createElement("canvas");
  pngCanvas.width = outW;
  pngCanvas.height = outH;
  const pngCtx = pngCanvas.getContext("2d", { willReadFrequently: true });
  if (!pngCtx) throw new Error("Canvas 2D context unavailable");
  pngCtx.clearRect(0, 0, outW, outH);
  pngCtx.drawImage(workCanvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH);

  // Transparent PNG preview for screen & Saved Signatures vault
  const dataUrl = pngCanvas.toDataURL("image/png");

  // 3. Extract 8-bit grayscale alpha mask + halo-free straight RGB image for PDF /SMask embedding
  const finalRgba = pngCtx.getImageData(0, 0, outW, outH);
  const px = finalRgba.data;
  const alphaBytes = new Uint8Array(outW * outH);

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumW = 0;

  for (let idx = 0; idx < outW * outH; idx++) {
    const off = idx * 4;
    const a = px[off + 3];
    alphaBytes[idx] = a;
    if (a > 40) {
      sumR += px[off] * a;
      sumG += px[off + 1] * a;
      sumB += px[off + 2] * a;
      sumW += a;
    }
  }

  const avgInkR = sumW > 0 ? Math.round(sumR / sumW) : 15;
  const avgInkG = sumW > 0 ? Math.round(sumG / sumW) : 23;
  const avgInkB = sumW > 0 ? Math.round(sumB / sumW) : 42;

  // Build RGB buffer where transparent pixels adopt average ink color (zero white JPEG DCT ringing!)
  const rgbCanvas = document.createElement("canvas");
  rgbCanvas.width = outW;
  rgbCanvas.height = outH;
  const rgbCtx = rgbCanvas.getContext("2d");
  if (!rgbCtx) throw new Error("Canvas 2D context unavailable");
  const rgbData = rgbCtx.createImageData(outW, outH);
  const rd = rgbData.data;

  for (let idx = 0; idx < outW * outH; idx++) {
    const off = idx * 4;
    const a = px[off + 3];
    if (a > 12) {
      rd[off] = px[off];
      rd[off + 1] = px[off + 1];
      rd[off + 2] = px[off + 2];
    } else {
      rd[off] = avgInkR;
      rd[off + 1] = avgInkG;
      rd[off + 2] = avgInkB;
    }
    rd[off + 3] = 255;
  }
  rgbCtx.putImageData(rgbData, 0, 0);

  const jpegBlob = await new Promise<Blob>((resolve, reject) => {
    rgbCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Gagal mengonversi JPEG TTD"))),
      "image/jpeg",
      0.92
    );
  });

  return {
    dataUrl,
    jpegBytes: Array.from(new Uint8Array(await jpegBlob.arrayBuffer())),
    alphaBase64: encodeBytesToBase64(alphaBytes),
    widthPx: outW,
    heightPx: outH,
  };
}

async function decodeImageUrlToSignaturePayload(
  srcUrl: string,
  removeBg: boolean
): Promise<SignaturePayload> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Gagal membaca gambar tanda tangan"));
    el.src = srcUrl;
  });

  const maxInput = 1600;
  const scale = Math.min(1, maxInput / Math.max(img.width, img.height, 1));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  return extractTransparentSignatureFromCanvas(canvas, removeBg);
}

/**
 * Converts an uploaded signature file — supporting PNG, JPEG, WebP, PDF (.pdf), AND Word (.docx) —
 * into a transparent, auto-background-removed & auto-cropped SignaturePayload ready for
 * both the Saved Signatures vault and true transparent PDF `/SMask` embedding.
 */
export async function signatureFileToJpegPayload(
  file: File,
  options?: { removeBackground?: boolean }
): Promise<SignaturePayload> {
  const removeBg = options?.removeBackground ?? true;
  const lower = file.name.toLowerCase();
  const isPdf = file.type === "application/pdf" || lower.endsWith(".pdf");
  const isDocx =
    file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    lower.endsWith(".docx");

  if (isDocx) {
    const arrayBuffer = await file.arrayBuffer();
    const res = await mammoth.convertToHtml({ arrayBuffer });
    const match = res.value.match(/<img[^>]+src="(data:image\/[^"]+)"/i);
    if (!match?.[1]) {
      throw new Error("File Word (.docx) ini tidak berisi gambar tanda tangan.");
    }
    return decodeImageUrlToSignaturePayload(match[1], removeBg);
  }

  if (!isPdf) {
    const srcUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    return decodeImageUrlToSignaturePayload(srcUrl, removeBg);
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
    const scale = Math.max(1.5, Math.min(3.0, 1600 / longestSide));
    const vp = page.getViewport({ scale });

    const renderCanvas = document.createElement("canvas");
    renderCanvas.width = Math.max(1, Math.floor(vp.width));
    renderCanvas.height = Math.max(1, Math.floor(vp.height));
    const renderCtx = renderCanvas.getContext("2d", { willReadFrequently: true });
    if (!renderCtx) throw new Error("Canvas 2D context unavailable");

    // Render onto a transparent canvas first so vector/transparent PDFs keep lossless alpha,
    // while opaque white-background PDFs are cleanly stripped by extractTransparentSignatureFromCanvas
    renderCtx.clearRect(0, 0, renderCanvas.width, renderCanvas.height);

    await page.render({
      canvasContext: renderCtx,
      viewport: vp,
      background: "rgba(0,0,0,0)",
    }).promise;

    return await extractTransparentSignatureFromCanvas(renderCanvas, removeBg);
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
 * Exports a PDF (or RichDocumentSpec) to a real Microsoft Word (.docx) Blob in-browser,
 * preserving alignment (including Justify), tables, tabs, spacers, lists, fonts, and margins.
 */
export async function exportToDocxBlob(
  title: string,
  pdfBytes: Uint8Array,
  richDoc?: RichDocumentSpec
): Promise<Blob> {
  const children: Array<Paragraph | Table> = [];

  const toDocxAlign = (align?: string) => {
    if (align === "center") return AlignmentType.CENTER;
    if (align === "right") return AlignmentType.RIGHT;
    if (align === "justify") return AlignmentType.JUSTIFIED;
    return AlignmentType.LEFT;
  };

  const toDocxFont = (fam?: string, display?: string) => {
    if (display && display.trim()) return display;
    if (fam === "Times-Roman") return "Times New Roman";
    if (fam === "Courier") return "Courier New";
    return "Calibri";
  };

  const noBorders = {
    top: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
    bottom: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
    left: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
    right: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
  };

  if (richDoc && richDoc.blocks.length > 0) {
    let numberedIdx = 0;
    let i = 0;
    while (i < richDoc.blocks.length) {
      const block = richDoc.blocks[i];
      if (block.kind !== "numbered") numberedIdx = 0;

      // Group consecutive table_row blocks into a single clean Word Table
      if (block.kind === "table_row" && block.cells && block.cells.length > 0) {
        const rows: TableRow[] = [];
        const showBorders = Boolean(block.showBorders);
        while (
          i < richDoc.blocks.length &&
          richDoc.blocks[i].kind === "table_row" &&
          (richDoc.blocks[i].cells?.length ?? 0) > 0
        ) {
          const rowBlock = richDoc.blocks[i];
          const cells = (rowBlock.cells ?? []).map((cell) => {
            const cellFont = toDocxFont(cell.fontFamily ?? richDoc.fontFamily, cell.displayFont);
            const cellSize = Math.round((cell.fontSize ?? richDoc.bodyFontSize) * 2);
            const lines = cell.text.split("\n");
            return new TableCell({
              width: { size: Math.max(5, Math.round(cell.widthFrac * 100)), type: WidthType.PERCENTAGE },
              borders: showBorders ? undefined : noBorders,
              children: lines.map(
                (ln) =>
                  new Paragraph({
                    alignment: toDocxAlign(cell.align),
                    children: [
                      new TextRun({
                        text: ln,
                        bold: cell.bold,
                        italics: cell.italic,
                        underline: cell.underline ? { type: UnderlineType.SINGLE } : undefined,
                        font: cellFont,
                        size: cellSize,
                        color: cell.color ? cell.color.replace(/^#/, "") : undefined,
                      }),
                    ],
                  })
              ),
            });
          });
          rows.push(new TableRow({ children: cells }));
          i++;
        }
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: showBorders
              ? undefined
              : {
                  ...noBorders,
                  insideHorizontal: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
                  insideVertical: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
                },
            rows,
          })
        );
        continue;
      }

      i++;

      if (block.kind === "divider" || block.kind === "spacer") {
        children.push(new Paragraph({ text: "", spacing: { after: 80 } }));
        continue;
      }

      const heading =
        block.kind === "heading1"
          ? HeadingLevel.HEADING_1
          : block.kind === "heading2"
            ? HeadingLevel.HEADING_2
            : block.kind === "heading3"
              ? HeadingLevel.HEADING_3
              : undefined;

      const font = toDocxFont(block.fontFamily ?? richDoc.fontFamily, block.displayFont);
      const size = Math.round((block.fontSize ?? richDoc.bodyFontSize) * 2);
      const textOut =
        block.kind === "numbered" ? `${++numberedIdx}. ${block.text}` : block.text;

      children.push(
        new Paragraph({
          heading,
          alignment: toDocxAlign(block.align),
          bullet: block.kind === "bullet" ? { level: 0 } : undefined,
          indent:
            block.indentLeft || block.firstLineIndent
              ? {
                  left: Math.round((block.indentLeft ?? 0) * 20),
                  firstLine: Math.round((block.firstLineIndent ?? 0) * 20),
                }
              : undefined,
          children: [
            new TextRun({
              text: textOut,
              bold: block.bold || Boolean(heading),
              italics: block.italic || block.kind === "quote",
              underline: block.underline ? { type: UnderlineType.SINGLE } : undefined,
              font,
              size,
              color: block.color ? block.color.replace(/^#/, "") : undefined,
            }),
          ],
          spacing: {
            before: Math.round((block.spaceBefore ?? 0) * 20),
            after: Math.round((block.spaceAfter ?? 6) * 20),
          },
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

  const mTop = Math.round((richDoc?.marginTop ?? richDoc?.margin ?? 72) * 20);
  const mRight = Math.round((richDoc?.marginRight ?? richDoc?.margin ?? 72) * 20);
  const mBottom = Math.round((richDoc?.marginBottom ?? richDoc?.margin ?? 72) * 20);
  const mLeft = Math.round((richDoc?.marginLeft ?? richDoc?.margin ?? 72) * 20);

  const doc = new Document({
    title,
    creator: "EditPDF Studio",
    sections: [
      {
        properties: {
          page: {
            margin: { top: mTop, right: mRight, bottom: mBottom, left: mLeft },
          },
        },
        children,
      },
    ],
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
