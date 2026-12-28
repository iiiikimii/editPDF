"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  BookmarkCheck,
  Check,
  Eraser,
  FilePlus,
  FilePlus2,
  FileText,
  Image as ImageIcon,
  Layers,
  PenTool,
  Scissors,
  Stamp,
  Trash2,
  Type,
  Upload,
  X,
} from "lucide-react";

import type { DocumentRecord, SavedSignature, SignaturePayload } from "@/types/editor";
import {
  extractTransparentSignatureFromCanvas,
  signatureFileToJpegPayload,
} from "@/lib/converters/office";

/* -------------------------------------------------------------------------- */
/* Spacious Responsive Document Upload & Quick-Start Modal                    */
/* -------------------------------------------------------------------------- */

interface UploadDocumentModalProps {
  open: boolean;
  onClose: () => void;
  onUploadFiles: (files: FileList | null) => void;
  onNewWordDoc: () => void;
  onNewBlankPdf: () => void;
}

export function UploadDocumentModal({
  open,
  onClose,
  onUploadFiles,
  onNewWordDoc,
  onNewBlankPdf,
}: UploadDocumentModalProps) {
  const [dragActive, setDragActive] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    onUploadFiles(files);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-xs sm:p-6"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between border-b border-slate-200 bg-[#2b579a] px-5 py-4 text-white dark:border-slate-800 dark:bg-[#1a365d]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15">
              <Upload className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold sm:text-base">Upload atau Buat Dokumen</h3>
              <p className="text-xs text-white/80">
                Upload PDF, Word (.docx), Gambar, atau Markdown — diproses lokal &amp; cepat
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-white/80 hover:bg-white/15 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-4 sm:p-6">
          {/* Spacious Responsive Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              handleFiles(e.dataTransfer.files);
            }}
            onClick={() => inputRef.current?.click()}
            className={`flex min-h-[190px] cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 py-8 text-center transition sm:min-h-[220px] ${
              dragActive
                ? "scale-[1.01] border-[#2b579a] bg-blue-50 dark:bg-blue-500/15"
                : "border-slate-300 bg-slate-50/80 hover:border-[#2b579a] hover:bg-blue-50/40 dark:border-slate-700 dark:bg-slate-950/60"
            }`}
          >
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-100 text-[#2b579a] shadow-xs dark:bg-blue-500/20 dark:text-blue-300">
              <Upload className="h-7 w-7" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-800 sm:text-base dark:text-slate-100">
                Tarik &amp; lepaskan file ke sini, atau klik untuk memilih
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Bisa upload beberapa file sekaligus • Teks &amp; font PDF langsung bisa diedit
              </p>
            </div>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-1.5">
              {["PDF (.pdf)", "Word (.docx)", "Gambar (PNG/JPG)", "Markdown (.md)"].map((tag) => (
                <span
                  key={tag}
                  className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  {tag}
                </span>
              ))}
            </div>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".pdf,.docx,.md,.markdown,.txt,image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                handleFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </div>

          {/* Quick-Create Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                onNewWordDoc();
                onClose();
              }}
              className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-left transition hover:border-[#2b579a] hover:bg-blue-50/40 dark:border-slate-800 dark:bg-slate-950 dark:hover:border-blue-500/50"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#2b579a] dark:bg-blue-500/15 dark:text-blue-400">
                <FileText className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-800 sm:text-sm dark:text-slate-100">
                  Dokumen Baru ala Word
                </p>
                <p className="text-[11px] text-slate-500">
                  Ketik bebas lalu simpan ke PDF atau .docx
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                onNewBlankPdf();
                onClose();
              }}
              className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-left transition hover:border-[#2b579a] hover:bg-blue-50/40 dark:border-slate-800 dark:bg-slate-950 dark:hover:border-blue-500/50"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-400">
                <FilePlus className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-800 sm:text-sm dark:text-slate-100">
                  Kertas PDF Kosong (A4)
                </p>
                <p className="text-[11px] text-slate-500">
                  Tambahkan teks, gambar, atau tanda tangan
                </p>
              </div>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Studio Tanda Tangan + Koleksi Tersimpan (Terpisah dari Dokumen)            */
/* -------------------------------------------------------------------------- */

interface SignatureModalProps {
  open: boolean;
  savedSignatures: SavedSignature[];
  onClose: () => void;
  onInsertSignature: (
    payload: SignaturePayload,
    saveMeta?: { name: string; source: "upload" | "draw" | "type" }
  ) => void;
  onDeleteSavedSignature: (id: string) => void;
}

export function SignatureModal({
  open,
  savedSignatures,
  onClose,
  onInsertSignature,
  onDeleteSavedSignature,
}: SignatureModalProps) {
  const [tab, setTab] = useState<"saved" | "upload" | "draw" | "type">(
    savedSignatures.length > 0 ? "saved" : "draw"
  );
  const [inkColor, setInkColor] = useState("#0f172a");
  const [typedName, setTypedName] = useState("Nama Anda");
  const [sigName, setSigName] = useState("Tanda Tangan Saya");
  const [saveToVault, setSaveToVault] = useState(true);
  const [removeBg, setRemoveBg] = useState(true);
  const [hasDrawn, setHasDrawn] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadDragActive, setUploadDragActive] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    if (open) {
      setTab(savedSignatures.length > 0 ? "saved" : "upload");
      setSigName(`Tanda Tangan ${savedSignatures.length + 1}`);
      setUploadError(null);
      setUploadingFile(false);
    }
  }, [open, savedSignatures.length]);

  useEffect(() => {
    if (!open || tab !== "draw") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  }, [open, tab]);

  if (!open) return null;

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const scaleX = e.currentTarget.width / rect.width;
    const scaleY = e.currentTarget.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const { x, y } = getCoords(e);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 3.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(x, y);
    setHasDrawn(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const { x, y } = getCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  };

  const commitDrawOrType = async () => {
    let sourceCanvas: HTMLCanvasElement | null = null;
    if (tab === "draw" && canvasRef.current) {
      sourceCanvas = canvasRef.current;
    } else if (tab === "type") {
      const c = document.createElement("canvas");
      c.width = 640;
      c.height = 200;
      const ctx = c.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.fillStyle = inkColor;
      ctx.font = 'italic 58px "Georgia", "Brush Script MT", serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(typedName || "Tanda Tangan", c.width / 2, c.height / 2);
      sourceCanvas = c;
    }
    if (!sourceCanvas) return;
    const payload = await extractTransparentSignatureFromCanvas(sourceCanvas, true);
    onInsertSignature(
      payload,
      saveToVault
        ? {
            name: sigName.trim() || (tab === "type" ? typedName : "Tanda Tangan"),
            source: tab === "type" ? "type" : "draw",
          }
        : undefined
    );
    onClose();
  };

  const processUploadedSignatureFile = async (file: File) => {
    setUploadingFile(true);
    setUploadError(null);
    try {
      const payload = await signatureFileToJpegPayload(file, { removeBackground: removeBg });
      const defaultLabel = sigName.trim() || file.name.replace(/\.[^.]+$/, "");
      onInsertSignature(
        payload,
        saveToVault ? { name: defaultLabel, source: "upload" } : undefined
      );
      onClose();
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? `Gagal membaca file TTD: ${err.message}`
          : "Gagal memproses file tanda tangan (pastikan gambar atau PDF tidak terkunci)."
      );
    } finally {
      setUploadingFile(false);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    await processUploadedSignatureFile(file);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-xs sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-[#2b579a] dark:bg-blue-500/15 dark:text-blue-400">
              <PenTool className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold">Koleksi &amp; Studio Tanda Tangan</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tanda tangan tersimpan terpisah dari file dokumen agar bisa dipakai ulang kapan saja
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {/* Tabs */}
          <div className="grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            {(
              [
                { id: "saved", label: `Tersimpan (${savedSignatures.length})`, icon: BookmarkCheck },
                { id: "upload", label: "Upload", icon: Upload },
                { id: "draw", label: "Gambar", icon: PenTool },
                { id: "type", label: "Ketik", icon: Type },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-medium transition sm:text-xs ${
                    tab === item.id
                      ? "bg-white text-[#2b579a] shadow-xs dark:bg-slate-900 dark:text-blue-400"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-300"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* Saved Signatures Vault Tab */}
          {tab === "saved" && (
            <div className="space-y-3">
              {savedSignatures.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 py-10 text-center dark:border-slate-700 dark:bg-slate-800/40">
                  <ImageIcon className="h-7 w-7 text-slate-400" />
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Belum ada tanda tangan tersimpan
                  </p>
                  <p className="max-w-xs text-[11px] text-slate-500">
                    Upload foto tanda tangan atau gambar di tab sebelah, lalu centang simpan agar
                    bisa dipakai ulang di PDF lain.
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab("upload")}
                    className="mt-1 rounded-lg bg-[#2b579a] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1e437a]"
                  >
                    Upload Tanda Tangan Pertama
                  </button>
                </div>
              ) : (
                <div className="grid max-h-64 grid-cols-1 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
                  {savedSignatures.map((sig) => (
                    <div
                      key={sig.id}
                      className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 transition hover:border-[#2b579a] dark:border-slate-700 dark:bg-slate-800/50"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onInsertSignature({
                            dataUrl: sig.dataUrl,
                            jpegBytes: sig.jpegBytes,
                            alphaBase64: sig.alphaBase64,
                            widthPx: sig.widthPx,
                            heightPx: sig.heightPx,
                          });
                          onClose();
                        }}
                        style={{
                          backgroundImage:
                            "linear-gradient(45deg, #f1f5f9 25%, transparent 25%), linear-gradient(-45deg, #f1f5f9 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #f1f5f9 75%), linear-gradient(-45deg, transparent 75%, #f1f5f9 75%)",
                          backgroundSize: "12px 12px",
                          backgroundPosition: "0 0, 0 6px, 6px -6px, -6px 0",
                        }}
                        className="flex h-20 w-full items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white p-2"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={sig.dataUrl}
                          alt={sig.name}
                          className="max-h-full max-w-full object-contain"
                        />
                      </button>

                      <div className="mt-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                            {sig.name}
                          </p>
                          <p className="text-[10px] text-slate-400 capitalize">
                            {sig.source === "upload"
                              ? "Upload"
                              : sig.source === "draw"
                                ? "Gambar"
                                : "Ketik"}
                            {sig.alphaBase64 ? " • Transparan" : ""}
                          </p>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              onInsertSignature({
                                dataUrl: sig.dataUrl,
                                jpegBytes: sig.jpegBytes,
                                alphaBase64: sig.alphaBase64,
                                widthPx: sig.widthPx,
                                heightPx: sig.heightPx,
                              });
                              onClose();
                            }}
                            className="rounded-md bg-[#2b579a] px-2 py-1 text-[10px] font-semibold text-white hover:bg-[#1e437a]"
                          >
                            Pakai
                          </button>
                          <button
                            type="button"
                            title="Hapus tanda tangan tersimpan"
                            onClick={() => onDeleteSavedSignature(sig.id)}
                            className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/20"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Save-to-Vault Name & Toggle for Upload / Draw / Type */}
          {tab !== "saved" && (
            <div className="flex flex-col gap-2 rounded-xl border border-blue-100 bg-blue-50/50 p-3 sm:flex-row sm:items-center sm:justify-between dark:border-blue-500/20 dark:bg-blue-500/10">
              <div className="flex-1">
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Nama Tanda Tangan
                </label>
                <input
                  value={sigName}
                  onChange={(e) => setSigName(e.target.value)}
                  placeholder="Contoh: TTD Resmi / Paraf"
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#2b579a] dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 pt-1 text-xs font-medium text-slate-700 sm:pt-5 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={saveToVault}
                  onChange={(e) => setSaveToVault(e.target.checked)}
                  className="h-4 w-4 accent-[#2b579a]"
                />
                Simpan ke Koleksi TTD
              </label>
            </div>
          )}

          {(tab === "draw" || tab === "type") && (
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-slate-500">Warna Tinta:</span>
                {["#0f172a", "#1d4ed8", "#991b1b"].map((c) => (
                  <button
                    key={c}
                    onClick={() => setInkColor(c)}
                    className={`h-6 w-6 rounded-full border-2 transition ${
                      inkColor === c
                        ? "scale-110 border-[#2b579a]"
                        : "border-slate-300 dark:border-slate-600"
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              {tab === "draw" && (
                <button
                  onClick={clearCanvas}
                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <Eraser className="h-3.5 w-3.5" /> Bersihkan
                </button>
              )}
            </div>
          )}

          {tab === "draw" && (
            <div className="overflow-hidden rounded-xl border border-dashed border-slate-300 bg-white dark:border-slate-700">
              <canvas
                ref={canvasRef}
                width={640}
                height={210}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerLeave={handlePointerUp}
                className="h-44 w-full cursor-crosshair touch-none"
              />
            </div>
          )}

          {tab === "type" && (
            <div className="space-y-3">
              <input
                type="text"
                value={typedName}
                onChange={(e) => setTypedName(e.target.value)}
                placeholder="Ketik nama lengkap Anda"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm outline-none focus:border-[#2b579a] dark:border-slate-700 dark:bg-slate-800"
              />
              <div
                className="flex h-32 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-4xl italic"
                style={{ fontFamily: '"Georgia", serif', color: inkColor }}
              >
                {typedName || "Tanda Tangan"}
              </div>
            </div>
          )}

          {tab === "upload" && (
            <div className="space-y-2.5">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-teal-50/80 px-3 py-1.5 text-xs font-medium text-teal-800 dark:bg-teal-500/15 dark:text-teal-300">
                <input
                  type="checkbox"
                  checked={removeBg}
                  onChange={(e) => setRemoveBg(e.target.checked)}
                  className="h-3.5 w-3.5 accent-teal-600"
                />
                Hapus background otomatis (hasil transparan tanpa kotak putih)
              </label>

              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setUploadDragActive(true);
                }}
                onDragLeave={() => setUploadDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setUploadDragActive(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) void processUploadedSignatureFile(f);
                }}
                className={`flex h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 text-center transition ${
                  uploadDragActive
                    ? "border-[#2b579a] bg-blue-50 dark:bg-blue-500/15"
                    : "border-slate-300 bg-slate-50 hover:border-[#2b579a] hover:bg-blue-50/40 dark:border-slate-700 dark:bg-slate-800/50"
                }`}
              >
                <Upload className="h-7 w-7 text-[#2b579a]" />
                <span className="text-sm font-semibold">
                  {uploadingFile
                    ? "Menghapus background & memproses TTD..."
                    : "Upload tanda tangan (PNG, JPG, PDF, atau Word .docx)"}
                </span>
                <span className="text-xs text-slate-500">
                  Background kertas/putih otomatis dihapus &amp; dipotong rapi mengikuti tinta TTD
                </span>
                <div className="mt-0.5 flex flex-wrap items-center justify-center gap-1.5">
                  {["PDF (.pdf)", "Word (.docx)", "PNG", "JPG / JPEG", "WebP"].map((fmt) => (
                    <span
                      key={fmt}
                      className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                    >
                      {fmt}
                    </span>
                  ))}
                </div>
                <input
                  type="file"
                  disabled={uploadingFile}
                  accept="image/*,.pdf,application/pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="hidden"
                  onChange={handleUpload}
                />
              </label>
              {uploadError && (
                <p className="rounded-lg bg-rose-50 px-3 py-1.5 text-xs text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                  {uploadError}
                </p>
              )}
            </div>
          )}
        </div>

        {(tab === "draw" || tab === "type") && (
          <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <button
              onClick={onClose}
              className="rounded-xl px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Batal
            </button>
            <button
              disabled={tab === "draw" && !hasDrawn}
              onClick={commitDrawOrType}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2b579a] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1e437a] disabled:opacity-40"
            >
              <Check className="h-3.5 w-3.5" />
              {saveToVault ? "Simpan & Tempel ke PDF" : "Tempel ke Halaman"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Modal Watermark                                                            */
/* -------------------------------------------------------------------------- */

interface WatermarkModalProps {
  open: boolean;
  onClose: () => void;
  onApply: (opts: {
    text: string;
    fontSize: number;
    opacity: number;
    angle: number;
    color: string;
  }) => void;
}

export function WatermarkModal({ open, onClose, onApply }: WatermarkModalProps) {
  const [text, setText] = useState("RAHASIA");
  const [fontSize, setFontSize] = useState(52);
  const [opacity, setOpacity] = useState(0.22);
  const [angle, setAngle] = useState(38);
  const [color, setColor] = useState("#64748b");

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Stamp className="h-4 w-4 text-[#2b579a]" />
            <h3 className="text-sm font-semibold">Tambah Watermark (Semua Halaman)</h3>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              Teks Watermark
            </label>
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-[#2b579a] dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Ukuran ({fontSize}pt)
              </label>
              <input
                type="range"
                min={20}
                max={100}
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
                className="w-full accent-[#2b579a]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Transparansi ({Math.round(opacity * 100)}%)
              </label>
              <input
                type="range"
                min={0.08}
                max={0.75}
                step={0.02}
                value={opacity}
                onChange={(e) => setOpacity(Number(e.target.value))}
                className="w-full accent-[#2b579a]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Kemiringan ({angle}°)
              </label>
              <input
                type="range"
                min={-60}
                max={60}
                value={angle}
                onChange={(e) => setAngle(Number(e.target.value))}
                className="w-full accent-[#2b579a]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Warna
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="h-8 w-10 cursor-pointer rounded border border-slate-200 bg-transparent"
                />
                <span className="text-xs text-slate-500">{color}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <button
            onClick={onClose}
            className="rounded-xl px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Batal
          </button>
          <button
            disabled={!text.trim()}
            onClick={() => {
              onApply({ text, fontSize, opacity, angle, color });
              onClose();
            }}
            className="rounded-xl bg-[#2b579a] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1e437a] disabled:opacity-40"
          >
            Terapkan Watermark
          </button>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Modal Gabung PDF                                                           */
/* -------------------------------------------------------------------------- */

interface MergeModalProps {
  open: boolean;
  documents: DocumentRecord[];
  onClose: () => void;
  onMerge: (docIds: string[], outputName: string) => void;
}

export function MergeModal({ open, documents, onClose, onMerge }: MergeModalProps) {
  const [selected, setSelected] = useState<string[]>([]);
  const [outputName, setOutputName] = useState("Dokumen Gabungan.pdf");

  useEffect(() => {
    if (open) {
      setSelected(documents.slice(0, 2).map((d) => d.id));
    }
  }, [open, documents]);

  if (!open) return null;

  const toggle = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const moveSelected = (id: string, dir: -1 | 1) => {
    setSelected((prev) => {
      const idx = prev.indexOf(id);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#2b579a]" />
            <h3 className="text-sm font-semibold">Gabung PDF (Merge)</h3>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-5">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              Nama File Hasil
            </label>
            <input
              value={outputName}
              onChange={(e) => setOutputName(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-[#2b579a] dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <p className="text-xs text-slate-500">
            Pilih minimal 2 file PDF sesuai urutan penggabungan:
          </p>
          <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
            {documents.map((doc) => {
              const orderIdx = selected.indexOf(doc.id);
              const isSelected = orderIdx !== -1;
              return (
                <div
                  key={doc.id}
                  className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition ${
                    isSelected
                      ? "border-[#2b579a] bg-blue-50/70 dark:bg-blue-500/15"
                      : "border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggle(doc.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    {isSelected && (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#2b579a] text-[10px] font-bold text-white">
                        {orderIdx + 1}
                      </span>
                    )}
                    <span className="truncate font-medium">{doc.name}</span>
                  </button>
                  <div className="ml-2 flex shrink-0 items-center gap-1 text-slate-500">
                    <span>{doc.pageCount} hal</span>
                    {isSelected && (
                      <>
                        <button
                          type="button"
                          disabled={orderIdx === 0}
                          title="Geser ke atas"
                          onClick={() => moveSelected(doc.id, -1)}
                          className="rounded p-0.5 hover:bg-white disabled:opacity-30 dark:hover:bg-slate-800"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={orderIdx === selected.length - 1}
                          title="Geser ke bawah"
                          onClick={() => moveSelected(doc.id, 1)}
                          className="rounded p-0.5 hover:bg-white disabled:opacity-30 dark:hover:bg-slate-800"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <button
            onClick={onClose}
            className="rounded-xl px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Batal
          </button>
          <button
            disabled={selected.length < 2}
            onClick={() => {
              onMerge(selected, outputName || "Dokumen Gabungan.pdf");
              onClose();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#2b579a] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1e437a] disabled:opacity-40"
          >
            <FilePlus2 className="h-3.5 w-3.5" /> Gabungkan ({selected.length})
          </button>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Modal Pisah / Ekstrak Halaman                                              */
/* -------------------------------------------------------------------------- */

interface SplitModalProps {
  open: boolean;
  pageCount: number;
  docName: string;
  onClose: () => void;
  onExtract: (pages: number[], outputName: string) => void;
}

export function SplitModal({ open, pageCount, docName, onClose, onExtract }: SplitModalProps) {
  const [rangeText, setRangeText] = useState("1");
  const [outputName, setOutputName] = useState("");

  useEffect(() => {
    if (open) {
      setRangeText(pageCount > 1 ? `1-${Math.min(2, pageCount)}` : "1");
      setOutputName(`${docName.replace(/\.pdf$/i, "")} (Ekstrak).pdf`);
    }
  }, [open, pageCount, docName]);

  if (!open) return null;

  const parsePages = (): number[] => {
    const result: number[] = [];
    for (const part of rangeText.split(",")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      if (trimmed.includes("-")) {
        const [a, b] = trimmed.split("-").map((n) => parseInt(n.trim(), 10));
        if (!Number.isNaN(a) && !Number.isNaN(b)) {
          const start = Math.max(1, Math.min(a, b));
          const end = Math.min(pageCount, Math.max(a, b));
          for (let p = start; p <= end; p++) result.push(p);
        }
      } else {
        const p = parseInt(trimmed, 10);
        if (!Number.isNaN(p) && p >= 1 && p <= pageCount) result.push(p);
      }
    }
    return result;
  };

  const parsedPages = parsePages();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Scissors className="h-4 w-4 text-[#2b579a]" />
            <h3 className="text-sm font-semibold">Pisah / Ekstrak Halaman</h3>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              Halaman yang Diambil (1 sampai {pageCount}, contoh: <code>1-3, 5</code>)
            </label>
            <input
              value={rangeText}
              onChange={(e) => setRangeText(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-[#2b579a] dark:border-slate-700 dark:bg-slate-800"
            />
            {pageCount <= 24 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {Array.from({ length: pageCount }, (_, i) => i + 1).map((pg) => {
                  const active = parsedPages.includes(pg);
                  return (
                    <button
                      key={pg}
                      type="button"
                      onClick={() => {
                        const set = new Set(parsedPages);
                        if (set.has(pg)) set.delete(pg);
                        else set.add(pg);
                        const sorted = Array.from(set).sort((a, b) => a - b);
                        setRangeText(sorted.join(", "));
                      }}
                      className={`h-7 min-w-[28px] rounded-md px-1.5 text-xs font-semibold transition ${
                        active
                          ? "bg-[#2b579a] text-white"
                          : "border border-slate-200 bg-white text-slate-600 hover:border-[#2b579a] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      {pg}
                    </button>
                  );
                })}
              </div>
            )}
            <p className="mt-1.5 text-xs text-slate-500">Terpilih {parsedPages.length} halaman</p>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              Nama Dokumen Baru
            </label>
            <input
              value={outputName}
              onChange={(e) => setOutputName(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-[#2b579a] dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <button
            onClick={onClose}
            className="rounded-xl px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Batal
          </button>
          <button
            disabled={parsedPages.length === 0}
            onClick={() => {
              onExtract(parsedPages, outputName || "Ekstrak.pdf");
              onClose();
            }}
            className="rounded-xl bg-[#2b579a] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1e437a] disabled:opacity-40"
          >
            Simpan ke Workspace
          </button>
        </div>
      </div>
    </div>
  );
}
