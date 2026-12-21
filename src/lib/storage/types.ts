import type { DocumentRecord, FolderItem, StorageStats } from "@/types/editor";

/**
 * StorageProvider decouples workspace persistence from the UI.
 * Default implementation uses browser IndexedDB (Local-First, $0 cost, SSD-safe debouncing).
 * Can be swapped or paired with a CloudStorageProvider (Vercel Blob + Neon Postgres) later.
 */
export interface StorageProvider {
  listFolders(): Promise<FolderItem[]>;
  saveFolder(folder: FolderItem): Promise<void>;
  deleteFolder(folderId: string): Promise<void>;

  listDocuments(): Promise<DocumentRecord[]>;
  getDocument(docId: string): Promise<DocumentRecord | null>;
  saveDocument(doc: DocumentRecord): Promise<void>;
  deleteDocument(docId: string): Promise<void>;

  getStats(): Promise<StorageStats>;
  exportWorkspaceJson(): Promise<string>;
  importWorkspaceJson(json: string): Promise<{ folders: number; documents: number }>;
}
