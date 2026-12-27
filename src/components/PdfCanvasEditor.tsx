"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlignJustify,
  Bold,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  GripVertical,
  Italic,
  Layers,
  Maximize2,
  MessageSquare,
  Replace,
  RotateCcw,
  Search,
  Trash2,
  Underline,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

import type {
  CanvasAnnotation,
  DetectedTextBlock,
  DocumentFontProfile,
  EditorTool,
  Point,
  TextAlign,
} from "@/types/editor";
import {
  analyzeDocumentFontProfile,
  extractDetectedTextBlocks,
  measureInlineTextWidthPx,
  resolveCssFontStack,
  sampleBlockColorsFromCanvas,
} from "@/lib/pdf/text-extractor";

interface PdfCanvasEditorProps {
  pdfBytes: Uint8Array;
  currentPage: number;
  pageCount: number;
  zoom: number;
  activeTool: EditorTool;
  showGuides: boolean;
  findOpen: boolean;
  onCloseFind: () => void;
  annotations: CanvasAnnotation[];
  selectedId: string | null;
  toolDefaults: {
    fontFamily: "Helvetica" | "Times-Roman" | "Courier";
    displayFont: string;
    fontSize: number;
    color: string;
    fillColor: string;
    opacity: number;
    strokeWidth: number;
    bold: boolean;
    italic: boolean;
    underline: boolean;
    align: TextAlign;
  };
  onPageChange: (page: number) => void;
  onZoomChange: (zoom: number) => void;
  onSelectAnnotation: (id: string | null) => void;
  onAddAnnotation: (ann: CanvasAnnotation) => void;
  onBatchAddAnnotations: (anns: CanvasAnnotation[]) => void;
  onUpdateAnnotation: (id: string, patch: Partial<CanvasAnnotation>) => void;
  onDuplicateAnnotation: (id: string) => void;
  onDeleteAnnotation: (id: string) => void;
  onNotify: (msg: string) => void;
  onFontProfileDetected?: (profile: DocumentFontProfile | null) => void;
  onRegisterApplyFontAll?: (
    fn: (opts: {
      fontFamily: "Helvetica" | "Times-Roman" | "Courier";
      displayFont: string;
      fontSize?: number;
      color?: string;
    }) => void
  ) => void;
}

const BASE_PDF_SCALE = 1.28;
const MINI_COLORS = ["#0f172a", "#2b579a", "#dc2626", "#0d9488"];

function makeAnnId(): string {
  return `ann_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Checks whether an edited PDF text annotation was clicked without any actual change
 * (same text, same position, same formatting) so we can cleanly discard accidental clicks.
 */
function isNoOpTextEdit(ann: CanvasAnnotation): boolean {
  if (ann.kind !== "text") return false;
  // Newly added text box left completely empty
  if (!ann.sourceBlockId && ann.text.trim() === "") return true;
  // Clicked existing PDF text/paragraph without changing text, position, or formatting
  if (ann.sourceBlockId && ann.originalText !== undefined) {
    const refX =
      ann.coverRects && ann.coverRects.length > 0
        ? Math.min(...ann.coverRects.map((r) => r.x))
        : ann.coverRect?.x;
    const refY =
      ann.coverRects && ann.coverRects.length > 0
        ? Math.min(...ann.coverRects.map((r) => r.y))
        : ann.coverRect?.y;
    if (refX !== undefined && refY !== undefined) {
      const sameText = ann.text === ann.originalText;
      const samePos = Math.abs(ann.x - refX) < 0.004 && Math.abs(ann.y - refY) < 0.004;
      if (sameText && samePos && !ann.underline && !ann.fillColor) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Word-like inline paragraph editor using contentEditable so the browser natively renders
 * true Rata Kanan-Kiri (text-align: justify), text-align-last: left, exact first-line
 * text-indent, and exact baseline-matched line-height — with smooth zero-collision reflow.
 */
function ParagraphEditable({
  value,
  autoFocus,
  onFocused,
  onChange,
  style,
}: {
  value: string;
  autoFocus: boolean;
  onFocused: () => void;
  onChange: (next: string) => void;
  style: React.CSSProperties;
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.innerText.replace(/\r\n/g, "\n") !== value) {
      el.textContent = value;
    }
  }, [value]);

  useEffect(() => {
    if (!autoFocus) return;
    const el = ref.current;
    if (!el) return;
    el.focus();
    try {
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    } catch {
      // ignore selection error
    }
    onFocused();
  }, [autoFocus, onFocused]);

  return (
    <div
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      onInput={(e) => {
        const raw = e.currentTarget.innerText.replace(/\r\n/g, "\n");
        // Empty contentEditable often leaves a lone "\n"
        const normalized = raw === "\n" ? "" : raw;
        onChange(normalized);
      }}
      onPaste={(e) => {
        e.preventDefault();
        const plain = e.clipboardData.getData("text/plain");
        document.execCommand("insertText", false, plain);
      }}
      style={style}
      className="m-0 block w-full border-0 bg-transparent p-0 outline-none"
    />
  );
}

export function PdfCanvasEditor(props: PdfCanvasEditorProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 595, height: 842 });
  const [basePageWidth, setBasePageWidth] = useState(595);
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [readingTint, setReadingTint] = useState(false);
  const [detectedBlocks, setDetectedBlocks] = useState<DetectedTextBlock[]>([]);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [pageInput, setPageInput] = useState(String(props.currentPage));

  const [findQuery, setFindQuery] = useState("");
  const [replaceQuery, setReplaceQuery] = useState("");

  const [draftAnn, setDraftAnn] = useState<CanvasAnnotation | null>(null);
  const dragStateRef = useRef<{
    mode: "draw" | "move" | "resize" | "resize-x";
    id?: string;
    startNorm: Point;
    origRect?: { x: number; y: number; width: number; height: number };
  } | null>(null);

  useEffect(() => {
    setPageInput(String(props.currentPage));
  }, [props.currentPage]);

  // Cleanly deselect & discard empty/no-op text edits when switching selection
  const selectWithCleanup = useCallback(
    (nextId: string | null) => {
      if (props.selectedId && props.selectedId !== nextId) {
        const prev = props.annotations.find((a) => a.id === props.selectedId);
        if (prev && isNoOpTextEdit(prev)) {
          props.onDeleteAnnotation(prev.id);
        }
      }
      props.onSelectAnnotation(nextId);
    },
    [props]
  );

  // Render active PDF page AND extract directly editable existing text blocks + document font profile
  useEffect(() => {
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
    let pdfDoc: { destroy: () => Promise<void> } | null = null;

    async function renderPage() {
      if (!props.pdfBytes || props.pdfBytes.byteLength === 0) return;
      setRendering(true);
      setRenderError(null);

      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

        const loadingTask = pdfjs.getDocument({ data: props.pdfBytes.slice() });
        const pdf = await loadingTask.promise;
        pdfDoc = pdf;
        if (cancelled) {
          await pdf.destroy();
          return;
        }

        const safePage = Math.max(1, Math.min(props.currentPage, pdf.numPages));
        const page = await pdf.getPage(safePage);
        if (cancelled) return;

        const baseVp = page.getViewport({ scale: BASE_PDF_SCALE });
        setBasePageWidth(baseVp.width);

        const viewport = page.getViewport({ scale: BASE_PDF_SCALE * props.zoom });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        setCanvasSize({
          width: Math.floor(viewport.width),
          height: Math.floor(viewport.height),
        });

        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const task = page.render({ canvasContext: ctx, viewport });
        renderTask = task;

        await task.promise;
        if (cancelled) return;
        const extracted = await extractDetectedTextBlocks(pdfjs, page, safePage);

        if (!cancelled) {
          setDetectedBlocks(extracted);
          props.onFontProfileDetected?.(analyzeDocumentFontProfile(extracted));
        }
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : String(err);
          if (!msg.toLowerCase().includes("cancel")) {
            setRenderError(msg);
          }
        }
      } finally {
        if (!cancelled) setRendering(false);
        if (pdfDoc) {
          void pdfDoc.destroy();
        }
      }
    }

    void renderPage();

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // ignore
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.pdfBytes, props.currentPage, props.zoom]);

  const toNorm = useCallback((clientX: number, clientY: number): Point => {
    const el = overlayRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height))),
    };
  }, []);

  const pageAnnotations = useMemo(
    () => props.annotations.filter((a) => a.page === props.currentPage),
    [props.annotations, props.currentPage]
  );

  const editedSourceIds = useMemo(
    () =>
      new Set(
        pageAnnotations.map((a) => a.sourceBlockId).filter((id): id is string => Boolean(id))
      ),
    [pageAnnotations]
  );

  const buildAnnotationFromDetected = useCallback(
    (
      block: DetectedTextBlock,
      override?: {
        text?: string;
        fontFamily?: "Helvetica" | "Times-Roman" | "Courier";
        displayFont?: string;
        fontSize?: number;
        color?: string;
      }
    ): CanvasAnnotation => {
      const sampleTarget =
        block.isParagraph && block.lineRects && block.lineRects.length > 0
          ? block.lineRects[0]
          : block;
      const { bgColor, textColor } = sampleBlockColorsFromCanvas(canvasRef.current, sampleTarget);
      const x = Math.max(0, block.x);
      const y = Math.max(0, block.y);

      if (block.isParagraph) {
        const width = Math.min(1 - x - 0.005, Math.max(block.width, 0.08));
        const height = Math.max(block.height, 0.03);
        const rects =
          block.lineRects && block.lineRects.length > 0
            ? block.lineRects
            : [{ x: block.x, y: block.y, width: block.width, height: block.height }];
        return {
          id: makeAnnId(),
          page: props.currentPage,
          kind: "text",
          sourceBlockId: block.id,
          originalText: override ? undefined : block.text,
          x,
          y,
          width,
          height,
          coverRects: rects.map((r) => ({ ...r, color: bgColor })),
          firstLineIndent: block.firstLineIndent ?? 0,
          lineHeight: block.lineHeight ?? 1.28,
          isParagraph: true,
          text: override?.text ?? block.text,
          fontFamily: override?.fontFamily ?? block.fontFamily,
          displayFont: override?.displayFont ?? block.displayFont ?? "Arial",
          fontSize: override?.fontSize ?? block.fontSize,
          bold: block.bold,
          italic: block.italic,
          underline: false,
          align: block.align ?? "justify",
          color: override?.color ?? textColor,
          fillColor: "",
          opacity: 1,
          strokeWidth: 1,
          points: [],
        };
      }

      const width = Math.min(1 - x - 0.01, Math.max(block.width + 0.025, 0.08));
      const height = Math.max(block.height, 0.018);

      return {
        id: makeAnnId(),
        page: props.currentPage,
        kind: "text",
        sourceBlockId: block.id,
        originalText: override ? undefined : block.text,
        x,
        y,
        width,
        height,
        coverRect: {
          x: block.x,
          y: block.y,
          width: block.width,
          height: block.height,
          color: bgColor,
        },
        isParagraph: false,
        text: override?.text ?? block.text,
        fontFamily: override?.fontFamily ?? block.fontFamily,
        displayFont: override?.displayFont ?? block.displayFont ?? "Arial",
        fontSize: override?.fontSize ?? block.fontSize,
        bold: block.bold,
        italic: block.italic,
        underline: false,
        align: block.align ?? "left",
        color: override?.color ?? textColor,
        fillColor: "",
        opacity: 1,
        strokeWidth: 1,
        points: [],
      };
    },
    [props.currentPage]
  );

  // Register "Terapkan ke Semua Teks" callback
  useEffect(() => {
    if (!props.onRegisterApplyFontAll) return;
    props.onRegisterApplyFontAll(({ fontFamily, displayFont, fontSize, color }) => {
      let updatedCount = 0;

      for (const ann of pageAnnotations) {
        if (ann.kind === "text") {
          props.onUpdateAnnotation(ann.id, {
            fontFamily,
            displayFont,
            ...(fontSize ? { fontSize } : {}),
            ...(color ? { color } : {}),
          });
          updatedCount++;
        }
      }

      const newAnns: CanvasAnnotation[] = [];
      for (const block of detectedBlocks) {
        if (editedSourceIds.has(block.id)) continue;
        newAnns.push(
          buildAnnotationFromDetected(block, {
            fontFamily,
            displayFont,
            ...(fontSize ? { fontSize } : {}),
            ...(color ? { color } : {}),
          })
        );
        updatedCount++;
      }

      if (newAnns.length > 0) {
        props.onBatchAddAnnotations(newAnns);
      }

      if (updatedCount > 0) {
        props.onNotify(
          `Font "${displayFont}" diterapkan ke seluruh ${updatedCount} baris teks di halaman ${props.currentPage}`
        );
      } else {
        props.onNotify("Tidak ada teks yang terdeteksi di halaman ini");
      }
    });
  }, [
    props,
    pageAnnotations,
    detectedBlocks,
    editedSourceIds,
    buildAnnotationFromDetected,
  ]);

  const activateDetectedTextBlock = (block: DetectedTextBlock) => {
    if (props.selectedId) {
      const prev = props.annotations.find((a) => a.id === props.selectedId);
      if (prev && isNoOpTextEdit(prev)) {
        props.onDeleteAnnotation(prev.id);
      }
    }
    const ann = buildAnnotationFromDetected(block);
    props.onAddAnnotation(ann);
    props.onSelectAnnotation(ann.id);
    setFocusId(ann.id);
  };

  // Find & Replace
  const matchedBlockIds = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    if (!q) return new Set<string>();
    return new Set(
      detectedBlocks
        .filter((b) => !editedSourceIds.has(b.id) && b.text.toLowerCase().includes(q))
        .map((b) => b.id)
    );
  }, [findQuery, detectedBlocks, editedSourceIds]);

  const handleReplaceAllOnPage = () => {
    const q = findQuery.trim();
    if (!q) return;
    const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    const newAnns: CanvasAnnotation[] = [];
    let count = 0;

    for (const ann of pageAnnotations) {
      if (ann.kind === "text" && regex.test(ann.text)) {
        const nextText = ann.text.replace(regex, replaceQuery);
        props.onUpdateAnnotation(ann.id, { text: nextText });
        count++;
      }
    }

    for (const block of detectedBlocks) {
      if (editedSourceIds.has(block.id)) continue;
      if (regex.test(block.text)) {
        const replaced = block.text.replace(regex, replaceQuery);
        newAnns.push(buildAnnotationFromDetected(block, { text: replaced }));
        count++;
      }
    }

    if (newAnns.length > 0) {
      props.onBatchAddAnnotations(newAnns);
    }

    if (count > 0) {
      props.onNotify(`Berhasil mengganti "${q}" di ${count} baris pada halaman ${props.currentPage}`);
    } else {
      props.onNotify(`Teks "${q}" tidak ditemukan di halaman ini`);
    }
  };

  const spawnNewTextAt = (pt: Point) => {
    if (props.selectedId) {
      const prev = props.annotations.find((a) => a.id === props.selectedId);
      if (prev && isNoOpTextEdit(prev)) {
        props.onDeleteAnnotation(prev.id);
      }
    }
    const id = makeAnnId();
    const lineHeightNorm = Math.max(
      0.022,
      (props.toolDefaults.fontSize * BASE_PDF_SCALE * props.zoom * 1.24) /
        Math.max(1, canvasSize.height)
    );
    props.onAddAnnotation({
      id,
      page: props.currentPage,
      kind: "text",
      x: Math.min(0.74, pt.x),
      y: Math.min(0.92, pt.y),
      width: 0.24,
      height: lineHeightNorm,
      text: "",
      fontFamily: props.toolDefaults.fontFamily,
      displayFont: props.toolDefaults.displayFont,
      fontSize: props.toolDefaults.fontSize,
      bold: props.toolDefaults.bold,
      italic: props.toolDefaults.italic,
      underline: props.toolDefaults.underline,
      align: props.toolDefaults.align,
      color: props.toolDefaults.color,
      fillColor: props.toolDefaults.fillColor,
      opacity: 1,
      strokeWidth: 1,
      points: [],
    });
    props.onSelectAnnotation(id);
    setFocusId(id);
  };

  const handleOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.target !== overlayRef.current) return;
    const pt = toNorm(e.clientX, e.clientY);

    if (props.activeTool === "select" || props.activeTool === "edit-pdf") {
      selectWithCleanup(null);
      return;
    }

    if (props.activeTool === "text") {
      spawnNewTextAt(pt);
      return;
    }

    if (props.activeTool === "note") {
      const id = makeAnnId();
      props.onAddAnnotation({
        id,
        page: props.currentPage,
        kind: "note",
        x: pt.x,
        y: pt.y,
        width: 0.04,
        height: 0.04,
        text: "Tulis catatan di sini...",
        fontFamily: "Helvetica",
        fontSize: 12,
        bold: false,
        italic: false,
        color: "#f59e0b",
        fillColor: "#fef3c7",
        opacity: 1,
        strokeWidth: 1,
        points: [],
      });
      selectWithCleanup(id);
      return;
    }

    if (
      props.activeTool === "highlight" ||
      props.activeTool === "whiteout" ||
      props.activeTool === "redact" ||
      props.activeTool === "rect" ||
      props.activeTool === "line" ||
      props.activeTool === "freehand"
    ) {
      e.currentTarget.setPointerCapture(e.pointerId);
      const kind = props.activeTool;
      const color =
        kind === "highlight"
          ? "#fde047"
          : kind === "whiteout"
            ? "#ffffff"
            : kind === "redact"
              ? "#000000"
              : props.toolDefaults.color;
      const opacity = kind === "highlight" ? 0.38 : 1;

      const nextDraft: CanvasAnnotation = {
        id: makeAnnId(),
        page: props.currentPage,
        kind,
        x: pt.x,
        y: pt.y,
        width: 0.005,
        height: 0.005,
        text: "",
        fontFamily: props.toolDefaults.fontFamily,
        displayFont: props.toolDefaults.displayFont,
        fontSize: props.toolDefaults.fontSize,
        bold: false,
        italic: false,
        color,
        fillColor: kind === "rect" ? props.toolDefaults.fillColor : "",
        opacity,
        strokeWidth: props.toolDefaults.strokeWidth,
        points: kind === "freehand" ? [pt] : [],
      };
      dragStateRef.current = { mode: "draw", startNorm: pt };
      setDraftAnn(nextDraft);
    }
  };

  const handleOverlayDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target !== overlayRef.current) return;
    if (props.activeTool === "edit-pdf" || props.activeTool === "select") {
      spawnNewTextAt(toNorm(e.clientX, e.clientY));
    }
  };

  const handleOverlayPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    const pt = toNorm(e.clientX, e.clientY);

    if (drag.mode === "draw" && draftAnn) {
      if (draftAnn.kind === "freehand") {
        setDraftAnn((prev) => (prev ? { ...prev, points: [...prev.points, pt] } : null));
      } else if (draftAnn.kind === "line") {
        setDraftAnn((prev) =>
          prev
            ? {
                ...prev,
                x: drag.startNorm.x,
                y: drag.startNorm.y,
                width: pt.x - drag.startNorm.x,
                height: pt.y - drag.startNorm.y,
              }
            : null
        );
      } else {
        const minX = Math.min(drag.startNorm.x, pt.x);
        const minY = Math.min(drag.startNorm.y, pt.y);
        const w = Math.abs(pt.x - drag.startNorm.x);
        const h = Math.abs(pt.y - drag.startNorm.y);
        setDraftAnn((prev) => (prev ? { ...prev, x: minX, y: minY, width: w, height: h } : null));
      }
      return;
    }

    if (drag.mode === "move" && drag.id && drag.origRect) {
      const dx = pt.x - drag.startNorm.x;
      const dy = pt.y - drag.startNorm.y;
      props.onUpdateAnnotation(drag.id, {
        x: Math.max(0, Math.min(0.96, drag.origRect.x + dx)),
        y: Math.max(0, Math.min(0.96, drag.origRect.y + dy)),
      });
      return;
    }

    if (drag.mode === "resize-x" && drag.id && drag.origRect) {
      const dx = pt.x - drag.startNorm.x;
      props.onUpdateAnnotation(drag.id, {
        width: Math.max(0.03, Math.min(1 - drag.origRect.x, drag.origRect.width + dx)),
      });
      return;
    }

    if (drag.mode === "resize" && drag.id && drag.origRect) {
      const dx = pt.x - drag.startNorm.x;
      const dy = pt.y - drag.startNorm.y;
      props.onUpdateAnnotation(drag.id, {
        width: Math.max(0.03, Math.min(1 - drag.origRect.x, drag.origRect.width + dx)),
        height: Math.max(0.016, Math.min(1 - drag.origRect.y, drag.origRect.height + dy)),
      });
    }
  };

  const handleOverlayPointerUp = () => {
    const drag = dragStateRef.current;
    dragStateRef.current = null;
    if (drag?.mode === "draw" && draftAnn) {
      const isValid =
        draftAnn.kind === "freehand"
          ? draftAnn.points.length >= 2
          : Math.abs(draftAnn.width) > 0.008 || Math.abs(draftAnn.height) > 0.008;
      if (isValid) {
        props.onAddAnnotation(draftAnn);
        props.onSelectAnnotation(draftAnn.id);
      }
      setDraftAnn(null);
    }
  };

  const startMove = (e: React.PointerEvent, ann: CanvasAnnotation) => {
    e.stopPropagation();
    selectWithCleanup(ann.id);
    if (ann.kind === "freehand") return;
    overlayRef.current?.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      mode: "move",
      id: ann.id,
      startNorm: toNorm(e.clientX, e.clientY),
      origRect: { x: ann.x, y: ann.y, width: ann.width, height: ann.height },
    };
  };

  const startResize = (
    e: React.PointerEvent,
    ann: CanvasAnnotation,
    axis: "both" | "x" = "both"
  ) => {
    e.stopPropagation();
    overlayRef.current?.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      mode: axis === "x" ? "resize-x" : "resize",
      id: ann.id,
      startNorm: toNorm(e.clientX, e.clientY),
      origRect: { x: ann.x, y: ann.y, width: ann.width, height: ann.height },
    };
  };

  const handleFitWidth = () => {
    const containerW = scrollContainerRef.current?.clientWidth ?? 900;
    const targetZoom = Math.max(
      0.55,
      Math.min(2.0, (containerW - 48) / Math.max(300, basePageWidth))
    );
    props.onZoomChange(Number(targetZoom.toFixed(2)));
  };

  const renderAnnotations = [...pageAnnotations, ...(draftAnn ? [draftAnn] : [])];
  const showDirectTextTargets = props.activeTool === "edit-pdf" || props.activeTool === "select";

  const selectedVectorAnn = pageAnnotations.find(
    (a) => a.id === props.selectedId && (a.kind === "freehand" || a.kind === "line")
  );

  return (
    <div className="relative flex flex-1 flex-col overflow-hidden bg-[#eef1f5] dark:bg-[#0f172a]">
      {/* Word-style Floating Find & Replace Bar (Ctrl+F) */}
      {props.findOpen && (
        <div className="z-30 flex flex-wrap items-center justify-between gap-2 border-b border-blue-200 bg-blue-50/95 px-4 py-2 text-xs shadow-xs dark:border-blue-500/30 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                autoFocus
                value={findQuery}
                onChange={(e) => setFindQuery(e.target.value)}
                placeholder="Cari teks di halaman ini..."
                className="w-44 rounded-md border border-slate-300 bg-white py-1 pr-2.5 pl-8 text-xs outline-none focus:border-[#2b579a] sm:w-52 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div className="relative">
              <Replace className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={replaceQuery}
                onChange={(e) => setReplaceQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleReplaceAllOnPage();
                }}
                placeholder="Ganti dengan..."
                className="w-44 rounded-md border border-slate-300 bg-white py-1 pr-2.5 pl-8 text-xs outline-none focus:border-[#2b579a] sm:w-52 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <button
              type="button"
              disabled={!findQuery.trim()}
              onClick={handleReplaceAllOnPage}
              className="rounded-md bg-[#2b579a] px-3 py-1 font-semibold text-white hover:bg-[#1e437a] disabled:opacity-40"
            >
              Ganti Semua ({matchedBlockIds.size})
            </button>
          </div>

          <button
            type="button"
            onClick={props.onCloseFind}
            className="rounded p-1 text-slate-500 hover:bg-white/70 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Quick Delete Banner when a Freehand Stroke or Line is selected */}
      {selectedVectorAnn && (
        <div className="z-20 flex items-center justify-center gap-3 border-b border-blue-200 bg-blue-50 px-4 py-1.5 text-xs text-[#1b5ebe] dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-200">
          <span>
            {selectedVectorAnn.kind === "freehand" ? "Coretan bebas" : "Garis"} dipilih
          </span>
          <button
            type="button"
            onClick={() => props.onDeleteAnnotation(selectedVectorAnn.id)}
            className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-rose-700"
          >
            <Trash2 className="h-3 w-3" /> Hapus
          </button>
        </div>
      )}

      {/* Helpful notice for scanned / image-only PDFs */}
      {!rendering && detectedBlocks.length === 0 && !renderError && (
        <div className="flex items-center justify-center border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-center text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          Halaman ini kosong atau berupa gambar/scan. Double-klik area mana saja untuk mengetik
          teks, atau gunakan <strong>Hapus Area</strong> / <strong>Koleksi TTD</strong> di atas.
        </div>
      )}

      {/* Scrollable Word-Style Paper Workspace */}
      <div
        ref={scrollContainerRef}
        className="flex flex-1 flex-col items-center overflow-auto px-3 py-4 sm:px-8 sm:py-5"
      >
        {/* Subtle Word-style Horizontal Ruler */}
        <div
          className="mb-2 hidden h-5 items-end justify-between rounded-sm border border-slate-200 bg-white px-2 text-[9px] text-slate-400 select-none sm:flex dark:border-slate-800 dark:bg-slate-900"
          style={{ width: canvasSize.width }}
        >
          {Array.from({ length: 19 }, (_, i) => (
            <div key={i} className="flex flex-col items-center">
              <span>{i + 1}</span>
              <span className="h-1.5 w-px bg-slate-300 dark:bg-slate-700" />
            </div>
          ))}
        </div>

        {/* Crisp Paper Sheet */}
        <div
          className="relative bg-white shadow-[0_4px_24px_rgba(15,23,42,0.12)] ring-1 ring-slate-300/80 dark:ring-slate-700"
          style={{ width: canvasSize.width, height: canvasSize.height }}
        >
          <canvas
            ref={canvasRef}
            className="block"
            style={{
              filter: readingTint ? "sepia(0.14) brightness(0.97)" : undefined,
            }}
          />

          {rendering && (
            <div className="pointer-events-none absolute top-3 right-3 rounded-full bg-[#2b579a]/90 px-2.5 py-1 text-[11px] font-medium text-white shadow">
              Memuat halaman...
            </div>
          )}

          {renderError && (
            <div className="absolute inset-4 flex items-center justify-center rounded-xl border border-rose-200 bg-rose-50/95 p-4 text-center text-xs text-rose-700">
              Gagal menampilkan pratinjau halaman: {renderError}
            </div>
          )}

          {/* Tight Fixed Cover Layer: masks ONLY the exact original line bounds (NEVER grows when typing) */}
          <div className="pointer-events-none absolute inset-0">
            {pageAnnotations.map((ann) => {
              const rects =
                ann.coverRects && ann.coverRects.length > 0
                  ? ann.coverRects
                  : ann.coverRect
                    ? [ann.coverRect]
                    : [];
              if (rects.length === 0) return null;
              return (
                <React.Fragment key={`${ann.id}_cover`}>
                  {rects.map((cr, idx) => (
                    <div
                      key={`${ann.id}_cover_${idx}`}
                      style={{
                        left: `${cr.x * 100}%`,
                        top: `${cr.y * 100}%`,
                        width: `${cr.width * 100}%`,
                        height: `${cr.height * 100}%`,
                        backgroundColor: cr.color || "#ffffff",
                      }}
                      className="absolute"
                    />
                  ))}
                </React.Fragment>
              );
            })}
          </div>

          {/* Interactive Overlay Layer */}
          <div
            ref={overlayRef}
            onPointerDown={handleOverlayPointerDown}
            onDoubleClick={handleOverlayDoubleClick}
            onPointerMove={handleOverlayPointerMove}
            onPointerUp={handleOverlayPointerUp}
            className={`absolute inset-0 touch-none ${
              props.activeTool === "edit-pdf" || props.activeTool === "select"
                ? "cursor-default"
                : props.activeTool === "text"
                  ? "cursor-text"
                  : "cursor-crosshair"
            }`}
          >
            {/* SVG Vector Layer (Freehand & Lines — now selectable for deletion!) */}
            <svg
              className="pointer-events-none absolute inset-0 h-full w-full"
              viewBox={`0 0 ${canvasSize.width} ${canvasSize.height}`}
            >
              {renderAnnotations.map((ann) => {
                const isSelected = ann.id === props.selectedId;
                if (ann.kind === "freehand" && ann.points.length >= 2) {
                  const d = ann.points
                    .map(
                      (pt, i) =>
                        `${i === 0 ? "M" : "L"} ${(pt.x * canvasSize.width).toFixed(1)} ${(
                          pt.y * canvasSize.height
                        ).toFixed(1)}`
                    )
                    .join(" ");
                  return (
                    <g key={ann.id}>
                      {/* Invisible wider click hit-area */}
                      <path
                        d={d}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={Math.max(12, ann.strokeWidth * props.zoom + 8)}
                        className={showDirectTextTargets ? "pointer-events-auto cursor-pointer" : ""}
                        onPointerDown={(e) => {
                          if (!showDirectTextTargets) return;
                          e.stopPropagation();
                          selectWithCleanup(ann.id);
                        }}
                      />
                      <path
                        d={d}
                        fill="none"
                        stroke={isSelected ? "#2b579a" : ann.color}
                        strokeWidth={
                          (ann.strokeWidth + (isSelected ? 1.5 : 0)) * props.zoom
                        }
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity={ann.opacity}
                      />
                    </g>
                  );
                }
                if (ann.kind === "line") {
                  const x1 = ann.x * canvasSize.width;
                  const y1 = ann.y * canvasSize.height;
                  const x2 = (ann.x + ann.width) * canvasSize.width;
                  const y2 = (ann.y + ann.height) * canvasSize.height;
                  return (
                    <g key={ann.id}>
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke="transparent"
                        strokeWidth={14}
                        className={showDirectTextTargets ? "pointer-events-auto cursor-pointer" : ""}
                        onPointerDown={(e) => {
                          if (!showDirectTextTargets) return;
                          e.stopPropagation();
                          selectWithCleanup(ann.id);
                        }}
                      />
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke={isSelected ? "#2b579a" : ann.color}
                        strokeWidth={
                          (ann.strokeWidth + (isSelected ? 1.5 : 0)) * props.zoom
                        }
                        strokeLinecap="round"
                        opacity={ann.opacity}
                      />
                    </g>
                  );
                }
                return null;
              })}
            </svg>

            {/* Clickable Existing Text Layer */}
            {showDirectTextTargets &&
              detectedBlocks.map((block) => {
                if (editedSourceIds.has(block.id)) return null;
                const isSearchMatch = matchedBlockIds.has(block.id);
                const labelInfo = block.isParagraph
                  ? `${block.align === "justify" ? "Paragraf Rata Kanan-Kiri" : "Paragraf"} • ${block.displayFont ?? block.fontFamily} ${block.fontSize}pt`
                  : `${block.displayFont ?? block.fontFamily} ${block.fontSize}pt`;
                return (
                  <button
                    key={block.id}
                    type="button"
                    title={`Klik untuk mengedit (${labelInfo})`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      activateDetectedTextBlock(block);
                    }}
                    style={{
                      left: `${block.x * 100}%`,
                      top: `${block.y * 100}%`,
                      width: `${block.width * 100}%`,
                      height: `${block.height * 100}%`,
                    }}
                    className={`absolute cursor-text rounded-[2px] transition-colors ${
                      isSearchMatch
                        ? "border border-amber-500 bg-amber-300/40"
                        : props.showGuides
                          ? block.isParagraph
                            ? "border-l-2 border-dashed border-blue-400/50 bg-transparent hover:border hover:border-solid hover:border-[#2b579a]/70 hover:bg-blue-500/[0.06]"
                            : "border-b border-dashed border-blue-400/35 bg-transparent hover:border hover:border-solid hover:border-[#2b579a]/70 hover:bg-blue-500/[0.07]"
                          : "bg-transparent hover:bg-blue-500/[0.08]"
                    }`}
                  />
                );
              })}

            {/* Live Editable Boxes, Shapes, Highlights, Signatures & Images */}
            {renderAnnotations.map((ann) => {
              if (ann.kind === "freehand" || ann.kind === "line") return null;
              const isSelected = ann.id === props.selectedId;
              const style: React.CSSProperties = {
                left: `${ann.x * 100}%`,
                top: `${ann.y * 100}%`,
                width: `${Math.max(ann.width, 0.02) * 100}%`,
                height: `${Math.max(ann.height, 0.016) * 100}%`,
              };

              if (ann.kind === "highlight" || ann.kind === "whiteout" || ann.kind === "redact") {
                return (
                  <div
                    key={ann.id}
                    style={{
                      ...style,
                      backgroundColor: ann.color,
                      opacity: ann.opacity,
                    }}
                    onPointerDown={(e) => startMove(e, ann)}
                    className={`absolute rounded-xs ${
                      isSelected
                        ? "ring-1 ring-[#2b579a] ring-offset-1"
                        : ann.kind === "whiteout"
                          ? "ring-1 ring-dashed ring-slate-300/60"
                          : ""
                    }`}
                  >
                    {isSelected && (
                      <div
                        onPointerDown={(e) => startResize(e, ann)}
                        className="absolute -right-1.5 -bottom-1.5 h-2.5 w-2.5 cursor-nwse-resize rounded-full border border-white bg-[#2b579a] shadow"
                      />
                    )}
                  </div>
                );
              }

              if (ann.kind === "rect") {
                return (
                  <div
                    key={ann.id}
                    style={{
                      ...style,
                      border: `${Math.max(1, ann.strokeWidth * props.zoom)}px solid ${ann.color}`,
                      backgroundColor: ann.fillColor || "transparent",
                      opacity: ann.opacity,
                    }}
                    onPointerDown={(e) => startMove(e, ann)}
                    className={`absolute ${
                      isSelected ? "ring-1 ring-[#2b579a] ring-offset-1" : ""
                    }`}
                  >
                    {isSelected && (
                      <div
                        onPointerDown={(e) => startResize(e, ann)}
                        className="absolute -right-1.5 -bottom-1.5 h-2.5 w-2.5 cursor-nwse-resize rounded-full border border-white bg-[#2b579a] shadow"
                      />
                    )}
                  </div>
                );
              }

              if (ann.kind === "text") {
                const isParaMode = Boolean(ann.isParagraph || ann.text.includes("\n"));
                const fontPx = ann.fontSize * props.zoom * BASE_PDF_SCALE;
                const cssFont = resolveCssFontStack(ann.fontFamily, ann.displayFont);
                const paraLineHeight = ann.lineHeight ?? 1.28;
                const firstIndentPx = (ann.firstLineIndent ?? 0) * canvasSize.width;
                // Compensate CSS half-leading so Line 1 sits pixel-for-pixel on the original PDF baseline
                const topOffsetPx = Math.max(0, ((paraLineHeight - 1) / 2 - 0.08) * fontPx);
                const hasCover = Boolean(
                  ann.coverRect || (ann.coverRects && ann.coverRects.length > 0)
                );
                // Place floating Word Mini Toolbar below the box if the text is near the top edge
                const toolbarBelow = ann.y < 0.08;

                return (
                  <div
                    key={ann.id}
                    style={{
                      left: style.left,
                      top: style.top,
                      width: style.width,
                      ...(isParaMode
                        ? { minHeight: style.height, height: "auto" }
                        : { height: style.height }),
                      backgroundColor: ann.fillColor || "transparent",
                      opacity: ann.opacity,
                    }}
                    onPointerDown={(e) => {
                      const el = e.target as HTMLElement;
                      if (el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.isContentEditable) {
                        e.stopPropagation();
                        selectWithCleanup(ann.id);
                        return;
                      }
                      startMove(e, ann);
                    }}
                    className={`group absolute rounded-[2px] ${
                      isSelected
                        ? "z-20 ring-1 ring-[#2b579a]"
                        : "z-10 hover:ring-1 hover:ring-blue-400/70"
                    }`}
                  >
                    {/* Microsoft Word / Adobe Acrobat Floating Mini Formatting Toolbar */}
                    {isSelected && (
                      <div
                        onPointerDown={(e) => e.stopPropagation()}
                        className={`absolute left-0 z-30 flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-1 py-0.5 text-[10px] text-slate-700 shadow-lg whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 ${
                          toolbarBelow ? "top-[calc(100%+6px)]" : "-top-9"
                        }`}
                      >
                        <button
                          type="button"
                          title="Tarik untuk memindahkan posisi teks bebas"
                          onPointerDown={(e) => startMove(e, ann)}
                          className="flex cursor-move items-center rounded px-1 py-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <GripVertical className="h-3 w-3" />
                        </button>

                        <button
                          type="button"
                          title="Perkecil font"
                          onClick={() =>
                            props.onUpdateAnnotation(ann.id, {
                              originalText: undefined,
                              fontSize: Math.max(7, Math.round((ann.fontSize - 1) * 2) / 2),
                            })
                          }
                          className="rounded px-1 py-0.5 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          A-
                        </button>
                        <span className="min-w-[20px] text-center font-semibold tabular-nums text-slate-500">
                          {Math.round(ann.fontSize)}
                        </span>
                        <button
                          type="button"
                          title="Perbesar font"
                          onClick={() =>
                            props.onUpdateAnnotation(ann.id, {
                              originalText: undefined,
                              fontSize: Math.min(72, Math.round((ann.fontSize + 1) * 2) / 2),
                            })
                          }
                          className="rounded px-1 py-0.5 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          A+
                        </button>

                        <span className="mx-0.5 h-3.5 w-px bg-slate-200 dark:bg-slate-700" />

                        <button
                          type="button"
                          title="Bold (Ctrl+B)"
                          onClick={() =>
                            props.onUpdateAnnotation(ann.id, {
                              originalText: undefined,
                              bold: !ann.bold,
                            })
                          }
                          className={`rounded p-1 ${
                            ann.bold
                              ? "bg-blue-100 text-[#1b5ebe] dark:bg-blue-500/25"
                              : "hover:bg-slate-100 dark:hover:bg-slate-800"
                          }`}
                        >
                          <Bold className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title="Italic (Ctrl+I)"
                          onClick={() =>
                            props.onUpdateAnnotation(ann.id, {
                              originalText: undefined,
                              italic: !ann.italic,
                            })
                          }
                          className={`rounded p-1 ${
                            ann.italic
                              ? "bg-blue-100 text-[#1b5ebe] dark:bg-blue-500/25"
                              : "hover:bg-slate-100 dark:hover:bg-slate-800"
                          }`}
                        >
                          <Italic className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title="Underline (Ctrl+U)"
                          onClick={() =>
                            props.onUpdateAnnotation(ann.id, {
                              originalText: undefined,
                              underline: !ann.underline,
                            })
                          }
                          className={`rounded p-1 ${
                            ann.underline
                              ? "bg-blue-100 text-[#1b5ebe] dark:bg-blue-500/25"
                              : "hover:bg-slate-100 dark:hover:bg-slate-800"
                          }`}
                        >
                          <Underline className="h-3 w-3" />
                        </button>

                        <button
                          type="button"
                          title="Rata Kanan-Kiri (Justify)"
                          onClick={() =>
                            props.onUpdateAnnotation(ann.id, {
                              originalText: undefined,
                              align: ann.align === "justify" ? "left" : "justify",
                              isParagraph: true,
                            })
                          }
                          className={`rounded p-1 ${
                            ann.align === "justify"
                              ? "bg-blue-100 text-[#1b5ebe] dark:bg-blue-500/25"
                              : "hover:bg-slate-100 dark:hover:bg-slate-800"
                          }`}
                        >
                          <AlignJustify className="h-3 w-3" />
                        </button>

                        <span className="mx-0.5 h-3.5 w-px bg-slate-200 dark:bg-slate-700" />

                        {MINI_COLORS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            title={`Ubah warna ke ${hex}`}
                            onClick={() =>
                              props.onUpdateAnnotation(ann.id, {
                                originalText: undefined,
                                color: hex,
                              })
                            }
                            className={`h-3.5 w-3.5 rounded-full border ${
                              ann.color.toLowerCase() === hex
                                ? "ring-1 ring-[#2b579a] ring-offset-1"
                                : "border-slate-300"
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}

                        <span className="mx-0.5 h-3.5 w-px bg-slate-200 dark:bg-slate-700" />

                        <button
                          type="button"
                          title="Duplikasi teks ini"
                          onClick={() => props.onDuplicateAnnotation(ann.id)}
                          className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800"
                        >
                          <Copy className="h-3 w-3" />
                        </button>

                        {ann.sourceBlockId && (
                          <button
                            type="button"
                            title={
                              hasCover
                                ? "Hilangkan penutup teks asli (jadikan teks transparan saja)"
                                : "Tutup teks asli di belakangnya"
                            }
                            onClick={() => {
                              if (hasCover) {
                                props.onUpdateAnnotation(ann.id, {
                                  coverRect: undefined,
                                  coverRects: undefined,
                                });
                              } else {
                                props.onUpdateAnnotation(ann.id, {
                                  coverRect: {
                                    x: ann.x,
                                    y: ann.y,
                                    width: ann.width,
                                    height: ann.height,
                                    color: "#ffffff",
                                  },
                                });
                              }
                            }}
                            className={`rounded p-1 ${
                              hasCover
                                ? "text-[#2b579a] hover:bg-blue-50"
                                : "text-slate-400 hover:bg-slate-100"
                            }`}
                          >
                            <Layers className="h-3 w-3" />
                          </button>
                        )}

                        <button
                          type="button"
                          title={
                            ann.sourceBlockId
                              ? "Batalkan edit & kembalikan teks PDF asli"
                              : "Hapus kotak teks ini"
                          }
                          onClick={() => props.onDeleteAnnotation(ann.id)}
                          className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/20"
                        >
                          {ann.sourceBlockId ? (
                            <RotateCcw className="h-3 w-3" />
                          ) : (
                            <Trash2 className="h-3 w-3" />
                          )}
                        </button>
                      </div>
                    )}

                    {/* Single-line crisp inline input OR True Reflowing Justified Paragraph Editor */}
                    {!isParaMode ? (
                      <input
                        type="text"
                        autoFocus={focusId === ann.id}
                        onFocus={() => setFocusId(null)}
                        value={ann.text}
                        placeholder="Ketik teks di sini..."
                        onChange={(e) => {
                          const val = e.target.value;
                          const measuredPx = measureInlineTextWidthPx(
                            val,
                            fontPx,
                            cssFont,
                            ann.bold,
                            ann.italic
                          );
                          const neededNormW =
                            (measuredPx + 14) / Math.max(1, canvasSize.width);
                          const maxAvailW = Math.max(ann.width, 1 - ann.x - 0.015);
                          const patch: Partial<CanvasAnnotation> = { text: val };
                          if (neededNormW > ann.width) {
                            patch.width = Math.min(maxAvailW, neededNormW);
                          }
                          props.onUpdateAnnotation(ann.id, patch);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && e.shiftKey) {
                            e.preventDefault();
                            props.onUpdateAnnotation(ann.id, {
                              text: `${ann.text}\n`,
                              isParagraph: true,
                              height: Math.min(1 - ann.y, ann.height * 2),
                            });
                          } else if (e.key === "Enter") {
                            e.preventDefault();
                            selectWithCleanup(null);
                          }
                        }}
                        style={{
                          fontFamily: cssFont,
                          fontSize: `${fontPx}px`,
                          fontWeight: ann.bold ? 700 : 400,
                          fontStyle: ann.italic ? "italic" : "normal",
                          textDecoration: ann.underline ? "underline" : "none",
                          textAlign: ann.align ?? "left",
                          color: ann.color,
                          lineHeight: `${Math.round(fontPx * 1.14)}px`,
                        }}
                        className="m-0 block h-full w-full border-0 bg-transparent p-0 outline-none placeholder:text-[10px] placeholder:italic placeholder:text-slate-400"
                      />
                    ) : (
                      <ParagraphEditable
                        value={ann.text}
                        autoFocus={focusId === ann.id}
                        onFocused={() => setFocusId(null)}
                        onChange={(nextText) =>
                          props.onUpdateAnnotation(ann.id, { text: nextText })
                        }
                        style={{
                          fontFamily: cssFont,
                          fontSize: `${fontPx}px`,
                          fontWeight: ann.bold ? 700 : 400,
                          fontStyle: ann.italic ? "italic" : "normal",
                          textDecoration: ann.underline ? "underline" : "none",
                          textAlign: ann.align ?? "left",
                          textAlignLast: ann.align === "justify" ? "left" : undefined,
                          textIndent: firstIndentPx > 0.5 ? `${firstIndentPx.toFixed(1)}px` : undefined,
                          color: ann.color,
                          lineHeight: paraLineHeight,
                          marginTop: topOffsetPx > 0.4 ? `-${topOffsetPx.toFixed(1)}px` : undefined,
                          whiteSpace: "pre-wrap",
                          wordBreak: "break-word",
                        }}
                      />
                    )}

                    {/* Free Resize Handles: Right-edge (width only) + Bottom-right corner (both) */}
                    {isSelected && (
                      <>
                        <div
                          onPointerDown={(e) => startResize(e, ann, "x")}
                          title="Tarik ke samping untuk melebarkan kotak teks"
                          className="absolute top-1/2 -right-1 h-3 w-1.5 -translate-y-1/2 cursor-ew-resize rounded-full bg-[#2b579a]"
                        />
                        <div
                          onPointerDown={(e) => startResize(e, ann, "both")}
                          title="Tarik untuk mengubah lebar & tinggi bebas"
                          className="absolute -right-1.5 -bottom-1.5 h-2.5 w-2.5 cursor-nwse-resize rounded-full border border-white bg-[#2b579a] shadow"
                        />
                      </>
                    )}
                  </div>
                );
              }

              if (ann.kind === "note") {
                return (
                  <div
                    key={ann.id}
                    style={{ left: `${ann.x * 100}%`, top: `${ann.y * 100}%` }}
                    onPointerDown={(e) => startMove(e, ann)}
                    className="absolute z-20"
                  >
                    <div
                      className={`flex h-7 w-7 cursor-move items-center justify-center rounded-full bg-amber-400 text-amber-950 shadow-md ring-2 ${
                        isSelected ? "ring-[#2b579a]" : "ring-white"
                      }`}
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                    </div>
                    {isSelected && (
                      <div
                        onPointerDown={(e) => e.stopPropagation()}
                        className="mt-1.5 w-52 rounded-xl border border-amber-200 bg-amber-50 p-2 shadow-xl"
                      >
                        <textarea
                          rows={3}
                          value={ann.text}
                          onChange={(e) =>
                            props.onUpdateAnnotation(ann.id, { text: e.target.value })
                          }
                          className="w-full resize-none bg-transparent text-xs text-amber-950 outline-none"
                        />
                      </div>
                    )}
                  </div>
                );
              }

              if (ann.kind === "image" && ann.imageDataUrl) {
                return (
                  <div
                    key={ann.id}
                    style={{ ...style, opacity: ann.opacity }}
                    onPointerDown={(e) => startMove(e, ann)}
                    className={`absolute cursor-move ${
                      isSelected
                        ? "ring-1 ring-[#2b579a] ring-offset-1"
                        : "hover:ring-1 hover:ring-blue-400"
                    }`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={ann.imageDataUrl}
                      alt="Sisipan gambar"
                      draggable={false}
                      className="pointer-events-none h-full w-full object-contain select-none"
                    />
                    {isSelected && (
                      <div
                        onPointerDown={(e) => startResize(e, ann)}
                        className="absolute -right-1.5 -bottom-1.5 h-2.5 w-2.5 cursor-nwse-resize rounded-full border border-white bg-[#2b579a] shadow"
                      />
                    )}
                  </div>
                );
              }

              return null;
            })}
          </div>
        </div>
      </div>

      {/* Classic Microsoft Word Bottom Status Bar */}
      <footer className="flex h-8 shrink-0 items-center justify-between border-t border-slate-200 bg-white px-3 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={props.currentPage <= 1}
            onClick={() => props.onPageChange(props.currentPage - 1)}
            className="rounded p-0.5 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="flex items-center gap-1 font-medium">
            Hal.
            <input
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              onBlur={() => {
                const n = parseInt(pageInput, 10);
                if (!Number.isNaN(n)) {
                  props.onPageChange(Math.max(1, Math.min(props.pageCount, n)));
                } else {
                  setPageInput(String(props.currentPage));
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  const n = parseInt(pageInput, 10);
                  if (!Number.isNaN(n)) {
                    props.onPageChange(Math.max(1, Math.min(props.pageCount, n)));
                  }
                }
              }}
              className="w-8 rounded border border-slate-200 bg-slate-50 px-1 text-center text-[11px] tabular-nums outline-none focus:border-[#2b579a] dark:border-slate-700 dark:bg-slate-900"
            />
            / {Math.max(1, props.pageCount)}
          </span>
          <button
            type="button"
            disabled={props.currentPage >= props.pageCount}
            onClick={() => props.onPageChange(props.currentPage + 1)}
            className="rounded p-0.5 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
          <span className="hidden text-slate-300 sm:inline dark:text-slate-700">|</span>
          <span className="hidden sm:inline">
            {detectedBlocks.length > 0
              ? `${detectedBlocks.length} baris teks siap diedit`
              : "Halaman kosong / scan"}
          </span>
        </div>

        <div className="hidden truncate px-3 text-slate-400 lg:block">
          Klik teks untuk edit • Double-klik ruang kosong untuk tulis bebas • Panah keyboard untuk geser presisi
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setReadingTint((v) => !v)}
            className={`hidden items-center gap-1 rounded px-1.5 py-0.5 sm:inline-flex ${
              readingTint
                ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                : "hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            <Eye className="h-3 w-3" />
            Nyaman Baca
          </button>

          <button
            type="button"
            onClick={handleFitWidth}
            title="Sesuaikan lebar kertas ke layar"
            className="hidden items-center gap-1 rounded px-1.5 py-0.5 hover:bg-slate-100 md:inline-flex dark:hover:bg-slate-800"
          >
            <Maximize2 className="h-3 w-3" />
            Pas Layar
          </button>

          <button
            type="button"
            onClick={() => props.onZoomChange(Math.max(0.5, Number((props.zoom - 0.1).toFixed(2))))}
            className="rounded p-0.5 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <input
            type="range"
            min={0.5}
            max={2.2}
            step={0.05}
            value={props.zoom}
            onChange={(e) => props.onZoomChange(Number(e.target.value))}
            className="w-16 accent-[#2b579a] sm:w-20"
          />
          <button
            type="button"
            onClick={() => props.onZoomChange(Math.min(2.2, Number((props.zoom + 0.1).toFixed(2))))}
            className="rounded p-0.5 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => props.onZoomChange(1)}
            className="min-w-[36px] text-right font-semibold tabular-nums hover:text-[#2b579a]"
          >
            {Math.round(props.zoom * 100)}%
          </button>
        </div>
      </footer>
    </div>
  );
}
