"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type {
  CanvasAnnotation,
  DocumentRecord,
  EditorMode,
  EditorTool,
  FolderItem,
  PdfInfo,
  PdfMetadata,
  RibbonTab,
  RichDocumentSpec,
  StorageStats,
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
import { InspectorPanel } from "./InspectorPanel";
import { WordStudioEditor } from "./WordStudioEditor";
import { MergeModal, SignatureModal, SplitModal, WatermarkModal } from "./Modals";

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
    title: "Welcome to EditPDF Studio",
    author: "EditPDF (Rust/WASM)",
    pageWidth: 595.28,
    pageHeight: 841.89,
    margin: 56,
    fontFamily: "Helvetica",
    bodyFontSize: 11.5,
    lineHeight: 1.55,
    showPageNumbers: true,
    headerText: "EditPDF Studio — Free Rust + WebAssembly PDF Editor",
    footerText: "100% Local-First • Privacy-Friendly • Powered by Rust/WASM",
    blocks: [
      {
        id: "w1",
        kind: "heading1",
        text: "Welcome to EditPDF Studio",
        bold: true,
        italic: false,
        align: "left",
        color: "#0f172a",
      },
      {
        id: "w2",
        kind: "paragraph",
        text: "This sample PDF was generated right inside your browser using our Rust WebAssembly engine (pdf-core). You can edit it directly on the PDF canvas or switch to Word Studio above for flowing document editing.",
        bold: false,
        italic: false,
        align: "left",
        color: "#1e293b",
      },
      {
        id: "w3",
        kind: "heading2",
        text: "What You Can Do For Free",
        bold: true,
        italic: false,
        align: "left",
        color: "#4f46e5",
      },
      {
        id: "w4",
        kind: "bullet",
        text: "Organize PDFs and Word documents into color-coded folders in the left workspace rail.",
        bold: false,
        italic: false,
        align: "left",
        color: "#1e293b",
      },
      {
        id: "w5",
        kind: "bullet",
        text: "Edit PDFs like Adobe Acrobat: add text, whiteout/redact content, highlight, draw freehand, add shapes, sticky notes, images, and signatures.",
        bold: false,
        italic: false,
        align: "left",
        color: "#1e293b",
      },
      {
        id: "w6",
        kind: "bullet",
        text: "Manage pages: rotate, duplicate, reorder, insert blank pages, merge multiple PDFs, split/extract page ranges, add watermarks, and compress files.",
        bold: false,
        italic: false,
        align: "left",
        color: "#1e293b",
      },
      {
        id: "w7",
        kind: "bullet",
        text: "Convert seamlessly: import Word (.docx), Markdown, or Images to PDF, and export any PDF back to Word (.docx), Markdown, or PNG.",
        bold: false,
        italic: false,
        align: "left",
        color: "#1e293b",
      },
      {
        id: "w8",
        kind: "quote",
        text: "SSD-Friendly & Private: Active edits stay in memory and save with debouncing to IndexedDB—zero server upload fees and minimal disk wear.",
        bold: false,
        italic: true,
        align: "left",
        color: "#475569",
      },
    ],
  };
}

interface HistorySnapshot {
  pdfBytes: Uint8Array;
  annotations: CanvasAnnotation[];
}

export function EditPdfApp() {
  const [engineLabel, setEngineLabel] = useState("Loading WASM...");
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string | "ALL" | "STARRED">("ALL");
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [storageStats, setStorageStats] = useState<StorageStats>({
    folderCount: 0,
    documentCount: 0,
    totalBytes: 0,
  });

  const [pdfInfo, setPdfInfo] = useState<PdfInfo | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [mode, setMode] = useState<EditorMode>("pdf");
  const [activeTab, setActiveTab] = useState<RibbonTab>("home");
  const [activeTool, setActiveTool] = useState<EditorTool>("select");
  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState(false);

  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Modals
  const [sigOpen, setSigOpen] = useState(false);
  const [watermarkOpen, setWatermarkOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [splitOpen, setSplitOpen] = useState(false);

  // Tool defaults
  const [toolDefaults, setToolDefaults] = useState({
    fontFamily: "Helvetica" as "Helvetica" | "Times-Roman" | "Courier",
    fontSize: 14,
    color: "#0f172a",
    fillColor: "",
    opacity: 1,
    strokeWidth: 2,
    bold: false,
    italic: false,
  });

  // Bounded Undo/Redo stacks per session (max 20 entries to keep RAM light)
  const [undoStack, setUndoStack] = useState<HistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<HistorySnapshot[]>([]);
  const pngExporterRef = useRef<(() => string | null) | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3400);
  }, []);

  const activeDoc = useMemo(
    () => documents.find((d) => d.id === activeDocId) ?? null,
    [documents, activeDocId]
  );

  const refreshStats = useCallback(async () => {
    const stats = await workspaceStorage.getStats();
    setStorageStats(stats);
  }, []);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add("dark");
    else root.classList.remove("dark");
  }, [darkMode]);

  // Initial boot: load Rust/WASM engine + IndexedDB workspace
  useEffect(() => {
    let mounted = true;
    async function bootstrap() {
      try {
        const ver = await pdfEngine.getEngineVersion();
        if (mounted) setEngineLabel(`Rust ${ver}`);

        let loadedFolders = await workspaceStorage.listFolders();
        let loadedDocs = await workspaceStorage.listDocuments();

        if (loadedDocs.length === 0) {
          const starterFolder: FolderItem = {
            id: uid("fld"),
            name: "Getting Started",
            parentId: null,
            color: "#4f46e5",
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };
          await workspaceStorage.saveFolder(starterFolder);

          const welcomeSpec = buildWelcomeRichSpec();
          const welcomePdf = await pdfEngine.createDocumentPdf(welcomeSpec);
          const info = await pdfEngine.inspectPdf(welcomePdf);

          const welcomeDoc: DocumentRecord = {
            id: uid("doc"),
            name: "Welcome to EditPDF.pdf",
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
        setActiveDocId(loadedDocs[0]?.id ?? null);
        await refreshStats();
      } catch (err) {
        if (mounted) {
          setEngineLabel("WASM Error");
          showToast(err instanceof Error ? err.message : "Failed to initialize Rust WASM engine");
        }
      }
    }
    void bootstrap();
    return () => {
      mounted = false;
    };
  }, [refreshStats, showToast]);

  // Inspect active PDF via Rust/WASM whenever its bytes change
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

  // Undo / Redo handlers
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

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !inInput) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y" && !inInput) {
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
  }, [handleUndo, handleRedo, selectedAnnId, mutateActiveDoc]);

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
    showToast(`Created folder "${name}"`);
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
    showToast("Folder removed (files moved to Root)");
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
    await refreshStats();
  };

  const handleNewBlankPdf = async () => {
    setBusyLabel("Creating PDF...");
    try {
      const bytes = await pdfEngine.createBlankPdf(595.28, 841.89, 1, "Untitled PDF");
      const folderId =
        selectedFolderId !== "ALL" && selectedFolderId !== "STARRED" ? selectedFolderId : null;
      await addDocumentRecord(
        {
          id: uid("doc"),
          name: `Untitled ${documents.length + 1}.pdf`,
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
      showToast("Created new blank A4 PDF");
    } finally {
      setBusyLabel(null);
    }
  };

  const handleNewWordDoc = async () => {
    setBusyLabel("Creating Document...");
    try {
      const title = `Document ${documents.length + 1}`;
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
      showToast("Created new Word Studio document");
    } finally {
      setBusyLabel(null);
    }
  };

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusyLabel("Importing file(s)...");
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
          showToast(`Imported "${file.name}" (${info.pageCount} pages)`);
        } else if (lower.endsWith(".docx")) {
          const { richDoc, pdfBytes } = await importDocxToRichDocAndPdf(file);
          const info = await pdfEngine.inspectPdf(pdfBytes);
          await addDocumentRecord(
            {
              id: uid("doc"),
              name: `${file.name.replace(/\.docx$/i, "")}.pdf`,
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
          showToast(`Converted Word file "${file.name}" to editable PDF!`);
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
          showToast(`Converted "${file.name}" to PDF`);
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
          showToast(`Converted image "${file.name}" to PDF`);
        } else {
          showToast(`Unsupported file format: ${file.name}`);
        }
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed importing file");
    } finally {
      setBusyLabel(null);
    }
  };

  /* --------------------------- Rust PDF Operations -------------------------- */

  const handleBurnAnnotations = async (): Promise<Uint8Array | null> => {
    if (!activeDoc) return null;
    if (activeDoc.annotations.length === 0) return activeDoc.pdfBytes;
    setBusyLabel("Applying edits (Rust)...");
    try {
      const nextBytes = await pdfEngine.applyAnnotations(
        activeDoc.pdfBytes,
        activeDoc.annotations
      );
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
      showToast("Burned all canvas edits cleanly into PDF!");
      return nextBytes;
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed applying edits");
      return null;
    } finally {
      setBusyLabel(null);
    }
  };

  const handleDownloadPdf = async () => {
    if (!activeDoc) return;
    let bytes = activeDoc.pdfBytes;
    if (activeDoc.annotations.length > 0) {
      setBusyLabel("Flattening PDF...");
      try {
        bytes = await pdfEngine.applyAnnotations(activeDoc.pdfBytes, activeDoc.annotations);
      } finally {
        setBusyLabel(null);
      }
    }
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const filename = activeDoc.name.toLowerCase().endsWith(".pdf")
      ? activeDoc.name
      : `${activeDoc.name}.pdf`;
    downloadBlob(new Blob([copy], { type: "application/pdf" }), filename);
    showToast(`Exported "${filename}"`);
  };

  const handleExportDocx = async () => {
    if (!activeDoc) return;
    setBusyLabel("Exporting Word (.docx)...");
    try {
      const blob = await exportToDocxBlob(
        activeDoc.name.replace(/\.pdf$/i, ""),
        activeDoc.pdfBytes,
        activeDoc.richDoc
      );
      downloadBlob(blob, `${activeDoc.name.replace(/\.pdf$/i, "")}.docx`);
      showToast("Exported Word (.docx) document");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "DOCX export failed");
    } finally {
      setBusyLabel(null);
    }
  };

  const handleExportMarkdown = async () => {
    if (!activeDoc) return;
    setBusyLabel("Exporting Markdown...");
    try {
      const md = await exportPdfToMarkdown(
        activeDoc.name.replace(/\.pdf$/i, ""),
        activeDoc.pdfBytes,
        activeDoc.richDoc
      );
      downloadBlob(
        new Blob([md], { type: "text/markdown;charset=utf-8" }),
        `${activeDoc.name.replace(/\.pdf$/i, "")}.md`
      );
      showToast("Exported Markdown (.md)");
    } finally {
      setBusyLabel(null);
    }
  };

  const handleExportPagePng = () => {
    const dataUrl = pngExporterRef.current?.();
    if (!dataUrl || !activeDoc) {
      showToast("Switch to PDF Canvas mode to export page as PNG");
      return;
    }
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `${activeDoc.name.replace(/\.pdf$/i, "")}-page-${currentPage}.png`;
    a.click();
    showToast(`Exported Page ${currentPage} as PNG`);
  };

  const runPageOp = async (
    label: string,
    op: (bytes: Uint8Array) => Promise<Uint8Array>,
    nextPage?: number
  ) => {
    if (!activeDoc) return;
    setBusyLabel(label);
    try {
      const nextBytes = await op(activeDoc.pdfBytes);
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
      if (nextPage !== undefined) {
        setCurrentPage(Math.max(1, Math.min(nextPage, info.pageCount)));
      }
      showToast(label.replace("...", " — Done!"));
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Page operation failed");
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
    void runPageOp("Duplicating page...", (b) => pdfEngine.reorderPages(b, order), currentPage + 1);
  };

  const handleMovePage = (dir: -1 | 1) => {
    if (!activeDoc) return;
    const total = pdfInfo?.pageCount ?? activeDoc.pageCount;
    const target = currentPage + dir;
    if (target < 1 || target > total) return;
    const order = Array.from({ length: total }, (_, i) => i + 1);
    [order[currentPage - 1], order[target - 1]] = [order[target - 1], order[currentPage - 1]];
    void runPageOp("Reordering page...", (b) => pdfEngine.reorderPages(b, order), target);
  };

  const handleCompressPdf = async () => {
    if (!activeDoc) return;
    const before = activeDoc.pdfBytes.byteLength;
    setBusyLabel("Compressing PDF...");
    try {
      const nextBytes = await pdfEngine.compressPdf(activeDoc.pdfBytes);
      const savedPct = Math.max(0, Math.round(((before - nextBytes.byteLength) / Math.max(1, before)) * 100));
      mutateActiveDoc(
        (doc) => ({
          ...doc,
          pdfBytes: nextBytes,
          size: nextBytes.byteLength,
          updatedAt: Date.now(),
        }),
        { recordHistory: true, immediateSave: true }
      );
      showToast(`Compressed PDF (${savedPct}% smaller)`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Compression failed");
    } finally {
      setBusyLabel(null);
    }
  };

  const handleMergePdfs = async (docIds: string[], outputName: string) => {
    const selectedDocs = docIds
      .map((id) => documents.find((d) => d.id === id))
      .filter((d): d is DocumentRecord => Boolean(d));
    if (selectedDocs.length < 2) return;
    setBusyLabel("Merging PDFs (Rust)...");
    try {
      const merged = await pdfEngine.mergePdfs(selectedDocs.map((d) => d.pdfBytes));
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
      showToast(`Merged ${selectedDocs.length} PDFs (${info.pageCount} total pages)`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Merge failed");
    } finally {
      setBusyLabel(null);
    }
  };

  const handleExtractPages = async (pages: number[], outputName: string) => {
    if (!activeDoc) return;
    setBusyLabel("Extracting pages...");
    try {
      const extracted = await pdfEngine.extractPages(activeDoc.pdfBytes, pages);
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
      showToast(`Extracted ${info.pageCount} page(s) into new PDF`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Split/Extract failed");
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
      setActiveTool("select");
      showToast("Image placed — drag or resize on canvas");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not insert image");
    }
  };

  const handleInsertSignature = (payload: {
    dataUrl: string;
    jpegBytes: number[];
    widthPx: number;
    heightPx: number;
  }) => {
    if (!activeDoc) return;
    const id = uid("sig");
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
            x: 0.54,
            y: 0.74,
            width: 0.3,
            height: 0.1,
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
            imageWidthPx: payload.widthPx,
            imageHeightPx: payload.heightPx,
          },
        ],
        updatedAt: Date.now(),
      }),
      { recordHistory: true }
    );
    setSelectedAnnId(id);
    setActiveTool("select");
    showToast("Signature placed — drag to position and click Apply Edits");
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
            height: 0.065,
            text: `APPROVED • ${today}`,
            fontFamily: "Helvetica",
            fontSize: 13,
            bold: true,
            italic: false,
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
    setActiveTool("select");
  };

  /* --------------------------- Word Studio Mode ----------------------------- */

  const handleModeChange = async (nextMode: EditorMode) => {
    setMode(nextMode);
    if (nextMode === "document" && activeDoc && !activeDoc.richDoc) {
      setBusyLabel("Extracting text for Word Studio...");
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
    setBusyLabel("Compiling PDF in Rust/WASM...");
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
      showToast(`Generated ${info.pageCount}-page vector PDF via Rust/WASM!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "PDF generation failed");
    } finally {
      setBusyLabel(null);
    }
  };

  const selectedAnnotation =
    activeDoc?.annotations.find((a) => a.id === selectedAnnId) ?? null;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#eef1f6] text-slate-900 dark:bg-[#0b1120] dark:text-slate-100">
      <TopRibbon
        docName={activeDoc?.name ?? "No Document Selected"}
        onRenameDoc={(name) =>
          mutateActiveDoc((doc) => ({ ...doc, name, updatedAt: Date.now() }))
        }
        engineLabel={engineLabel}
        mode={mode}
        onModeChange={handleModeChange}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        activeTool={activeTool}
        onToolChange={setActiveTool}
        zoom={zoom}
        onZoomChange={setZoom}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        pendingCount={activeDoc?.annotations.length ?? 0}
        busyLabel={busyLabel}
        darkMode={darkMode}
        onToggleDark={() => setDarkMode((d) => !d)}
        onNewBlankPdf={handleNewBlankPdf}
        onNewWordDoc={handleNewWordDoc}
        onUploadFiles={handleUploadFiles}
        onInsertImageFile={handleInsertImageFile}
        onBurnAnnotations={() => void handleBurnAnnotations()}
        onDownloadPdf={() => void handleDownloadPdf()}
        onExportDocx={() => void handleExportDocx()}
        onExportMarkdown={() => void handleExportMarkdown()}
        onExportPagePng={handleExportPagePng}
        onRotatePage={(deg) =>
          void runPageOp("Rotating page...", (b) => pdfEngine.rotatePage(b, currentPage, deg))
        }
        onInsertBlankPage={() =>
          void runPageOp(
            "Inserting blank page...",
            (b) => pdfEngine.insertBlankPage(b, currentPage, 0, 0),
            currentPage + 1
          )
        }
        onDuplicatePage={handleDuplicatePage}
        onDeletePage={() =>
          void runPageOp(
            "Deleting page...",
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

      {/* Main 3-Zone Workspace */}
      <div className="flex flex-1 overflow-hidden">
        <WorkspaceSidebar
          folders={folders}
          documents={documents}
          activeDocId={activeDocId}
          selectedFolderId={selectedFolderId}
          onSelectFolder={setSelectedFolderId}
          onSelectDocument={(id) => {
            setActiveDocId(id);
            setCurrentPage(1);
            setSelectedAnnId(null);
            setUndoStack([]);
            setRedoStack([]);
          }}
          onCreateFolder={(name, color) => void handleCreateFolder(name, color)}
          onDeleteFolder={(id) => void handleDeleteFolder(id)}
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
            showToast("Moved document");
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
              name: `${orig.name.replace(/\.pdf$/i, "")} (Copy).pdf`,
              pdfBytes: orig.pdfBytes.slice(),
              createdAt: Date.now(),
              updatedAt: Date.now(),
            });
            showToast("Duplicated document");
          }}
          onDeleteDocument={async (docId) => {
            await workspaceStorage.deleteDocument(docId);
            const next = documents.filter((d) => d.id !== docId);
            setDocuments(next);
            if (activeDocId === docId) setActiveDocId(next[0]?.id ?? null);
            await refreshStats();
            showToast("Deleted document");
          }}
          onExportBackup={async () => {
            const json = await workspaceStorage.exportWorkspaceJson();
            downloadBlob(
              new Blob([json], { type: "application/json" }),
              `editpdf-workspace-backup-${new Date().toISOString().slice(0, 10)}.json`
            );
            showToast("Exported workspace backup JSON");
          }}
          onImportBackup={async (file) => {
            try {
              const json = await file.text();
              const res = await workspaceStorage.importWorkspaceJson(json);
              const [f, d] = await Promise.all([
                workspaceStorage.listFolders(),
                workspaceStorage.listDocuments(),
              ]);
              setFolders(f);
              setDocuments(d);
              if (!activeDocId && d[0]) setActiveDocId(d[0].id);
              await refreshStats();
              showToast(`Restored ${res.folders} folders and ${res.documents} documents`);
            } catch {
              showToast("Invalid backup JSON file");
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
            void runPageOp("Rotating page...", (b) => pdfEngine.rotatePage(b, p, 90))
          }
          onDeleteSpecificPage={(p) =>
            void runPageOp(
              "Deleting page...",
              (b) => pdfEngine.deletePages(b, [p]),
              Math.max(1, p - 1)
            )
          }
          onInsertBlankAfter={(p) =>
            void runPageOp(
              "Inserting blank page...",
              (b) => pdfEngine.insertBlankPage(b, p, 0, 0),
              p + 1
            )
          }
        />

        {/* Center Editor Surface */}
        {activeDoc ? (
          mode === "pdf" ? (
            <PdfCanvasEditor
              pdfBytes={activeDoc.pdfBytes}
              currentPage={currentPage}
              pageCount={pdfInfo?.pageCount ?? activeDoc.pageCount}
              zoom={zoom}
              activeTool={activeTool}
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
              onUpdateAnnotation={(id, patch) =>
                mutateActiveDoc((doc) => ({
                  ...doc,
                  annotations: doc.annotations.map((a) => (a.id === id ? { ...a, ...patch } : a)),
                  updatedAt: Date.now(),
                }))
              }
              onRegisterPngExporter={(fn) => {
                pngExporterRef.current = fn;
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
          <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
            <h2 className="text-lg font-semibold">No document open</h2>
            <p className="max-w-md text-sm text-slate-500">
              Create a blank PDF, start a Word-style document, or drag and drop any PDF/DOCX file
              into the left panel to begin.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleNewBlankPdf}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                New Blank PDF
              </button>
              <button
                type="button"
                onClick={handleNewWordDoc}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                New Word Doc
              </button>
            </div>
          </div>
        )}

        {/* Right Contextual Properties & Metadata Panel */}
        <InspectorPanel
          selectedAnnotation={selectedAnnotation}
          onUpdateAnnotation={(id, patch) =>
            mutateActiveDoc((doc) => ({
              ...doc,
              annotations: doc.annotations.map((a) => (a.id === id ? { ...a, ...patch } : a)),
              updatedAt: Date.now(),
            }))
          }
          onDuplicateAnnotation={(id) => {
            const orig = activeDoc?.annotations.find((a) => a.id === id);
            if (!orig) return;
            const copyId = uid("ann");
            mutateActiveDoc(
              (doc) => ({
                ...doc,
                annotations: [
                  ...doc.annotations,
                  { ...orig, id: copyId, x: Math.min(0.9, orig.x + 0.03), y: Math.min(0.9, orig.y + 0.03) },
                ],
                updatedAt: Date.now(),
              }),
              { recordHistory: true }
            );
            setSelectedAnnId(copyId);
          }}
          onDeleteAnnotation={(id) => {
            mutateActiveDoc(
              (doc) => ({
                ...doc,
                annotations: doc.annotations.filter((a) => a.id !== id),
                updatedAt: Date.now(),
              }),
              { recordHistory: true }
            );
            setSelectedAnnId(null);
          }}
          toolDefaults={toolDefaults}
          onChangeDefaults={(patch) => setToolDefaults((prev) => ({ ...prev, ...patch }))}
          pdfInfo={pdfInfo}
          onSaveMetadata={async (meta: PdfMetadata) => {
            await runPageOp("Saving PDF metadata...", (b) => pdfEngine.updateMetadata(b, meta));
          }}
          pendingCount={activeDoc?.annotations.length ?? 0}
          onBurnAnnotations={() => void handleBurnAnnotations()}
        />
      </div>

      {/* Modals */}
      <SignatureModal
        open={sigOpen}
        onClose={() => setSigOpen(false)}
        onInsertSignature={handleInsertSignature}
      />
      <WatermarkModal
        open={watermarkOpen}
        onClose={() => setWatermarkOpen(false)}
        onApply={(opts) =>
          void runPageOp("Applying watermark...", (b) =>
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
        docName={activeDoc?.name ?? "Document.pdf"}
        onClose={() => setSplitOpen(false)}
        onExtract={(pages, name) => void handleExtractPages(pages, name)}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="pointer-events-none fixed right-5 bottom-5 z-50 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-xl ring-1 ring-white/10 dark:bg-indigo-600">
          {toast}
        </div>
      )}
    </div>
  );
}
