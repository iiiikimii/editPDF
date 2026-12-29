mod ops;
mod render;
mod types;

use js_sys::{Array, Uint8Array};
use wasm_bindgen::prelude::*;

use crate::types::{CanvasAnnotation, PdfMetadata, RichDocumentSpec};

fn to_js_err(err: String) -> JsValue {
    JsValue::from_str(&err)
}

#[wasm_bindgen]
pub fn engine_version() -> String {
    format!("pdf-core {}", env!("CARGO_PKG_VERSION"))
}

#[wasm_bindgen]
pub fn inspect_pdf(bytes: &[u8]) -> Result<String, JsValue> {
    let info = ops::inspect_pdf_bytes(bytes).map_err(to_js_err)?;
    serde_json::to_string(&info).map_err(|e| to_js_err(e.to_string()))
}

#[wasm_bindgen]
pub fn create_blank_pdf(
    width_pt: f32,
    height_pt: f32,
    page_count: u32,
    title: &str,
) -> Result<Vec<u8>, JsValue> {
    ops::create_blank_pdf_bytes(width_pt, height_pt, page_count, title).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn create_document_pdf(spec_json: &str) -> Result<Vec<u8>, JsValue> {
    let spec: RichDocumentSpec =
        serde_json::from_str(spec_json).map_err(|e| to_js_err(format!("Invalid doc spec: {e}")))?;
    render::create_document_pdf_bytes(&spec).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn rotate_page(bytes: &[u8], page_number: u32, delta_degrees: i32) -> Result<Vec<u8>, JsValue> {
    ops::rotate_page_bytes(bytes, page_number, delta_degrees as i64).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn delete_pages(bytes: &[u8], pages_to_delete: &[u32]) -> Result<Vec<u8>, JsValue> {
    ops::delete_pages_bytes(bytes, pages_to_delete).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn reorder_pages(bytes: &[u8], new_order: &[u32]) -> Result<Vec<u8>, JsValue> {
    ops::reorder_pages_bytes(bytes, new_order).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn extract_pages(bytes: &[u8], pages: &[u32]) -> Result<Vec<u8>, JsValue> {
    ops::extract_pages_bytes(bytes, pages).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn insert_blank_page(
    bytes: &[u8],
    after_page: u32,
    width_pt: f32,
    height_pt: f32,
) -> Result<Vec<u8>, JsValue> {
    ops::insert_blank_page_bytes(bytes, after_page, width_pt, height_pt).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn merge_pdfs(pdf_arrays: Array) -> Result<Vec<u8>, JsValue> {
    let mut docs = Vec::with_capacity(pdf_arrays.length() as usize);
    for item in pdf_arrays.iter() {
        let arr = Uint8Array::new(&item);
        docs.push(arr.to_vec());
    }
    ops::merge_pdf_docs(&docs).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn apply_annotations(bytes: &[u8], annotations_json: &str) -> Result<Vec<u8>, JsValue> {
    let annotations: Vec<CanvasAnnotation> = serde_json::from_str(annotations_json)
        .map_err(|e| to_js_err(format!("Invalid annotations payload: {e}")))?;
    render::apply_annotations_bytes(bytes, &annotations).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn add_watermark(
    bytes: &[u8],
    text: &str,
    font_size: f32,
    opacity: f32,
    angle_deg: f32,
    color_hex: &str,
) -> Result<Vec<u8>, JsValue> {
    render::add_watermark_bytes(bytes, text, font_size, opacity, angle_deg, color_hex)
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn update_metadata(bytes: &[u8], meta_json: &str) -> Result<Vec<u8>, JsValue> {
    let meta: PdfMetadata =
        serde_json::from_str(meta_json).map_err(|e| to_js_err(format!("Invalid metadata: {e}")))?;
    ops::update_metadata_bytes(bytes, &meta).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn compress_pdf(bytes: &[u8]) -> Result<Vec<u8>, JsValue> {
    ops::compress_pdf_bytes(bytes).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn extract_all_text(bytes: &[u8]) -> Result<String, JsValue> {
    let pages = ops::extract_all_text_bytes(bytes).map_err(to_js_err)?;
    serde_json::to_string(&pages).map_err(|e| to_js_err(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::{Point, RichBlock};

    #[test]
    fn test_blank_pdf_and_page_operations() {
        let pdf = ops::create_blank_pdf_bytes(595.28, 841.89, 2, "Test Doc").unwrap();
        let info = ops::inspect_pdf_bytes(&pdf).unwrap();
        assert_eq!(info.page_count, 2);
        assert_eq!(info.metadata.title, "Test Doc");

        let rotated = ops::rotate_page_bytes(&pdf, 1, 90).unwrap();
        let rot_info = ops::inspect_pdf_bytes(&rotated).unwrap();
        assert_eq!(rot_info.pages[0].rotation, 90);

        let inserted = ops::insert_blank_page_bytes(&rotated, 1, 612.0, 792.0).unwrap();
        let ins_info = ops::inspect_pdf_bytes(&inserted).unwrap();
        assert_eq!(ins_info.page_count, 3);

        let reordered = ops::reorder_pages_bytes(&inserted, &[3, 1, 2, 1]).unwrap();
        let reo_info = ops::inspect_pdf_bytes(&reordered).unwrap();
        assert_eq!(reo_info.page_count, 4);

        let extracted = ops::extract_pages_bytes(&reordered, &[1, 3]).unwrap();
        let ext_info = ops::inspect_pdf_bytes(&extracted).unwrap();
        assert_eq!(ext_info.page_count, 2);

        let deleted = ops::delete_pages_bytes(&extracted, &[2]).unwrap();
        let del_info = ops::inspect_pdf_bytes(&deleted).unwrap();
        assert_eq!(del_info.page_count, 1);
    }

    #[test]
    fn test_merge_and_watermark_and_annotations() {
        let a = ops::create_blank_pdf_bytes(595.28, 841.89, 1, "Doc A").unwrap();
        let b = ops::create_blank_pdf_bytes(595.28, 841.89, 2, "Doc B").unwrap();
        let merged = ops::merge_pdf_docs(&[a, b]).unwrap();
        assert_eq!(ops::inspect_pdf_bytes(&merged).unwrap().page_count, 3);

        let ann = vec![
            CanvasAnnotation {
                id: "1".into(),
                page: 1,
                kind: "text".into(),
                x: 0.1,
                y: 0.1,
                width: 0.6,
                height: 0.1,
                cover_rect: None,
                cover_rects: vec![],
                text: "Hello from Rust WASM!".into(),
                font_family: "Helvetica".into(),
                font_size: 18.0,
                bold: true,
                italic: false,
                underline: false,
                align: "left".into(),
                first_line_indent: 0.0,
                line_height: 1.28,
                is_paragraph: false,
                color: "#4f46e5".into(),
                fill_color: "#ffffff".into(),
                opacity: 1.0,
                stroke_width: 1.0,
                points: vec![],
                image_jpeg_bytes: vec![],
                image_alpha_base64: String::new(),
                image_width_px: 0,
                image_height_px: 0,
            },
            CanvasAnnotation {
                id: "2".into(),
                page: 1,
                kind: "freehand".into(),
                x: 0.0,
                y: 0.0,
                width: 0.0,
                height: 0.0,
                cover_rect: None,
                cover_rects: vec![],
                text: String::new(),
                font_family: "Helvetica".into(),
                font_size: 12.0,
                bold: false,
                italic: false,
                underline: false,
                align: "left".into(),
                first_line_indent: 0.0,
                line_height: 1.28,
                is_paragraph: false,
                color: "#0f172a".into(),
                fill_color: String::new(),
                opacity: 1.0,
                stroke_width: 2.0,
                points: vec![Point { x: 0.1, y: 0.5 }, Point { x: 0.4, y: 0.55 }],
                image_jpeg_bytes: vec![],
                image_alpha_base64: String::new(),
                image_width_px: 0,
                image_height_px: 0,
            },
        ];

        let annotated = render::apply_annotations_bytes(&merged, &ann).unwrap();
        let watermarked =
            render::add_watermark_bytes(&annotated, "CONFIDENTIAL", 48.0, 0.2, 40.0, "#64748b")
                .unwrap();
        let compressed = ops::compress_pdf_bytes(&watermarked).unwrap();
        assert_eq!(ops::inspect_pdf_bytes(&compressed).unwrap().page_count, 3);
    }

    #[test]
    fn test_rich_document_pdf_generation() {
        let spec = RichDocumentSpec {
            title: "Annual Report".into(),
            author: "EditPDF User".into(),
            page_width: 595.28,
            page_height: 841.89,
            margin: 56.0,
            margin_top: None,
            margin_right: None,
            margin_bottom: None,
            margin_left: None,
            font_family: "Helvetica".into(),
            body_font_size: 12.0,
            line_height: 1.5,
            show_page_numbers: true,
            header_text: "EditPDF Studio".into(),
            footer_text: "Generated locally in Rust/WASM".into(),
            blocks: vec![
                RichBlock {
                    kind: "heading1".into(),
                    text: "Project Proposal".into(),
                    bold: true,
                    italic: false,
                    underline: false,
                    align: "left".into(),
                    color: "#0f172a".into(),
                    font_family: None,
                    font_size: None,
                    indent_left: 0.0,
                    first_line_indent: 0.0,
                    space_before: None,
                    space_after: None,
                    line_height: None,
                    cells: vec![],
                    show_borders: false,
                },
                RichBlock {
                    kind: "paragraph".into(),
                    text: "This PDF was generated directly inside the browser using Rust and WebAssembly.".into(),
                    bold: false,
                    italic: false,
                    underline: false,
                    align: "left".into(),
                    color: String::new(),
                    font_family: None,
                    font_size: None,
                    indent_left: 0.0,
                    first_line_indent: 0.0,
                    space_before: None,
                    space_after: None,
                    line_height: None,
                    cells: vec![],
                    show_borders: false,
                },
                RichBlock {
                    kind: "bullet".into(),
                    text: "Zero server cost and instant editing".into(),
                    bold: false,
                    italic: false,
                    underline: false,
                    align: "left".into(),
                    color: String::new(),
                    font_family: None,
                    font_size: None,
                    indent_left: 0.0,
                    first_line_indent: 0.0,
                    space_before: None,
                    space_after: None,
                    line_height: None,
                    cells: vec![],
                    show_borders: false,
                },
            ],
        };

        let pdf = render::create_document_pdf_bytes(&spec).unwrap();
        let info = ops::inspect_pdf_bytes(&pdf).unwrap();
        assert_eq!(info.page_count, 1);
        assert_eq!(info.metadata.title, "Annual Report");
        let text = ops::extract_all_text_bytes(&pdf).unwrap();
        assert!(text[0].text.contains("Project Proposal"));
    }
}
