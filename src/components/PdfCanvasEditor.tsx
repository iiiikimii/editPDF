"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Layers,
  Maximize2,
  MessageSquare,
  Replace,
  RotateCcw,
  Search,
  Trash2,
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
    align: "left" | "center" | "right";
  };
  onPageChange: (page: number) => void;
  onZoomChange: (zoom: number) => void;
  onSelectAnnotation: (id: string | null) => void;
  onAddAnnotation: (ann: CanvasAnnotation) => void;
  onBatchAddAnnotations: (anns: CanvasAnnotation[]) => void;
  onUpdateAnnotation: (id: string, patch: Partial<CanvasAnnotation>) => void;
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
  onRegisterPngExporter?: (fn: () => string | null) => void;
}

const BASE_PDF_SCALE = 1.28;

function makeAnnId(): string {
  return `ann_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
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
    mode: "draw" | "move" | "resize";
    id?: string;
    startNorm: Point;
    origRect?: { x: number; y: number; width: number; height: number };
  } | null>(null);

  useEffect(() => {
    setPageInput(String(props.currentPage));
  }, [props.currentPage]);

  useEffect(() => {
    if (!props.onRegisterPngExporter) return;
    props.onRegisterPngExporter(() => {
      const c = canvasRef.current;
      return c ? c.toDataURL("image/png") : null;
    });
  }, [props]);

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

        // Wait for render to finish FIRST so PDF.js populates `page.commonObjs` with real font names!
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

  /**
   * Builds a transparent, single-line editable text box preserving the uploaded PDF's
   * EXACT embedded font (`pdfFontId`) and exact sampled color.
   * Crucially:
   * - `fillColor` is "" (100% transparent!) so widening the text box NEVER drags a growing white rectangle!
   * - `coverRect` is strictly locked to the original glyphs only (never expands when typing)
   *   and can be toggled off anytime with 1 click.
   */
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
      const { bgColor, textColor } = sampleBlockColorsFromCanvas(canvasRef.current, block);
      const x = Math.max(0, block.x);
      const y = Math.max(0, block.y);
      const width = Math.min(1 - x - 0.01, Math.max(block.width + 0.02, 0.08));
      const height = Math.max(block.height, 0.018);

      return {
        id: makeAnnId(),
        page: props.currentPage,
        kind: "text",
        sourceBlockId: block.id,
        x,
        y,
        width,
        height,
        // Fixed cover ONLY over the exact original characters (never grows when typing!)
        coverRect: {
          x: block.x,
          y: block.y,
          width: block.width,
          height: block.height,
          color: bgColor,
        },
        text: override?.text ?? block.text,
        fontFamily: override?.fontFamily ?? block.fontFamily,
        // Use the accurately detected font from the uploaded PDF (e.g. Times New Roman, Calibri, Arial, Courier New)
        displayFont: override?.displayFont ?? block.displayFont ?? "Arial",
        fontSize: override?.fontSize ?? block.fontSize,
        bold: block.bold,
        italic: block.italic,
        underline: false,
        align: "left",
        color: override?.color ?? textColor,
        // Transparent text box — NEVER creates a growing white background!
        fillColor: "",
        opacity: 1,
        strokeWidth: 1,
        points: [],
      };
    },
    [props.currentPage]
  );

  // Register "Terapkan ke Semua Teks" callback for the Word Ribbon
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
    const ann = buildAnnotationFromDetected(block);
    props.onAddAnnotation(ann);
    props.onSelectAnnotation(ann.id);
    setFocusId(ann.id);
  };

  // Find & Replace across the active page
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
    const id = makeAnnId();
    const lineHeightNorm = Math.max(
      0.022,
      (props.toolDefaults.fontSize * BASE_PDF_SCALE * props.zoom * 1.25) /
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
      // Transparent by default! User can optionally enable white background if needed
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
      props.onSelectAnnotation(null);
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
      props.onSelectAnnotation(id);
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
    props.onSelectAnnotation(ann.id);
    if (ann.kind === "freehand") return;
    overlayRef.current?.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      mode: "move",
      id: ann.id,
      startNorm: toNorm(e.clientX, e.clientY),
      origRect: { x: ann.x, y: ann.y, width: ann.width, height: ann.height },
    };
  };

  const startResize = (e: React.PointerEvent, ann: CanvasAnnotation) => {
    e.stopPropagation();
    overlayRef.current?.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      mode: "resize",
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

      {/* Helpful notice for scanned / image-only PDFs */}
      {!rendering && detectedBlocks.length === 0 && !renderError && (
        <div className="flex items-center justify-center border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-center text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          Halaman ini kosong atau berupa gambar/scan. Gunakan <strong>Tambah Teks</strong>,{" "}
          <strong>Hapus Area</strong>, atau <strong>Koleksi TTD</strong> di toolbar atas untuk
          mengeditnya.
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

          {/* Tight Fixed Cover Layer: ONLY masks the exact original word bounds (NEVER grows when typing!) */}
          <div className="pointer-events-none absolute inset-0">
            {pageAnnotations.map((ann) => {
              if (!ann.coverRect) return null;
              return (
                <div
                  key={`${ann.id}_cover`}
                  style={{
                    left: `${ann.coverRect.x * 100}%`,
                    top: `${ann.coverRect.y * 100}%`,
                    width: `${ann.coverRect.width * 100}%`,
                    height: `${ann.coverRect.height * 100}%`,
                    backgroundColor: ann.coverRect.color || "#ffffff",
                  }}
                  className="absolute"
                />
              );
            })}
          </div>

          {/* SVG Vector Layer (Freehand & Lines) */}
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full"
            viewBox={`0 0 ${canvasSize.width} ${canvasSize.height}`}
          >
            {renderAnnotations.map((ann) => {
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
                  <path
                    key={ann.id}
                    d={d}
                    fill="none"
                    stroke={ann.color}
                    strokeWidth={ann.strokeWidth * props.zoom}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={ann.opacity}
                  />
                );
              }
              if (ann.kind === "line") {
                return (
                  <line
                    key={ann.id}
                    x1={ann.x * canvasSize.width}
                    y1={ann.y * canvasSize.height}
                    x2={(ann.x + ann.width) * canvasSize.width}
                    y2={(ann.y + ann.height) * canvasSize.height}
                    stroke={ann.color}
                    strokeWidth={ann.strokeWidth * props.zoom}
                    strokeLinecap="round"
                    opacity={ann.opacity}
                  />
                );
              }
              return null;
            })}
          </svg>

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
            {/* Clickable Existing Text Layer — calm subtle underline guide, highlights softly on hover */}
            {showDirectTextTargets &&
              detectedBlocks.map((block) => {
                if (editedSourceIds.has(block.id)) return null;
                const isSearchMatch = matchedBlockIds.has(block.id);
                return (
                  <button
                    key={block.id}
                    type="button"
                    title="Klik untuk mengedit teks ini (mempertahankan font asli file)"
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
                          ? "border-b border-dashed border-blue-400/35 bg-transparent hover:border hover:border-solid hover:border-[#2b579a]/70 hover:bg-blue-500/[0.07]"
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
                const hasNewlines = ann.text.includes("\n");
                const fontPx = ann.fontSize * props.zoom * BASE_PDF_SCALE;
                const cssFont = resolveCssFontStack(ann.fontFamily, ann.displayFont);

                return (
                  <div
                    key={ann.id}
                    style={{
                      ...style,
                      // 100% transparent unless user explicitly enables optional fillColor!
                      backgroundColor: ann.fillColor || "transparent",
                      opacity: ann.opacity,
                    }}
                    onPointerDown={(e) => {
                      const tag = (e.target as HTMLElement).tagName;
                      if (tag === "TEXTAREA" || tag === "INPUT") {
                        e.stopPropagation();
                        props.onSelectAnnotation(ann.id);
                        return;
                      }
                      startMove(e, ann);
                    }}
                    className={`group absolute rounded-[2px] ${
                      isSelected
                        ? "z-20 ring-1 ring-[#2b579a]/80"
                        : "z-10 hover:ring-1 hover:ring-blue-400/60"
                    }`}
                  >
                    {isSelected && (
                      <div
                        onPointerDown={(e) => e.stopPropagation()}
                        className="absolute -top-6 left-0 flex items-center gap-1 rounded-md bg-[#2b579a]/95 px-1.5 py-0.5 text-[10px] font-medium text-white shadow whitespace-nowrap"
                      >
                        <span
                          onPointerDown={(e) => startMove(e, ann)}
                          className="cursor-move px-0.5 select-none"
                        >
                          Geser
                        </span>
                        {ann.sourceBlockId && (
                          <>
                            <span className="text-white/35">|</span>
                            <button
                              type="button"
                              title={
                                ann.coverRect
                                  ? "Hilangkan penutup teks asli (jadikan teks transparan saja)"
                                  : "Tutup teks asli di belakangnya"
                              }
                              onClick={() => {
                                if (ann.coverRect) {
                                  props.onUpdateAnnotation(ann.id, { coverRect: undefined });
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
                              className="inline-flex items-center gap-0.5 rounded px-1 hover:bg-white/20"
                            >
                              <Layers className="h-2.5 w-2.5" />
                              {ann.coverRect ? "Tutup: Ya" : "Tutup: Tidak"}
                            </button>
                          </>
                        )}
                        <span className="text-white/35">|</span>
                        <button
                          type="button"
                          title={
                            ann.sourceBlockId
                              ? "Batalkan edit & kembalikan teks PDF asli"
                              : "Hapus kotak teks ini"
                          }
                          onClick={() => props.onDeleteAnnotation(ann.id)}
                          className="inline-flex items-center gap-0.5 rounded px-1 hover:bg-white/20"
                        >
                          {ann.sourceBlockId ? (
                            <>
                              <RotateCcw className="h-2.5 w-2.5" /> Asli
                            </>
                          ) : (
                            <>
                              <Trash2 className="h-2.5 w-2.5" /> Hapus
                            </>
                          )}
                        </button>
                      </div>
                    )}

                    {/* Pure transparent inline text input — expands horizontally without any white box! */}
                    {!hasNewlines ? (
                      <input
                        type="text"
                        autoFocus={focusId === ann.id}
                        onFocus={() => setFocusId(null)}
                        value={ann.text}
                        placeholder="Ketik teks..."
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
                              height: Math.min(1 - ann.y, ann.height * 2),
                            });
                          } else if (e.key === "Enter") {
                            e.preventDefault();
                            props.onSelectAnnotation(null);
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
                        className="block h-full w-full border-0 bg-transparent p-0 m-0 outline-none placeholder:text-[10px] placeholder:italic placeholder:text-slate-400"
                      />
                    ) : (
                      <textarea
                        autoFocus={focusId === ann.id}
                        onFocus={() => setFocusId(null)}
                        value={ann.text}
                        onChange={(e) => props.onUpdateAnnotation(ann.id, { text: e.target.value })}
                        style={{
                          fontFamily: cssFont,
                          fontSize: `${fontPx}px`,
                          fontWeight: ann.bold ? 700 : 400,
                          fontStyle: ann.italic ? "italic" : "normal",
                          textDecoration: ann.underline ? "underline" : "none",
                          textAlign: ann.align ?? "left",
                          color: ann.color,
                          lineHeight: 1.15,
                        }}
                        className="h-full w-full resize-none overflow-hidden bg-transparent px-0 outline-none"
                      />
                    )}

                    {isSelected && (
                      <div
                        onPointerDown={(e) => startResize(e, ann)}
                        title="Tarik untuk mengubah ukuran kotak"
                        className="absolute -right-1.5 -bottom-1.5 h-2.5 w-2.5 cursor-nwse-resize rounded-full border border-white bg-[#2b579a] shadow"
                      />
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
          Teks editan transparan &amp; mengikuti font asli file • Enter untuk selesai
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
