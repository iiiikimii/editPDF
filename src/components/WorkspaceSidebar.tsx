"use client";

import React, { useRef, useState } from "react";
import {
  BookOpen,
  Copy,
  Download,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  RotateCw,
  Search,
  Star,
  Trash2,
  Upload,
} from "lucide-react";

import type { DocumentRecord, FolderItem, PageInfo, StorageStats } from "@/types/editor";

interface WorkspaceSidebarProps {
  folders: FolderItem[];
  documents: DocumentRecord[];
  activeDocId: string | null;
  selectedFolderId: string | "ALL" | "STARRED";
  onSelectFolder: (id: string | "ALL" | "STARRED") => void;
  onSelectDocument: (id: string) => void;
  onCreateFolder: (name: string, color: string) => void;
  onDeleteFolder: (id: string) => void;
  onUploadFiles: (files: FileList | null) => void;
  onMoveDocument: (docId: string, folderId: string | null) => void;
  onToggleStar: (docId: string) => void;
  onDuplicateDocument: (docId: string) => void;
  onDeleteDocument: (docId: string) => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
  storageStats: StorageStats;
  pages: PageInfo[];
  currentPage: number;
  onSelectPage: (pageNum: number) => void;
  onRotateSpecificPage: (pageNum: number) => void;
  onDeleteSpecificPage: (pageNum: number) => void;
  onInsertBlankAfter: (pageNum: number) => void;
}

const FOLDER_COLORS = ["#2b579a", "#0d9488", "#d97706", "#e11d48", "#7c3aed"];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function WorkspaceSidebar(props: WorkspaceSidebarProps) {
  const [railTab, setRailTab] = useState<"files" | "pages">("files");
  const [search, setSearch] = useState("");
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [newFolderColor, setNewFolderColor] = useState(FOLDER_COLORS[0]);
  const [dragOver, setDragOver] = useState(false);
  const fileUploadRef = useRef<HTMLInputElement | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const filteredDocs = props.documents.filter((d) => {
    const matchesSearch = d.name.toLowerCase().includes(search.toLowerCase());
    if (!matchesSearch) return false;
    if (props.selectedFolderId === "ALL") return true;
    if (props.selectedFolderId === "STARRED") return d.starred;
    return d.folderId === props.selectedFolderId;
  });

  const handleCreateFolderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    props.onCreateFolder(newFolderName.trim(), newFolderColor);
    setNewFolderName("");
    setCreatingFolder(false);
  };

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-slate-200 bg-[#f8fafc] dark:border-slate-800 dark:bg-slate-900">
      {/* Simple Navigation Tabs */}
      <div className="flex border-b border-slate-200 p-2 dark:border-slate-800">
        <div className="flex w-full rounded-lg bg-slate-200/70 p-0.5 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setRailTab("files")}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition ${
              railTab === "files"
                ? "bg-white text-[#2b579a] shadow-2xs dark:bg-slate-950 dark:text-blue-400"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-300"
            }`}
          >
            <FolderOpen className="h-3.5 w-3.5" />
            File & Folder
          </button>
          <button
            type="button"
            onClick={() => setRailTab("pages")}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition ${
              railTab === "pages"
                ? "bg-white text-[#2b579a] shadow-2xs dark:bg-slate-950 dark:text-blue-400"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-300"
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Halaman ({props.pages.length})
          </button>
        </div>
      </div>

      {railTab === "files" ? (
        <div className="flex flex-1 flex-col overflow-hidden">
          {/* Upload Dropzone */}
          <div className="p-2.5">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                props.onUploadFiles(e.dataTransfer.files);
              }}
              onClick={() => fileUploadRef.current?.click()}
              className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-3 py-3 text-center transition ${
                dragOver
                  ? "border-[#2b579a] bg-blue-50 dark:bg-blue-500/15"
                  : "border-slate-300 bg-white hover:border-[#2b579a] hover:bg-blue-50/40 dark:border-slate-700 dark:bg-slate-950/60"
              }`}
            >
              <Upload className="h-4 w-4 text-[#2b579a] dark:text-blue-400" />
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Upload PDF atau Word
              </span>
              <span className="text-[10px] text-slate-400">Tarik file ke sini atau klik</span>
            </div>
            <input
              ref={fileUploadRef}
              type="file"
              multiple
              accept=".pdf,.docx,.md,.markdown,.txt,image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                props.onUploadFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </div>

          {/* Folders */}
          <div className="px-2.5 pb-2">
            <div className="mb-1 flex items-center justify-between px-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Folder
              </span>
              <button
                type="button"
                onClick={() => setCreatingFolder((v) => !v)}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold text-[#2b579a] hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-500/15"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                Baru
              </button>
            </div>

            {creatingFolder && (
              <form
                onSubmit={handleCreateFolderSubmit}
                className="mb-2 space-y-2 rounded-lg border border-blue-200 bg-white p-2 shadow-2xs dark:border-blue-500/30 dark:bg-slate-950"
              >
                <input
                  autoFocus
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="Nama folder..."
                  className="w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs outline-none focus:border-[#2b579a] dark:border-slate-700 dark:bg-slate-900"
                />
                <div className="flex items-center justify-between">
                  <div className="flex gap-1">
                    {FOLDER_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setNewFolderColor(c)}
                        className={`h-4 w-4 rounded-full ${
                          newFolderColor === c ? "ring-2 ring-blue-500 ring-offset-1" : ""
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                  <button
                    type="submit"
                    className="rounded bg-[#2b579a] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1e437a]"
                  >
                    Buat
                  </button>
                </div>
              </form>
            )}

            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => props.onSelectFolder("ALL")}
                className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs font-medium ${
                  props.selectedFolderId === "ALL"
                    ? "bg-blue-100/80 text-[#1b5ebe] dark:bg-blue-500/20 dark:text-blue-300"
                    : "text-slate-700 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                <span className="flex items-center gap-2">
                  <FolderOpen className="h-3.5 w-3.5 text-[#2b579a] dark:text-blue-400" />
                  Semua File
                </span>
                <span className="text-[11px] text-slate-400">{props.documents.length}</span>
              </button>

              <button
                type="button"
                onClick={() => props.onSelectFolder("STARRED")}
                className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs font-medium ${
                  props.selectedFolderId === "STARRED"
                    ? "bg-amber-100/80 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                    : "text-slate-700 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                <span className="flex items-center gap-2">
                  <Star className="h-3.5 w-3.5 text-amber-500" />
                  Favorit
                </span>
                <span className="text-[11px] text-slate-400">
                  {props.documents.filter((d) => d.starred).length}
                </span>
              </button>

              {props.folders.map((folder) => {
                const count = props.documents.filter((d) => d.folderId === folder.id).length;
                return (
                  <div
                    key={folder.id}
                    className={`group flex items-center justify-between rounded-lg px-2 py-1.5 text-xs font-medium ${
                      props.selectedFolderId === folder.id
                        ? "bg-blue-100/80 text-[#1b5ebe] dark:bg-blue-500/20 dark:text-blue-300"
                        : "text-slate-700 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => props.onSelectFolder(folder.id)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <Folder className="h-3.5 w-3.5 shrink-0" style={{ color: folder.color }} />
                      <span className="truncate">{folder.name}</span>
                    </button>
                    <div className="flex items-center gap-1">
                      <span className="text-[11px] text-slate-400">{count}</span>
                      <button
                        type="button"
                        title="Hapus folder (file tetap aman)"
                        onClick={() => props.onDeleteFolder(folder.id)}
                        className="hidden rounded p-0.5 text-slate-400 hover:text-rose-600 group-hover:inline-flex"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Search */}
          <div className="border-t border-slate-200 px-2.5 py-2 dark:border-slate-800">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari dokumen..."
                className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-2.5 pl-8 text-xs outline-none focus:border-[#2b579a] dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          {/* Document List */}
          <div className="flex-1 space-y-1 overflow-y-auto px-2.5 pb-3">
            {filteredDocs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400 dark:border-slate-800">
                Belum ada file di folder ini.
              </div>
            ) : (
              filteredDocs.map((doc) => {
                const isActive = doc.id === props.activeDocId;
                return (
                  <div
                    key={doc.id}
                    className={`group rounded-lg border p-2 transition ${
                      isActive
                        ? "border-blue-300 bg-white shadow-2xs dark:border-blue-500/40 dark:bg-slate-950"
                        : "border-transparent hover:bg-white/80 dark:hover:bg-slate-800/70"
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <button
                        type="button"
                        onClick={() => props.onSelectDocument(doc.id)}
                        className="flex min-w-0 flex-1 items-start gap-2 text-left"
                      >
                        <FileText
                          className={`mt-0.5 h-4 w-4 shrink-0 ${
                            isActive ? "text-[#2b579a] dark:text-blue-400" : "text-rose-500"
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                            {doc.name}
                          </p>
                          <p className="text-[10px] text-slate-400">
                            {doc.pageCount} hal • {formatBytes(doc.size)}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => props.onToggleStar(doc.id)}
                        className={`rounded p-0.5 ${
                          doc.starred
                            ? "text-amber-500"
                            : "text-slate-300 opacity-0 hover:text-amber-500 group-hover:opacity-100"
                        }`}
                      >
                        <Star className={`h-3.5 w-3.5 ${doc.starred ? "fill-amber-400" : ""}`} />
                      </button>
                    </div>

                    <div className="mt-1.5 flex items-center justify-between gap-1 border-t border-slate-100 pt-1 dark:border-slate-800">
                      <select
                        value={doc.folderId ?? ""}
                        onChange={(e) =>
                          props.onMoveDocument(doc.id, e.target.value ? e.target.value : null)
                        }
                        title="Pindahkan ke folder"
                        className="max-w-[120px] truncate bg-transparent text-[10px] text-slate-500 outline-none dark:text-slate-400"
                      >
                        <option value="">Tanpa folder</option>
                        {props.folders.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                      <div className="flex gap-0.5">
                        <button
                          type="button"
                          title="Duplikasi"
                          onClick={() => props.onDuplicateDocument(doc.id)}
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title="Hapus"
                          onClick={() => props.onDeleteDocument(doc.id)}
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/20"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Local Storage Status + Backup */}
          <div className="border-t border-slate-200 bg-white p-2.5 text-[11px] dark:border-slate-800 dark:bg-slate-950">
            <div className="flex items-center justify-between text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <HardDrive className="h-3.5 w-3.5 text-teal-600" />
                Penyimpanan Lokal
              </span>
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {formatBytes(props.storageStats.totalBytes)}
              </span>
            </div>
            <div className="mt-2 flex gap-1.5">
              <button
                type="button"
                onClick={props.onExportBackup}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-slate-200 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Download className="h-3 w-3" /> Backup
              </button>
              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-slate-200 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Upload className="h-3 w-3" /> Restore
              </button>
              <input
                ref={backupInputRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) props.onImportBackup(f);
                  e.target.value = "";
                }}
              />
            </div>
          </div>
        </div>
      ) : (
        /* Pages List */
        <div className="flex flex-1 flex-col space-y-2 overflow-y-auto p-2.5">
          {props.pages.map((p) => {
            const isCurrent = p.pageNumber === props.currentPage;
            return (
              <div
                key={p.pageNumber}
                onClick={() => props.onSelectPage(p.pageNumber)}
                className={`cursor-pointer rounded-lg border p-2 transition ${
                  isCurrent
                    ? "border-[#2b579a] bg-blue-50/70 dark:bg-blue-500/15"
                    : "border-slate-200 bg-white hover:border-blue-300 dark:border-slate-800 dark:bg-slate-950"
                }`}
              >
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>Halaman {p.pageNumber}</span>
                  <span className="text-[10px] font-normal text-slate-400">
                    {p.rotation ? `${p.rotation}°` : "Normal"}
                  </span>
                </div>
                <div className="my-2 flex justify-center">
                  <div
                    className="flex items-center justify-center rounded border border-slate-200 bg-white text-xs font-bold text-slate-300 dark:border-slate-700 dark:bg-slate-900"
                    style={{
                      width: p.width >= p.height ? 80 : 60,
                      height: p.width >= p.height ? 58 : 80,
                    }}
                  >
                    {p.pageNumber}
                  </div>
                </div>
                <div
                  className="flex items-center justify-center gap-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    title="Putar 90°"
                    onClick={() => props.onRotateSpecificPage(p.pageNumber)}
                    className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-[#2b579a] dark:hover:bg-slate-800"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Sisipkan halaman kosong setelah ini"
                    onClick={() => props.onInsertBlankAfter(p.pageNumber)}
                    className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-[#2b579a] dark:hover:bg-slate-800"
                  >
                    <FilePlus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={props.pages.length <= 1}
                    title="Hapus halaman"
                    onClick={() => props.onDeleteSpecificPage(p.pageNumber)}
                    className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-rose-600 disabled:opacity-30 dark:hover:bg-slate-800"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
}
