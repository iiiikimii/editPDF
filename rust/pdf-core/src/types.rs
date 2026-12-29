use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageInfo {
    pub page_number: u32,
    pub width: f32,
    pub height: f32,
    pub rotation: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PdfMetadata {
    pub title: String,
    pub author: String,
    pub subject: String,
    pub keywords: String,
    pub creator: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfInfo {
    pub page_count: u32,
    pub file_size: usize,
    pub version: String,
    pub pages: Vec<PageInfo>,
    pub metadata: PdfMetadata,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Point {
    pub x: f32,
    pub y: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoverRect {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    #[serde(default = "default_white")]
    pub color: String,
}

fn default_white() -> String {
    "#ffffff".to_string()
}

/// Overlay / editing item authored on the PDF canvas.
/// Coordinates use normalized top-left page coordinates (0.0..=1.0) so rendering
/// stays resolution-independent across zoom levels and page orientations.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasAnnotation {
    pub id: String,
    /// 1-indexed page number
    pub page: u32,
    /// "text" | "whiteout" | "redact" | "highlight" | "rect" | "line" | "freehand" | "note" | "image"
    pub kind: String,
    /// Normalized 0..1 from left
    pub x: f32,
    /// Normalized 0..1 from top
    pub y: f32,
    /// Normalized width 0..1
    #[serde(default)]
    pub width: f32,
    /// Normalized height 0..1
    #[serde(default)]
    pub height: f32,
    /// Original PDF text bounding box to erase even if the edited text box is moved/resized
    #[serde(default)]
    pub cover_rect: Option<CoverRect>,
    /// Multiple tight per-line cover rects for multi-line reflowed paragraphs
    #[serde(default)]
    pub cover_rects: Vec<CoverRect>,
    #[serde(default)]
    pub text: String,
    /// "Helvetica" | "Times-Roman" | "Courier"
    #[serde(default = "default_font")]
    pub font_family: String,
    #[serde(default = "default_font_size")]
    pub font_size: f32,
    #[serde(default)]
    pub bold: bool,
    #[serde(default)]
    pub italic: bool,
    #[serde(default)]
    pub underline: bool,
    /// "left" | "center" | "right" | "justify"
    #[serde(default = "default_align")]
    pub align: String,
    /// First-line paragraph indent in normalized page width (0..1)
    #[serde(default)]
    pub first_line_indent: f32,
    /// Line height multiplier (e.g. 1.35) matching original PDF baseline spacing
    #[serde(default = "default_line_height_ann")]
    pub line_height: f32,
    /// True when editing a multi-line reflowing paragraph (enables word-wrap + justify)
    #[serde(default)]
    pub is_paragraph: bool,
    /// Hex color e.g. "#111827"
    #[serde(default = "default_color")]
    pub color: String,
    /// Optional fill hex color e.g. "#ffffff" or "" for transparent
    #[serde(default)]
    pub fill_color: String,
    #[serde(default = "default_opacity")]
    pub opacity: f32,
    #[serde(default = "default_stroke_width")]
    pub stroke_width: f32,
    /// Freehand points (normalized 0..1 from top-left)
    #[serde(default)]
    pub points: Vec<Point>,
    /// Optional raw JPEG bytes (for image / signature stamps)
    #[serde(default)]
    pub image_jpeg_bytes: Vec<u8>,
    /// Optional base64-encoded 8-bit grayscale alpha mask (W*H bytes) for transparent PNG/TTD /SMask
    #[serde(default)]
    pub image_alpha_base64: String,
    #[serde(default)]
    pub image_width_px: u32,
    #[serde(default)]
    pub image_height_px: u32,
}

fn default_font() -> String {
    "Helvetica".to_string()
}

fn default_font_size() -> f32 {
    14.0
}

fn default_color() -> String {
    "#0f172a".to_string()
}

fn default_opacity() -> f32 {
    1.0
}

fn default_stroke_width() -> f32 {
    2.0
}

fn default_line_height_ann() -> f32 {
    1.28
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RichTableCell {
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub width_frac: f32,
    #[serde(default = "default_align")]
    pub align: String,
    #[serde(default)]
    pub bold: bool,
    #[serde(default)]
    pub italic: bool,
    #[serde(default)]
    pub underline: bool,
    #[serde(default)]
    pub font_family: Option<String>,
    #[serde(default)]
    pub font_size: Option<f32>,
    #[serde(default)]
    pub color: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RichBlock {
    /// "heading1" | "heading2" | "heading3" | "paragraph" | "bullet" | "numbered" | "quote" | "divider" | "spacer" | "table_row"
    pub kind: String,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub bold: bool,
    #[serde(default)]
    pub italic: bool,
    #[serde(default)]
    pub underline: bool,
    /// "left" | "center" | "right" | "justify"
    #[serde(default = "default_align")]
    pub align: String,
    #[serde(default)]
    pub color: String,
    #[serde(default)]
    pub font_family: Option<String>,
    #[serde(default)]
    pub font_size: Option<f32>,
    #[serde(default)]
    pub indent_left: f32,
    #[serde(default)]
    pub first_line_indent: f32,
    #[serde(default)]
    pub space_before: Option<f32>,
    #[serde(default)]
    pub space_after: Option<f32>,
    #[serde(default)]
    pub line_height: Option<f32>,
    #[serde(default)]
    pub cells: Vec<RichTableCell>,
    #[serde(default)]
    pub show_borders: bool,
}

fn default_align() -> String {
    "left".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RichDocumentSpec {
    #[serde(default = "default_doc_title")]
    pub title: String,
    #[serde(default)]
    pub author: String,
    /// Page width in PDF points (A4 = 595.28, Letter = 612.0)
    #[serde(default = "default_page_width")]
    pub page_width: f32,
    /// Page height in PDF points (A4 = 841.89, Letter = 792.0)
    #[serde(default = "default_page_height")]
    pub page_height: f32,
    #[serde(default = "default_margin")]
    pub margin: f32,
    #[serde(default)]
    pub margin_top: Option<f32>,
    #[serde(default)]
    pub margin_right: Option<f32>,
    #[serde(default)]
    pub margin_bottom: Option<f32>,
    #[serde(default)]
    pub margin_left: Option<f32>,
    /// "Helvetica" | "Times-Roman" | "Courier"
    #[serde(default = "default_font")]
    pub font_family: String,
    #[serde(default = "default_body_size")]
    pub body_font_size: f32,
    #[serde(default = "default_line_height")]
    pub line_height: f32,
    #[serde(default = "default_true")]
    pub show_page_numbers: bool,
    #[serde(default)]
    pub header_text: String,
    #[serde(default)]
    pub footer_text: String,
    pub blocks: Vec<RichBlock>,
}

fn default_doc_title() -> String {
    "Untitled Document".to_string()
}

fn default_page_width() -> f32 {
    595.28
}

fn default_page_height() -> f32 {
    841.89
}

fn default_margin() -> f32 {
    56.0
}

fn default_body_size() -> f32 {
    11.5
}

fn default_line_height() -> f32 {
    1.5
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedPageText {
    pub page: u32,
    pub text: String,
}
