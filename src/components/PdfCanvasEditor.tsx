"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  MessageSquare,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

import type { CanvasAnnotation, EditorTool, Point } from "@/types/editor";

interface PdfCanvasEditorProps {
  pdfBytes: Uint8Array;
  currentPage: number;
  pageCount: number;
  zoom: number;
  activeTool: EditorTool;
  annotations: CanvasAnnotation[];
  selectedId: string | null;
  toolDefaults: {
    fontFamily: "Helvetica" | "Times-Roman" | "Courier";
    fontSize: number;
    color: string;
    fillColor: string;
    opacity: number;
    strokeWidth: number;
    bold: boolean;
    italic: boolean;
  };
  onPageChange: (page: number) => void;
  onZoomChange: (zoom: number) => void;
  onSelectAnnotation: (id: string | null) => void;
  onAddAnnotation: (ann: CanvasAnnotation) => void;
  onUpdateAnnotation: (id: string, patch: Partial<CanvasAnnotation>) => void;
  onRegisterPngExporter?: (fn: () => string | null) => void;
}

function makeAnnId(): string {
  return `ann_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function cssFontFamily(fam: CanvasAnnotation["fontFamily"]): string {
  if (fam === "Times-Roman") return 'Georgia, "Times New Roman", serif';
  if (fam === "Courier") return '"Courier New", ui-monospace, monospace';
  return 'Inter, -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif';
}

export function PdfCanvasEditor(props: PdfCanvasEditorProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 595, height: 842 });
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [readingTint, setReadingTint] = useState(false);

  // Interactive drawing / dragging states
  const [draftAnn, setDraftAnn] = useState<CanvasAnnotation | null>(null);
  const dragStateRef = useRef<{
    mode: "draw" | "move" | "resize";
    id?: string;
    startNorm: Point;
    origRect?: { x: number; y: number; width: number; height: number };
  } | null>(null);

  // Register PNG exporter for the active page canvas
  useEffect(() => {
    if (!props.onRegisterPngExporter) return;
    props.onRegisterPngExporter(() => {
      const c = canvasRef.current;
      return c ? c.toDataURL("image/png") : null;
    });
  }, [props]);

  // Render active PDF page with cancellation guard (low RAM, prevents swap thrashing)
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

        const baseScale = 1.25 * props.zoom;
        const viewport = page.getViewport({ scale: baseScale });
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

        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const task = page.render({ canvasContext: ctx, viewport });
        renderTask = task;
        await task.promise;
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

  const pageAnnotations = props.annotations.filter((a) => a.page === props.currentPage);

  const handleOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.target !== overlayRef.current) return;
    const pt = toNorm(e.clientX, e.clientY);

    if (props.activeTool === "select") {
      props.onSelectAnnotation(null);
      return;
    }

    if (props.activeTool === "text") {
      const id = makeAnnId();
      props.onAddAnnotation({
        id,
        page: props.currentPage,
        kind: "text",
        x: Math.min(0.75, pt.x),
        y: Math.min(0.92, pt.y),
        width: 0.28,
        height: 0.06,
        text: "Type text here...",
        fontFamily: props.toolDefaults.fontFamily,
        fontSize: props.toolDefaults.fontSize,
        bold: props.toolDefaults.bold,
        italic: props.toolDefaults.italic,
        color: props.toolDefaults.color,
        fillColor: props.toolDefaults.fillColor,
        opacity: 1,
        strokeWidth: 1,
        points: [],
      });
      props.onSelectAnnotation(id);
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
        text: "Add reviewer comment...",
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

    // Drag-to-draw tools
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
        height: Math.max(0.02, Math.min(1 - drag.origRect.y, drag.origRect.height + dy)),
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

  const renderAnnotations = [...pageAnnotations, ...(draftAnn ? [draftAnn] : [])];

  return (
    <div className="relative flex flex-1 flex-col overflow-hidden bg-[#eef1f6] dark:bg-[#0b1120]">
      {/* Scrollable Page Viewport */}
      <div className="flex flex-1 items-start justify-center overflow-auto p-6 pb-20 sm:p-10 sm:pb-24">
        <div
          className="relative rounded-md bg-white shadow-[0_12px_40px_-10px_rgba(15,23,42,0.22)] ring-1 ring-slate-200/80 transition-shadow dark:ring-slate-700"
          style={{ width: canvasSize.width, height: canvasSize.height }}
        >
          <canvas
            ref={canvasRef}
            className="block rounded-md"
            style={{
              filter: readingTint ? "sepia(0.14) brightness(0.97)" : undefined,
            }}
          />

          {rendering && (
            <div className="pointer-events-none absolute top-3 right-3 rounded-full bg-slate-900/75 px-2.5 py-1 text-[11px] font-medium text-white">
              Rendering...
            </div>
          )}

          {renderError && (
            <div className="absolute inset-4 flex items-center justify-center rounded-xl border border-rose-200 bg-rose-50/95 p-4 text-center text-xs text-rose-700">
              Could not render page preview: {renderError}
            </div>
          )}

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

          {/* Interactive DOM Overlay Layer */}
          <div
            ref={overlayRef}
            onPointerDown={handleOverlayPointerDown}
            onPointerMove={handleOverlayPointerMove}
            onPointerUp={handleOverlayPointerUp}
            className={`absolute inset-0 touch-none ${
              props.activeTool === "select"
                ? "cursor-default"
                : props.activeTool === "text"
                  ? "cursor-text"
                  : "cursor-crosshair"
            }`}
          >
            {renderAnnotations.map((ann) => {
              if (ann.kind === "freehand" || ann.kind === "line") return null;
              const isSelected = ann.id === props.selectedId;
              const style: React.CSSProperties = {
                left: `${ann.x * 100}%`,
                top: `${ann.y * 100}%`,
                width: `${Math.max(ann.width, 0.02) * 100}%`,
                height: `${Math.max(ann.height, 0.02) * 100}%`,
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
                      isSelected ? "ring-2 ring-indigo-500 ring-offset-1" : ""
                    }`}
                  >
                    {isSelected && (
                      <div
                        onPointerDown={(e) => startResize(e, ann)}
                        className="absolute -right-1.5 -bottom-1.5 h-3 w-3 cursor-nwse-resize rounded-full border-2 border-white bg-indigo-600 shadow"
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
                    className={`absolute ${isSelected ? "ring-2 ring-indigo-500 ring-offset-1" : ""}`}
                  >
                    {isSelected && (
                      <div
                        onPointerDown={(e) => startResize(e, ann)}
                        className="absolute -right-1.5 -bottom-1.5 h-3 w-3 cursor-nwse-resize rounded-full border-2 border-white bg-indigo-600 shadow"
                      />
                    )}
                  </div>
                );
              }

              if (ann.kind === "text") {
                return (
                  <div
                    key={ann.id}
                    style={{
                      ...style,
                      minHeight: 24,
                      backgroundColor: ann.fillColor || "transparent",
                      opacity: ann.opacity,
                    }}
                    onPointerDown={(e) => {
                      if ((e.target as HTMLElement).tagName === "TEXTAREA") {
                        e.stopPropagation();
                        props.onSelectAnnotation(ann.id);
                        return;
                      }
                      startMove(e, ann);
                    }}
                    className={`group absolute rounded-xs p-0.5 ${
                      isSelected
                        ? "ring-2 ring-indigo-500"
                        : "hover:ring-1 hover:ring-indigo-300"
                    }`}
                  >
                    {isSelected && (
                      <div
                        onPointerDown={(e) => startMove(e, ann)}
                        className="absolute -top-5 left-0 cursor-move rounded-t bg-indigo-600 px-1.5 py-0.5 text-[10px] font-medium text-white shadow"
                      >
                        Drag
                      </div>
                    )}
                    <textarea
                      value={ann.text}
                      onChange={(e) => props.onUpdateAnnotation(ann.id, { text: e.target.value })}
                      style={{
                        fontFamily: cssFontFamily(ann.fontFamily),
                        fontSize: `${ann.fontSize * props.zoom * 1.1}px`,
                        fontWeight: ann.bold ? 700 : 400,
                        fontStyle: ann.italic ? "italic" : "normal",
                        color: ann.color,
                      }}
                      className="h-full w-full resize-none bg-transparent leading-snug outline-none"
                    />
                    {isSelected && (
                      <div
                        onPointerDown={(e) => startResize(e, ann)}
                        className="absolute -right-1.5 -bottom-1.5 h-3 w-3 cursor-nwse-resize rounded-full border-2 border-white bg-indigo-600 shadow"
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
                        isSelected ? "ring-indigo-600" : "ring-white"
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
                      isSelected ? "ring-2 ring-indigo-500 ring-offset-1" : "hover:ring-1 hover:ring-indigo-300"
                    }`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={ann.imageDataUrl}
                      alt="Placed graphic"
                      draggable={false}
                      className="h-full w-full object-contain pointer-events-none select-none"
                    />
                    {isSelected && (
                      <div
                        onPointerDown={(e) => startResize(e, ann)}
                        className="absolute -right-1.5 -bottom-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-full border-2 border-white bg-indigo-600 shadow"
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

      {/* Floating Bottom Navigation & Zoom Pill */}
      <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-4">
        <div className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-slate-200/90 bg-white/95 px-3 py-1.5 text-xs shadow-lg backdrop-blur-md dark:border-slate-700 dark:bg-slate-900/95">
          <button
            type="button"
            disabled={props.currentPage <= 1}
            onClick={() => props.onPageChange(props.currentPage - 1)}
            className="rounded-lg p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="font-medium tabular-nums">
            Page {props.currentPage} / {Math.max(1, props.pageCount)}
          </span>
          <button
            type="button"
            disabled={props.currentPage >= props.pageCount}
            onClick={() => props.onPageChange(props.currentPage + 1)}
            className="rounded-lg p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          <div className="mx-1 h-4 w-px bg-slate-200 dark:bg-slate-700" />

          <button
            type="button"
            onClick={() => props.onZoomChange(Math.max(0.5, Number((props.zoom - 0.15).toFixed(2))))}
            className="rounded-lg p-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => props.onZoomChange(1)}
            title="Reset zoom to 100%"
            className="min-w-[44px] rounded-md px-1.5 py-0.5 font-semibold tabular-nums hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {Math.round(props.zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => props.onZoomChange(Math.min(2.5, Number((props.zoom + 0.15).toFixed(2))))}
            className="rounded-lg p-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>

          <div className="mx-1 h-4 w-px bg-slate-200 dark:bg-slate-700" />

          <button
            type="button"
            onClick={() => setReadingTint((v) => !v)}
            title="Toggle warm reading paper tint"
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 font-medium transition ${
              readingTint
                ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                : "text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            Comfort Tint
          </button>
        </div>
      </div>
    </div>
  );
}
