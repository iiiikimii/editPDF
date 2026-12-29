"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FilePlus, FileText, Upload } from "lucide-react";

import type {
  CanvasAnnotation,
  DocumentFontProfile,
  DocumentRecord,
  EditorMode,
  EditorTool,
  FolderItem,
  PdfInfo,
  RibbonTab,
  RichDocumentSpec,
  SavedSignature,
  SignaturePayload,
  StorageStats,
  TextAlign,
} from "@/types/editor";
import { workspaceStorage } from "@/lib/storage/indexeddb";
import * as pdfEngine from "@/lib/wasm/pdf-engine";
import {
  createDefaultRichDocument,
  exportPdfToMarkdown,
  exportToDocxBlob,
  extractPdfPagesText,
  imageToJpegPayload,
  importDocxToRichDocAndPdf,
  importImageToPdf,
  importTextOrMarkdownToPdf,
} from "@/lib/converters/office";
import { TopRibbon } from "./TopRibbon";
import { WorkspaceSidebar } from "./WorkspaceSidebar";
import { PdfCanvasEditor } from "./PdfCanvasEditor";
import { WordStudioEditor } from "./WordStudioEditor";
import {
  MergeModal,
  SignatureModal,
  SplitModal,
  UploadDocumentModal,
  WatermarkModal,
} from "./Modals";

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildWelcomeRichSpec(): RichDocumentSpec {
  return {
    title: "Panduan Cepat EditPDF",
    author: "EditPDF Studio",
    pageWidth: 595.28,
    pageHeight: 841.89,
    margin: 56,
    fontFamily: "Helvetica",
    bodyFontSize: 12,
    lineHeight: 1.55,
    showPageNumbers: true,
    headerText: "EditPDF — Editor PDF Gratis Berbasis Rust & WebAssembly",
    footerText: "Tersimpan lokal di browser Anda (ramah SSD & privasi terjaga)",
    blocks: [
      {
        id: "w1",
        kind: "heading1",
        text: "Selamat Datang di EditPDF",
        bold: true,
        italic: false,
        align: "left",
        color: "#0f172a",
      },
      {
        id: "w2",
        kind: "paragraph",
        text: "Klik langsung kalimat ini untuk mengeditnya di tempat! Kotak teks tetap 1 baris (melebar ke kanan, tidak menutupi baris di bawahnya).",
        bold: false,
        italic: false,
        align: "left",
        color: "#1e293b",
      },
      {
        id: "w3",
        kind: "heading2",
        text: "Fitur Utama EditPDF",
        bold: true,
        italic: false,
        align: "left",
        color: "#2b579a",
      },
      {
        id: "w4",
        kind: "bullet",
        text: "Tarik & lepaskan PDF, Word (.docx), atau Gambar ke mana saja di layar untuk langsung membukanya.",
        bold: false,
        italic: false,
        align: "left",
        color: "#1e293b",
      },
      {
        id: "w5",
        kind: "bullet",
        text: "Font otomatis menyesuaikan isi file PDF yang di-upload, atau klik 'Semua Teks' di toolbar Font untuk menyamakan font seluruh halaman.",
        bold: false,
        italic: false,
        align: "left",
        color: "#1e293b",
      },
      {
        id: "w6",
        kind: "bullet",
        text: "Simpan tanda tangan Anda di tab khusus TTD (terpisah dari dokumen) agar bisa ditempel ulang kapan saja.",
        bold: false,
        italic: false,
        align: "left",
        color: "#1e293b",
      },
    ],
  };
}

interface HistorySnapshot {
  pdfBytes: Uint8Array;
  annotations: CanvasAnnotation[];
}

export function EditPdfApp() {
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [savedSignatures, setSavedSignatures] = useState<SavedSignature[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string | "ALL" | "STARRED">("ALL");
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [storageStats, setStorageStats] = useState<StorageStats>({
    folderCount: 0,
    documentCount: 0,
    totalBytes: 0,
  });

  const [pdfInfo, setPdfInfo] = useState<PdfInfo | null>(null);
  const [fontProfile, setFontProfile] = useState<DocumentFontProfile | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [mode, setMode] = useState<EditorMode>("pdf");
  const [activeTab, setActiveTab] = useState<RibbonTab>("home");
  const [activeTool, setActiveTool] = useState<EditorTool>("edit-pdf");
  const [showGuides, setShowGuides] = useState(true);
  const [findOpen, setFindOpen] = useState(false);
  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState(false);
  const [globalDragOver, setGlobalDragOver] = useState(false);

  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Modals
  const [uploadOpen, setUploadOpen] = useState(false);
  const [sigOpen, setSigOpen] = useState(false);
  const [watermarkOpen, setWatermarkOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [splitOpen, setSplitOpen] = useState(false);

  const [toolDefaults, setToolDefaults] = useState({
    fontFamily: "Helvetica" as "Helvetica" | "Times-Roman" | "Courier",
    displayFont: "Arial",
    fontSize: 12,
    color: "#0f172a",
    fillColor: "",
    opacity: 1,
    strokeWidth: 2,
    bold: false,
    italic: false,
    underline: false,
    align: "left" as TextAlign,
  });

  const [undoStack, setUndoStack] = useState<HistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<HistorySnapshot[]>([]);
  const applyFontAllRef = useRef<
    | ((opts: {
        fontFamily: "Helvetica" | "Times-Roman" | "Courier";
        displayFont: string;
        fontSize?: number;
        color?: string;
      }) => void)
    | null
  >(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  const activeDoc = useMemo(
    () => documents.find((d) => d.id === activeDocId) ?? null,
    [documents, activeDocId]
  );

  const refreshStats = useCallback(async () => {
    const stats = await workspaceStorage.getStats();
    setStorageStats(stats);
  }, []);

  // Collapse sidebar initially on narrow/mobile screens so paper gets full responsive width
  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setSidebarOpen(false);
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add("dark");
    else root.classList.remove("dark");
  }, [darkMode]);

  // Flush debounced IndexedDB saves on tab close so edits are never lost
  useEffect(() => {
    const onBeforeUnload = () => {
      void workspaceStorage.flushPendingSaves();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  // Initial boot: initialize Rust/WASM + IndexedDB workspace + dedicated Saved Signatures store
  useEffect(() => {
    let mounted = true;
    async function bootstrap() {
      try {
        await pdfEngine.getEngineVersion();

        let [loadedFolders, loadedDocs, loadedSigs] = await Promise.all([
          workspaceStorage.listFolders(),
          workspaceStorage.listDocuments(),
          workspaceStorage.listSignatures(),
        ]);

        if (loadedDocs.length === 0) {
          const starterFolder: FolderItem = {
            id: uid("fld"),
            name: "Dokumen Saya",
            parentId: null,
            color: "#2b579a",
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };
          await workspaceStorage.saveFolder(starterFolder);

          const welcomeSpec = buildWelcomeRichSpec();
          const welcomePdf = await pdfEngine.createDocumentPdf(welcomeSpec);
          const info = await pdfEngine.inspectPdf(welcomePdf);

          const welcomeDoc: DocumentRecord = {
            id: uid("doc"),
            name: "Panduan Cepat EditPDF.pdf",
            folderId: starterFolder.id,
            mode: "pdf",
            size: welcomePdf.byteLength,
            pageCount: info.pageCount,
            pdfBytes: welcomePdf,
            annotations: [],
            richDoc: welcomeSpec,
            starred: true,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };
          await workspaceStorage.saveDocument(welcomeDoc);
          loadedFolders = [starterFolder];
          loadedDocs = [welcomeDoc];
        }

        if (!mounted) return;
        setFolders(loadedFolders);
        setDocuments(loadedDocs);
        setSavedSignatures(loadedSigs);
        setActiveDocId(loadedDocs[0]?.id ?? null);
        await refreshStats();
      } catch (err) {
        if (mounted) {
          showToast(err instanceof Error ? err.message : "Gagal memuat engine Rust/WASM");
        }
      }
    }
    void bootstrap();
    return () => {
      mounted = false;
    };
  }, [refreshStats, showToast]);

  // Inspect active PDF whenever its bytes change
  useEffect(() => {
    let cancelled = false;
    async function runInspect() {
      if (!activeDoc) {
        setPdfInfo(null);
        return;
      }
      try {
        const info = await pdfEngine.inspectPdf(activeDoc.pdfBytes);
        if (!cancelled) {
          setPdfInfo(info);
          setCurrentPage((p) => Math.max(1, Math.min(p, info.pageCount)));
        }
      } catch {
        if (!cancelled) setPdfInfo(null);
      }
    }
    void runInspect();
    return () => {
      cancelled = true;
    };
  }, [activeDoc]);

  const mutateActiveDoc = useCallback(
    (
      updater: (doc: DocumentRecord) => DocumentRecord,
      options?: { recordHistory?: boolean; immediateSave?: boolean }
    ) => {
      if (!activeDocId) return;
      setDocuments((prev) => {
        const current = prev.find((d) => d.id === activeDocId);
        if (!current) return prev;
        if (options?.recordHistory) {
          setUndoStack((u) => [
            ...u.slice(-19),
            { pdfBytes: current.pdfBytes, annotations: current.annotations },
          ]);
          setRedoStack([]);
        }
        const updated = updater(current);
        if (options?.immediateSave) {
          void workspaceStorage.saveDocument(updated).then(() => refreshStats());
        } else {
          workspaceStorage.scheduleDocumentSave(updated);
        }
        return prev.map((d) => (d.id === activeDocId ? updated : d));
      });
    },
    [activeDocId, refreshStats]
  );

  const handleUndo = useCallback(() => {
    if (!activeDoc || undoStack.length === 0) return;
    const snap = undoStack[undoStack.length - 1];
    setUndoStack((u) => u.slice(0, -1));
    setRedoStack((r) => [
      ...r.slice(-19),
      { pdfBytes: activeDoc.pdfBytes, annotations: activeDoc.annotations },
    ]);
    mutateActiveDoc(
      (doc) => ({
        ...doc,
        pdfBytes: snap.pdfBytes,
        size: snap.pdfBytes.byteLength,
        annotations: snap.annotations,
        updatedAt: Date.now(),
      }),
      { recordHistory: false }
    );
  }, [activeDoc, undoStack, mutateActiveDoc]);

  const handleRedo = useCallback(() => {
    if (!activeDoc || redoStack.length === 0) return;
    const snap = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [
      ...u.slice(-19),
      { pdfBytes: activeDoc.pdfBytes, annotations: activeDoc.annotations },
    ]);
    mutateActiveDoc(
      (doc) => ({
        ...doc,
        pdfBytes: snap.pdfBytes,
        size: snap.pdfBytes.byteLength,
        annotations: snap.annotations,
        updatedAt: Date.now(),
      }),
      { recordHistory: false }
    );
  }, [activeDoc, redoStack, mutateActiveDoc]);

  /**
   * Produces up-to-date PDF bytes for a document, always applying live non-empty edits
   * (or compiling Word Studio changes) so Download, Print, Export, Merge, Split, and Compress
   * NEVER drop recent edits.
   */
  const getMaterializedPdfBytes = useCallback(
    async (doc: DocumentRecord, useRichDoc = false): Promise<Uint8Array> => {
      if (useRichDoc && doc.richDoc) {
        return pdfEngine.createDocumentPdf(doc.richDoc);
      }
      const meaningfulEdits = doc.annotations.filter((a) => {
        if (a.kind !== "text") return true;
        if (!a.sourceBlockId && a.text.trim() === "") return false;
        if (a.sourceBlockId && a.originalText !== undefined) {
          const refX =
            a.coverRects && a.coverRects.length > 0
              ? Math.min(...a.coverRects.map((r) => r.x))
              : a.coverRect?.x;
          const refY =
            a.coverRects && a.coverRects.length > 0
              ? Math.min(...a.coverRects.map((r) => r.y))
              : a.coverRect?.y;
          if (refX !== undefined && refY !== undefined) {
            const sameText = a.text === a.originalText;
            const samePos = Math.abs(a.x - refX) < 0.004 && Math.abs(a.y - refY) < 0.004;
            if (sameText && samePos && !a.underline && !a.fillColor) return false;
          }
        }
        return true;
      });
      if (meaningfulEdits.length === 0) return doc.pdfBytes;
      return pdfEngine.applyAnnotations(doc.pdfBytes, meaningfulEdits);
    },
    []
  );

  const handleCommitEdits = useCallback(async () => {
    if (!activeDoc || activeDoc.annotations.length === 0) return;
    setBusyLabel("Menyimpan perubahan...");
    try {
      const nextBytes = await getMaterializedPdfBytes(activeDoc, false);
      const info = await pdfEngine.inspectPdf(nextBytes);
      mutateActiveDoc(
        (doc) => ({
          ...doc,
          pdfBytes: nextBytes,
          size: nextBytes.byteLength,
          pageCount: info.pageCount,
          annotations: [],
          updatedAt: Date.now(),
        }),
        { recordHistory: true, immediateSave: true }
      );
      setSelectedAnnId(null);
      showToast("Semua perubahan berhasil disimpan ke file PDF!");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal menyimpan perubahan");
    } finally {
      setBusyLabel(null);
    }
  }, [activeDoc, getMaterializedPdfBytes, mutateActiveDoc, showToast]);

  const handlePrintPdf = useCallback(async () => {
    if (!activeDoc) return;
    setBusyLabel("Menyiapkan cetak...");
    try {
      const bytes = await getMaterializedPdfBytes(activeDoc, mode === "document");
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blobUrl = URL.createObjectURL(new Blob([copy], { type: "application/pdf" }));
      const win = window.open(blobUrl, "_blank");
      if (win) {
        win.addEventListener("load", () => {
          try {
            win.print();
          } catch {
            // user can press print in the opened PDF tab
          }
        });
      } else {
        showToast("Popup diblokir browser — izinkan popup untuk mencetak PDF");
      }
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal menyiapkan cetak PDF");
    } finally {
      setBusyLabel(null);
    }
  }, [activeDoc, mode, getMaterializedPdfBytes, showToast]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod && key === "f") {
        e.preventDefault();
        if (mode !== "pdf") setMode("pdf");
        setFindOpen((v) => !v);
        return;
      }

      if (mod && key === "s") {
        e.preventDefault();
        if (mode === "pdf" && activeDoc && activeDoc.annotations.length > 0) {
          void handleCommitEdits();
        } else {
          void workspaceStorage.flushPendingSaves();
          showToast("Dokumen tersimpan otomatis di perangkat Anda");
        }
        return;
      }

      if (mod && key === "p") {
        e.preventDefault();
        void handlePrintPdf();
        return;
      }

      if (e.key === "Escape") {
        if (findOpen) setFindOpen(false);
        else setSelectedAnnId(null);
        return;
      }

      // Arrow keys nudge selected annotation with pixel-level precision when not typing
      if (
        !inInput &&
        selectedAnnId &&
        (e.key === "ArrowUp" ||
          e.key === "ArrowDown" ||
          e.key === "ArrowLeft" ||
          e.key === "ArrowRight")
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 0.01 : 0.002;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        mutateActiveDoc((doc) => ({
          ...doc,
          annotations: doc.annotations.map((a) =>
            a.id === selectedAnnId
              ? {
                  ...a,
                  x: Math.max(0, Math.min(0.96, a.x + dx)),
                  y: Math.max(0, Math.min(0.96, a.y + dy)),
                }
              : a
          ),
          updatedAt: Date.now(),
        }));
        return;
      }

      if (!inInput && mode === "pdf" && activeDoc) {
        const total = pdfInfo?.pageCount ?? activeDoc.pageCount;
        if (e.key === "PageDown") {
          e.preventDefault();
          setCurrentPage((p) => Math.min(total, p + 1));
          return;
        }
        if (e.key === "PageUp") {
          e.preventDefault();
          setCurrentPage((p) => Math.max(1, p - 1));
          return;
        }
      }

      if (mod && selectedAnnId && (key === "b" || key === "i" || key === "u")) {
        e.preventDefault();
        mutateActiveDoc((doc) => ({
          ...doc,
          annotations: doc.annotations.map((a) => {
            if (a.id !== selectedAnnId) return a;
            if (key === "b") return { ...a, bold: !a.bold };
            if (key === "i") return { ...a, italic: !a.italic };
            return { ...a, underline: !a.underline };
          }),
          updatedAt: Date.now(),
        }));
        return;
      }

      if (mod && key === "z" && !inInput) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (mod && key === "y" && !inInput) {
        e.preventDefault();
        handleRedo();
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedAnnId && !inInput) {
        e.preventDefault();
        mutateActiveDoc(
          (doc) => ({
            ...doc,
            annotations: doc.annotations.filter((a) => a.id !== selectedAnnId),
            updatedAt: Date.now(),
          }),
          { recordHistory: true }
        );
        setSelectedAnnId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    handleUndo,
    handleRedo,
    handleCommitEdits,
    handlePrintPdf,
    selectedAnnId,
    mutateActiveDoc,
    mode,
    activeDoc,
    pdfInfo,
    findOpen,
    showToast,
  ]);

  /* ----------------------------- Font Auto-Sync ----------------------------- */

  const handleFontProfileDetected = useCallback((profile: DocumentFontProfile | null) => {
    setFontProfile(profile);
    if (profile) {
      setToolDefaults((prev) => ({
        ...prev,
        fontFamily: profile.dominantFamily,
        displayFont: profile.dominantDisplayFont,
        fontSize: profile.dominantSize,
      }));
    }
  }, []);

  /* ----------------------------- Folder Actions ----------------------------- */

  const handleCreateFolder = async (name: string, color: string) => {
    const folder: FolderItem = {
      id: uid("fld"),
      name,
      parentId: null,
      color,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await workspaceStorage.saveFolder(folder);
    setFolders((prev) => [...prev, folder].sort((a, b) => a.name.localeCompare(b.name)));
    setSelectedFolderId(folder.id);
    await refreshStats();
    showToast(`Folder "${name}" berhasil dibuat`);
  };

  const handleDeleteFolder = async (id: string) => {
    await workspaceStorage.deleteFolder(id);
    const [nextFolders, nextDocs] = await Promise.all([
      workspaceStorage.listFolders(),
      workspaceStorage.listDocuments(),
    ]);
    setFolders(nextFolders);
    setDocuments(nextDocs);
    if (selectedFolderId === id) setSelectedFolderId("ALL");
    await refreshStats();
    showToast("Folder dihapus (file tetap aman di Semua File)");
  };

  /* -------------------- Dedicated Saved Signatures Actions ------------------ */

  const saveNewSignatureToVault = async (
    name: string,
    source: "upload" | "draw" | "type",
    payload: SignaturePayload
  ) => {
    const sig: SavedSignature = {
      id: uid("ttd"),
      name,
      source,
      dataUrl: payload.dataUrl,
      jpegBytes: payload.jpegBytes,
      alphaBase64: payload.alphaBase64,
      widthPx: payload.widthPx,
      heightPx: payload.heightPx,
      createdAt: Date.now(),
    };
    await workspaceStorage.saveSignature(sig);
    setSavedSignatures((prev) => [sig, ...prev]);
    return sig;
  };

  const handleDeleteSavedSignature = async (sigId: string) => {
    await workspaceStorage.deleteSignature(sigId);
    setSavedSignatures((prev) => prev.filter((s) => s.id !== sigId));
    showToast("Tanda tangan dihapus dari koleksi");
  };

  const placeSignatureOnPage = async (payload: SignaturePayload) => {
    if (!activeDoc) {
      showToast("Buka dokumen PDF terlebih dahulu untuk menempelkan tanda tangan");
      return;
    }
    const id = uid("sig");
    let compiledBytes: Uint8Array | null = null;
    let compiledPageCount: number | null = null;
    if (mode === "document" && activeDoc.richDoc) {
      try {
        compiledBytes = await pdfEngine.createDocumentPdf(activeDoc.richDoc);
        compiledPageCount = (await pdfEngine.inspectPdf(compiledBytes)).pageCount;
      } catch {
        // fallback to existing bytes
      }
    }
    if (mode !== "pdf") setMode("pdf");
    const pageMeta = pdfInfo?.pages.find((p) => p.pageNumber === currentPage);
    const pageAspect =
      pageMeta && pageMeta.height > 0 ? pageMeta.width / pageMeta.height : 595.28 / 841.89;
    const sigAspect = Math.max(0.25, payload.widthPx / Math.max(1, payload.heightPx));
    let normW = 0.28;
    let normH = (normW * pageAspect) / sigAspect;
    if (normH > 0.22) {
      normH = 0.22;
      normW = Math.min(0.45, (normH * sigAspect) / pageAspect);
    } else if (normH < 0.04) {
      normH = 0.04;
      normW = Math.min(0.45, (normH * sigAspect) / pageAspect);
    }
    mutateActiveDoc(
      (doc) => ({
        ...doc,
        ...(compiledBytes
          ? {
              pdfBytes: compiledBytes,
              size: compiledBytes.byteLength,
              pageCount: compiledPageCount ?? doc.pageCount,
            }
          : {}),
        annotations: [
          ...doc.annotations,
          {
            id,
            page: currentPage,
            kind: "image",
            x: 0.56,
            y: 0.74,
            width: normW,
            height: normH,
            text: "",
            fontFamily: "Helvetica",
            fontSize: 12,
            bold: false,
            italic: false,
            color: "#0f172a",
            fillColor: "",
            opacity: 1,
            strokeWidth: 0,
            points: [],
            imageDataUrl: payload.dataUrl,
            imageJpegBytes: payload.jpegBytes,
            imageAlphaBase64: payload.alphaBase64,
            imageWidthPx: payload.widthPx,
            imageHeightPx: payload.heightPx,
          },
        ],
        updatedAt: Date.now(),
      }),
      { recordHistory: true }
    );
    setSelectedAnnId(id);
    setActiveTool("edit-pdf");
    showToast("Tanda tangan transparan ditempel — geser atau ubah ukurannya di halaman");
  };

  const handleInsertSignatureFromModal = async (
    payload: SignaturePayload,
    saveMeta?: { name: string; source: "upload" | "draw" | "type" }
  ) => {
    if (saveMeta) {
      await saveNewSignatureToVault(saveMeta.name, saveMeta.source, payload);
    }
    await placeSignatureOnPage(payload);
    if (saveMeta) {
      showToast(`Tanda tangan "${saveMeta.name}" disimpan ke Koleksi TTD & ditempel ke PDF`);
    }
  };

  /* ---------------------------- Document Actions ---------------------------- */

  const addDocumentRecord = async (doc: DocumentRecord, switchMode?: EditorMode) => {
    await workspaceStorage.saveDocument(doc);
    setDocuments((prev) => [doc, ...prev]);
    setActiveDocId(doc.id);
    setCurrentPage(1);
    setSelectedAnnId(null);
    setUndoStack([]);
    setRedoStack([]);
    if (switchMode) setMode(switchMode);
    if (switchMode === "pdf") setActiveTool("edit-pdf");
    await refreshStats();
  };

  const handleNewBlankPdf = async () => {
    setBusyLabel("Membuat PDF...");
    try {
      const bytes = await pdfEngine.createBlankPdf(595.28, 841.89, 1, "Dokumen Baru");
      const folderId =
        selectedFolderId !== "ALL" && selectedFolderId !== "STARRED" ? selectedFolderId : null;
      await addDocumentRecord(
        {
          id: uid("doc"),
          name: `Dokumen ${documents.length + 1}.pdf`,
          folderId,
          mode: "pdf",
          size: bytes.byteLength,
          pageCount: 1,
          pdfBytes: bytes,
          annotations: [],
          starred: false,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        "pdf"
      );
      showToast("PDF kosong berhasil dibuat");
    } finally {
      setBusyLabel(null);
    }
  };

  const handleNewWordDoc = async () => {
    setBusyLabel("Membuat Dokumen...");
    try {
      const title = `Dokumen ${documents.length + 1}`;
      const richDoc = createDefaultRichDocument(title);
      const bytes = await pdfEngine.createDocumentPdf(richDoc);
      const folderId =
        selectedFolderId !== "ALL" && selectedFolderId !== "STARRED" ? selectedFolderId : null;
      await addDocumentRecord(
        {
          id: uid("doc"),
          name: `${title}.pdf`,
          folderId,
          mode: "document",
          size: bytes.byteLength,
          pageCount: 1,
          pdfBytes: bytes,
          annotations: [],
          richDoc,
          starred: false,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        "document"
      );
      showToast("Dokumen Word baru siap diketik");
    } finally {
      setBusyLabel(null);
    }
  };

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusyLabel("Membuka file...");
    const folderId =
      selectedFolderId !== "ALL" && selectedFolderId !== "STARRED" ? selectedFolderId : null;

    try {
      for (const file of Array.from(files)) {
        const lower = file.name.toLowerCase();
        if (lower.endsWith(".pdf")) {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const info = await pdfEngine.inspectPdf(bytes);
          await addDocumentRecord(
            {
              id: uid("doc"),
              name: file.name,
              folderId,
              mode: "pdf",
              size: bytes.byteLength,
              pageCount: info.pageCount,
              pdfBytes: bytes,
              annotations: [],
              starred: false,
              createdAt: Date.now(),
              updatedAt: Date.now(),
            },
            "pdf"
          );
          showToast(`"${file.name}" siap diedit — font otomatis disesuaikan dengan isi file!`);
        } else if (lower.endsWith(".docx")) {
          const { richDoc, pdfBytes } = await importDocxToRichDocAndPdf(file);
          const info = await pdfEngine.inspectPdf(pdfBytes);
          await addDocumentRecord(
            {
              id: uid("doc"),
              name: `${file.name.replace(/\.docx$/i, "")}.pdf`,
              folderId,
              mode: "pdf",
              size: pdfBytes.byteLength,
              pageCount: info.pageCount,
              pdfBytes,
              annotations: [],
              richDoc,
              starred: false,
              createdAt: Date.now(),
              updatedAt: Date.now(),
            },
            "pdf"
          );
          showToast(
            `File Word "${file.name}" siap diedit — tata letak & font asli terjaga! Klik teks untuk edit atau klik "Mode Ketik Word".`
          );
        } else if (lower.endsWith(".md") || lower.endsWith(".markdown") || lower.endsWith(".txt")) {
          const text = await file.text();
          const { richDoc, pdfBytes } = await importTextOrMarkdownToPdf(file.name, text);
          const info = await pdfEngine.inspectPdf(pdfBytes);
          await addDocumentRecord(
            {
              id: uid("doc"),
              name: `${file.name.replace(/\.(md|markdown|txt)$/i, "")}.pdf`,
              folderId,
              mode: "document",
              size: pdfBytes.byteLength,
              pageCount: info.pageCount,
              pdfBytes,
              annotations: [],
              richDoc,
              starred: false,
              createdAt: Date.now(),
              updatedAt: Date.now(),
            },
            "document"
          );
          showToast(`"${file.name}" berhasil dikonversi ke PDF`);
        } else if (file.type.startsWith("image/")) {
          const pdfBytes = await importImageToPdf(file);
          await addDocumentRecord(
            {
              id: uid("doc"),
              name: `${file.name.replace(/\.[^.]+$/, "")}.pdf`,
              folderId,
              mode: "pdf",
              size: pdfBytes.byteLength,
              pageCount: 1,
              pdfBytes,
              annotations: [],
              starred: false,
              createdAt: Date.now(),
              updatedAt: Date.now(),
            },
            "pdf"
          );
          showToast(`Gambar "${file.name}" berhasil dijadikan PDF`);
        } else {
          showToast(`Format tidak didukung: ${file.name}`);
        }
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal membuka file");
    } finally {
      setBusyLabel(null);
    }
  };

  /* --------------------------- Rust PDF Operations -------------------------- */

  const handleDownloadPdf = async () => {
    if (!activeDoc) return;
    setBusyLabel("Menyusun PDF...");
    try {
      const bytes = await getMaterializedPdfBytes(activeDoc, mode === "document");
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const filename = activeDoc.name.toLowerCase().endsWith(".pdf")
        ? activeDoc.name
        : `${activeDoc.name}.pdf`;
      downloadBlob(new Blob([copy], { type: "application/pdf" }), filename);
      showToast(`Berhasil download "${filename}"`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal menyusun PDF");
    } finally {
      setBusyLabel(null);
    }
  };

  const handleExportDocx = async () => {
    if (!activeDoc) return;
    setBusyLabel("Mengonversi ke Word...");
    try {
      const bytes = await getMaterializedPdfBytes(activeDoc, mode === "document");
      const blob = await exportToDocxBlob(
        activeDoc.name.replace(/\.pdf$/i, ""),
        bytes,
        mode === "document" ? activeDoc.richDoc : undefined
      );
      downloadBlob(blob, `${activeDoc.name.replace(/\.pdf$/i, "")}.docx`);
      showToast("Berhasil export ke file Word (.docx)");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal export ke Word");
    } finally {
      setBusyLabel(null);
    }
  };

  const handleExportMarkdown = async () => {
    if (!activeDoc) return;
    setBusyLabel("Export Markdown...");
    try {
      const bytes = await getMaterializedPdfBytes(activeDoc, mode === "document");
      const md = await exportPdfToMarkdown(
        activeDoc.name.replace(/\.pdf$/i, ""),
        bytes,
        mode === "document" ? activeDoc.richDoc : undefined
      );
      downloadBlob(
        new Blob([md], { type: "text/markdown;charset=utf-8" }),
        `${activeDoc.name.replace(/\.pdf$/i, "")}.md`
      );
      showToast("Berhasil export ke Markdown (.md)");
    } finally {
      setBusyLabel(null);
    }
  };

  const handleExportPagePng = async () => {
    if (!activeDoc) return;
    setBusyLabel("Merender PNG...");
    try {
      // Materialize all live edits first so exported PNG ALWAYS includes text edits, signatures, and drawings!
      const bytes = await getMaterializedPdfBytes(activeDoc, mode === "document");
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise;
      const safePage = Math.max(1, Math.min(currentPage, pdf.numPages));
      const page = await pdf.getPage(safePage);
      const viewport = page.getViewport({ scale: 2.0 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas context unavailable");
      await page.render({ canvasContext: ctx, viewport }).promise;
      await pdf.destroy();

      const a = document.createElement("a");
      a.href = canvas.toDataURL("image/png");
      a.download = `${activeDoc.name.replace(/\.pdf$/i, "")}-hal-${safePage}.png`;
      a.click();
      showToast(`Halaman ${safePage} berhasil disimpan sebagai PNG (termasuk semua editan)`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal export PNG");
    } finally {
      setBusyLabel(null);
    }
  };

  const runPageOp = async (
    label: string,
    op: (bytes: Uint8Array) => Promise<Uint8Array>,
    nextPage?: number
  ) => {
    if (!activeDoc) return;
    setBusyLabel(label);
    try {
      const baseBytes =
        activeDoc.annotations.length > 0
          ? await pdfEngine.applyAnnotations(activeDoc.pdfBytes, activeDoc.annotations)
          : activeDoc.pdfBytes;
      const nextBytes = await op(baseBytes);
      const info = await pdfEngine.inspectPdf(nextBytes);
      mutateActiveDoc(
        (doc) => ({
          ...doc,
          pdfBytes: nextBytes,
          size: nextBytes.byteLength,
          pageCount: info.pageCount,
          annotations: [],
          updatedAt: Date.now(),
        }),
        { recordHistory: true, immediateSave: true }
      );
      if (nextPage !== undefined) {
        setCurrentPage(Math.max(1, Math.min(nextPage, info.pageCount)));
      }
      showToast(label.replace("...", " selesai!"));
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Operasi halaman gagal");
    } finally {
      setBusyLabel(null);
    }
  };

  const handleDuplicatePage = () => {
    if (!activeDoc) return;
    const total = pdfInfo?.pageCount ?? activeDoc.pageCount;
    const order: number[] = [];
    for (let i = 1; i <= total; i++) {
      order.push(i);
      if (i === currentPage) order.push(i);
    }
    void runPageOp("Duplikasi halaman...", (b) => pdfEngine.reorderPages(b, order), currentPage + 1);
  };

  const handleMovePage = (dir: -1 | 1) => {
    if (!activeDoc) return;
    const total = pdfInfo?.pageCount ?? activeDoc.pageCount;
    const target = currentPage + dir;
    if (target < 1 || target > total) return;
    const order = Array.from({ length: total }, (_, i) => i + 1);
    [order[currentPage - 1], order[target - 1]] = [order[target - 1], order[currentPage - 1]];
    void runPageOp("Memindahkan halaman...", (b) => pdfEngine.reorderPages(b, order), target);
  };

  const handleCompressPdf = async () => {
    if (!activeDoc) return;
    setBusyLabel("Mengompres PDF...");
    try {
      const baseBytes = await getMaterializedPdfBytes(activeDoc, mode === "document");
      const before = baseBytes.byteLength;
      const nextBytes = await pdfEngine.compressPdf(baseBytes);
      const savedPct = Math.max(
        0,
        Math.round(((before - nextBytes.byteLength) / Math.max(1, before)) * 100)
      );
      mutateActiveDoc(
        (doc) => ({
          ...doc,
          pdfBytes: nextBytes,
          size: nextBytes.byteLength,
          annotations: [],
          updatedAt: Date.now(),
        }),
        { recordHistory: true, immediateSave: true }
      );
      showToast(`PDF dikompres (${savedPct}% lebih ringan)`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Kompresi gagal");
    } finally {
      setBusyLabel(null);
    }
  };

  const handleMergePdfs = async (docIds: string[], outputName: string) => {
    const selectedDocs = docIds
      .map((id) => documents.find((d) => d.id === id))
      .filter((d): d is DocumentRecord => Boolean(d));
    if (selectedDocs.length < 2) return;
    setBusyLabel("Menggabungkan PDF...");
    try {
      const materialized = await Promise.all(
        selectedDocs.map((d) => getMaterializedPdfBytes(d, false))
      );
      const merged = await pdfEngine.mergePdfs(materialized);
      const info = await pdfEngine.inspectPdf(merged);
      await addDocumentRecord(
        {
          id: uid("doc"),
          name: outputName.toLowerCase().endsWith(".pdf") ? outputName : `${outputName}.pdf`,
          folderId: activeDoc?.folderId ?? null,
          mode: "pdf",
          size: merged.byteLength,
          pageCount: info.pageCount,
          pdfBytes: merged,
          annotations: [],
          starred: false,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        "pdf"
      );
      showToast(`${selectedDocs.length} PDF digabungkan (${info.pageCount} halaman)`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal menggabungkan PDF");
    } finally {
      setBusyLabel(null);
    }
  };

  const handleExtractPages = async (pages: number[], outputName: string) => {
    if (!activeDoc) return;
    setBusyLabel("Mengekstrak halaman...");
    try {
      const baseBytes = await getMaterializedPdfBytes(activeDoc, mode === "document");
      const extracted = await pdfEngine.extractPages(baseBytes, pages);
      const info = await pdfEngine.inspectPdf(extracted);
      await addDocumentRecord(
        {
          id: uid("doc"),
          name: outputName.toLowerCase().endsWith(".pdf") ? outputName : `${outputName}.pdf`,
          folderId: activeDoc.folderId,
          mode: "pdf",
          size: extracted.byteLength,
          pageCount: info.pageCount,
          pdfBytes: extracted,
          annotations: [],
          starred: false,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        "pdf"
      );
      showToast(`${info.pageCount} halaman berhasil dipisahkan ke file baru`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal memisahkan halaman");
    } finally {
      setBusyLabel(null);
    }
  };

  const handleInsertImageFile = async (file: File) => {
    if (!activeDoc) return;
    try {
      const payload = await imageToJpegPayload(file);
      const id = uid("ann");
      const aspect = payload.widthPx / Math.max(1, payload.heightPx);
      const normW = 0.34;
      const normH = Math.min(0.45, normW / Math.max(0.4, aspect));
      if (mode !== "pdf") setMode("pdf");
      mutateActiveDoc(
        (doc) => ({
          ...doc,
          annotations: [
            ...doc.annotations,
            {
              id,
              page: currentPage,
              kind: "image",
              x: 0.32,
              y: 0.25,
              width: normW,
              height: normH,
              text: "",
              fontFamily: "Helvetica",
              fontSize: 12,
              bold: false,
              italic: false,
              color: "#000000",
              fillColor: "",
              opacity: 1,
              strokeWidth: 0,
              points: [],
              imageDataUrl: payload.dataUrl,
              imageJpegBytes: payload.jpegBytes,
              imageWidthPx: payload.widthPx,
              imageHeightPx: payload.heightPx,
            },
          ],
          updatedAt: Date.now(),
        }),
        { recordHistory: true }
      );
      setSelectedAnnId(id);
      setActiveTool("edit-pdf");
      showToast("Gambar ditambahkan — geser atau ubah ukurannya langsung di kertas");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal menyisipkan gambar");
    }
  };

  const handleStampApproved = () => {
    if (!activeDoc) return;
    const id = uid("stamp");
    if (mode !== "pdf") setMode("pdf");
    const today = new Date().toISOString().slice(0, 10);
    mutateActiveDoc(
      (doc) => ({
        ...doc,
        annotations: [
          ...doc.annotations,
          {
            id,
            page: currentPage,
            kind: "text",
            x: 0.62,
            y: 0.08,
            width: 0.28,
            height: 0.04,
            text: `APPROVED • ${today}`,
            fontFamily: "Helvetica",
            displayFont: "Arial",
            fontSize: 13,
            bold: true,
            italic: false,
            underline: false,
            align: "center",
            color: "#0d9488",
            fillColor: "#f0fdfa",
            opacity: 0.95,
            strokeWidth: 1,
            points: [],
          },
        ],
        updatedAt: Date.now(),
      }),
      { recordHistory: true }
    );
    setSelectedAnnId(id);
    setActiveTool("edit-pdf");
  };

  const handleModeChange = async (nextMode: EditorMode) => {
    // Auto-compile latest Word Studio edits into PDF before switching back to PDF mode!
    if (mode === "document" && nextMode === "pdf" && activeDoc?.richDoc) {
      setBusyLabel("Menyinkronkan PDF...");
      try {
        const nextBytes = await pdfEngine.createDocumentPdf(activeDoc.richDoc);
        const info = await pdfEngine.inspectPdf(nextBytes);
        mutateActiveDoc(
          (doc) => ({
            ...doc,
            pdfBytes: nextBytes,
            size: nextBytes.byteLength,
            pageCount: info.pageCount,
            updatedAt: Date.now(),
          }),
          { immediateSave: true }
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Gagal menyinkronkan ke PDF");
      } finally {
        setBusyLabel(null);
      }
    }

    setMode(nextMode);
    if (nextMode === "document" && activeDoc && !activeDoc.richDoc) {
      setBusyLabel("Menyiapkan teks Word...");
      try {
        const pages = await extractPdfPagesText(activeDoc.pdfBytes);
        const blocks = pages.flatMap((p) =>
          p.lines.map((line, i) => ({
            id: uid("blk"),
            kind: (p.page === 1 && i === 0 && line.length < 75 ? "heading1" : "paragraph") as
              | "heading1"
              | "paragraph",
            text: line,
            bold: p.page === 1 && i === 0 && line.length < 75,
            italic: false,
            align: "left" as const,
            color: "#0f172a",
          }))
        );
        const baseSpec = createDefaultRichDocument(activeDoc.name.replace(/\.pdf$/i, ""));
        mutateActiveDoc((doc) => ({
          ...doc,
          richDoc: {
            ...baseSpec,
            fontFamily: fontProfile?.dominantFamily ?? baseSpec.fontFamily,
            bodyFontSize: fontProfile?.dominantSize ?? baseSpec.bodyFontSize,
            blocks: blocks.length > 0 ? blocks : baseSpec.blocks,
          },
          updatedAt: Date.now(),
        }));
      } finally {
        setBusyLabel(null);
      }
    }
  };

  const handleCompileRichDocToPdf = async () => {
    if (!activeDoc?.richDoc) return;
    setBusyLabel("Menyusun PDF...");
    try {
      const nextBytes = await pdfEngine.createDocumentPdf(activeDoc.richDoc);
      const info = await pdfEngine.inspectPdf(nextBytes);
      mutateActiveDoc(
        (doc) => ({
          ...doc,
          pdfBytes: nextBytes,
          size: nextBytes.byteLength,
          pageCount: info.pageCount,
          updatedAt: Date.now(),
        }),
        { recordHistory: true, immediateSave: true }
      );
      setMode("pdf");
      showToast(`PDF berhasil diperbarui (${info.pageCount} halaman)!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal menyusun PDF");
    } finally {
      setBusyLabel(null);
    }
  };

  const selectedAnnotation =
    activeDoc?.annotations.find((a) => a.id === selectedAnnId) ?? null;

  const formatState = {
    fontFamily: selectedAnnotation?.fontFamily ?? toolDefaults.fontFamily,
    displayFont:
      selectedAnnotation?.displayFont ??
      toolDefaults.displayFont ??
      fontProfile?.dominantDisplayFont ??
      "Arial",
    fontSize: selectedAnnotation?.fontSize ?? toolDefaults.fontSize,
    bold: selectedAnnotation?.bold ?? toolDefaults.bold,
    italic: selectedAnnotation?.italic ?? toolDefaults.italic,
    underline: selectedAnnotation?.underline ?? toolDefaults.underline,
    align: selectedAnnotation?.align ?? toolDefaults.align,
    color: selectedAnnotation?.color ?? toolDefaults.color,
    fillColor: selectedAnnotation?.fillColor ?? toolDefaults.fillColor,
  };

  const handleFormatChange = (patch: Partial<typeof formatState>) => {
    setToolDefaults((prev) => ({ ...prev, ...patch }));
    if (selectedAnnotation) {
      mutateActiveDoc((doc) => ({
        ...doc,
        annotations: doc.annotations.map((a) =>
          a.id === selectedAnnotation.id
            ? {
                ...a,
                ...patch,
                originalText: undefined,
                ...(patch.align === "justify" ? { isParagraph: true } : {}),
              }
            : a
        ),
        updatedAt: Date.now(),
      }));
    }
  };

  const handleDeleteAnnotation = (id: string) => {
    mutateActiveDoc(
      (doc) => ({
        ...doc,
        annotations: doc.annotations.filter((a) => a.id !== id),
        updatedAt: Date.now(),
      }),
      { recordHistory: true }
    );
    if (selectedAnnId === id) setSelectedAnnId(null);
  };

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setGlobalDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setGlobalDragOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setGlobalDragOver(false);
        if (e.dataTransfer.files.length > 0) {
          void handleUploadFiles(e.dataTransfer.files);
        }
      }}
      className="relative flex h-screen flex-col overflow-hidden bg-[#f0f2f5] text-slate-900 dark:bg-[#0f172a] dark:text-slate-100"
    >
      {/* Full-Window Responsive Drag & Drop Overlay */}
      {globalDragOver && (
        <div
          onDragLeave={() => setGlobalDragOver(false)}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-[#2b579a]/90 p-6 text-center text-white backdrop-blur-xs"
        >
          <div className="flex h-20 w-20 items-center justify-center rounded-3xl border-2 border-dashed border-white/80 bg-white/15">
            <Upload className="h-10 w-10" />
          </div>
          <h2 className="text-xl font-bold sm:text-2xl">Lepaskan File di Sini</h2>
          <p className="max-w-md text-sm text-white/85">
            Mendukung PDF, Microsoft Word (.docx), Gambar (PNG/JPG), dan Markdown — teks &amp; font
            otomatis siap diedit
          </p>
        </div>
      )}

      <TopRibbon
        docName={activeDoc?.name ?? "Belum ada file"}
        onRenameDoc={(name) =>
          mutateActiveDoc((doc) => ({ ...doc, name, updatedAt: Date.now() }))
        }
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        mode={mode}
        onModeChange={handleModeChange}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        activeTool={activeTool}
        onToolChange={setActiveTool}
        showGuides={showGuides}
        onToggleGuides={() => setShowGuides((v) => !v)}
        findOpen={findOpen}
        onToggleFind={() => {
          if (mode !== "pdf") setMode("pdf");
          setFindOpen((v) => !v);
        }}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        pendingCount={activeDoc?.annotations.length ?? 0}
        savedSigCount={savedSignatures.length}
        busyLabel={busyLabel}
        darkMode={darkMode}
        onToggleDark={() => setDarkMode((d) => !d)}
        fontProfile={fontProfile}
        selectedAnnotation={selectedAnnotation}
        formatState={formatState}
        onFormatChange={handleFormatChange}
        onApplyFontToAll={() => {
          applyFontAllRef.current?.({
            fontFamily: formatState.fontFamily,
            displayFont: formatState.displayFont,
            color: formatState.color,
          });
        }}
        onDeleteSelected={() => selectedAnnId && handleDeleteAnnotation(selectedAnnId)}
        onNewBlankPdf={handleNewBlankPdf}
        onNewWordDoc={handleNewWordDoc}
        onOpenUploadModal={() => setUploadOpen(true)}
        onInsertImageFile={handleInsertImageFile}
        onCommitEdits={() => void handleCommitEdits()}
        onDownloadPdf={() => void handleDownloadPdf()}
        onPrintPdf={() => void handlePrintPdf()}
        onExportDocx={() => void handleExportDocx()}
        onExportMarkdown={() => void handleExportMarkdown()}
        onExportPagePng={() => void handleExportPagePng()}
        onRotatePage={(deg) =>
          void runPageOp("Memutar halaman...", (b) => pdfEngine.rotatePage(b, currentPage, deg))
        }
        onInsertBlankPage={() =>
          void runPageOp(
            "Menambah halaman kosong...",
            (b) => pdfEngine.insertBlankPage(b, currentPage, 0, 0),
            currentPage + 1
          )
        }
        onDuplicatePage={handleDuplicatePage}
        onDeletePage={() =>
          void runPageOp(
            "Menghapus halaman...",
            (b) => pdfEngine.deletePages(b, [currentPage]),
            Math.max(1, currentPage - 1)
          )
        }
        onMovePage={handleMovePage}
        onOpenMerge={() => setMergeOpen(true)}
        onOpenSplit={() => setSplitOpen(true)}
        onOpenWatermark={() => setWatermarkOpen(true)}
        onOpenSignature={() => setSigOpen(true)}
        onCompressPdf={() => void handleCompressPdf()}
        onStampApproved={handleStampApproved}
      />

      {/* Responsive Microsoft Word Workspace (Drawer on Mobile/Tablet, Split Pane on Desktop) */}
      <div className="relative flex flex-1 overflow-hidden">
        {sidebarOpen && (
          <>
            {/* Mobile/Tablet Backdrop */}
            <div
              onClick={() => setSidebarOpen(false)}
              className="fixed inset-0 z-30 bg-slate-950/40 backdrop-blur-[1px] lg:hidden"
            />
            <div className="fixed inset-y-0 left-0 z-40 lg:static lg:z-auto">
              <WorkspaceSidebar
                onCloseMobile={() => {
                  if (typeof window !== "undefined" && window.innerWidth < 1024) {
                    setSidebarOpen(false);
                  }
                }}
                folders={folders}
                documents={documents}
                activeDocId={activeDocId}
                selectedFolderId={selectedFolderId}
                onSelectFolder={setSelectedFolderId}
                onSelectDocument={(id) => {
                  void workspaceStorage.flushPendingSaves();
                  setActiveDocId(id);
                  setCurrentPage(1);
                  setSelectedAnnId(null);
                  setUndoStack([]);
                  setRedoStack([]);
                  setMode("pdf");
                  setActiveTool("edit-pdf");
                }}
                onCreateFolder={(name, color) => void handleCreateFolder(name, color)}
                onDeleteFolder={(id) => void handleDeleteFolder(id)}
                onOpenUploadModal={() => setUploadOpen(true)}
                onUploadFiles={(files) => void handleUploadFiles(files)}
                onMoveDocument={(docId, folderId) => {
                  setDocuments((prev) =>
                    prev.map((d) => {
                      if (d.id !== docId) return d;
                      const updated = { ...d, folderId, updatedAt: Date.now() };
                      void workspaceStorage.saveDocument(updated);
                      return updated;
                    })
                  );
                  showToast("Dokumen dipindahkan");
                }}
                onToggleStar={(docId) => {
                  setDocuments((prev) =>
                    prev.map((d) => {
                      if (d.id !== docId) return d;
                      const updated = { ...d, starred: !d.starred, updatedAt: Date.now() };
                      void workspaceStorage.saveDocument(updated);
                      return updated;
                    })
                  );
                }}
                onDuplicateDocument={async (docId) => {
                  const orig = documents.find((d) => d.id === docId);
                  if (!orig) return;
                  await addDocumentRecord({
                    ...orig,
                    id: uid("doc"),
                    name: `${orig.name.replace(/\.pdf$/i, "")} (Salinan).pdf`,
                    pdfBytes: orig.pdfBytes.slice(),
                    createdAt: Date.now(),
                    updatedAt: Date.now(),
                  });
                  showToast("Dokumen diduplikasi");
                }}
                onDeleteDocument={async (docId) => {
                  await workspaceStorage.deleteDocument(docId);
                  const next = documents.filter((d) => d.id !== docId);
                  setDocuments(next);
                  if (activeDocId === docId) setActiveDocId(next[0]?.id ?? null);
                  await refreshStats();
                  showToast("Dokumen dihapus");
                }}
                onExportBackup={async () => {
                  const json = await workspaceStorage.exportWorkspaceJson();
                  downloadBlob(
                    new Blob([json], { type: "application/json" }),
                    `editpdf-backup-${new Date().toISOString().slice(0, 10)}.json`
                  );
                  showToast("Backup workspace berhasil diunduh");
                }}
                onImportBackup={async (file) => {
                  try {
                    const json = await file.text();
                    const res = await workspaceStorage.importWorkspaceJson(json);
                    const [f, d, s] = await Promise.all([
                      workspaceStorage.listFolders(),
                      workspaceStorage.listDocuments(),
                      workspaceStorage.listSignatures(),
                    ]);
                    setFolders(f);
                    setDocuments(d);
                    setSavedSignatures(s);
                    if (!activeDocId && d[0]) setActiveDocId(d[0].id);
                    await refreshStats();
                    showToast(`Dipulihkan: ${res.folders} folder & ${res.documents} dokumen`);
                  } catch {
                    showToast("File backup JSON tidak valid");
                  }
                }}
                storageStats={storageStats}
                pages={pdfInfo?.pages ?? []}
                currentPage={currentPage}
                onSelectPage={(p) => {
                  setCurrentPage(p);
                  if (mode !== "pdf") setMode("pdf");
                }}
                onRotateSpecificPage={(p) =>
                  void runPageOp("Memutar halaman...", (b) => pdfEngine.rotatePage(b, p, 90))
                }
                onDeleteSpecificPage={(p) =>
                  void runPageOp(
                    "Menghapus halaman...",
                    (b) => pdfEngine.deletePages(b, [p]),
                    Math.max(1, p - 1)
                  )
                }
                onInsertBlankAfter={(p) =>
                  void runPageOp(
                    "Menambah halaman kosong...",
                    (b) => pdfEngine.insertBlankPage(b, p, 0, 0),
                    p + 1
                  )
                }
                savedSignatures={savedSignatures}
                onSaveUploadedSignature={async (name, payload) => {
                  await saveNewSignatureToVault(name, "upload", payload);
                  showToast(`Tanda tangan "${name}" tersimpan di Koleksi TTD!`);
                }}
                onStampSavedSignature={(sig) =>
                  void placeSignatureOnPage({
                    dataUrl: sig.dataUrl,
                    jpegBytes: sig.jpegBytes,
                    alphaBase64: sig.alphaBase64,
                    widthPx: sig.widthPx,
                    heightPx: sig.heightPx,
                  })
                }
                onDeleteSavedSignature={(sigId) => void handleDeleteSavedSignature(sigId)}
                onOpenSignatureStudio={() => setSigOpen(true)}
              />
            </div>
          </>
        )}

        {/* Center Document Sheet or Spacious Responsive Upload Hub */}
        {activeDoc ? (
          mode === "pdf" ? (
            <PdfCanvasEditor
              pdfBytes={activeDoc.pdfBytes}
              currentPage={currentPage}
              pageCount={pdfInfo?.pageCount ?? activeDoc.pageCount}
              zoom={zoom}
              activeTool={activeTool}
              showGuides={showGuides}
              findOpen={findOpen}
              onCloseFind={() => setFindOpen(false)}
              annotations={activeDoc.annotations}
              selectedId={selectedAnnId}
              toolDefaults={toolDefaults}
              onPageChange={setCurrentPage}
              onZoomChange={setZoom}
              onSelectAnnotation={setSelectedAnnId}
              onAddAnnotation={(ann) =>
                mutateActiveDoc(
                  (doc) => ({
                    ...doc,
                    annotations: [...doc.annotations, ann],
                    updatedAt: Date.now(),
                  }),
                  { recordHistory: true }
                )
              }
              onBatchAddAnnotations={(anns) =>
                mutateActiveDoc(
                  (doc) => ({
                    ...doc,
                    annotations: [...doc.annotations, ...anns],
                    updatedAt: Date.now(),
                  }),
                  { recordHistory: true }
                )
              }
              onUpdateAnnotation={(id, patch) =>
                mutateActiveDoc((doc) => ({
                  ...doc,
                  annotations: doc.annotations.map((a) => (a.id === id ? { ...a, ...patch } : a)),
                  updatedAt: Date.now(),
                }))
              }
              onDuplicateAnnotation={(id) => {
                const orig = activeDoc.annotations.find((a) => a.id === id);
                if (!orig) return;
                const copyId = uid("ann");
                mutateActiveDoc(
                  (doc) => ({
                    ...doc,
                    annotations: [
                      ...doc.annotations,
                      {
                        ...orig,
                        id: copyId,
                        sourceBlockId: undefined,
                        originalText: undefined,
                        coverRect: undefined,
                        coverRects: undefined,
                        x: Math.min(0.9, orig.x + 0.025),
                        y: Math.min(0.92, orig.y + 0.03),
                      },
                    ],
                    updatedAt: Date.now(),
                  }),
                  { recordHistory: true }
                );
                setSelectedAnnId(copyId);
              }}
              onDeleteAnnotation={handleDeleteAnnotation}
              onNotify={showToast}
              onFontProfileDetected={handleFontProfileDetected}
              onRegisterApplyFontAll={(fn) => {
                applyFontAllRef.current = fn;
              }}
            />
          ) : (
            <WordStudioEditor
              doc={
                activeDoc.richDoc ?? createDefaultRichDocument(activeDoc.name.replace(/\.pdf$/i, ""))
              }
              onChange={(nextRich) =>
                mutateActiveDoc((doc) => ({
                  ...doc,
                  richDoc: nextRich,
                  updatedAt: Date.now(),
                }))
              }
              onCompileToPdf={() => void handleCompileRichDocToPdf()}
              onExportDocx={() => void handleExportDocx()}
              busy={Boolean(busyLabel)}
            />
          )
        ) : (
          /* Spacious Responsive Empty State Document Input Hub */
          <div className="flex flex-1 flex-col items-center justify-center overflow-auto p-4 sm:p-10">
            <div className="w-full max-w-2xl space-y-5">
              <div
                onClick={() => setUploadOpen(true)}
                className="flex min-h-[240px] cursor-pointer flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-slate-300 bg-white p-8 text-center shadow-sm transition hover:border-[#2b579a] hover:bg-blue-50/30 dark:border-slate-700 dark:bg-slate-900"
              >
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-50 text-[#2b579a] dark:bg-blue-500/20 dark:text-blue-300">
                  <Upload className="h-8 w-8" />
                </div>
                <h2 className="text-lg font-bold sm:text-xl">Upload Dokumen Anda di Sini</h2>
                <p className="max-w-md text-xs text-slate-500 sm:text-sm">
                  Tarik &amp; lepaskan PDF, Microsoft Word (.docx), atau Gambar ke area ini — atau
                  klik untuk memilih file dari perangkat Anda.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={handleNewWordDoc}
                  className="flex items-center justify-center gap-2 rounded-xl bg-[#2b579a] px-4 py-3 text-sm font-semibold text-white shadow-xs hover:bg-[#1e437a]"
                >
                  <FileText className="h-4 w-4" /> Buat Dokumen Ala Word
                </button>
                <button
                  type="button"
                  onClick={handleNewBlankPdf}
                  className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <FilePlus className="h-4 w-4" /> Buat PDF Kosong (A4)
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modals */}
      <UploadDocumentModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploadFiles={(files) => void handleUploadFiles(files)}
        onNewWordDoc={() => void handleNewWordDoc()}
        onNewBlankPdf={() => void handleNewBlankPdf()}
      />
      <SignatureModal
        open={sigOpen}
        savedSignatures={savedSignatures}
        onClose={() => setSigOpen(false)}
        onInsertSignature={(payload, saveMeta) =>
          void handleInsertSignatureFromModal(payload, saveMeta)
        }
        onDeleteSavedSignature={(id) => void handleDeleteSavedSignature(id)}
      />
      <WatermarkModal
        open={watermarkOpen}
        onClose={() => setWatermarkOpen(false)}
        onApply={(opts) =>
          void runPageOp("Menambahkan watermark...", (b) =>
            pdfEngine.addWatermark(b, opts.text, opts.fontSize, opts.opacity, opts.angle, opts.color)
          )
        }
      />
      <MergeModal
        open={mergeOpen}
        documents={documents}
        onClose={() => setMergeOpen(false)}
        onMerge={(ids, name) => void handleMergePdfs(ids, name)}
      />
      <SplitModal
        open={splitOpen}
        pageCount={pdfInfo?.pageCount ?? activeDoc?.pageCount ?? 1}
        docName={activeDoc?.name ?? "Dokumen.pdf"}
        onClose={() => setSplitOpen(false)}
        onExtract={(pages, name) => void handleExtractPages(pages, name)}
      />

      {toast && (
        <div className="pointer-events-none fixed right-5 bottom-11 z-50 rounded-lg bg-[#2b579a] px-4 py-2 text-xs font-medium text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
