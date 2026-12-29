import type {
  DocumentRecord,
  FolderItem,
  SavedSignature,
  StorageStats,
} from "@/types/editor";
import type { StorageProvider } from "./types";

const DB_NAME = "editpdf-workspace-v1";
const DB_VERSION = 2;
const STORE_FOLDERS = "folders";
const STORE_DOCS = "documents";
const STORE_SIGNATURES = "signatures";

interface StoredDocRow extends Omit<DocumentRecord, "pdfBytes"> {
  pdfBytes: ArrayBuffer;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_FOLDERS)) {
        db.createObjectStore(STORE_FOLDERS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_DOCS)) {
        const store = db.createObjectStore(STORE_DOCS, { keyPath: "id" });
        store.createIndex("folderId", "folderId", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_SIGNATURES)) {
        db.createObjectStore(STORE_SIGNATURES, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB"));
  });
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

class LocalIndexedDbProvider implements StorageProvider {
  private pendingDocTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private pendingDocPayloads = new Map<string, DocumentRecord>();

  async listFolders(): Promise<FolderItem[]> {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_FOLDERS, "readonly");
      const req = tx.objectStore(STORE_FOLDERS).getAll();
      req.onsuccess = () => {
        const rows = (req.result as FolderItem[]).sort((a, b) => a.name.localeCompare(b.name));
        resolve(rows);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async saveFolder(folder: FolderItem): Promise<void> {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_FOLDERS, "readwrite");
      tx.objectStore(STORE_FOLDERS).put(folder);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async deleteFolder(folderId: string): Promise<void> {
    const db = await openDb();
    const docs = await this.listDocuments();
    const folders = await this.listFolders();

    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_FOLDERS, STORE_DOCS], "readwrite");
      const folderStore = tx.objectStore(STORE_FOLDERS);
      const docStore = tx.objectStore(STORE_DOCS);

      // Re-parent child folders and documents to root so deleting a folder never destroys user files silently
      for (const child of folders) {
        if (child.parentId === folderId) {
          folderStore.put({ ...child, parentId: null, updatedAt: Date.now() });
        }
      }
      for (const doc of docs) {
        if (doc.folderId === folderId) {
          const row: StoredDocRow = {
            ...doc,
            folderId: null,
            updatedAt: Date.now(),
            pdfBytes: toArrayBuffer(doc.pdfBytes),
          };
          docStore.put(row);
        }
      }
      folderStore.delete(folderId);

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async listDocuments(): Promise<DocumentRecord[]> {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DOCS, "readonly");
      const req = tx.objectStore(STORE_DOCS).getAll();
      req.onsuccess = () => {
        const rows = (req.result as StoredDocRow[])
          .map((r) => ({
            ...r,
            pdfBytes: new Uint8Array(r.pdfBytes),
          }))
          .sort((a, b) => b.updatedAt - a.updatedAt);
        resolve(rows);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async getDocument(docId: string): Promise<DocumentRecord | null> {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DOCS, "readonly");
      const req = tx.objectStore(STORE_DOCS).get(docId);
      req.onsuccess = () => {
        const row = req.result as StoredDocRow | undefined;
        if (!row) return resolve(null);
        resolve({ ...row, pdfBytes: new Uint8Array(row.pdfBytes) });
      };
      req.onerror = () => reject(req.error);
    });
  }

  async saveDocument(doc: DocumentRecord): Promise<void> {
    const db = await openDb();
    const row: StoredDocRow = {
      ...doc,
      pdfBytes: toArrayBuffer(doc.pdfBytes),
    };
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DOCS, "readwrite");
      tx.objectStore(STORE_DOCS).put(row);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  /**
   * SSD-friendly debounced save: coalesces rapid edits (typing, dragging, drawing)
   * into a single IndexedDB write instead of rewriting full PDF blobs on every event.
   */
  scheduleDocumentSave(doc: DocumentRecord, delayMs = 650): void {
    const existing = this.pendingDocTimers.get(doc.id);
    if (existing) clearTimeout(existing);
    this.pendingDocPayloads.set(doc.id, doc);
    const timer = setTimeout(() => {
      this.pendingDocTimers.delete(doc.id);
      this.pendingDocPayloads.delete(doc.id);
      void this.saveDocument(doc);
    }, delayMs);
    this.pendingDocTimers.set(doc.id, timer);
  }

  /**
   * Flushes any pending debounced saves immediately (e.g. before switching documents or closing tab).
   */
  async flushPendingSaves(): Promise<void> {
    const entries = Array.from(this.pendingDocPayloads.entries());
    for (const [id, timer] of this.pendingDocTimers.entries()) {
      clearTimeout(timer);
      this.pendingDocTimers.delete(id);
    }
    this.pendingDocPayloads.clear();
    await Promise.all(entries.map(([, doc]) => this.saveDocument(doc)));
  }

  async deleteDocument(docId: string): Promise<void> {
    const pending = this.pendingDocTimers.get(docId);
    if (pending) {
      clearTimeout(pending);
      this.pendingDocTimers.delete(docId);
    }
    this.pendingDocPayloads.delete(docId);
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DOCS, "readwrite");
      tx.objectStore(STORE_DOCS).delete(docId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  /* ---------------- Dedicated Saved Signatures Store (Separate from Docs) ---------------- */

  async listSignatures(): Promise<SavedSignature[]> {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SIGNATURES, "readonly");
      const req = tx.objectStore(STORE_SIGNATURES).getAll();
      req.onsuccess = () => {
        const rows = (req.result as SavedSignature[]).sort((a, b) => b.createdAt - a.createdAt);
        resolve(rows);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async saveSignature(sig: SavedSignature): Promise<void> {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SIGNATURES, "readwrite");
      tx.objectStore(STORE_SIGNATURES).put(sig);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async deleteSignature(sigId: string): Promise<void> {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SIGNATURES, "readwrite");
      tx.objectStore(STORE_SIGNATURES).delete(sigId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async getStats(): Promise<StorageStats> {
    const [folders, docs] = await Promise.all([this.listFolders(), this.listDocuments()]);
    const totalBytes = docs.reduce((sum, d) => sum + d.pdfBytes.byteLength, 0);
    return {
      folderCount: folders.length,
      documentCount: docs.length,
      totalBytes,
    };
  }

  async exportWorkspaceJson(): Promise<string> {
    const [folders, docs, signatures] = await Promise.all([
      this.listFolders(),
      this.listDocuments(),
      this.listSignatures(),
    ]);
    const serializedDocs = docs.map((d) => ({
      ...d,
      pdfBytesBase64: uint8ToBase64(d.pdfBytes),
      pdfBytes: undefined,
    }));
    return JSON.stringify(
      {
        version: 2,
        exportedAt: new Date().toISOString(),
        folders,
        documents: serializedDocs,
        signatures,
      },
      null,
      2
    );
  }

  async importWorkspaceJson(json: string): Promise<{ folders: number; documents: number }> {
    const parsed = JSON.parse(json) as {
      folders?: FolderItem[];
      documents?: Array<Omit<DocumentRecord, "pdfBytes"> & { pdfBytesBase64: string }>;
      signatures?: SavedSignature[];
    };
    const folders = parsed.folders ?? [];
    const docs = parsed.documents ?? [];
    const signatures = parsed.signatures ?? [];

    for (const f of folders) {
      await this.saveFolder(f);
    }
    for (const s of signatures) {
      await this.saveSignature(s);
    }
    for (const d of docs) {
      const bytes = base64ToUint8(d.pdfBytesBase64);
      await this.saveDocument({
        id: d.id,
        name: d.name,
        folderId: d.folderId ?? null,
        mode: d.mode ?? "pdf",
        size: bytes.byteLength,
        pageCount: d.pageCount ?? 1,
        pdfBytes: bytes,
        annotations: d.annotations ?? [],
        richDoc: d.richDoc,
        starred: Boolean(d.starred),
        createdAt: d.createdAt ?? Date.now(),
        updatedAt: Date.now(),
      });
    }
    return { folders: folders.length, documents: docs.length };
  }
}

export const workspaceStorage = new LocalIndexedDbProvider();
