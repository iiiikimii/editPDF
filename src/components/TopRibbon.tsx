"use client";

import React, { useRef } from "react";
import {
  ArrowDownToLine,
  ArrowUp,
  ArrowDown,
  CopyPlus,
  Download,
  Eraser,
  EyeOff,
  FileCode2,
  FileDown,
  FileImage,
  FilePlus,
  FileSpreadsheet,
  FileText,
  FileUp,
  Highlighter,
  ImagePlus,
  Layers,
  Minimize2,
  Minus,
  Moon,
  MousePointer2,
  PenTool,
  Pencil,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  Scissors,
  Square,
  Stamp,
  StickyNote,
  Sun,
  Trash2,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

import type { EditorMode, EditorTool, RibbonTab } from "@/types/editor";

interface TopRibbonProps {
  docName: string;
  onRenameDoc: (name: string) => void;
  engineLabel: string;
  mode: EditorMode;
  onModeChange: (mode: EditorMode) => void;
  activeTab: RibbonTab;
  onTabChange: (tab: RibbonTab) => void;
  activeTool: EditorTool;
  onToolChange: (tool: EditorTool) => void;
  zoom: number;
  onZoomChange: (zoom: number) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  pendingCount: number;
  busyLabel: string | null;
  darkMode: boolean;
  onToggleDark: () => void;
  onNewBlankPdf: () => void;
  onNewWordDoc: () => void;
  onUploadFiles: (files: FileList | null) => void;
  onInsertImageFile: (file: File) => void;
  onBurnAnnotations: () => void;
  onDownloadPdf: () => void;
  onExportDocx: () => void;
  onExportMarkdown: () => void;
  onExportPagePng: () => void;
  onRotatePage: (deg: number) => void;
  onInsertBlankPage: () => void;
  onDuplicatePage: () => void;
  onDeletePage: () => void;
  onMovePage: (dir: -1 | 1) => void;
  onOpenMerge: () => void;
  onOpenSplit: () => void;
  onOpenWatermark: () => void;
  onOpenSignature: () => void;
  onCompressPdf: () => void;
  onStampApproved: () => void;
}

const TABS: Array<{ id: RibbonTab; label: string }> = [
  { id: "home", label: "Home" },
  { id: "edit", label: "Edit PDF" },
  { id: "annotate", label: "Annotate" },
  { id: "pages", label: "Pages" },
  { id: "convert", label: "Import / Export" },
  { id: "sign", label: "Sign & Protect" },
];

function RibbonButton({
  icon: Icon,
  label,
  active,
  disabled,
  accent,
  onClick,
  title,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  active?: boolean;
  disabled?: boolean;
  accent?: boolean;
  onClick: () => void;
  title?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={title ?? label}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition select-none whitespace-nowrap disabled:opacity-40 ${
        accent
          ? "bg-indigo-600 text-white shadow-xs hover:bg-indigo-700"
          : active
            ? "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200 dark:bg-indigo-500/20 dark:text-indigo-300 dark:ring-indigo-500/40"
            : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
      }`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span>{label}</span>
    </button>
  );
}

export function TopRibbon(props: TopRibbonProps) {
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const selectPdfTool = (tool: EditorTool) => {
    if (props.mode !== "pdf") props.onModeChange("pdf");
    props.onToolChange(tool);
  };

  return (
    <header className="z-30 flex flex-col border-b border-slate-200 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95">
      {/* Row 1: Brand + Document Title + Mode Switcher + Global Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-3.5 py-2 dark:border-slate-800/80">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-teal-500 text-white shadow-sm">
              <FileText className="h-4 w-4" />
            </div>
            <div className="leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-bold tracking-tight">EditPDF</span>
                <span className="rounded-full bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700 ring-1 ring-teal-200/80 dark:bg-teal-500/15 dark:text-teal-300 dark:ring-teal-500/30">
                  {props.engineLabel}
                </span>
              </div>
              <p className="text-[10px] text-slate-400">Free Rust/WASM PDF Studio</p>
            </div>
          </div>

          <div className="hidden h-5 w-px bg-slate-200 sm:block dark:bg-slate-700" />

          <input
            value={props.docName}
            onChange={(e) => props.onRenameDoc(e.target.value)}
            aria-label="Document name"
            className="min-w-[140px] max-w-[260px] truncate rounded-lg border border-transparent bg-transparent px-2 py-1 text-sm font-medium text-slate-800 hover:border-slate-200 focus:border-indigo-400 focus:bg-slate-50 focus:outline-none dark:text-slate-100 dark:hover:border-slate-700 dark:focus:bg-slate-800"
          />
        </div>

        {/* Mode Switcher: Acrobat PDF Canvas vs Word-Like Document Studio */}
        <div className="flex items-center rounded-xl bg-slate-100 p-0.5 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => props.onModeChange("pdf")}
            className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
              props.mode === "pdf"
                ? "bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-400"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-300"
            }`}
          >
            PDF Canvas
          </button>
          <button
            type="button"
            onClick={() => props.onModeChange("document")}
            className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
              props.mode === "document"
                ? "bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-400"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-300"
            }`}
          >
            Word Studio
          </button>
        </div>

        {/* Quick Global Actions */}
        <div className="flex items-center gap-1.5">
          {props.busyLabel && (
            <span className="mr-1 inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] font-medium text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
              <span className="h-2 w-2 animate-ping rounded-full bg-indigo-500" />
              {props.busyLabel}
            </span>
          )}

          <button
            type="button"
            disabled={!props.canUndo}
            onClick={props.onUndo}
            title="Undo (Ctrl+Z)"
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={!props.canRedo}
            onClick={props.onRedo}
            title="Redo (Ctrl+Y)"
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Redo2 className="h-4 w-4" />
          </button>

          {props.pendingCount > 0 && props.mode === "pdf" && (
            <button
              type="button"
              onClick={props.onBurnAnnotations}
              title="Commit all canvas edits into the PDF stream via Rust/WASM"
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-teal-700"
            >
              <Save className="h-3.5 w-3.5" />
              Apply Edits ({props.pendingCount})
            </button>
          )}

          <button
            type="button"
            onClick={props.onDownloadPdf}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
          >
            <Download className="h-3.5 w-3.5" />
            Export PDF
          </button>

          <button
            type="button"
            onClick={props.onToggleDark}
            title={props.darkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {props.darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Row 2: Ribbon Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-100 px-3 pt-1 dark:border-slate-800/80">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => props.onTabChange(tab.id)}
            className={`relative px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap ${
              props.activeTab === tab.id
                ? "text-indigo-600 dark:text-indigo-400"
                : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            {tab.label}
            {props.activeTab === tab.id && (
              <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-indigo-600 dark:bg-indigo-400" />
            )}
          </button>
        ))}
      </div>

      {/* Row 3: Contextual Ribbon Controls */}
      <div className="flex items-center gap-1.5 overflow-x-auto bg-slate-50/70 px-3 py-1.5 dark:bg-slate-900/60">
        {props.activeTab === "home" && (
          <>
            <RibbonButton icon={FilePlus} label="New Blank PDF" onClick={props.onNewBlankPdf} />
            <RibbonButton icon={FileSpreadsheet} label="New Word Doc" onClick={props.onNewWordDoc} />
            <RibbonButton
              icon={FileUp}
              label="Upload File"
              accent
              onClick={() => uploadInputRef.current?.click()}
              title="Upload PDF, Word (.docx), Image, or Markdown"
            />
            <div className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" />
            <RibbonButton icon={Layers} label="Merge PDFs" onClick={props.onOpenMerge} />
            <RibbonButton icon={Scissors} label="Split / Extract" onClick={props.onOpenSplit} />
            <RibbonButton icon={Minimize2} label="Compress PDF" onClick={props.onCompressPdf} />
            <div className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" />
            <RibbonButton
              icon={ZoomOut}
              label={`${Math.round(props.zoom * 100)}%`}
              onClick={() => props.onZoomChange(Math.max(0.5, Number((props.zoom - 0.15).toFixed(2))))}
              title="Zoom out"
            />
            <RibbonButton
              icon={ZoomIn}
              label="Zoom In"
              onClick={() => props.onZoomChange(Math.min(2.5, Number((props.zoom + 0.15).toFixed(2))))}
            />
          </>
        )}

        {props.activeTab === "edit" && (
          <>
            <RibbonButton
              icon={MousePointer2}
              label="Select / Move"
              active={props.activeTool === "select"}
              onClick={() => selectPdfTool("select")}
            />
            <RibbonButton
              icon={Type}
              label="Add / Edit Text"
              active={props.activeTool === "text"}
              onClick={() => selectPdfTool("text")}
              title="Click anywhere on the PDF to add or replace text"
            />
            <RibbonButton
              icon={Eraser}
              label="Whiteout"
              active={props.activeTool === "whiteout"}
              onClick={() => selectPdfTool("whiteout")}
              title="Cover existing PDF text cleanly with white box"
            />
            <RibbonButton
              icon={EyeOff}
              label="Redact"
              active={props.activeTool === "redact"}
              onClick={() => selectPdfTool("redact")}
              title="Permanently mask sensitive areas in black"
            />
            <RibbonButton
              icon={ImagePlus}
              label="Insert Image"
              onClick={() => imageInputRef.current?.click()}
            />
            <div className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" />
            <RibbonButton
              icon={FileText}
              label="Open Word Studio"
              active={props.mode === "document"}
              onClick={() => props.onModeChange("document")}
              title="Write and reflow like Microsoft Word, then render crisp PDF"
            />
          </>
        )}

        {props.activeTab === "annotate" && (
          <>
            <RibbonButton
              icon={MousePointer2}
              label="Select"
              active={props.activeTool === "select"}
              onClick={() => selectPdfTool("select")}
            />
            <RibbonButton
              icon={Highlighter}
              label="Highlight"
              active={props.activeTool === "highlight"}
              onClick={() => selectPdfTool("highlight")}
            />
            <RibbonButton
              icon={Pencil}
              label="Freehand Draw"
              active={props.activeTool === "freehand"}
              onClick={() => selectPdfTool("freehand")}
            />
            <RibbonButton
              icon={Square}
              label="Rectangle"
              active={props.activeTool === "rect"}
              onClick={() => selectPdfTool("rect")}
            />
            <RibbonButton
              icon={Minus}
              label="Line"
              active={props.activeTool === "line"}
              onClick={() => selectPdfTool("line")}
            />
            <RibbonButton
              icon={StickyNote}
              label="Sticky Note"
              active={props.activeTool === "note"}
              onClick={() => selectPdfTool("note")}
            />
          </>
        )}

        {props.activeTab === "pages" && (
          <>
            <RibbonButton icon={RotateCcw} label="Rotate Left" onClick={() => props.onRotatePage(-90)} />
            <RibbonButton icon={RotateCw} label="Rotate Right" onClick={() => props.onRotatePage(90)} />
            <div className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" />
            <RibbonButton icon={FilePlus} label="Insert Blank Page" onClick={props.onInsertBlankPage} />
            <RibbonButton icon={CopyPlus} label="Duplicate Page" onClick={props.onDuplicatePage} />
            <RibbonButton icon={ArrowUp} label="Move Up" onClick={() => props.onMovePage(-1)} />
            <RibbonButton icon={ArrowDown} label="Move Down" onClick={() => props.onMovePage(1)} />
            <div className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" />
            <RibbonButton icon={Scissors} label="Extract Pages" onClick={props.onOpenSplit} />
            <RibbonButton icon={Trash2} label="Delete Page" onClick={props.onDeletePage} />
          </>
        )}

        {props.activeTab === "convert" && (
          <>
            <RibbonButton
              icon={FileUp}
              label="Word (.docx) → PDF"
              accent
              onClick={() => uploadInputRef.current?.click()}
            />
            <RibbonButton
              icon={ImagePlus}
              label="Image → PDF"
              onClick={() => uploadInputRef.current?.click()}
            />
            <div className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" />
            <RibbonButton icon={FileDown} label="PDF → Word (.docx)" onClick={props.onExportDocx} />
            <RibbonButton icon={FileCode2} label="PDF → Markdown (.md)" onClick={props.onExportMarkdown} />
            <RibbonButton icon={FileImage} label="Page → PNG" onClick={props.onExportPagePng} />
            <RibbonButton icon={ArrowDownToLine} label="Download PDF" onClick={props.onDownloadPdf} />
          </>
        )}

        {props.activeTab === "sign" && (
          <>
            <RibbonButton
              icon={PenTool}
              label="Add Signature"
              accent
              onClick={props.onOpenSignature}
            />
            <RibbonButton icon={Stamp} label="Approved Stamp" onClick={props.onStampApproved} />
            <RibbonButton icon={Stamp} label="Watermark All Pages" onClick={props.onOpenWatermark} />
            <div className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" />
            <RibbonButton
              icon={EyeOff}
              label="Redact Area"
              active={props.activeTool === "redact"}
              onClick={() => selectPdfTool("redact")}
            />
            <RibbonButton icon={Minimize2} label="Optimize & Compress" onClick={props.onCompressPdf} />
          </>
        )}
      </div>

      {/* Hidden file inputs */}
      <input
        ref={uploadInputRef}
        type="file"
        multiple
        accept=".pdf,.docx,.md,.markdown,.txt,image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          props.onUploadFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) props.onInsertImageFile(f);
          e.target.value = "";
        }}
      />
    </header>
  );
}
