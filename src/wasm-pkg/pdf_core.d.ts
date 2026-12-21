/* tslint:disable */
/* eslint-disable */

export function add_watermark(bytes: Uint8Array | number[], text: string, font_size: number, opacity: number, angle_deg: number, color_hex: string): Uint8Array;

export function apply_annotations(bytes: Uint8Array | number[], annotations_json: string): Uint8Array;

export function compress_pdf(bytes: Uint8Array | number[]): Uint8Array;

export function create_blank_pdf(width_pt: number, height_pt: number, page_count: number, title: string): Uint8Array;

export function create_document_pdf(spec_json: string): Uint8Array;

export function delete_pages(bytes: Uint8Array | number[], pages_to_delete: Uint32Array | number[]): Uint8Array;

export function engine_version(): string;

export function extract_all_text(bytes: Uint8Array | number[]): string;

export function extract_pages(bytes: Uint8Array | number[], pages: Uint32Array | number[]): Uint8Array;

export function insert_blank_page(bytes: Uint8Array | number[], after_page: number, width_pt: number, height_pt: number): Uint8Array;

export function inspect_pdf(bytes: Uint8Array | number[]): string;

export function merge_pdfs(pdf_arrays: Array<any>): Uint8Array;

export function reorder_pages(bytes: Uint8Array | number[], new_order: Uint32Array | number[]): Uint8Array;

export function rotate_page(bytes: Uint8Array | number[], page_number: number, delta_degrees: number): Uint8Array;

export function update_metadata(bytes: Uint8Array | number[], meta_json: string): Uint8Array;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly add_watermark: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => [number, number, number, number];
    readonly apply_annotations: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly compress_pdf: (a: number, b: number) => [number, number, number, number];
    readonly create_blank_pdf: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly create_document_pdf: (a: number, b: number) => [number, number, number, number];
    readonly delete_pages: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly engine_version: () => [number, number];
    readonly extract_all_text: (a: number, b: number) => [number, number, number, number];
    readonly extract_pages: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly insert_blank_page: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly inspect_pdf: (a: number, b: number) => [number, number, number, number];
    readonly merge_pdfs: (a: any) => [number, number, number, number];
    readonly reorder_pages: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly rotate_page: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly update_metadata: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
