import type {
  CanvasAnnotation,
  PdfInfo,
  PdfMetadata,
  RichDocumentSpec,
} from "@/types/editor";

type WasmModule = typeof import("@/wasm-pkg/pdf_core");

let wasmPromise: Promise<WasmModule> | null = null;

async function getWasm(): Promise<WasmModule> {
  if (typeof window === "undefined") {
    throw new Error("Rust WASM PDF engine runs in the browser.");
  }
  if (!wasmPromise) {
    wasmPromise = (async () => {
      const mod = await import("@/wasm-pkg/pdf_core");
      await mod.default({ module_or_path: "/wasm/pdf_core_bg.wasm" });
      return mod;
    })();
  }
  return wasmPromise;
}

export async function getEngineVersion(): Promise<string> {
  const wasm = await getWasm();
  return wasm.engine_version();
}

export async function inspectPdf(bytes: Uint8Array): Promise<PdfInfo> {
  const wasm = await getWasm();
  const json = wasm.inspect_pdf(bytes);
  return JSON.parse(json) as PdfInfo;
}

export async function createBlankPdf(
  widthPt = 595.28,
  heightPt = 841.89,
  pageCount = 1,
  title = "Untitled Document"
): Promise<Uint8Array> {
  const wasm = await getWasm();
  return wasm.create_blank_pdf(widthPt, heightPt, pageCount, title);
}

export async function createDocumentPdf(spec: RichDocumentSpec): Promise<Uint8Array> {
  const wasm = await getWasm();
  const payload = {
    title: spec.title,
    author: spec.author,
    pageWidth: spec.pageWidth,
    pageHeight: spec.pageHeight,
    margin: spec.margin,
    marginTop: spec.marginTop ?? null,
    marginRight: spec.marginRight ?? null,
    marginBottom: spec.marginBottom ?? null,
    marginLeft: spec.marginLeft ?? null,
    fontFamily: spec.fontFamily,
    bodyFontSize: spec.bodyFontSize,
    lineHeight: spec.lineHeight,
    showPageNumbers: spec.showPageNumbers,
    headerText: spec.headerText,
    footerText: spec.footerText,
    blocks: spec.blocks.map((b) => ({
      kind: b.kind,
      text: b.text,
      bold: b.bold,
      italic: b.italic,
      underline: Boolean(b.underline),
      align: b.align,
      color: b.color,
      fontFamily: b.fontFamily ?? null,
      fontSize: b.fontSize ?? null,
      indentLeft: b.indentLeft ?? 0,
      firstLineIndent: b.firstLineIndent ?? 0,
      spaceBefore: b.spaceBefore ?? null,
      spaceAfter: b.spaceAfter ?? null,
      lineHeight: b.lineHeight ?? null,
      cells: (b.cells ?? []).map((c) => ({
        text: c.text,
        widthFrac: c.widthFrac,
        align: c.align,
        bold: c.bold,
        italic: c.italic,
        underline: Boolean(c.underline),
        fontFamily: c.fontFamily ?? null,
        fontSize: c.fontSize ?? null,
        color: c.color,
      })),
      showBorders: Boolean(b.showBorders),
    })),
  };
  return wasm.create_document_pdf(JSON.stringify(payload));
}

export async function rotatePage(
  bytes: Uint8Array,
  pageNumber: number,
  deltaDegrees: number
): Promise<Uint8Array> {
  const wasm = await getWasm();
  return wasm.rotate_page(bytes, pageNumber, deltaDegrees);
}

export async function deletePages(
  bytes: Uint8Array,
  pagesToDelete: number[]
): Promise<Uint8Array> {
  const wasm = await getWasm();
  return wasm.delete_pages(bytes, new Uint32Array(pagesToDelete));
}

export async function reorderPages(
  bytes: Uint8Array,
  newOrder: number[]
): Promise<Uint8Array> {
  const wasm = await getWasm();
  return wasm.reorder_pages(bytes, new Uint32Array(newOrder));
}

export async function extractPages(
  bytes: Uint8Array,
  pages: number[]
): Promise<Uint8Array> {
  const wasm = await getWasm();
  return wasm.extract_pages(bytes, new Uint32Array(pages));
}

export async function insertBlankPage(
  bytes: Uint8Array,
  afterPage: number,
  widthPt = 0,
  heightPt = 0
): Promise<Uint8Array> {
  const wasm = await getWasm();
  return wasm.insert_blank_page(bytes, afterPage, widthPt, heightPt);
}

export async function mergePdfs(docs: Uint8Array[]): Promise<Uint8Array> {
  const wasm = await getWasm();
  return wasm.merge_pdfs(docs);
}

export async function applyAnnotations(
  bytes: Uint8Array,
  annotations: CanvasAnnotation[]
): Promise<Uint8Array> {
  const wasm = await getWasm();
  const payload = annotations.map((a) => ({
    id: a.id,
    page: a.page,
    kind: a.kind,
    x: a.x,
    y: a.y,
    width: a.width,
    height: a.height,
    coverRect: a.coverRect ?? null,
    coverRects: a.coverRects ?? [],
    text: a.text,
    fontFamily: a.fontFamily,
    fontSize: a.fontSize,
    bold: a.bold,
    italic: a.italic,
    underline: Boolean(a.underline),
    align: a.align ?? "left",
    firstLineIndent: a.firstLineIndent ?? 0,
    lineHeight: a.lineHeight ?? 1.28,
    isParagraph: Boolean(a.isParagraph),
    color: a.color,
    fillColor: a.fillColor,
    opacity: a.opacity,
    strokeWidth: a.strokeWidth,
    points: a.points,
    imageJpegBytes: a.imageJpegBytes ?? [],
    imageAlphaBase64: a.imageAlphaBase64 ?? "",
    imageWidthPx: a.imageWidthPx ?? 0,
    imageHeightPx: a.imageHeightPx ?? 0,
  }));
  return wasm.apply_annotations(bytes, JSON.stringify(payload));
}

export async function addWatermark(
  bytes: Uint8Array,
  text: string,
  fontSize = 48,
  opacity = 0.22,
  angleDeg = 38,
  colorHex = "#64748b"
): Promise<Uint8Array> {
  const wasm = await getWasm();
  return wasm.add_watermark(bytes, text, fontSize, opacity, angleDeg, colorHex);
}

export async function updateMetadata(
  bytes: Uint8Array,
  meta: PdfMetadata
): Promise<Uint8Array> {
  const wasm = await getWasm();
  return wasm.update_metadata(bytes, JSON.stringify(meta));
}

export async function compressPdf(bytes: Uint8Array): Promise<Uint8Array> {
  const wasm = await getWasm();
  return wasm.compress_pdf(bytes);
}

export async function extractAllText(
  bytes: Uint8Array
): Promise<Array<{ page: number; text: string }>> {
  const wasm = await getWasm();
  const json = wasm.extract_all_text(bytes);
  return JSON.parse(json) as Array<{ page: number; text: string }>;
}
