"use client";

import React, { useMemo, useState } from "react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Bold,
  Columns2,
  FileDown,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  List,
  ListOrdered,
  Minus,
  Plus,
  Quote,
  RefreshCw,
  Trash2,
  Type,
  Underline,
} from "lucide-react";

import type {
  RichBlock,
  RichBlockKind,
  RichDocumentSpec,
  RichTableCell,
  TextAlign,
} from "@/types/editor";

interface WordStudioEditorProps {
  doc: RichDocumentSpec;
  onChange: (next: RichDocumentSpec) => void;
  onCompileToPdf: () => void;
  onExportDocx: () => void;
  busy: boolean;
}

function makeBlockId(): string {
  return `blk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function cssFontFor(family?: string, displayFont?: string): string {
  const f = (displayFont || family || "").toLowerCase();
  if (f.includes("times") || f.includes("georgia") || f.includes("serif") || f.includes("cambria")) {
    return '"Times New Roman", Georgia, Cambria, serif';
  }
  if (f.includes("courier") || f.includes("consolas") || f.includes("mono")) {
    return '"Courier New", Consolas, monospace';
  }
  return 'Calibri, Arial, Inter, -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif';
}

export function WordStudioEditor({
  doc,
  onChange,
  onCompileToPdf,
  onExportDocx,
  busy,
}: WordStudioEditorProps) {
  const [activeBlockId, setActiveBlockId] = useState<string | null>(doc.blocks[0]?.id ?? null);
  const [showHeaderFooter, setShowHeaderFooter] = useState(
    Boolean(doc.headerText.trim() || doc.footerText.trim() || doc.showPageNumbers)
  );
  const activeBlock = doc.blocks.find((b) => b.id === activeBlockId) ?? doc.blocks[0] ?? null;

  // Compute true sequential numbers (1, 2, 3, ...) for contiguous numbered-list groups
  const numberedRanks = useMemo(() => {
    const map = new Map<string, number>();
    let n = 0;
    for (const b of doc.blocks) {
      if (b.kind === "numbered") {
        n += 1;
        map.set(b.id, n);
      } else {
        n = 0;
      }
    }
    return map;
  }, [doc.blocks]);

  const updateBlock = (id: string, patch: Partial<RichBlock>) => {
    onChange({
      ...doc,
      blocks: doc.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    });
  };

  const updateTableCell = (blockId: string, cellIdx: number, patch: Partial<RichTableCell>) => {
    onChange({
      ...doc,
      blocks: doc.blocks.map((b) => {
        if (b.id !== blockId || !b.cells) return b;
        return {
          ...b,
          cells: b.cells.map((c, idx) => (idx === cellIdx ? { ...c, ...patch } : c)),
        };
      }),
    });
  };

  const addBlockAfter = (afterId: string | null, kind: RichBlockKind = "paragraph") => {
    const newBlock: RichBlock =
      kind === "table_row"
        ? {
            id: makeBlockId(),
            kind: "table_row",
            text: "",
            bold: false,
            italic: false,
            align: "left",
            color: "#0f172a",
            fontFamily: doc.fontFamily,
            fontSize: doc.bodyFontSize,
            showBorders: false,
            cells: [
              {
                text: "Kolom Kiri",
                widthFrac: 0.5,
                align: "center",
                bold: false,
                italic: false,
                color: "#0f172a",
                fontFamily: doc.fontFamily,
                fontSize: doc.bodyFontSize,
              },
              {
                text: "Kolom Kanan",
                widthFrac: 0.5,
                align: "center",
                bold: false,
                italic: false,
                color: "#0f172a",
                fontFamily: doc.fontFamily,
                fontSize: doc.bodyFontSize,
              },
            ],
          }
        : {
            id: makeBlockId(),
            kind,
            text: "",
            bold: kind.startsWith("heading"),
            italic: kind === "quote",
            align: "left",
            color: kind === "quote" ? "#475569" : "#0f172a",
            fontFamily: doc.fontFamily,
            fontSize: doc.bodyFontSize,
          };
    const idx = afterId ? doc.blocks.findIndex((b) => b.id === afterId) : doc.blocks.length - 1;
    const nextBlocks = [...doc.blocks];
    nextBlocks.splice(idx + 1, 0, newBlock);
    onChange({ ...doc, blocks: nextBlocks });
    setActiveBlockId(newBlock.id);
  };

  const removeBlock = (id: string) => {
    if (doc.blocks.length <= 1) return;
    const idx = doc.blocks.findIndex((b) => b.id === id);
    const next = doc.blocks.filter((b) => b.id !== id);
    onChange({ ...doc, blocks: next });
    setActiveBlockId(next[Math.max(0, idx - 1)]?.id ?? null);
  };

  const moveBlock = (id: string, dir: -1 | 1) => {
    const idx = doc.blocks.findIndex((b) => b.id === id);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= doc.blocks.length) return;
    const next = [...doc.blocks];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    onChange({ ...doc, blocks: next });
  };

  // Scale PDF points -> crisp screen pixels (1.28x matches PDF Canvas Editor scale!)
  const PT_TO_PX = 1.28;
  const pageWidthPx = Math.round((doc.pageWidth || 595.28) * PT_TO_PX);
  const pageMinHeightPx = Math.round((doc.pageHeight || 841.89) * PT_TO_PX);
  const padTopPx = Math.round((doc.marginTop ?? doc.margin ?? 56) * PT_TO_PX);
  const padRightPx = Math.round((doc.marginRight ?? doc.margin ?? 56) * PT_TO_PX);
  const padBottomPx = Math.round((doc.marginBottom ?? doc.margin ?? 56) * PT_TO_PX);
  const padLeftPx = Math.round((doc.marginLeft ?? doc.margin ?? 56) * PT_TO_PX);

  const activeFontSize = Math.round(activeBlock?.fontSize ?? doc.bodyFontSize);

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-[#eef1f5] dark:bg-[#0f172a]">
      {/* Slim Contextual Microsoft Word Block Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-[#f8fafc] px-4 py-1.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-1">
          <select
            value={activeBlock?.fontFamily ?? doc.fontFamily}
            onChange={(e) => {
              const fam = e.target.value as RichDocumentSpec["fontFamily"];
              if (activeBlock) {
                updateBlock(activeBlock.id, {
                  fontFamily: fam,
                  displayFont:
                    fam === "Times-Roman"
                      ? "Times New Roman"
                      : fam === "Courier"
                        ? "Courier New"
                        : "Calibri",
                });
              } else {
                onChange({ ...doc, fontFamily: fam });
              }
            }}
            title="Jenis Font"
            className="rounded border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="Times-Roman">Times New Roman</option>
            <option value="Helvetica">Calibri / Arial</option>
            <option value="Courier">Courier New</option>
          </select>

          <div className="flex items-center rounded border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-950">
            <button
              type="button"
              title="Perkecil ukuran teks"
              onClick={() =>
                activeBlock &&
                updateBlock(activeBlock.id, { fontSize: Math.max(8, activeFontSize - 1) })
              }
              className="px-1.5 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              A-
            </button>
            <span className="min-w-[26px] text-center text-[11px] font-semibold tabular-nums text-slate-700 dark:text-slate-200">
              {activeFontSize}
            </span>
            <button
              type="button"
              title="Perbesar ukuran teks"
              onClick={() =>
                activeBlock &&
                updateBlock(activeBlock.id, { fontSize: Math.min(48, activeFontSize + 1) })
              }
              className="px-1.5 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              A+
            </button>
          </div>

          <select
            value={doc.pageWidth > 600 ? "letter" : "a4"}
            onChange={(e) => {
              const isLetter = e.target.value === "letter";
              onChange({
                ...doc,
                pageWidth: isLetter ? 612 : 595.28,
                pageHeight: isLetter ? 792 : 841.89,
              });
            }}
            className="rounded border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="a4">Kertas A4</option>
            <option value="letter">US Letter</option>
          </select>

          <div className="mx-1 h-4 w-px bg-slate-300 dark:bg-slate-700" />

          {(
            [
              { kind: "heading1", icon: Heading1, title: "Judul 1" },
              { kind: "heading2", icon: Heading2, title: "Judul 2" },
              { kind: "heading3", icon: Heading3, title: "Judul 3" },
              { kind: "paragraph", icon: Type, title: "Paragraf Biasa" },
              { kind: "bullet", icon: List, title: "Daftar Poin" },
              { kind: "numbered", icon: ListOrdered, title: "Daftar Nomor" },
              { kind: "quote", icon: Quote, title: "Kutipan" },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const isActive = activeBlock?.kind === item.kind;
            return (
              <button
                key={item.kind}
                type="button"
                title={item.title}
                onClick={() => activeBlock && updateBlock(activeBlock.id, { kind: item.kind })}
                className={`rounded p-1.5 transition ${
                  isActive
                    ? "bg-blue-100 text-[#1b5ebe] dark:bg-blue-500/25 dark:text-blue-300"
                    : "text-slate-600 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
              </button>
            );
          })}

          <div className="mx-1 h-4 w-px bg-slate-300 dark:bg-slate-700" />

          <button
            type="button"
            title="Bold"
            onClick={() => activeBlock && updateBlock(activeBlock.id, { bold: !activeBlock.bold })}
            className={`rounded p-1.5 ${
              activeBlock?.bold
                ? "bg-blue-100 text-[#1b5ebe] dark:bg-blue-500/25"
                : "text-slate-600 hover:bg-slate-200/60 dark:text-slate-300"
            }`}
          >
            <Bold className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Italic"
            onClick={() =>
              activeBlock && updateBlock(activeBlock.id, { italic: !activeBlock.italic })
            }
            className={`rounded p-1.5 ${
              activeBlock?.italic
                ? "bg-blue-100 text-[#1b5ebe] dark:bg-blue-500/25"
                : "text-slate-600 hover:bg-slate-200/60 dark:text-slate-300"
            }`}
          >
            <Italic className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Underline"
            onClick={() =>
              activeBlock && updateBlock(activeBlock.id, { underline: !activeBlock.underline })
            }
            className={`rounded p-1.5 ${
              activeBlock?.underline
                ? "bg-blue-100 text-[#1b5ebe] dark:bg-blue-500/25"
                : "text-slate-600 hover:bg-slate-200/60 dark:text-slate-300"
            }`}
          >
            <Underline className="h-3.5 w-3.5" />
          </button>

          <div className="mx-1 h-4 w-px bg-slate-300 dark:bg-slate-700" />

          {(
            [
              { align: "left", icon: AlignLeft, title: "Rata Kiri" },
              { align: "center", icon: AlignCenter, title: "Rata Tengah" },
              { align: "right", icon: AlignRight, title: "Rata Kanan" },
              { align: "justify", icon: AlignJustify, title: "Rata Kanan-Kiri (Justify)" },
            ] as Array<{ align: TextAlign; icon: React.ComponentType<{ className?: string }>; title: string }>
          ).map((a) => {
            const Icon = a.icon;
            return (
              <button
                key={a.align}
                type="button"
                title={a.title}
                onClick={() => activeBlock && updateBlock(activeBlock.id, { align: a.align })}
                className={`rounded p-1.5 ${
                  activeBlock?.align === a.align
                    ? "bg-blue-100 text-[#1b5ebe] dark:bg-blue-500/25"
                    : "text-slate-600 hover:bg-slate-200/60 dark:text-slate-300"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
              </button>
            );
          })}

          <button
            type="button"
            title="Sisipkan 2 Kolom (Tanda Tangan / Tabel)"
            onClick={() => addBlockAfter(activeBlock?.id ?? null, "table_row")}
            className="rounded p-1.5 text-slate-600 hover:bg-slate-200/60 dark:text-slate-300"
          >
            <Columns2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Garis Pemisah"
            onClick={() => addBlockAfter(activeBlock?.id ?? null, "divider")}
            className="rounded p-1.5 text-slate-600 hover:bg-slate-200/60 dark:text-slate-300"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowHeaderFooter((v) => !v)}
            className={`ml-1 rounded px-2 py-1 text-[11px] font-medium transition ${
              showHeaderFooter
                ? "bg-blue-50 text-[#1b5ebe] dark:bg-blue-500/20 dark:text-blue-300"
                : "text-slate-500 hover:bg-slate-200/60"
            }`}
          >
            Header/Footer
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onExportDocx}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <FileDown className="h-3.5 w-3.5 text-[#2b579a]" />
            Simpan .docx
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onCompileToPdf}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2b579a] px-3 py-1 text-xs font-semibold text-white shadow-xs hover:bg-[#1e437a] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
            Terapkan &amp; Edit PDF / TTD
          </button>
        </div>
      </div>

      {/* Realistic Microsoft Word Paper Sheet with Exact Page Size & Margins */}
      <div className="flex-1 overflow-auto px-3 py-5 sm:px-8">
        <div
          className="mx-auto bg-white text-slate-900 shadow-[0_4px_24px_rgba(15,23,42,0.14)] ring-1 ring-slate-300/80"
          style={{
            width: `min(100%, ${pageWidthPx}px)`,
            minHeight: `${pageMinHeightPx}px`,
            paddingTop: `${padTopPx}px`,
            paddingRight: `${Math.min(padRightPx, 96)}px`,
            paddingBottom: `${padBottomPx}px`,
            paddingLeft: `${Math.min(padLeftPx, 96)}px`,
            fontFamily: cssFontFor(doc.fontFamily),
          }}
        >
          {/* Optional Header (hidden cleanly when uploaded Word doc has none!) */}
          {showHeaderFooter && (
            <div className="mb-6 flex items-center justify-between border-b border-slate-100 pb-2 text-xs text-slate-400">
              <input
                value={doc.headerText}
                onChange={(e) => onChange({ ...doc, headerText: e.target.value })}
                placeholder="Teks header halaman (opsional)..."
                className="w-1/2 bg-transparent outline-none focus:text-slate-700"
              />
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px]">
                <input
                  type="checkbox"
                  checked={doc.showPageNumbers}
                  onChange={(e) => onChange({ ...doc, showPageNumbers: e.target.checked })}
                  className="accent-[#2b579a]"
                />
                Nomor Halaman
              </label>
            </div>
          )}

          {/* Editable Word Blocks */}
          <div>
            {doc.blocks.map((block) => {
              const isSelected = block.id === activeBlockId;
              const blockFs = block.fontSize ?? doc.bodyFontSize;
              const blockFontPx = blockFs * PT_TO_PX;
              const blockLh = block.lineHeight ?? doc.lineHeight ?? 1.25;
              const blockFontCss = cssFontFor(block.fontFamily ?? doc.fontFamily, block.displayFont);
              const mbPx = Math.round((block.spaceAfter ?? (block.kind === "numbered" || block.kind === "bullet" ? 2 : 6)) * PT_TO_PX);
              const mtPx = Math.round((block.spaceBefore ?? 0) * PT_TO_PX);
              const indentPx = Math.round((block.indentLeft ?? 0) * PT_TO_PX);

              if (block.kind === "spacer") {
                const spacerH = Math.max(12, Math.round((block.spaceAfter ?? blockFs * blockLh) * PT_TO_PX));
                return (
                  <div
                    key={block.id}
                    onClick={() => setActiveBlockId(block.id)}
                    style={{ height: `${spacerH}px` }}
                    className={`group relative flex items-center justify-end rounded transition ${
                      isSelected ? "bg-blue-50/40" : "hover:bg-slate-50/70"
                    }`}
                  >
                    <button
                      type="button"
                      title="Hapus baris kosong ini"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeBlock(block.id);
                      }}
                      className="mr-1 rounded p-0.5 text-slate-300 opacity-0 hover:bg-white hover:text-rose-500 group-hover:opacity-100"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                );
              }

              if (block.kind === "divider") {
                return (
                  <div
                    key={block.id}
                    onClick={() => setActiveBlockId(block.id)}
                    className={`group flex items-center gap-2 py-2 ${
                      isSelected ? "rounded bg-blue-50/50 px-2" : ""
                    }`}
                  >
                    <hr className="flex-1 border-slate-300" />
                    <button
                      type="button"
                      onClick={() => removeBlock(block.id)}
                      className="text-slate-400 opacity-0 hover:text-rose-600 group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              }

              if (block.kind === "table_row" && block.cells && block.cells.length > 0) {
                const totalFrac = block.cells.reduce((s, c) => s + (c.widthFrac || 1 / block.cells!.length), 0) || 1;
                return (
                  <div
                    key={block.id}
                    onClick={() => setActiveBlockId(block.id)}
                    style={{
                      marginTop: `${mtPx}px`,
                      marginBottom: `${mbPx}px`,
                    }}
                    className={`group relative flex w-full items-stretch rounded transition ${
                      isSelected ? "ring-1 ring-blue-300/80" : "hover:ring-1 hover:ring-slate-200"
                    }`}
                  >
                    {block.cells.map((cell, cIdx) => {
                      const pct = ((cell.widthFrac || 1 / block.cells!.length) / totalFrac) * 100;
                      const cFs = (cell.fontSize ?? blockFs) * PT_TO_PX;
                      return (
                        <div
                          key={cIdx}
                          style={{ width: `${pct}%` }}
                          className={`px-1 py-0.5 ${
                            block.showBorders ? "border border-slate-300" : ""
                          }`}
                        >
                          <textarea
                            rows={1}
                            value={cell.text}
                            onFocus={() => setActiveBlockId(block.id)}
                            ref={(el) => {
                              if (el) {
                                el.style.height = "auto";
                                el.style.height = `${Math.max(el.scrollHeight, Math.round(cFs * blockLh))}px`;
                              }
                            }}
                            onChange={(e) => {
                              e.currentTarget.style.height = "auto";
                              e.currentTarget.style.height = `${e.currentTarget.scrollHeight}px`;
                              updateTableCell(block.id, cIdx, { text: e.target.value });
                            }}
                            placeholder=" "
                            style={{
                              fontFamily: cssFontFor(cell.fontFamily ?? block.fontFamily ?? doc.fontFamily, cell.displayFont),
                              fontSize: `${cFs}px`,
                              lineHeight: blockLh,
                              fontWeight: cell.bold ? 700 : 400,
                              fontStyle: cell.italic ? "italic" : "normal",
                              textDecoration: cell.underline ? "underline" : "none",
                              textAlign: cell.align === "justify" ? "left" : cell.align,
                              color: cell.color || "#0f172a",
                            }}
                            className="block w-full resize-none overflow-hidden bg-transparent outline-none"
                          />
                        </div>
                      );
                    })}

                    <div className="absolute -right-7 top-0.5 flex flex-col gap-0.5 opacity-0 transition group-hover:opacity-100">
                      <button
                        type="button"
                        title="Hapus baris tabel"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeBlock(block.id);
                        }}
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-600"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              }

              const listNum = block.kind === "numbered" ? (numberedRanks.get(block.id) ?? 1) : null;
              const isList = block.kind === "bullet" || block.kind === "numbered";
              const effectiveIndentPx = isList ? Math.max(24, indentPx) : indentPx;
              const hasTabs = block.text.includes("\t");
              const headingScale =
                block.kind === "heading1" && !block.fontSize
                  ? 1.6
                  : block.kind === "heading2" && !block.fontSize
                    ? 1.3
                    : block.kind === "heading3" && !block.fontSize
                      ? 1.15
                      : 1;

              return (
                <div
                  key={block.id}
                  style={{
                    marginTop: `${mtPx}px`,
                    marginBottom: `${mbPx}px`,
                    paddingLeft: effectiveIndentPx > 0 ? `${effectiveIndentPx}px` : undefined,
                  }}
                  className={`group relative flex items-start gap-1.5 rounded transition ${
                    block.kind === "quote" ? "border-l-4 border-[#2b579a] pl-4 italic text-slate-600" : ""
                  } ${
                    isSelected ? "bg-blue-50/35 ring-1 ring-blue-200/80" : "hover:bg-slate-50/60"
                  }`}
                >
                  {block.kind === "bullet" && (
                    <span
                      style={{ fontSize: `${blockFontPx}px`, lineHeight: blockLh }}
                      className="shrink-0 select-none text-slate-800"
                    >
                      •
                    </span>
                  )}
                  {listNum !== null && (
                    <span
                      style={{
                        fontFamily: blockFontCss,
                        fontSize: `${blockFontPx}px`,
                        lineHeight: blockLh,
                      }}
                      className="min-w-[20px] shrink-0 select-none text-slate-900"
                    >
                      {listNum}.
                    </span>
                  )}

                  <textarea
                    rows={1}
                    value={block.text}
                    onFocus={() => setActiveBlockId(block.id)}
                    ref={(el) => {
                      if (el) {
                        el.style.height = "auto";
                        el.style.height = `${el.scrollHeight}px`;
                      }
                    }}
                    onChange={(e) => {
                      e.currentTarget.style.height = "auto";
                      e.currentTarget.style.height = `${e.currentTarget.scrollHeight}px`;
                      updateBlock(block.id, { text: e.target.value });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Tab") {
                        e.preventDefault();
                        const target = e.currentTarget;
                        const start = target.selectionStart;
                        const end = target.selectionEnd;
                        const nextVal = `${block.text.slice(0, start)}\t${block.text.slice(end)}`;
                        updateBlock(block.id, { text: nextVal });
                        requestAnimationFrame(() => {
                          target.selectionStart = target.selectionEnd = start + 1;
                        });
                      } else if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        addBlockAfter(
                          block.id,
                          block.kind === "bullet" || block.kind === "numbered"
                            ? block.kind
                            : "paragraph"
                        );
                      } else if (
                        e.key === "Backspace" &&
                        block.text === "" &&
                        doc.blocks.length > 1
                      ) {
                        e.preventDefault();
                        removeBlock(block.id);
                      }
                    }}
                    placeholder={
                      block.kind.startsWith("heading")
                        ? "Tulis judul di sini..."
                        : "Ketik di sini..."
                    }
                    style={{
                      fontFamily: blockFontCss,
                      fontSize: `${blockFontPx * headingScale}px`,
                      lineHeight: blockLh,
                      color: block.color || "#0f172a",
                      fontWeight: block.bold || block.kind.startsWith("heading") ? 700 : 400,
                      fontStyle: block.italic || block.kind === "quote" ? "italic" : "normal",
                      textDecoration: block.underline ? "underline" : "none",
                      textAlign: hasTabs ? "left" : block.align,
                      textIndent: block.firstLineIndent ? `${Math.round(block.firstLineIndent * PT_TO_PX)}px` : undefined,
                      tabSize: 6,
                      whiteSpace: "pre-wrap",
                    }}
                    className="block w-full resize-none overflow-hidden bg-transparent outline-none"
                  />

                  <div className="absolute -right-7 top-0.5 flex flex-col gap-0.5 opacity-0 transition group-hover:opacity-100">
                    <button
                      type="button"
                      title="Geser naik"
                      onClick={() => moveBlock(block.id, -1)}
                      className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title="Geser turun"
                      onClick={() => moveBlock(block.id, 1)}
                      className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title="Hapus blok"
                      onClick={() => removeBlock(block.id)}
                      className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-rose-600"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Discreet Quick Add Block Bar */}
          <div className="mt-8 flex flex-wrap gap-1.5 border-t border-dashed border-slate-200 pt-3 opacity-70 transition hover:opacity-100">
            <button
              type="button"
              onClick={() => addBlockAfter(activeBlock?.id ?? null, "paragraph")}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200"
            >
              <Plus className="h-3 w-3" /> Paragraf
            </button>
            <button
              type="button"
              onClick={() => addBlockAfter(activeBlock?.id ?? null, "heading2")}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200"
            >
              <Plus className="h-3 w-3" /> Subjudul
            </button>
            <button
              type="button"
              onClick={() => addBlockAfter(activeBlock?.id ?? null, "numbered")}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200"
            >
              <Plus className="h-3 w-3" /> Daftar Nomor
            </button>
            <button
              type="button"
              onClick={() => addBlockAfter(activeBlock?.id ?? null, "table_row")}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200"
            >
              <Plus className="h-3 w-3" /> 2 Kolom / TTD
            </button>
          </div>

          {/* Optional Footer */}
          {showHeaderFooter && (
            <div className="mt-10 flex items-center justify-between border-t border-slate-100 pt-2 text-xs text-slate-400">
              <input
                value={doc.footerText}
                onChange={(e) => onChange({ ...doc, footerText: e.target.value })}
                placeholder="Teks footer halaman (opsional)..."
                className="w-2/3 bg-transparent outline-none focus:text-slate-700"
              />
              {doc.showPageNumbers && <span>Halaman 1 dari N</span>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
