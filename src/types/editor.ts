export interface PageInfo {
  pageNumber: number;
  width: number;
  height: number;
  rotation: number;
}

export interface PdfMetadata {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
}

export interface PdfInfo {
  pageCount: number;
  fileSize: number;
  version: string;
  pages: PageInfo[];
  metadata: PdfMetadata;
}

export interface Point {
  x: number;
  y: number;
}

export type AnnotationKind =
  | "text"
  | "whiteout"
  | "redact"
  | "highlight"
  | "rect"
  | "line"
  | "freehand"
  | "note"
  | "image";

export interface CoverRect {
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
}

export type TextAlign = "left" | "center" | "right" | "justify";

export interface CanvasAnnotation {
  id: string;
  page: number;
  kind: AnnotationKind;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Original PDF text box erased under this edit (stays covered even if moved) */
  coverRect?: CoverRect;
  /** Per-line cover rects for multi-line reflowed paragraphs */
  coverRects?: CoverRect[];
  text: string;
  fontFamily: "Helvetica" | "Times-Roman" | "Courier";
  /** Optional display font stack matching the uploaded PDF's original font or chosen Word font */
  displayFont?: string;
  /** Exact @font-face identifier loaded by PDF.js from the uploaded PDF itself */
  pdfFontId?: string;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  underline?: boolean;
  align?: TextAlign;
  /** First-line indent in normalized page width (0..1) for indented paragraphs */
  firstLineIndent?: number;
  /** Line-height multiplier matching original PDF baseline spacing */
  lineHeight?: number;
  /** Enables automatic paragraph reflow & justify wrapping */
  isParagraph?: boolean;
  /** Links an edited text overlay back to a detected original PDF text block */
  sourceBlockId?: string;
  /** Original untouched text snapshot to detect & auto-clean no-op clicks */
  originalText?: string;
  color: string;
  fillColor: string;
  opacity: number;
  strokeWidth: number;
  points: Point[];
  /** Client-side preview URL (data URL — transparent PNG for signatures) */
  imageDataUrl?: string;
  /** Raw JPEG byte array passed to Rust/WASM when flattening to PDF */
  imageJpegBytes?: number[];
  /** Base64-encoded 8-bit grayscale alpha mask (W*H) for PDF /SMask transparency */
  imageAlphaBase64?: string;
  imageWidthPx?: number;
  imageHeightPx?: number;
}

export type RichBlockKind =
  | "heading1"
  | "heading2"
  | "heading3"
  | "paragraph"
  | "bullet"
  | "numbered"
  | "quote"
  | "divider"
  | "spacer"
  | "table_row";

export interface RichTableCell {
  text: string;
  widthFrac: number;
  align: TextAlign;
  bold: boolean;
  italic: boolean;
  underline?: boolean;
  fontFamily?: "Helvetica" | "Times-Roman" | "Courier";
  displayFont?: string;
  fontSize?: number;
  color: string;
}

export interface RichBlock {
  id: string;
  kind: RichBlockKind;
  text: string;
  bold: boolean;
  italic: boolean;
  underline?: boolean;
  align: TextAlign;
  color: string;
  fontFamily?: "Helvetica" | "Times-Roman" | "Courier";
  displayFont?: string;
  fontSize?: number;
  /** Left indent in PDF points */
  indentLeft?: number;
  /** First-line indent in PDF points */
  firstLineIndent?: number;
  /** Space before block in PDF points */
  spaceBefore?: number;
  /** Space after block in PDF points */
  spaceAfter?: number;
  /** Optional per-block line-height multiplier */
  lineHeight?: number;
  /** Multi-column cells when kind === "table_row" */
  cells?: RichTableCell[];
  /** Whether to draw cell borders when kind === "table_row" */
  showBorders?: boolean;
}

export interface RichDocumentSpec {
  title: string;
  author: string;
  pageWidth: number;
  pageHeight: number;
  margin: number;
  marginTop?: number;
  marginRight?: number;
  marginBottom?: number;
  marginLeft?: number;
  fontFamily: "Helvetica" | "Times-Roman" | "Courier";
  bodyFontSize: number;
  lineHeight: number;
  showPageNumbers: boolean;
  headerText: string;
  footerText: string;
  blocks: RichBlock[];
}

export type EditorTool =
  | "edit-pdf"
  | "select"
  | "text"
  | "highlight"
  | "whiteout"
  | "redact"
  | "rect"
  | "line"
  | "freehand"
  | "note"
  | "image"
  | "signature";

export type RibbonTab = "home" | "insert" | "pages" | "convert";

export interface DetectedTextBlock {
  id: string;
  page: number;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontFamily: "Helvetica" | "Times-Roman" | "Courier";
  /** Raw font name / CSS family detected from the uploaded PDF */
  displayFont?: string;
  rawFontName?: string;
  /** Exact @font-face identifier registered by PDF.js for this uploaded PDF */
  pdfFontId?: string;
  bold: boolean;
  italic: boolean;
  /** Paragraph metadata when multiple lines belong to one justified/reflowing paragraph */
  isParagraph?: boolean;
  align?: TextAlign;
  firstLineIndent?: number;
  lineHeight?: number;
  lineRects?: Array<{ x: number; y: number; width: number; height: number }>;
}

export interface DocumentFontProfile {
  dominantFamily: "Helvetica" | "Times-Roman" | "Courier";
  dominantDisplayFont: string;
  dominantSize: number;
  detectedFonts: string[];
}

export interface SignaturePayload {
  dataUrl: string;
  jpegBytes: number[];
  alphaBase64?: string;
  widthPx: number;
  heightPx: number;
}

export interface SavedSignature {
  id: string;
  name: string;
  source: "upload" | "draw" | "type";
  dataUrl: string;
  jpegBytes: number[];
  alphaBase64?: string;
  widthPx: number;
  heightPx: number;
  createdAt: number;
}

export type EditorMode = "pdf" | "document";

export interface FolderItem {
  id: string;
  name: string;
  parentId: string | null;
  color: string;
  createdAt: number;
  updatedAt: number;
}

export interface DocumentRecord {
  id: string;
  name: string;
  folderId: string | null;
  mode: EditorMode;
  size: number;
  pageCount: number;
  pdfBytes: Uint8Array;
  annotations: CanvasAnnotation[];
  richDoc?: RichDocumentSpec;
  starred: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface StorageStats {
  folderCount: number;
  documentCount: number;
  totalBytes: number;
}
