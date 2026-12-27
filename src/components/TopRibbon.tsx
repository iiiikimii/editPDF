"use client";

import React, { useRef } from "react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Bold,
  CopyPlus,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FileCode2,
  FileDown,
  FileImage,
  FilePlus,
  FileText,
  FileUp,
  Highlighter,
  ImagePlus,
  Italic,
  Layers,
  Minimize2,
  Minus,
  Moon,
  MousePointerClick,
  PanelLeft,
  PenTool,
  Pencil,
  Printer,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  Scissors,
  Search,
  Sparkles,
  Square,
  Stamp,
  StickyNote,
  Sun,
  Trash2,
  Type,
  Underline,
  Undo2,
} from "lucide-react";

import type {
  CanvasAnnotation,
  DocumentFontProfile,
  EditorMode,
  EditorTool,
  RibbonTab,
  TextAlign,
} from "@/types/editor";
import { FONT_PRESETS, resolvePdfFamilyFromDisplay } from "@/lib/pdf/text-extractor";

interface TopRibbonProps {
  docName: string;
  onRenameDoc: (name: string) => void;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  mode: EditorMode;
  onModeChange: (mode: EditorMode) => void;
  activeTab: RibbonTab;
  onTabChange: (tab: RibbonTab) => void;
  activeTool: EditorTool;
  onToolChange: (tool: EditorTool) => void;
  showGuides: boolean;
  onToggleGuides: () => void;
  findOpen: boolean;
  onToggleFind: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  pendingCount: number;
  savedSigCount: number;
  busyLabel: string | null;
  darkMode: boolean;
  onToggleDark: () => void;
  fontProfile: DocumentFontProfile | null;
  selectedAnnotation: CanvasAnnotation | null;
  formatState: {
    fontFamily: "Helvetica" | "Times-Roman" | "Courier";
    displayFont: string;
    fontSize: number;
    bold: boolean;
    italic: boolean;
    underline: boolean;
    align: TextAlign;
    color: string;
    fillColor: string;
  };
  onFormatChange: (patch: Partial<TopRibbonProps["formatState"]>) => void;
  onApplyFontToAll: () => void;
  onDeleteSelected: () => void;
  onNewBlankPdf: () => void;
  onNewWordDoc: () => void;
  onOpenUploadModal: () => void;
  onInsertImageFile: (file: File) => void;
  onCommitEdits: () => void;
  onDownloadPdf: () => void;
  onPrintPdf: () => void;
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

const BASE_FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48];
const QUICK_COLORS = ["#0f172a", "#2b579a", "#dc2626", "#0d9488", "#64748b"];
const TABS: Array<{ id: RibbonTab; label: string }> = [
  { id: "home", label: "Beranda" },
  { id: "insert", label: "Sisipkan" },
  { id: "pages", label: "Halaman" },
  { id: "convert", label: "Konversi" },
];

function RibbonGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-between border-r border-slate-200 px-2.5 last:border-r-0 dark:border-slate-700/80">
      <div className="flex items-center gap-1">{children}</div>
      <span className="mt-1 text-[10px] font-medium tracking-wide text-slate-400 select-none">
        {label}
      </span>
    </div>
  );
}

function BigRibbonBtn({
  icon: Icon,
  label,
  active,
  primary,
  disabled,
  badge,
  onClick,
  title,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  active?: boolean;
  primary?: boolean;
  disabled?: boolean;
  badge?: number;
  onClick: () => void;
  title?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={title ?? label}
      onClick={onClick}
      className={`relative flex min-w-[56px] flex-col items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition select-none disabled:opacity-35 ${
        primary
          ? "bg-[#2b579a] text-white shadow-xs hover:bg-[#1e437a]"
          : active
            ? "bg-blue-50 text-[#1b5ebe] ring-1 ring-blue-300 dark:bg-blue-500/20 dark:text-blue-300 dark:ring-blue-500/40"
            : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
      }`}
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span className="leading-none whitespace-nowrap">{label}</span>
      {badge !== undefined && badge > 0 && (
        <span className="absolute -top-0.5 right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-teal-600 px-1 text-[9px] font-bold text-white">
          {badge}
        </span>
      )}
    </button>
  );
}

function SmallIconBtn({
  icon: Icon,
  active,
  disabled,
  onClick,
  title,
}: {
  icon: React.ComponentType<{ className?: string }>;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  title: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      onClick={onClick}
      className={`flex h-7 w-7 items-center justify-center rounded-md transition disabled:opacity-35 ${
        active
          ? "bg-blue-100 text-[#1b5ebe] ring-1 ring-blue-300 dark:bg-blue-500/25 dark:text-blue-300"
          : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
      }`}
    >
      <Icon className="h-3.5 w-3.5" />
    </button>
  );
}

export function TopRibbon(props: TopRibbonProps) {
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const pickPdfTool = (tool: EditorTool) => {
    if (props.mode !== "pdf") props.onModeChange("pdf");
    props.onToolChange(tool);
  };

  const sizeOptions = Array.from(
    new Set([...BASE_FONT_SIZES, Math.round(props.formatState.fontSize)])
  ).sort((a, b) => a - b);

  // Include any custom detected displayFont from the uploaded PDF in the font dropdown
  const extraFonts = (props.fontProfile?.detectedFonts ?? []).filter(
    (name) => !FONT_PRESETS.some((p) => p.id.toLowerCase() === name.toLowerCase())
  );
  const activeDisplayFont = props.formatState.displayFont || "Arial";

  return (
    <header className="z-30 flex flex-col shadow-xs">
      {/* Row 1: Classic Microsoft Word Blue Title Bar */}
      <div className="flex h-11 items-center justify-between gap-2 bg-[#2b579a] px-2.5 text-white sm:gap-3 sm:px-3 dark:bg-[#1a365d]">
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={props.onToggleSidebar}
            title={props.sidebarOpen ? "Sembunyikan panel file" : "Tampilkan panel file"}
            className="rounded-md p-1.5 text-white/90 hover:bg-white/15"
          >
            <PanelLeft className="h-4 w-4" />
          </button>

          <div className="mx-1 flex items-center gap-1.5 select-none">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/favicon.svg"
              alt="EditPDF"
              className="h-6 w-6 rounded-md shadow-xs"
            />
            <span className="hidden text-sm font-semibold tracking-tight sm:inline">EditPDF</span>
          </div>

          <div className="mx-0.5 hidden h-4 w-px bg-white/25 sm:block" />

          <button
            type="button"
            disabled={!props.canUndo}
            onClick={props.onUndo}
            title="Urungkan / Undo (Ctrl+Z)"
            className="rounded-md p-1.5 text-white/90 hover:bg-white/15 disabled:opacity-35"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={!props.canRedo}
            onClick={props.onRedo}
            title="Ulangi / Redo (Ctrl+Y)"
            className="rounded-md p-1.5 text-white/90 hover:bg-white/15 disabled:opacity-35"
          >
            <Redo2 className="h-4 w-4" />
          </button>

          {props.pendingCount > 0 && props.mode === "pdf" && (
            <button
              type="button"
              onClick={props.onCommitEdits}
              title="Simpan permanen perubahan ke PDF (Ctrl+S)"
              className="ml-1 inline-flex items-center gap-1 rounded-md bg-white/15 px-2 py-1 text-xs font-medium text-white hover:bg-white/25"
            >
              <Save className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Simpan ({props.pendingCount})</span>
            </button>
          )}
        </div>

        {/* Center Wide Responsive Document Title */}
        <div className="flex min-w-0 flex-1 items-center justify-center">
          <input
            value={props.docName}
            onChange={(e) => props.onRenameDoc(e.target.value)}
            aria-label="Nama dokumen"
            className="w-full max-w-[420px] truncate rounded-md border border-transparent bg-white/10 px-3 py-1 text-center text-xs font-medium text-white placeholder-white/60 hover:bg-white/15 focus:border-white/50 focus:bg-white/20 focus:outline-none sm:text-sm"
          />
          {props.busyLabel && (
            <span className="ml-2 hidden shrink-0 items-center gap-1.5 rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-medium lg:inline-flex">
              <span className="h-1.5 w-1.5 animate-ping rounded-full bg-white" />
              {props.busyLabel}
            </span>
          )}
        </div>

        {/* Right Primary Export & Theme Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={props.onExportDocx}
            title="Export ke file Microsoft Word (.docx)"
            className="hidden items-center gap-1 rounded-md bg-white/15 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/25 md:inline-flex"
          >
            <FileDown className="h-3.5 w-3.5" />
            Word
          </button>
          <button
            type="button"
            onClick={props.onDownloadPdf}
            title="Download file PDF hasil editan"
            className="inline-flex items-center gap-1.5 rounded-md bg-white px-2.5 py-1.5 text-xs font-semibold text-[#2b579a] shadow-xs hover:bg-blue-50 sm:px-3"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Download PDF</span>
            <span className="sm:hidden">PDF</span>
          </button>
          <button
            type="button"
            onClick={props.onToggleDark}
            title={props.darkMode ? "Mode Terang" : "Mode Gelap"}
            className="rounded-md p-1.5 text-white/90 hover:bg-white/15"
          >
            {props.darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Row 2: Clean 4-Tab Word Menu Strip */}
      <div className="flex items-center justify-between border-b border-slate-200 bg-[#f8fafc] px-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-1 overflow-x-auto">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => props.onTabChange(tab.id)}
              className={`relative px-3.5 py-1.5 text-xs font-semibold transition whitespace-nowrap ${
                props.activeTab === tab.id
                  ? "bg-white text-[#2b579a] dark:bg-slate-950 dark:text-blue-400"
                  : "text-slate-600 hover:bg-slate-200/50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800"
              }`}
            >
              {tab.label}
              {props.activeTab === tab.id && (
                <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#2b579a] dark:bg-blue-400" />
              )}
            </button>
          ))}
        </div>

        <div className="hidden items-center gap-2 text-[11px] text-slate-500 md:flex dark:text-slate-400">
          {props.fontProfile && props.mode === "pdf" && (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              Font file: <strong>{props.fontProfile.dominantDisplayFont}</strong>{" "}
              {props.fontProfile.dominantSize}pt
            </span>
          )}
          {props.mode === "pdf" ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-0.5 font-medium text-[#2b579a] dark:bg-blue-500/15 dark:text-blue-300">
              <MousePointerClick className="h-3 w-3" />
              Klik teks mana saja di PDF untuk mengedit
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-2.5 py-0.5 font-medium text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">
              <FileText className="h-3 w-3" />
              Mode Dokumen Word (Ketik Bebas)
            </span>
          )}
        </div>
      </div>

      {/* Row 3: Familiar Microsoft Word Ribbon */}
      <div className="flex items-stretch overflow-x-auto border-b border-slate-200 bg-white px-2 py-1.5 dark:border-slate-800 dark:bg-slate-950">
        {props.activeTab === "home" && (
          <>
            <RibbonGroup label="File">
              <BigRibbonBtn
                icon={FileUp}
                label="Upload PDF"
                primary
                onClick={props.onOpenUploadModal}
                title="Buka panel upload luas untuk PDF, Word (.docx), Gambar, atau Markdown"
              />
              <BigRibbonBtn
                icon={FilePlus}
                label="Baru"
                onClick={props.onNewWordDoc}
                title="Buat dokumen kosong baru ala Microsoft Word"
              />
            </RibbonGroup>

            <RibbonGroup label="Edit PDF">
              <BigRibbonBtn
                icon={MousePointerClick}
                label="Edit Teks"
                active={props.mode === "pdf" && props.activeTool === "edit-pdf"}
                onClick={() => pickPdfTool("edit-pdf")}
                title="Klik langsung teks yang sudah ada di PDF untuk mengedit atau menghapusnya"
              />
              <BigRibbonBtn
                icon={Type}
                label="Tambah Teks"
                active={props.mode === "pdf" && props.activeTool === "text"}
                onClick={() => pickPdfTool("text")}
                title="Klik di area kosong PDF untuk menambah teks baru"
              />
              <BigRibbonBtn
                icon={Eraser}
                label="Hapus Area"
                active={props.mode === "pdf" && props.activeTool === "whiteout"}
                onClick={() => pickPdfTool("whiteout")}
                title="Tutup / hapus area PDF dengan warna putih (Tipe-X)"
              />
            </RibbonGroup>

            {/* Classic Word Font Controls + Apply Font to All PDF Content */}
            <RibbonGroup label="Font">
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-1">
                  <select
                    value={activeDisplayFont}
                    onChange={(e) => {
                      const nextDisplay = e.target.value;
                      if (nextDisplay === "Asli File") {
                        props.onFormatChange({
                          displayFont: "Asli File",
                          fontFamily: props.fontProfile?.dominantFamily ?? props.formatState.fontFamily,
                        });
                      } else {
                        props.onFormatChange({
                          displayFont: nextDisplay,
                          fontFamily: resolvePdfFamilyFromDisplay(nextDisplay),
                        });
                      }
                    }}
                    title="Jenis Huruf (Font)"
                    className="h-7 w-36 rounded border border-slate-200 bg-slate-50 px-2 text-xs text-slate-800 outline-none focus:border-[#2b579a] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="Asli File">Asli File (Sesuai PDF)</option>
                    {FONT_PRESETS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                    {extraFonts.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>

                  <select
                    value={Math.round(props.formatState.fontSize)}
                    onChange={(e) => props.onFormatChange({ fontSize: Number(e.target.value) })}
                    title="Ukuran Huruf"
                    className="h-7 w-14 rounded border border-slate-200 bg-slate-50 px-1.5 text-xs text-slate-800 outline-none focus:border-[#2b579a] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    {sizeOptions.map((sz) => (
                      <option key={sz} value={sz}>
                        {sz}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    title="Perkecil ukuran huruf"
                    onClick={() =>
                      props.onFormatChange({
                        fontSize: Math.max(8, Math.round(props.formatState.fontSize) - 1),
                      })
                    }
                    className="flex h-7 w-6 items-center justify-center rounded border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    A-
                  </button>
                  <button
                    type="button"
                    title="Perbesar ukuran huruf"
                    onClick={() =>
                      props.onFormatChange({
                        fontSize: Math.min(72, Math.round(props.formatState.fontSize) + 1),
                      })
                    }
                    className="flex h-7 w-6 items-center justify-center rounded border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    A+
                  </button>
                </div>

                <div className="flex items-center gap-0.5">
                  <SmallIconBtn
                    icon={Bold}
                    active={props.formatState.bold}
                    onClick={() => props.onFormatChange({ bold: !props.formatState.bold })}
                    title="Tebal / Bold (Ctrl+B)"
                  />
                  <SmallIconBtn
                    icon={Italic}
                    active={props.formatState.italic}
                    onClick={() => props.onFormatChange({ italic: !props.formatState.italic })}
                    title="Miring / Italic (Ctrl+I)"
                  />
                  <SmallIconBtn
                    icon={Underline}
                    active={props.formatState.underline}
                    onClick={() => props.onFormatChange({ underline: !props.formatState.underline })}
                    title="Garis Bawah / Underline (Ctrl+U)"
                  />

                  <div className="mx-1 h-4 w-px bg-slate-200 dark:bg-slate-700" />

                  <div className="flex items-center gap-1">
                    {QUICK_COLORS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        title={`Warna teks ${hex}`}
                        onClick={() => props.onFormatChange({ color: hex })}
                        className={`h-4 w-4 rounded-full border transition ${
                          props.formatState.color.toLowerCase() === hex
                            ? "scale-110 ring-2 ring-[#2b579a] ring-offset-1"
                            : "border-slate-300 dark:border-slate-600"
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                    <input
                      type="color"
                      title="Pilih warna teks lainnya"
                      value={props.formatState.color}
                      onChange={(e) => props.onFormatChange({ color: e.target.value })}
                      className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
                    />
                  </div>

                  {props.mode === "pdf" && (
                    <>
                      <div className="mx-1 h-4 w-px bg-slate-200 dark:bg-slate-700" />
                      <button
                        type="button"
                        onClick={props.onApplyFontToAll}
                        title="Terapkan font yang dipilih ini ke semua baris teks pada halaman PDF yang di-upload"
                        className="inline-flex items-center gap-1 rounded bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-[#1b5ebe] hover:bg-blue-100 dark:bg-blue-500/20 dark:text-blue-300"
                      >
                        <Sparkles className="h-3 w-3" />
                        Semua Teks
                      </button>
                    </>
                  )}
                </div>
              </div>
            </RibbonGroup>

            {/* Paragraph Alignment & Mode */}
            <RibbonGroup label="Paragraf">
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-0.5">
                  <SmallIconBtn
                    icon={AlignLeft}
                    active={props.formatState.align === "left"}
                    onClick={() => props.onFormatChange({ align: "left" })}
                    title="Rata Kiri"
                  />
                  <SmallIconBtn
                    icon={AlignCenter}
                    active={props.formatState.align === "center"}
                    onClick={() => props.onFormatChange({ align: "center" })}
                    title="Rata Tengah"
                  />
                  <SmallIconBtn
                    icon={AlignRight}
                    active={props.formatState.align === "right"}
                    onClick={() => props.onFormatChange({ align: "right" })}
                    title="Rata Kanan"
                  />
                  <SmallIconBtn
                    icon={AlignJustify}
                    active={props.formatState.align === "justify"}
                    onClick={() => props.onFormatChange({ align: "justify" })}
                    title="Rata Kanan-Kiri (Justify)"
                  />
                  <div className="mx-0.5 h-4 w-px bg-slate-200 dark:bg-slate-700" />
                  <button
                    type="button"
                    title="Opsional: tambahkan latar putih di belakang kotak teks (default: transparan)"
                    onClick={() =>
                      props.onFormatChange({
                        fillColor: props.formatState.fillColor ? "" : "#ffffff",
                      })
                    }
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
                      props.formatState.fillColor
                        ? "bg-blue-100 text-[#1b5ebe] dark:bg-blue-500/25 dark:text-blue-300"
                        : "text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                    }`}
                  >
                    {props.formatState.fillColor ? "Latar: Putih" : "Latar: Transparan"}
                  </button>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      props.onModeChange(props.mode === "pdf" ? "document" : "pdf")
                    }
                    className="rounded px-2 py-0.5 text-[10px] font-semibold text-[#2b579a] hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-500/15"
                  >
                    {props.mode === "pdf" ? "Mode Ketik Word →" : "← Kembali ke PDF"}
                  </button>
                </div>
              </div>
            </RibbonGroup>

            {/* Word-Style Editing & Saved Signatures Shortcut */}
            <RibbonGroup label="Penyuntingan">
              <BigRibbonBtn
                icon={Search}
                label="Cari & Ganti"
                active={props.findOpen}
                onClick={props.onToggleFind}
                title="Cari dan ganti teks langsung pada halaman PDF (Ctrl+F)"
              />
              <BigRibbonBtn
                icon={Eye}
                label="Garis Teks"
                active={props.showGuides}
                onClick={props.onToggleGuides}
                title="Tampilkan atau sembunyikan kotak bantu teks yang bisa diedit"
              />
              <BigRibbonBtn
                icon={PenTool}
                label="Koleksi TTD"
                badge={props.savedSigCount}
                onClick={props.onOpenSignature}
                title="Buka Koleksi & Studio Tanda Tangan (tersimpan terpisah dari dokumen)"
              />
              {props.selectedAnnotation && (
                <BigRibbonBtn
                  icon={Trash2}
                  label="Hapus Item"
                  onClick={props.onDeleteSelected}
                  title="Hapus kotak teks/elemen yang sedang dipilih (Delete)"
                />
              )}
            </RibbonGroup>
          </>
        )}

        {props.activeTab === "insert" && (
          <>
            <RibbonGroup label="Teks & Media">
              <BigRibbonBtn
                icon={Type}
                label="Kotak Teks"
                active={props.activeTool === "text"}
                onClick={() => pickPdfTool("text")}
              />
              <BigRibbonBtn
                icon={ImagePlus}
                label="Gambar"
                onClick={() => imageInputRef.current?.click()}
              />
              <BigRibbonBtn
                icon={PenTool}
                label="Koleksi TTD"
                badge={props.savedSigCount}
                onClick={props.onOpenSignature}
              />
            </RibbonGroup>

            <RibbonGroup label="Anotasi & Bentuk">
              <BigRibbonBtn
                icon={Highlighter}
                label="Stabilo"
                active={props.activeTool === "highlight"}
                onClick={() => pickPdfTool("highlight")}
              />
              <BigRibbonBtn
                icon={Pencil}
                label="Coret Bebas"
                active={props.activeTool === "freehand"}
                onClick={() => pickPdfTool("freehand")}
              />
              <BigRibbonBtn
                icon={Square}
                label="Kotak"
                active={props.activeTool === "rect"}
                onClick={() => pickPdfTool("rect")}
              />
              <BigRibbonBtn
                icon={Minus}
                label="Garis"
                active={props.activeTool === "line"}
                onClick={() => pickPdfTool("line")}
              />
              <BigRibbonBtn
                icon={StickyNote}
                label="Catatan"
                active={props.activeTool === "note"}
                onClick={() => pickPdfTool("note")}
              />
            </RibbonGroup>

            <RibbonGroup label="Sensor & Cap">
              <BigRibbonBtn
                icon={Eraser}
                label="Tipe-X Putih"
                active={props.activeTool === "whiteout"}
                onClick={() => pickPdfTool("whiteout")}
              />
              <BigRibbonBtn
                icon={EyeOff}
                label="Sensor Hitam"
                active={props.activeTool === "redact"}
                onClick={() => pickPdfTool("redact")}
              />
              <BigRibbonBtn icon={Stamp} label="Cap Approved" onClick={props.onStampApproved} />
              <BigRibbonBtn icon={Stamp} label="Watermark" onClick={props.onOpenWatermark} />
            </RibbonGroup>
          </>
        )}

        {props.activeTab === "pages" && (
          <>
            <RibbonGroup label="Orientasi">
              <BigRibbonBtn
                icon={RotateCcw}
                label="Putar Kiri"
                onClick={() => props.onRotatePage(-90)}
              />
              <BigRibbonBtn
                icon={RotateCw}
                label="Putar Kanan"
                onClick={() => props.onRotatePage(90)}
              />
            </RibbonGroup>

            <RibbonGroup label="Kelola Halaman">
              <BigRibbonBtn
                icon={FilePlus}
                label="Halaman Kosong"
                onClick={props.onInsertBlankPage}
              />
              <BigRibbonBtn
                icon={CopyPlus}
                label="Duplikasi"
                onClick={props.onDuplicatePage}
              />
              <BigRibbonBtn
                icon={ArrowUp}
                label="Geser Naik"
                onClick={() => props.onMovePage(-1)}
              />
              <BigRibbonBtn
                icon={ArrowDown}
                label="Geser Turun"
                onClick={() => props.onMovePage(1)}
              />
              <BigRibbonBtn icon={Trash2} label="Hapus Hal." onClick={props.onDeletePage} />
            </RibbonGroup>

            <RibbonGroup label="Gabung, Pisah & Kompres">
              <BigRibbonBtn icon={Layers} label="Gabung PDF" onClick={props.onOpenMerge} />
              <BigRibbonBtn icon={Scissors} label="Pisah / Ekstrak" onClick={props.onOpenSplit} />
              <BigRibbonBtn icon={Minimize2} label="Kompres PDF" onClick={props.onCompressPdf} />
            </RibbonGroup>
          </>
        )}

        {props.activeTab === "convert" && (
          <>
            <RibbonGroup label="Import ke PDF">
              <BigRibbonBtn
                icon={FileUp}
                label="Word → PDF"
                primary
                onClick={props.onOpenUploadModal}
                title="Upload file Microsoft Word (.docx) dan ubah ke PDF"
              />
              <BigRibbonBtn
                icon={ImagePlus}
                label="Gambar → PDF"
                onClick={props.onOpenUploadModal}
              />
              <BigRibbonBtn
                icon={FilePlus}
                label="PDF Kosong"
                onClick={props.onNewBlankPdf}
              />
            </RibbonGroup>

            <RibbonGroup label="Export dari PDF">
              <BigRibbonBtn icon={Download} label="Simpan PDF" onClick={props.onDownloadPdf} />
              <BigRibbonBtn icon={Printer} label="Cetak (Print)" onClick={props.onPrintPdf} title="Cetak dokumen PDF beserta seluruh editan (Ctrl+P)" />
              <BigRibbonBtn icon={FileDown} label="PDF → Word" onClick={props.onExportDocx} />
              <BigRibbonBtn
                icon={FileCode2}
                label="PDF → Markdown"
                onClick={props.onExportMarkdown}
              />
              <BigRibbonBtn icon={FileImage} label="Hal. → PNG" onClick={props.onExportPagePng} />
            </RibbonGroup>

            <RibbonGroup label="Mode Penulisan">
              <BigRibbonBtn
                icon={FileText}
                label={props.mode === "document" ? "Edit PDF Asli" : "Ketik Ala Word"}
                active={props.mode === "document"}
                onClick={() => props.onModeChange(props.mode === "document" ? "pdf" : "document")}
                title="Ubah PDF menjadi dokumen Word yang bisa diketik ulang paragrafnya"
              />
            </RibbonGroup>
          </>
        )}
      </div>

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
