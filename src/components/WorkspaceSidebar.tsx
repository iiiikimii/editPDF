"use client";

import React, { useRef, useState } from "react";
import {
  Download,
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
  FilePlus,
  Copy,
  BookOpen,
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
  // Page navigator
  pages: PageInfo[];
  currentPage: number;
  onSelectPage: (pageNum: number) => void;
  onRotateSpecificPage: (pageNum: number) => void;
  onDeleteSpecificPage: (pageNum: number) => void;
  onInsertBlankAfter: (pageNum: number) => void;
}

const FOLDER_COLORS = ["#4f46e5", "#0d9488", "#d97706", "#e11d48", "#2563eb", "#7c3aed"];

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
    <aside className="flex w-72 shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      {/* Rail Switcher */}
      <div className="flex border-b border-slate-200 p-2 dark:border-slate-800">
        <div className="flex w-full rounded-xl bg-slate-100 p-0.5 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setRailTab("files")}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
              railTab === "files"
                ? "bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-400"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-300"
            }`}
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Workspace
          </button>
          <button
            type="button"
            onClick={() => setRailTab("pages")}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
              railTab === "pages"
                ? "bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-400"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-300"
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Pages ({props.pages.length})
          </button>
        </div>
      </div>

      {railTab === "files" ? (
        <div className="flex flex-1 flex-col overflow-hidden">
          {/* Drag-and-Drop Upload Zone */}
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
                  ? "border-indigo-500 bg-indigo-50/70 dark:bg-indigo-500/15"
                  : "border-slate-200 bg-slate-50/70 hover:border-indigo-300 hover:bg-indigo-50/30 dark:border-slate-700 dark:bg-slate-800/50"
              }`}
            >
              <Upload className="h-4 w-4 text-indigo-500" />
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Drop PDF, Word (.docx), or Image
              </span>
              <span className="text-[10px] text-slate-400">
                Saved locally • Zero upload wait
              </span>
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

          {/* Folders Section */}
          <div className="px-2.5 pb-2">
            <div className="mb-1.5 flex items-center justify-between px-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Folders
              </span>
              <button
                type="button"
                onClick={() => setCreatingFolder((v) => !v)}
                title="Create new folder"
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-500/15"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                New
              </button>
            </div>

            {creatingFolder && (
              <form
                onSubmit={handleCreateFolderSubmit}
                className="mb-2 space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/40 p-2 dark:border-indigo-500/30 dark:bg-indigo-500/10"
              >
                <input
                  autoFocus
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="Folder name..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900"
                />
                <div className="flex items-center justify-between">
                  <div className="flex gap-1">
                    {FOLDER_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setNewFolderColor(c)}
                        className={`h-4 w-4 rounded-full transition ${
                          newFolderColor === c ? "ring-2 ring-offset-1 ring-indigo-500" : ""
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => setCreatingFolder(false)}
                      className="rounded-md px-2 py-1 text-[11px] text-slate-500 hover:bg-white/80"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="rounded-md bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                    >
                      Add
                    </button>
                  </div>
                </div>
              </form>
            )}

            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => props.onSelectFolder("ALL")}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                  props.selectedFolderId === "ALL"
                    ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                    : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                <span className="flex items-center gap-2">
                  <FolderOpen className="h-3.5 w-3.5 text-indigo-500" />
                  All Documents
                </span>
                <span className="text-[11px] text-slate-400">{props.documents.length}</span>
              </button>

              <button
                type="button"
                onClick={() => props.onSelectFolder("STARRED")}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                  props.selectedFolderId === "STARRED"
                    ? "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                    : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                <span className="flex items-center gap-2">
                  <Star className="h-3.5 w-3.5 text-amber-500" />
                  Starred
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
                    className={`group flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                      props.selectedFolderId === folder.id
                        ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                        : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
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
                        title="Delete folder (files kept in All Documents)"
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

          {/* Search Files */}
          <div className="border-t border-slate-100 px-2.5 py-2 dark:border-slate-800">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search files..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-2.5 pl-8 text-xs outline-none focus:border-indigo-400 focus:bg-white dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          {/* Document List */}
          <div className="flex-1 space-y-1 overflow-y-auto px-2.5 pb-3">
            {filteredDocs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400 dark:border-slate-800">
                No documents in this view. Upload a PDF/Word file or create a new one above.
              </div>
            ) : (
              filteredDocs.map((doc) => {
                const isActive = doc.id === props.activeDocId;
                return (
                  <div
                    key={doc.id}
                    className={`group rounded-xl border p-2 transition ${
                      isActive
                        ? "border-indigo-300 bg-indigo-50/70 shadow-2xs dark:border-indigo-500/40 dark:bg-indigo-500/15"
                        : "border-transparent hover:border-slate-200 hover:bg-slate-50 dark:hover:border-slate-800 dark:hover:bg-slate-800/60"
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <button
                        type="button"
                        onClick={() => props.onSelectDocument(doc.id)}
                        className="flex min-w-0 flex-1 items-start gap-2 text-left"
                      >
                        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400">
                          <FileText className="h-3.5 w-3.5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                            {doc.name}
                          </p>
                          <p className="text-[10px] text-slate-400">
                            {doc.pageCount} pg • {formatBytes(doc.size)}
                            {doc.annotations.length > 0 ? ` • ${doc.annotations.length} edits` : ""}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => props.onToggleStar(doc.id)}
                        title="Star document"
                        className={`rounded p-1 transition ${
                          doc.starred
                            ? "text-amber-500"
                            : "text-slate-300 opacity-0 hover:text-amber-500 group-hover:opacity-100"
                        }`}
                      >
                        <Star className={`h-3.5 w-3.5 ${doc.starred ? "fill-amber-400" : ""}`} />
                      </button>
                    </div>

                    {/* Quick row actions */}
                    <div className="mt-1.5 flex items-center justify-between gap-1 border-t border-slate-100 pt-1.5 dark:border-slate-800/80">
                      <select
                        value={doc.folderId ?? ""}
                        onChange={(e) =>
                          props.onMoveDocument(doc.id, e.target.value ? e.target.value : null)
                        }
                        title="Move to folder"
                        className="max-w-[130px] truncate rounded bg-transparent text-[10px] text-slate-500 outline-none hover:text-slate-800 dark:text-slate-400"
                      >
                        <option value="">Root folder</option>
                        {props.folders.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                      </select>

                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          title="Duplicate file"
                          onClick={() => props.onDuplicateDocument(doc.id)}
                          className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-700"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title="Delete file"
                          onClick={() => props.onDeleteDocument(doc.id)}
                          className="rounded p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-500/20"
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

          {/* SSD-Friendly Storage Footer */}
          <div className="border-t border-slate-200 bg-slate-50/80 p-2.5 text-[11px] dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <HardDrive className="h-3.5 w-3.5 text-teal-600" />
                Local-First Storage
              </span>
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {formatBytes(props.storageStats.totalBytes)}
              </span>
            </div>
            <div className="mt-2 flex gap-1.5">
              <button
                type="button"
                onClick={props.onExportBackup}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                <Download className="h-3 w-3" /> Backup
              </button>
              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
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
        /* Pages Outline / Organizer */
        <div className="flex flex-1 flex-col overflow-y-auto p-2.5 space-y-2">
          {props.pages.map((p) => {
            const isCurrent = p.pageNumber === props.currentPage;
            return (
              <div
                key={p.pageNumber}
                onClick={() => props.onSelectPage(p.pageNumber)}
                className={`group cursor-pointer rounded-xl border p-2.5 transition ${
                  isCurrent
                    ? "border-indigo-500 bg-indigo-50/70 shadow-xs dark:bg-indigo-500/15"
                    : "border-slate-200 bg-slate-50/60 hover:border-indigo-300 dark:border-slate-800 dark:bg-slate-800/40"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">Page {p.pageNumber}</span>
                  <span className="text-[10px] text-slate-400">
                    {Math.round(p.width)}×{Math.round(p.height)} pt
                    {p.rotation ? ` • ${p.rotation}°` : ""}
                  </span>
                </div>

                {/* Aspect-ratio mini page preview card */}
                <div className="my-2 flex justify-center">
                  <div
                    className="flex items-center justify-center rounded border border-slate-200 bg-white text-[11px] font-bold text-slate-300 shadow-2xs dark:border-slate-700 dark:bg-slate-900"
                    style={{
                      width: p.width >= p.height ? 88 : 66,
                      height: p.width >= p.height ? 64 : 88,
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
                    title="Rotate 90° clockwise"
                    onClick={() => props.onRotateSpecificPage(p.pageNumber)}
                    className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-indigo-600 dark:hover:bg-slate-800"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Insert blank page after"
                    onClick={() => props.onInsertBlankAfter(p.pageNumber)}
                    className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-indigo-600 dark:hover:bg-slate-800"
                  >
                    <FilePlus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={props.pages.length <= 1}
                    title="Delete page"
                    onClick={() => props.onDeleteSpecificPage(p.pageNumber)}
                    className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-rose-600 disabled:opacity-30 dark:hover:bg-slate-800"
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
