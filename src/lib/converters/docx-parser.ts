import type {
  RichBlock,
  RichBlockKind,
  RichDocumentSpec,
  RichTableCell,
  TextAlign,
} from "@/types/editor";

/**
 * Zero-dependency browser & Node.js ZIP reader for OOXML (.docx) packages.
 * Uses native `DecompressionStream("deflate-raw")` so no extra npm dependencies are needed.
 */
async function unzipDocxTextEntries(
  buffer: ArrayBuffer,
  wantedPaths: Set<string>
): Promise<Map<string, string>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const result = new Map<string, string>();

  // Locate End of Central Directory record (signature 0x06054b50)
  const minPos = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error("File .docx tidak valid (header ZIP tidak ditemukan).");
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder("utf-8");

  let pos = cdOffset;
  for (let idx = 0; idx < totalEntries && pos + 46 <= bytes.length; idx++) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const method = view.getUint16(pos + 10, true);
    const compSize = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);

    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    if (!wantedPaths.has(name)) continue;
    if (localOffset + 30 > bytes.length) continue;
    if (view.getUint32(localOffset, true) !== 0x04034b50) continue;

    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const compSlice = bytes.subarray(dataStart, dataStart + compSize);

    let uncompressed: Uint8Array;
    if (method === 0) {
      uncompressed = compSlice;
    } else if (method === 8) {
      const ds = new DecompressionStream("deflate-raw");
      const writer = ds.writable.getWriter();
      const copy = new Uint8Array(compSlice.byteLength);
      copy.set(compSlice);
      void writer.write(copy).then(() => writer.close());
      const chunks: Uint8Array[] = [];
      const reader = ds.readable.getReader();
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          total += value.byteLength;
        }
      }
      uncompressed = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) {
        uncompressed.set(c, off);
        off += c.byteLength;
      }
    } else {
      continue;
    }

    result.set(name, decoder.decode(uncompressed));
  }

  return result;
}

/* ----------------------------- XML Helpers ----------------------------- */

function childByLocal(parent: Element | null | undefined, local: string): Element | null {
  if (!parent) return null;
  for (let i = 0; i < parent.childNodes.length; i++) {
    const n = parent.childNodes[i];
    if (n.nodeType === 1 && (n as Element).localName === local) {
      return n as Element;
    }
  }
  return null;
}

function childrenByLocal(parent: Element | null | undefined, local: string): Element[] {
  const out: Element[] = [];
  if (!parent) return out;
  for (let i = 0; i < parent.childNodes.length; i++) {
    const n = parent.childNodes[i];
    if (n.nodeType === 1 && (n as Element).localName === local) {
      out.push(n as Element);
    }
  }
  return out;
}

function attrLocal(el: Element | null | undefined, local: string): string | null {
  if (!el) return null;
  for (let i = 0; i < el.attributes.length; i++) {
    const a = el.attributes[i];
    if (a.localName === local) return a.value;
  }
  return null;
}

function mapWordFontFamily(rawFont: string | null | undefined): {
  pdfFamily: "Helvetica" | "Times-Roman" | "Courier";
  displayFont: string;
} {
  const clean = (rawFont ?? "").trim();
  const lower = clean.toLowerCase();
  if (
    lower.includes("times") ||
    lower.includes("georgia") ||
    lower.includes("cambria") ||
    lower.includes("garamond") ||
    lower.includes("book") ||
    lower.includes("serif")
  ) {
    return { pdfFamily: "Times-Roman", displayFont: clean || "Times New Roman" };
  }
  if (
    lower.includes("courier") ||
    lower.includes("consolas") ||
    lower.includes("mono") ||
    lower.includes("code")
  ) {
    return { pdfFamily: "Courier", displayFont: clean || "Courier New" };
  }
  return { pdfFamily: "Helvetica", displayFont: clean || "Calibri" };
}

function mapWordAlign(jcVal: string | null | undefined): TextAlign {
  switch ((jcVal ?? "").toLowerCase()) {
    case "center":
      return "center";
    case "right":
    case "end":
      return "right";
    case "both":
    case "distribute":
      return "justify";
    default:
      return "left";
  }
}

function isToggleOn(el: Element | null): boolean | null {
  if (!el) return null;
  const v = (attrLocal(el, "val") ?? "").toLowerCase();
  if (v === "0" || v === "false" || v === "off" || v === "none") return false;
  return true;
}

function normalizeColorHex(raw: string | null | undefined): string {
  if (!raw) return "";
  const trimmed = raw.trim().replace(/^#/, "");
  if (trimmed.toLowerCase() === "auto" || trimmed.length !== 6) return "";
  if (!/^[0-9a-fA-F]{6}$/.test(trimmed)) return "";
  return `#${trimmed.toLowerCase()}`;
}

interface DocDefaults {
  fontFamily: "Helvetica" | "Times-Roman" | "Courier";
  displayFont: string;
  fontSizePt: number;
  spaceAfterPt: number;
  lineHeight: number;
}

interface NamedStyle {
  id: string;
  name: string;
  align?: TextAlign;
  bold?: boolean;
  italic?: boolean;
  fontFamily?: "Helvetica" | "Times-Roman" | "Courier";
  displayFont?: string;
  fontSizePt?: number;
  spaceBeforePt?: number;
  spaceAfterPt?: number;
}

function parseStylesXml(xml: string | undefined, parser: DOMParser): {
  defaults: DocDefaults;
  styles: Map<string, NamedStyle>;
} {
  const defaults: DocDefaults = {
    fontFamily: "Times-Roman",
    displayFont: "Times New Roman",
    fontSizePt: 11,
    spaceAfterPt: 6,
    lineHeight: 1.25,
  };
  const styles = new Map<string, NamedStyle>();
  if (!xml) return { defaults, styles };

  const doc = parser.parseFromString(xml, "application/xml");
  const root = doc.documentElement;
  if (!root) return { defaults, styles };

  const docDefaults = childByLocal(root, "docDefaults");
  const rPrDefault = childByLocal(docDefaults, "rPrDefault");
  const rPr = childByLocal(rPrDefault, "rPr");
  if (rPr) {
    const rFonts = childByLocal(rPr, "rFonts");
    const fontName = attrLocal(rFonts, "ascii") ?? attrLocal(rFonts, "hAnsi");
    if (fontName) {
      const mapped = mapWordFontFamily(fontName);
      defaults.fontFamily = mapped.pdfFamily;
      defaults.displayFont = mapped.displayFont;
    }
    const sz = attrLocal(childByLocal(rPr, "sz"), "val");
    if (sz && !Number.isNaN(Number(sz))) {
      defaults.fontSizePt = Math.max(8, Math.min(36, Number(sz) / 2));
    }
  }

  const pPrDefault = childByLocal(docDefaults, "pPrDefault");
  const pPr = childByLocal(pPrDefault, "pPr");
  if (pPr) {
    const spacing = childByLocal(pPr, "spacing");
    const after = attrLocal(spacing, "after");
    if (after !== null && !Number.isNaN(Number(after))) {
      defaults.spaceAfterPt = Math.max(0, Number(after) / 20);
    }
    const line = attrLocal(spacing, "line");
    const lineRule = (attrLocal(spacing, "lineRule") ?? "auto").toLowerCase();
    if (line !== null && !Number.isNaN(Number(line)) && lineRule === "auto") {
      defaults.lineHeight = Math.max(1.08, Math.min(2.0, Number(line) / 240));
    }
  }

  for (const st of childrenByLocal(root, "style")) {
    const id = attrLocal(st, "styleId") ?? "";
    if (!id) continue;
    const name = attrLocal(childByLocal(st, "name"), "val") ?? id;
    const stPPr = childByLocal(st, "pPr");
    const stRPr = childByLocal(st, "rPr");
    const item: NamedStyle = { id, name };

    const jc = attrLocal(childByLocal(stPPr, "jc"), "val");
    if (jc) item.align = mapWordAlign(jc);

    const sp = childByLocal(stPPr, "spacing");
    const sb = attrLocal(sp, "before");
    const sa = attrLocal(sp, "after");
    if (sb !== null && !Number.isNaN(Number(sb))) item.spaceBeforePt = Number(sb) / 20;
    if (sa !== null && !Number.isNaN(Number(sa))) item.spaceAfterPt = Number(sa) / 20;

    if (stRPr) {
      const rf = childByLocal(stRPr, "rFonts");
      const fn = attrLocal(rf, "ascii") ?? attrLocal(rf, "hAnsi");
      if (fn) {
        const mapped = mapWordFontFamily(fn);
        item.fontFamily = mapped.pdfFamily;
        item.displayFont = mapped.displayFont;
      }
      const sz = attrLocal(childByLocal(stRPr, "sz"), "val");
      if (sz && !Number.isNaN(Number(sz))) item.fontSizePt = Number(sz) / 2;
      const b = isToggleOn(childByLocal(stRPr, "b"));
      if (b !== null) item.bold = b;
      const it = isToggleOn(childByLocal(stRPr, "i"));
      if (it !== null) item.italic = it;
    }

    styles.set(id, item);
  }

  return { defaults, styles };
}

function parseNumberingXml(xml: string | undefined, parser: DOMParser): Map<string, "bullet" | "numbered"> {
  const map = new Map<string, "bullet" | "numbered">();
  if (!xml) return map;

  const doc = parser.parseFromString(xml, "application/xml");
  const root = doc.documentElement;
  if (!root) return map;

  const abstractFmt = new Map<string, "bullet" | "numbered">();
  for (const abs of childrenByLocal(root, "abstractNum")) {
    const absId = attrLocal(abs, "abstractNumId");
    if (!absId) continue;
    const lvl0 =
      childrenByLocal(abs, "lvl").find((l) => attrLocal(l, "ilvl") === "0") ??
      childrenByLocal(abs, "lvl")[0];
    const fmt = (attrLocal(childByLocal(lvl0, "numFmt"), "val") ?? "decimal").toLowerCase();
    abstractFmt.set(absId, fmt === "bullet" ? "bullet" : "numbered");
  }

  for (const num of childrenByLocal(root, "num")) {
    const numId = attrLocal(num, "numId");
    const absRef = attrLocal(childByLocal(num, "abstractNumId"), "val");
    if (numId && absRef) {
      map.set(numId, abstractFmt.get(absRef) ?? "numbered");
    }
  }
  return map;
}

function makeBlockId(seq: number): string {
  return `blk_${Date.now().toString(36)}_${seq}`;
}

interface ParsedParagraph {
  text: string;
  leadingBreaks: number;
  kind: RichBlockKind;
  align: TextAlign;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  color: string;
  fontFamily: "Helvetica" | "Times-Roman" | "Courier";
  displayFont: string;
  fontSize: number;
  indentLeft: number;
  firstLineIndent: number;
  spaceBefore?: number;
  spaceAfter?: number;
  lineHeight?: number;
}

function parseParagraphElement(
  pEl: Element,
  defaults: DocDefaults,
  styles: Map<string, NamedStyle>,
  numFormats: Map<string, "bullet" | "numbered">
): ParsedParagraph {
  const pPr = childByLocal(pEl, "pPr");
  const styleId = attrLocal(childByLocal(pPr, "pStyle"), "val") ?? "";
  const named = styles.get(styleId);

  const jcVal = attrLocal(childByLocal(pPr, "jc"), "val");
  const align: TextAlign = jcVal ? mapWordAlign(jcVal) : (named?.align ?? "left");

  // Paragraph spacing
  const sp = childByLocal(pPr, "spacing");
  const rawBefore = attrLocal(sp, "before");
  const rawAfter = attrLocal(sp, "after");
  const rawLine = attrLocal(sp, "line");
  const lineRule = (attrLocal(sp, "lineRule") ?? "auto").toLowerCase();

  const spaceBefore =
    rawBefore !== null && !Number.isNaN(Number(rawBefore))
      ? Math.max(0, Number(rawBefore) / 20)
      : named?.spaceBeforePt;
  const spaceAfter =
    rawAfter !== null && !Number.isNaN(Number(rawAfter))
      ? Math.max(0, Number(rawAfter) / 20)
      : named?.spaceAfterPt;
  const lineHeight =
    rawLine !== null && !Number.isNaN(Number(rawLine)) && lineRule === "auto"
      ? Math.max(1.08, Math.min(2.0, Number(rawLine) / 240))
      : undefined;

  // Indentation
  const ind = childByLocal(pPr, "ind");
  const rawLeft = Number(attrLocal(ind, "left") ?? attrLocal(ind, "start") ?? "0") || 0;
  const rawFirst = Number(attrLocal(ind, "firstLine") ?? "0") || 0;
  const rawHanging = Number(attrLocal(ind, "hanging") ?? "0") || 0;
  const indentLeft = Math.max(0, (rawLeft - rawHanging) / 20);
  const firstLineIndent = Math.max(0, rawFirst / 20);

  // Numbering (bullet vs numbered list)
  const numPr = childByLocal(pPr, "numPr");
  const numId = attrLocal(childByLocal(numPr, "numId"), "val");
  const listKind = numId && numId !== "0" ? (numFormats.get(numId) ?? "numbered") : null;

  // Paragraph-level fallback run properties
  const pRPr = childByLocal(pPr, "rPr");
  let baseFontFamily = named?.fontFamily ?? defaults.fontFamily;
  let baseDisplayFont = named?.displayFont ?? defaults.displayFont;
  let baseFontSize = named?.fontSizePt ?? defaults.fontSizePt;
  let baseBold = named?.bold ?? false;
  let baseItalic = named?.italic ?? false;
  let baseUnderline = false;
  let baseColor = "#0f172a";

  if (pRPr) {
    const rf = childByLocal(pRPr, "rFonts");
    const fn = attrLocal(rf, "ascii") ?? attrLocal(rf, "hAnsi");
    if (fn) {
      const m = mapWordFontFamily(fn);
      baseFontFamily = m.pdfFamily;
      baseDisplayFont = m.displayFont;
    }
    const sz = attrLocal(childByLocal(pRPr, "sz"), "val");
    if (sz && !Number.isNaN(Number(sz))) baseFontSize = Math.max(7, Math.min(48, Number(sz) / 2));
    const b = isToggleOn(childByLocal(pRPr, "b"));
    if (b !== null) baseBold = b;
    const it = isToggleOn(childByLocal(pRPr, "i"));
    if (it !== null) baseItalic = it;
    const u = isToggleOn(childByLocal(pRPr, "u"));
    if (u !== null) baseUnderline = u;
    const c = normalizeColorHex(attrLocal(childByLocal(pRPr, "color"), "val"));
    if (c) baseColor = c;
  }

  // Extract runs (including <w:tab/> and <w:br/>) and track weighted run formatting
  let rawText = "";
  let totalChars = 0;
  let boldChars = 0;
  let italicChars = 0;
  let underlineChars = 0;
  const fontWeights = new Map<string, { pdfFamily: "Helvetica" | "Times-Roman" | "Courier"; displayFont: string; w: number }>();
  const sizeWeights = new Map<number, number>();
  let detectedColor = baseColor;

  const collectRuns = (container: Element) => {
    for (let i = 0; i < container.childNodes.length; i++) {
      const child = container.childNodes[i];
      if (child.nodeType !== 1) continue;
      const el = child as Element;
      const ln = el.localName;

      if (ln === "hyperlink" || ln === "smartTag" || ln === "sdt" || ln === "sdtContent") {
        collectRuns(el);
        continue;
      }
      if (ln !== "r") continue;

      const rPr = childByLocal(el, "rPr");
      let rFont = baseFontFamily;
      let rDisp = baseDisplayFont;
      let rSize = baseFontSize;
      let rBold = baseBold;
      let rItalic = baseItalic;
      let rUnder = baseUnderline;

      if (rPr) {
        const rf = childByLocal(rPr, "rFonts");
        const fn = attrLocal(rf, "ascii") ?? attrLocal(rf, "hAnsi");
        if (fn) {
          const m = mapWordFontFamily(fn);
          rFont = m.pdfFamily;
          rDisp = m.displayFont;
        }
        const sz = attrLocal(childByLocal(rPr, "sz"), "val");
        if (sz && !Number.isNaN(Number(sz))) rSize = Math.max(7, Math.min(48, Number(sz) / 2));
        const b = isToggleOn(childByLocal(rPr, "b"));
        if (b !== null) rBold = b;
        const it = isToggleOn(childByLocal(rPr, "i"));
        if (it !== null) rItalic = it;
        const u = isToggleOn(childByLocal(rPr, "u"));
        if (u !== null) rUnder = u;
        const c = normalizeColorHex(attrLocal(childByLocal(rPr, "color"), "val"));
        if (c) detectedColor = c;
      }

      let runText = "";
      for (let j = 0; j < el.childNodes.length; j++) {
        const rc = el.childNodes[j];
        if (rc.nodeType !== 1) continue;
        const rel = rc as Element;
        if (rel.localName === "t") {
          runText += rel.textContent ?? "";
        } else if (rel.localName === "tab") {
          runText += "\t";
        } else if (rel.localName === "br" || rel.localName === "cr") {
          runText += "\n";
        } else if (rel.localName === "noBreakHyphen") {
          runText += "-";
        }
      }

      if (runText.length > 0) {
        rawText += runText;
        const visibleLen = runText.replace(/\s/g, "").length;
        if (visibleLen > 0) {
          totalChars += visibleLen;
          if (rBold) boldChars += visibleLen;
          if (rItalic) italicChars += visibleLen;
          if (rUnder) underlineChars += visibleLen;
          const prevF = fontWeights.get(rDisp);
          fontWeights.set(rDisp, {
            pdfFamily: rFont,
            displayFont: rDisp,
            w: (prevF?.w ?? 0) + visibleLen,
          });
          sizeWeights.set(rSize, (sizeWeights.get(rSize) ?? 0) + visibleLen);
        }
      }
    }
  };

  collectRuns(pEl);

  // Separate leading line breaks (<w:br/> before text) into clean spacers
  let leadingBreaks = 0;
  while (rawText.startsWith("\n")) {
    leadingBreaks++;
    rawText = rawText.slice(1);
  }
  const cleanText = rawText.replace(/\n+$/g, "");

  // Resolve dominant font & size
  let finalFont = baseFontFamily;
  let finalDisp = baseDisplayFont;
  let maxFW = -1;
  for (const entry of fontWeights.values()) {
    if (entry.w > maxFW) {
      maxFW = entry.w;
      finalFont = entry.pdfFamily;
      finalDisp = entry.displayFont;
    }
  }

  let finalSize = baseFontSize;
  let maxSW = -1;
  for (const [sz, w] of sizeWeights.entries()) {
    if (w > maxSW) {
      maxSW = w;
      finalSize = sz;
    }
  }

  const finalBold = totalChars > 0 ? boldChars / totalChars >= 0.6 : baseBold;
  const finalItalic = totalChars > 0 ? italicChars / totalChars >= 0.6 : baseItalic;
  const finalUnderline = totalChars > 0 ? underlineChars / totalChars >= 0.6 : baseUnderline;

  // Determine block kind
  const stLower = `${styleId} ${named?.name ?? ""}`.toLowerCase();
  let kind: RichBlockKind = "paragraph";
  if (cleanText.trim().length === 0) {
    kind = "spacer";
  } else if (listKind) {
    kind = listKind;
  } else if (stLower.includes("heading 1") || stLower.includes("heading1") || stLower === "title") {
    kind = "heading1";
  } else if (stLower.includes("heading 2") || stLower.includes("heading2") || stLower === "subtitle") {
    kind = "heading2";
  } else if (stLower.includes("heading 3") || stLower.includes("heading3")) {
    kind = "heading3";
  } else if (stLower.includes("quote")) {
    kind = "quote";
  }

  return {
    text: cleanText,
    leadingBreaks,
    kind,
    align,
    bold: finalBold,
    italic: finalItalic,
    underline: finalUnderline,
    color: detectedColor,
    fontFamily: finalFont,
    displayFont: finalDisp,
    fontSize: finalSize,
    indentLeft,
    firstLineIndent,
    spaceBefore,
    spaceAfter,
    lineHeight,
  };
}

function tableHasVisibleBorders(tblEl: Element): boolean {
  const tblPr = childByLocal(tblEl, "tblPr");
  const borders = childByLocal(tblPr, "tblBorders");
  if (!borders) return false;
  for (let i = 0; i < borders.childNodes.length; i++) {
    const n = borders.childNodes[i];
    if (n.nodeType !== 1) continue;
    const val = (attrLocal(n as Element, "val") ?? "none").toLowerCase();
    if (val && val !== "none" && val !== "nil") {
      return true;
    }
  }
  return false;
}

/**
 * Parses a Microsoft Word (.docx) ArrayBuffer into a high-fidelity `RichDocumentSpec`
 * preserving exact page dimensions, margins, fonts, font sizes, alignment (including Justify),
 * numbered/bulleted lists, blank spacing lines, tab stops (`\t`), and multi-column tables.
 */
export async function parseDocxToRichSpec(
  arrayBuffer: ArrayBuffer,
  title: string
): Promise<RichDocumentSpec> {
  const entries = await unzipDocxTextEntries(
    arrayBuffer,
    new Set(["word/document.xml", "word/styles.xml", "word/numbering.xml"])
  );

  const docXml = entries.get("word/document.xml");
  if (!docXml) {
    throw new Error("word/document.xml tidak ditemukan di dalam file .docx.");
  }

  const parser = new DOMParser();
  const { defaults, styles } = parseStylesXml(entries.get("word/styles.xml"), parser);
  const numFormats = parseNumberingXml(entries.get("word/numbering.xml"), parser);

  const docDom = parser.parseFromString(docXml, "application/xml");
  const body = childByLocal(docDom.documentElement, "body");
  if (!body) {
    throw new Error("Isi dokumen Word (<w:body>) tidak ditemukan.");
  }

  // Page size & exact margins from <w:sectPr>
  let pageWidth = 595.28;
  let pageHeight = 841.89;
  let marginTop = 72;
  let marginRight = 72;
  let marginBottom = 72;
  let marginLeft = 72;

  const sectPr = childByLocal(body, "sectPr");
  if (sectPr) {
    const pgSz = childByLocal(sectPr, "pgSz");
    const pw = Number(attrLocal(pgSz, "w") ?? "0");
    const ph = Number(attrLocal(pgSz, "h") ?? "0");
    if (pw > 1000 && ph > 1000) {
      pageWidth = Math.round((pw / 20) * 100) / 100;
      pageHeight = Math.round((ph / 20) * 100) / 100;
    }
    const pgMar = childByLocal(sectPr, "pgMar");
    if (pgMar) {
      const mt = Number(attrLocal(pgMar, "top") ?? "0");
      const mr = Number(attrLocal(pgMar, "right") ?? "0");
      const mb = Number(attrLocal(pgMar, "bottom") ?? "0");
      const ml = Number(attrLocal(pgMar, "left") ?? "0");
      if (mt > 0) marginTop = Math.round((mt / 20) * 10) / 10;
      if (mr > 0) marginRight = Math.round((mr / 20) * 10) / 10;
      if (mb > 0) marginBottom = Math.round((mb / 20) * 10) / 10;
      if (ml > 0) marginLeft = Math.round((ml / 20) * 10) / 10;
    }
  }

  const blocks: RichBlock[] = [];
  let seq = 1;
  const bodyFontCounts = new Map<"Helvetica" | "Times-Roman" | "Courier", number>();
  const bodySizeCounts = new Map<number, number>();

  for (let i = 0; i < body.childNodes.length; i++) {
    const node = body.childNodes[i];
    if (node.nodeType !== 1) continue;
    const el = node as Element;

    if (el.localName === "p") {
      const parsed = parseParagraphElement(el, defaults, styles, numFormats);

      for (let br = 0; br < parsed.leadingBreaks; br++) {
        blocks.push({
          id: makeBlockId(seq++),
          kind: "spacer",
          text: "",
          bold: false,
          italic: false,
          align: "left",
          color: "#0f172a",
          fontSize: parsed.fontSize,
          spaceAfter: parsed.fontSize * (parsed.lineHeight ?? defaults.lineHeight),
        });
      }

      if (parsed.kind === "spacer") {
        blocks.push({
          id: makeBlockId(seq++),
          kind: "spacer",
          text: "",
          bold: false,
          italic: false,
          align: "left",
          color: "#0f172a",
          fontSize: parsed.fontSize,
          spaceAfter:
            parsed.fontSize * (parsed.lineHeight ?? defaults.lineHeight) +
            (parsed.spaceAfter ?? defaults.spaceAfterPt) * 0.35,
        });
        continue;
      }

      const len = parsed.text.replace(/\s/g, "").length;
      if (len > 0) {
        bodyFontCounts.set(parsed.fontFamily, (bodyFontCounts.get(parsed.fontFamily) ?? 0) + len);
        bodySizeCounts.set(parsed.fontSize, (bodySizeCounts.get(parsed.fontSize) ?? 0) + len);
      }

      blocks.push({
        id: makeBlockId(seq++),
        kind: parsed.kind,
        text: parsed.text,
        bold: parsed.bold,
        italic: parsed.italic,
        underline: parsed.underline,
        align: parsed.align,
        color: parsed.color,
        fontFamily: parsed.fontFamily,
        displayFont: parsed.displayFont,
        fontSize: parsed.fontSize,
        indentLeft: parsed.indentLeft,
        firstLineIndent: parsed.firstLineIndent,
        spaceBefore: parsed.spaceBefore,
        spaceAfter: parsed.spaceAfter ?? defaults.spaceAfterPt,
        lineHeight: parsed.lineHeight ?? defaults.lineHeight,
      });
    } else if (el.localName === "tbl") {
      const tblGrid = childByLocal(el, "tblGrid");
      const gridWidths = childrenByLocal(tblGrid, "gridCol").map(
        (c) => Number(attrLocal(c, "w") ?? "0") || 0
      );
      const gridSum = gridWidths.reduce((a, b) => a + b, 0);
      const showBorders = tableHasVisibleBorders(el);

      for (const tr of childrenByLocal(el, "tr")) {
        const tcs = childrenByLocal(tr, "tc");
        if (tcs.length === 0) continue;

        const trPr = childByLocal(tr, "trPr");
        const trHeightTwips = Number(attrLocal(childByLocal(trPr, "trHeight"), "val") ?? "0") || 0;
        const rawCellWidths = tcs.map((tc, cIdx) => {
          const tcW = Number(attrLocal(childByLocal(childByLocal(tc, "tcPr"), "tcW"), "w") ?? "0") || 0;
          return tcW > 0 ? tcW : (gridWidths[cIdx] ?? 0);
        });
        const widthSum = rawCellWidths.reduce((a, b) => a + b, 0) || gridSum || tcs.length;

        const cells: RichTableCell[] = tcs.map((tc, cIdx) => {
          const ps = childrenByLocal(tc, "p").map((p) =>
            parseParagraphElement(p, defaults, styles, numFormats)
          );
          const firstNonEmpty = ps.find((p) => p.text.trim().length > 0) ?? ps[0];
          const joinedText = ps.map((p) => p.text).join("\n");
          const wVal = rawCellWidths[cIdx] > 0 ? rawCellWidths[cIdx] : widthSum / tcs.length;

          return {
            text: joinedText,
            widthFrac: Math.max(0.05, wVal / widthSum),
            align: firstNonEmpty?.align ?? "left",
            bold: firstNonEmpty?.bold ?? false,
            italic: firstNonEmpty?.italic ?? false,
            underline: firstNonEmpty?.underline ?? false,
            fontFamily: firstNonEmpty?.fontFamily ?? defaults.fontFamily,
            displayFont: firstNonEmpty?.displayFont ?? defaults.displayFont,
            fontSize: firstNonEmpty?.fontSize ?? defaults.fontSizePt,
            color: firstNonEmpty?.color ?? "#0f172a",
          };
        });

        const isAllEmptyRow = cells.every((c) => c.text.trim().length === 0);
        blocks.push({
          id: makeBlockId(seq++),
          kind: "table_row",
          text: "",
          bold: false,
          italic: false,
          align: "left",
          color: "#0f172a",
          fontFamily: cells[0]?.fontFamily ?? defaults.fontFamily,
          fontSize: cells[0]?.fontSize ?? defaults.fontSizePt,
          spaceAfter: isAllEmptyRow
            ? Math.max(14, trHeightTwips > 0 ? trHeightTwips / 20 : 28)
            : 2,
          lineHeight: defaults.lineHeight,
          cells,
          showBorders,
        });
      }
    }
  }

  // Trim trailing empty spacers so Word's trailing blank paragraph never spills an empty Page 2
  while (blocks.length > 1 && blocks[blocks.length - 1].kind === "spacer") {
    blocks.pop();
  }

  // Pick dominant document body font & size
  let dominantFont = defaults.fontFamily;
  let maxFC = -1;
  for (const [f, c] of bodyFontCounts.entries()) {
    if (c > maxFC) {
      maxFC = c;
      dominantFont = f;
    }
  }

  let dominantSize = defaults.fontSizePt;
  let maxSC = -1;
  for (const [s, c] of bodySizeCounts.entries()) {
    if (c > maxSC) {
      maxSC = c;
      dominantSize = s;
    }
  }

  return {
    title,
    author: "",
    pageWidth,
    pageHeight,
    margin: marginLeft,
    marginTop,
    marginRight,
    marginBottom,
    marginLeft,
    fontFamily: dominantFont,
    bodyFontSize: dominantSize,
    lineHeight: defaults.lineHeight,
    showPageNumbers: false,
    headerText: "",
    footerText: "",
    blocks,
  };
}
