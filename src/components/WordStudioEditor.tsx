"use client";

import React, { useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Bold,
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
} from "lucide-react";

import type { RichBlock, RichBlockKind, RichDocumentSpec } from "@/types/editor";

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

export function WordStudioEditor({
  doc,
  onChange,
  onCompileToPdf,
  onExportDocx,
  busy,
}: WordStudioEditorProps) {
  const [activeBlockId, setActiveBlockId] = useState<string | null>(doc.blocks[0]?.id ?? null);
  const activeBlock = doc.blocks.find((b) => b.id === activeBlockId) ?? doc.blocks[0] ?? null;

  const updateBlock = (id: string, patch: Partial<RichBlock>) => {
    onChange({
      ...doc,
      blocks: doc.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    });
  };

  const addBlockAfter = (afterId: string | null, kind: RichBlockKind = "paragraph") => {
    const newBlock: RichBlock = {
      id: makeBlockId(),
      kind,
      text: "",
      bold: kind.startsWith("heading"),
      italic: kind === "quote",
      align: "left",
      color: kind === "quote" ? "#475569" : "#0f172a",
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

  const fontStyle =
    doc.fontFamily === "Times-Roman"
      ? 'Georgia, "Times New Roman", serif'
      : doc.fontFamily === "Courier"
        ? '"Courier New", monospace'
        : 'Inter, -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif';

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-[#f0f2f5] dark:bg-[#0f172a]">
      {/* Slim Contextual Word Block Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-[#f8fafc] px-4 py-1.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-1">
          <select
            value={doc.fontFamily}
            onChange={(e) =>
              onChange({
                ...doc,
                fontFamily: e.target.value as RichDocumentSpec["fontFamily"],
              })
            }
            className="rounded border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="Helvetica">Sans-Serif (Arial)</option>
            <option value="Times-Roman">Times New Roman</option>
            <option value="Courier">Courier New</option>
          </select>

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

          {(
            [
              { align: "left", icon: AlignLeft, title: "Rata Kiri" },
              { align: "center", icon: AlignCenter, title: "Rata Tengah" },
              { align: "right", icon: AlignRight, title: "Rata Kanan" },
            ] as const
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
            title="Garis Pemisah"
            onClick={() => addBlockAfter(activeBlock?.id ?? null, "divider")}
            className="rounded p-1.5 text-slate-600 hover:bg-slate-200/60 dark:text-slate-300"
          >
            <Minus className="h-3.5 w-3.5" />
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
            Terapkan ke PDF
          </button>
        </div>
      </div>

      {/* Realistic Microsoft Word Paper Sheet */}
      <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
        <div
          className="mx-auto min-h-[842px] max-w-[760px] bg-white px-10 py-12 text-slate-900 shadow-[0_4px_24px_rgba(15,23,42,0.14)] ring-1 ring-slate-300/80 sm:px-14"
          style={{ fontFamily: fontStyle }}
        >
          {/* Running Header */}
          <div className="mb-8 flex items-center justify-between border-b border-slate-100 pb-3 text-xs text-slate-400">
            <input
              value={doc.headerText}
              onChange={(e) => onChange({ ...doc, headerText: e.target.value })}
              placeholder="Teks header halaman..."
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

          {/* Editable Blocks */}
          <div className="space-y-2.5">
            {doc.blocks.map((block, idx) => {
              const isSelected = block.id === activeBlockId;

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

              const sizeClass =
                block.kind === "heading1"
                  ? "text-2xl font-bold tracking-tight"
                  : block.kind === "heading2"
                    ? "text-xl font-bold"
                    : block.kind === "heading3"
                      ? "text-lg font-semibold"
                      : block.kind === "quote"
                        ? "border-l-4 border-[#2b579a] pl-4 italic text-slate-600"
                        : "text-[15px] leading-relaxed";

              const alignClass =
                block.align === "center"
                  ? "text-center"
                  : block.align === "right"
                    ? "text-right"
                    : "text-left";

              return (
                <div
                  key={block.id}
                  className={`group relative flex items-start gap-2 rounded-lg px-2 py-1 transition ${
                    isSelected ? "bg-blue-50/40 ring-1 ring-blue-200/80" : "hover:bg-slate-50/70"
                  }`}
                >
                  {block.kind === "bullet" && (
                    <span className="mt-1.5 select-none text-[#2b579a]">•</span>
                  )}
                  {block.kind === "numbered" && (
                    <span className="mt-1 select-none text-xs font-semibold text-[#2b579a]">
                      {idx + 1}.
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
                      if (e.key === "Enter" && !e.shiftKey) {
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
                        : "Ketik di sini (tekan Enter untuk paragraf baru)..."
                    }
                    style={{
                      color: block.color || "#0f172a",
                      fontWeight: block.bold ? 700 : undefined,
                      fontStyle: block.italic ? "italic" : undefined,
                    }}
                    className={`w-full resize-none bg-transparent outline-none ${sizeClass} ${alignClass}`}
                  />

                  <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => moveBlock(block.id, -1)}
                      className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveBlock(block.id, 1)}
                      className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeBlock(block.id)}
                      className="rounded p-1 text-slate-400 hover:bg-white hover:text-rose-600"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Quick Add Block Bar */}
          <div className="mt-6 flex flex-wrap gap-1.5 border-t border-dashed border-slate-200 pt-4">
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
              onClick={() => addBlockAfter(activeBlock?.id ?? null, "bullet")}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200"
            >
              <Plus className="h-3 w-3" /> Poin Daftar
            </button>
            <button
              type="button"
              onClick={() => addBlockAfter(activeBlock?.id ?? null, "quote")}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200"
            >
              <Plus className="h-3 w-3" /> Kutipan
            </button>
          </div>

          {/* Running Footer */}
          <div className="mt-12 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-400">
            <input
              value={doc.footerText}
              onChange={(e) => onChange({ ...doc, footerText: e.target.value })}
              placeholder="Teks footer halaman..."
              className="w-2/3 bg-transparent outline-none focus:text-slate-700"
            />
            {doc.showPageNumbers && <span>Halaman 1 dari N</span>}
          </div>
        </div>
      </div>
    </div>
  );
}
