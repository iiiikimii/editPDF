"use client";

import React, { useEffect, useState } from "react";
import {
  Bold,
  Copy,
  Info,
  Italic,
  Layers,
  Save,
  Sliders,
  Trash2,
} from "lucide-react";

import type { CanvasAnnotation, PdfInfo, PdfMetadata } from "@/types/editor";

interface InspectorPanelProps {
  selectedAnnotation: CanvasAnnotation | null;
  onUpdateAnnotation: (id: string, patch: Partial<CanvasAnnotation>) => void;
  onDuplicateAnnotation: (id: string) => void;
  onDeleteAnnotation: (id: string) => void;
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
  onChangeDefaults: (patch: Partial<InspectorPanelProps["toolDefaults"]>) => void;
  pdfInfo: PdfInfo | null;
  onSaveMetadata: (meta: PdfMetadata) => void;
  pendingCount: number;
  onBurnAnnotations: () => void;
}

const SWATCHES = ["#0f172a", "#4f46e5", "#0d9488", "#dc2626", "#d97706", "#fde047", "#ffffff"];

export function InspectorPanel(props: InspectorPanelProps) {
  const [metaDraft, setMetaDraft] = useState<PdfMetadata>({
    title: "",
    author: "",
    subject: "",
    keywords: "",
    creator: "EditPDF Studio",
  });

  useEffect(() => {
    if (props.pdfInfo?.metadata) {
      setMetaDraft(props.pdfInfo.metadata);
    }
  }, [props.pdfInfo]);

  const ann = props.selectedAnnotation;

  return (
    <aside className="hidden w-72 shrink-0 flex-col border-l border-slate-200 bg-white xl:flex dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <Sliders className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
          {ann ? `Selected: ${ann.kind}` : "Properties & Metadata"}
        </h2>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        {ann ? (
          <>
            {(ann.kind === "text" || ann.kind === "note") && (
              <div className="space-y-2">
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Content
                </label>
                <textarea
                  rows={4}
                  value={ann.text}
                  onChange={(e) => props.onUpdateAnnotation(ann.id, { text: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            )}

            {ann.kind === "text" && (
              <div className="space-y-3">
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Typography
                </label>
                <select
                  value={ann.fontFamily}
                  onChange={(e) =>
                    props.onUpdateAnnotation(ann.id, {
                      fontFamily: e.target.value as CanvasAnnotation["fontFamily"],
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="Helvetica">Helvetica (Sans-serif)</option>
                  <option value="Times-Roman">Times Roman (Serif)</option>
                  <option value="Courier">Courier (Monospace)</option>
                </select>

                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={8}
                    max={72}
                    value={ann.fontSize}
                    onChange={(e) =>
                      props.onUpdateAnnotation(ann.id, { fontSize: Number(e.target.value) || 12 })
                    }
                    className="w-20 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <button
                    type="button"
                    onClick={() => props.onUpdateAnnotation(ann.id, { bold: !ann.bold })}
                    className={`rounded-lg border p-1.5 ${
                      ann.bold
                        ? "border-indigo-500 bg-indigo-50 text-indigo-600 dark:bg-indigo-500/20"
                        : "border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300"
                    }`}
                  >
                    <Bold className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => props.onUpdateAnnotation(ann.id, { italic: !ann.italic })}
                    className={`rounded-lg border p-1.5 ${
                      ann.italic
                        ? "border-indigo-500 bg-indigo-50 text-indigo-600 dark:bg-indigo-500/20"
                        : "border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300"
                    }`}
                  >
                    <Italic className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Color & Opacity */}
            <div className="space-y-3">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Color & Opacity
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                {SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => props.onUpdateAnnotation(ann.id, { color: c })}
                    className={`h-6 w-6 rounded-full border transition ${
                      ann.color.toLowerCase() === c
                        ? "scale-110 ring-2 ring-indigo-500 ring-offset-1"
                        : "border-slate-300 dark:border-slate-600"
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
                <input
                  type="color"
                  value={ann.color}
                  onChange={(e) => props.onUpdateAnnotation(ann.id, { color: e.target.value })}
                  className="h-6 w-7 cursor-pointer rounded border border-slate-200 bg-transparent"
                />
              </div>

              {(ann.kind === "text" || ann.kind === "rect") && (
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-500">Background Fill</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => props.onUpdateAnnotation(ann.id, { fillColor: "" })}
                      className={`rounded px-2 py-0.5 text-[11px] ${
                        !ann.fillColor
                          ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300"
                          : "bg-slate-100 text-slate-500 dark:bg-slate-800"
                      }`}
                    >
                      None
                    </button>
                    <button
                      type="button"
                      onClick={() => props.onUpdateAnnotation(ann.id, { fillColor: "#ffffff" })}
                      className={`rounded px-2 py-0.5 text-[11px] ${
                        ann.fillColor === "#ffffff"
                          ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300"
                          : "bg-slate-100 text-slate-500 dark:bg-slate-800"
                      }`}
                    >
                      White Cover
                    </button>
                  </div>
                </div>
              )}

              <div>
                <div className="mb-1 flex justify-between text-xs text-slate-500">
                  <span>Opacity</span>
                  <span>{Math.round(ann.opacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.15}
                  max={1}
                  step={0.05}
                  value={ann.opacity}
                  onChange={(e) =>
                    props.onUpdateAnnotation(ann.id, { opacity: Number(e.target.value) })
                  }
                  className="w-full accent-indigo-600"
                />
              </div>

              {(ann.kind === "rect" || ann.kind === "line" || ann.kind === "freehand") && (
                <div>
                  <div className="mb-1 flex justify-between text-xs text-slate-500">
                    <span>Stroke Width</span>
                    <span>{ann.strokeWidth}px</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    step={0.5}
                    value={ann.strokeWidth}
                    onChange={(e) =>
                      props.onUpdateAnnotation(ann.id, { strokeWidth: Number(e.target.value) })
                    }
                    className="w-full accent-indigo-600"
                  />
                </div>
              )}
            </div>

            <div className="flex gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => props.onDuplicateAnnotation(ann.id)}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 py-2 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                <Copy className="h-3.5 w-3.5" /> Duplicate
              </button>
              <button
                type="button"
                onClick={() => props.onDeleteAnnotation(ann.id)}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-50 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-100 dark:bg-rose-500/15 dark:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </button>
            </div>
          </>
        ) : (
          <>
            {/* Tool Defaults */}
            <div className="space-y-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <Layers className="h-3.5 w-3.5" />
                Active Tool Style
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => props.onChangeDefaults({ color: c })}
                    className={`h-6 w-6 rounded-full border transition ${
                      props.toolDefaults.color.toLowerCase() === c
                        ? "scale-110 ring-2 ring-indigo-500 ring-offset-1"
                        : "border-slate-300 dark:border-slate-600"
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-500">Font Size</label>
                  <input
                    type="number"
                    min={8}
                    max={72}
                    value={props.toolDefaults.fontSize}
                    onChange={(e) =>
                      props.onChangeDefaults({ fontSize: Number(e.target.value) || 14 })
                    }
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-500">Stroke</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={props.toolDefaults.strokeWidth}
                    onChange={(e) =>
                      props.onChangeDefaults({ strokeWidth: Number(e.target.value) || 2 })
                    }
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
            </div>

            {/* Pending Edits Banner */}
            {props.pendingCount > 0 && (
              <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3 dark:border-teal-500/30 dark:bg-teal-500/10">
                <p className="text-xs font-semibold text-teal-800 dark:text-teal-300">
                  {props.pendingCount} unflattened canvas edit{props.pendingCount === 1 ? "" : "s"}
                </p>
                <p className="mt-0.5 text-[11px] text-teal-700/80 dark:text-teal-300/80">
                  Edits stay movable until you burn them into the PDF stream or export.
                </p>
                <button
                  type="button"
                  onClick={props.onBurnAnnotations}
                  className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                >
                  <Save className="h-3.5 w-3.5" /> Burn Edits via Rust/WASM
                </button>
              </div>
            )}

            {/* PDF Metadata */}
            <div className="space-y-2.5 border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <Info className="h-3.5 w-3.5" />
                PDF Document Info
              </div>

              {props.pdfInfo && (
                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-50 p-2.5 text-[11px] dark:bg-slate-800/60">
                  <div>
                    <span className="text-slate-400">Pages:</span>{" "}
                    <span className="font-semibold">{props.pdfInfo.pageCount}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">PDF:</span>{" "}
                    <span className="font-semibold">v{props.pdfInfo.version}</span>
                  </div>
                </div>
              )}

              {(["title", "author", "subject", "keywords"] as const).map((field) => (
                <div key={field}>
                  <label className="mb-0.5 block text-[11px] capitalize text-slate-500">
                    {field}
                  </label>
                  <input
                    value={metaDraft[field]}
                    onChange={(e) => setMetaDraft((m) => ({ ...m, [field]: e.target.value }))}
                    placeholder={`Document ${field}...`}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              ))}

              <button
                type="button"
                onClick={() => props.onSaveMetadata(metaDraft)}
                className="w-full rounded-xl border border-indigo-200 bg-indigo-50 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300"
              >
                Save PDF Metadata
              </button>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
