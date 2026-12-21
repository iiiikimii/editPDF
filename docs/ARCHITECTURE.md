# EditPDF Architecture & SSD-Friendly Design

## 1. Execution Model: Browser-First Rust/WASM + Vercel

EditPDF runs its core PDF manipulation engine directly inside the user's browser by compiling the Rust crate (`rust/pdf-core`) to WebAssembly (`wasm32-unknown-unknown`).

```
Browser (Next.js App)
 ├── UI Shell (Top Ribbon, Folder Sidebar, Page Thumbnails, Inspector)
 ├── PDF Canvas Editor (PDF.js renderer + Interactive Overlay Layer)
 ├── Word-Like Document Studio (Reflowable rich-document editor)
 ├── Local-First Storage (IndexedDB with debounced writes + StorageProvider interface)
 └── Rust/WASM Engine (rust/pdf-core -> public/wasm/pdf_core_bg.wasm)
       ├── Page ops: rotate, delete, reorder, duplicate, insert, split, merge
       ├── Editing: text boxes, whiteout, redact, highlight, shapes, freehand, images, notes
       ├── Document gen: Word-like rich blocks -> vector multi-page PDF
       └── Utilities: watermark, metadata editor, FlateDecode compression, text extraction
```

## 2. Storage Strategy (Database vs Local-First)

- **Default (v1): Local-First via IndexedDB** (`src/lib/storage/local-storage.ts`)
  - Zero server/database cost, offline-capable, private-by-default.
  - Supports nested folders, file uploads, search, move/rename/duplicate, and full JSON workspace backup/restore.
- **Upgrade Path: Cloud Sync**
  - All workspace operations go through the `StorageProvider` interface (`src/lib/storage/types.ts`).
  - To enable multi-device cloud folders later, implement a `CloudStorageProvider` backed by **Vercel Blob** (private PDF binaries via direct client upload) + **Neon Postgres** (folder & document metadata via Vercel Marketplace) + **Clerk / Better Auth**.

## 3. SSD Wear Reduction

1. **Cargo Build Hygiene (`.cargo/config.toml`)**:
   - `incremental = false` avoids heavy incremental cache churn on SSDs.
   - `[profile.dev.package."*"] debug = false` strips massive third-party debug info during local builds.
   - Prebuilt `wasm-pack` via npm avoids compiling hundreds of CLI crates locally.
2. **Runtime Storage Hygiene**:
   - Active edits live in RAM (undo/redo stack) and persist with debounced commits instead of rewriting full PDFs on every keystroke.
   - Virtualized/on-demand page rendering with bounded LRU caching avoids excessive RAM allocation and prevents OS pagefile swapping to SSD.
