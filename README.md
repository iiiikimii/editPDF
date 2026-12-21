# EditPDF — Free Web-Based Adobe Acrobat Alternative

A fast, modern, browser-first PDF editor and document workspace built with **Rust (WebAssembly)** and **Next.js**, designed to deploy seamlessly on **Vercel**.

## Highlights

- **Rust + WebAssembly PDF Engine (`rust/pdf-core`)**: Core PDF parsing, page manipulation (merge, split, reorder, rotate, duplicate, delete, blank page insertion), content editing, annotations, watermarks, metadata editing, compression, and rich-document PDF generation run directly in the browser via WASM.
- **Word-Like Document Mode & Acrobat-Style PDF Canvas**:
  - **Direct PDF Canvas Editor**: Add, move, resize, and style text boxes; whiteout/redact areas; highlight, draw freehand, add shapes, sticky notes, images, and handwritten/typed/uploaded signatures.
  - **Rich Document Mode**: Create and edit flowing Word-like documents (headings, formatting, lists, alignment, page styles) and export crisp multi-page PDFs.
- **Import & Export**:
  - **Word (`.docx`) ↔ PDF** conversion directly in-browser
  - **Markdown / Plain Text / Images (PNG, JPEG) ↔ PDF**
- **Workspace & Folder Manager**: Create nested folders, upload and organize PDFs, rename/move/duplicate/delete files, search documents, and export/import workspace backups.
- **SSD-Friendly & Privacy-First Architecture**:
  - Local-First storage via **IndexedDB** with debounced saves (no write amplification on every keystroke) and LRU page rendering cache to minimize memory & swap usage.
  - Lightweight Rust Cargo dev profiles configured to minimize local build disk writes.
  - Clean `StorageProvider` abstraction ready for optional **Vercel Blob + Neon Postgres** cloud sync.

## Tech Stack

- **PDF Engine**: Rust (`lopdf`, `wasm-bindgen`, `serde`) → WebAssembly
- **Frontend**: Next.js (App Router, TypeScript), Tailwind CSS, PDF.js, TipTap/Rich Editor, Mammoth (DOCX import), `docx` (DOCX export)
- **Hosting**: Vercel (Fluid Compute + Static Assets)

## Development

### Prerequisites
- Rust (`rustup target add wasm32-unknown-unknown`)
- Node.js 22+ & npm

### Build the Rust WASM Engine
```bash
npm run build:wasm
```

### Run Locally
```bash
npm install
npm run dev
```

### SSD-Friendly Cargo Tip
To keep Rust build artifacts completely off your main SSD during heavy Rust development, you can point `CARGO_TARGET_DIR` to a RAM disk or secondary drive:
```powershell
$env:CARGO_TARGET_DIR = "R:\cargo-target"
```
