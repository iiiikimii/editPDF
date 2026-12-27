import type {
  DocumentRecord,
  FolderItem,
  SavedSignature,
  StorageStats,
} from "@/types/editor";

/**
 * StorageProvider decouples workspace persistence from the UI.
 * Default implementation uses browser IndexedDB (Local-First, $0 cost, SSD-safe debouncing).
 * Saved signatures live in their own store separate from documents and folders.
 */
export interface StorageProvider {
  listFolders(): Promise<FolderItem[]>;
  saveFolder(folder: FolderItem): Promise<void>;
  deleteFolder(folderId: string): Promise<void>;

  listDocuments(): Promise<DocumentRecord[]>;
  getDocument(docId: string): Promise<DocumentRecord | null>;
  saveDocument(doc: DocumentRecord): Promise<void>;
  deleteDocument(docId: string): Promise<void>;

  listSignatures(): Promise<SavedSignature[]>;
  saveSignature(sig: SavedSignature): Promise<void>;
  deleteSignature(sigId: string): Promise<void>;

  getStats(): Promise<StorageStats>;
  exportWorkspaceJson(): Promise<string>;
  importWorkspaceJson(json: string): Promise<{ folders: number; documents: number }>;
}
