use std::collections::HashMap;
use std::io::Write;

use flate2::write::ZlibEncoder;
use flate2::Compression;
use lopdf::{dictionary, Document, Object, ObjectId, Stream};

use crate::ops::{get_page_geometry, load_document, save_document};
use crate::types::{CanvasAnnotation, RichDocumentSpec};

/// Zero-dependency RFC 4648 standard base64 decoder for transparent image alpha masks.
fn decode_base64(input: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity((input.len() * 3) / 4);
    let mut buf: u32 = 0;
    let mut bits: u32 = 0;
    for b in input.bytes() {
        let val = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            b'=' | b'\n' | b'\r' | b' ' | b'\t' => continue,
            _ => continue,
        };
        buf = (buf << 6) | (val as u32);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xFF) as u8);
        }
    }
    out
}

fn parse_hex_color(hex: &str) -> (f32, f32, f32) {
    let trimmed = hex.trim().trim_start_matches('#');
    if trimmed.len() == 6 {
        let r = u8::from_str_radix(&trimmed[0..2], 16).unwrap_or(15) as f32 / 255.0;
        let g = u8::from_str_radix(&trimmed[2..4], 16).unwrap_or(23) as f32 / 255.0;
        let b = u8::from_str_radix(&trimmed[4..6], 16).unwrap_or(42) as f32 / 255.0;
        return (r, g, b);
    }
    if trimmed.len() == 3 {
        let r = u8::from_str_radix(&trimmed[0..1], 16).unwrap_or(0) as f32 / 15.0;
        let g = u8::from_str_radix(&trimmed[1..2], 16).unwrap_or(0) as f32 / 15.0;
        let b = u8::from_str_radix(&trimmed[2..3], 16).unwrap_or(0) as f32 / 15.0;
        return (r, g, b);
    }
    (0.06, 0.09, 0.16)
}

/// Encodes text into a PDF literal string using WinAnsiEncoding bytes (octal-escaped for > 0x7E)
/// so ASCII, bullets, em-dashes, smart quotes, and Latin-1 characters never turn into UTF-8 mojibake.
fn pdf_escape_winansi(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 12);
    for ch in input.chars() {
        let byte: u8 = match ch {
            '\u{2018}' => 0x91, // ‘
            '\u{2019}' => 0x92, // ’
            '\u{201C}' => 0x93, // “
            '\u{201D}' => 0x94, // ”
            '\u{2022}' => 0x95, // •
            '\u{2013}' => 0x96, // –
            '\u{2014}' => 0x97, // —
            '\u{20AC}' => 0x80, // €
            '\u{2026}' => 0x85, // …
            '\u{2122}' => 0x99, // ™
            '\u{00A0}' => 0x20,
            c if (c as u32) >= 32 && (c as u32) <= 126 => c as u8,
            c if (c as u32) >= 160 && (c as u32) <= 255 => c as u8,
            _ => b' ',
        };
        match byte {
            b'\\' => out.push_str("\\\\"),
            b'(' => out.push_str("\\("),
            b')' => out.push_str("\\)"),
            b if b >= 32 && b <= 126 => out.push(b as char),
            b => out.push_str(&format!("\\{:03o}", b)),
        }
    }
    out
}

fn select_font_key(family: &str, bold: bool, italic: bool) -> (&'static str, &'static str) {
    let fam = family.to_lowercase();
    if fam.contains("times") || fam.contains("serif") || fam.contains("georgia") {
        match (bold, italic) {
            (true, true) => ("EP_TBI", "Times-BoldItalic"),
            (true, false) => ("EP_TB", "Times-Bold"),
            (false, true) => ("EP_TI", "Times-Italic"),
            (false, false) => ("EP_T", "Times-Roman"),
        }
    } else if fam.contains("courier") || fam.contains("mono") || fam.contains("code") {
        match (bold, italic) {
            (true, true) => ("EP_CBO", "Courier-BoldOblique"),
            (true, false) => ("EP_CB", "Courier-Bold"),
            (false, true) => ("EP_CO", "Courier-Oblique"),
            (false, false) => ("EP_C", "Courier"),
        }
    } else {
        match (bold, italic) {
            (true, true) => ("EP_HBO", "Helvetica-BoldOblique"),
            (true, false) => ("EP_HB", "Helvetica-Bold"),
            (false, true) => ("EP_HO", "Helvetica-Oblique"),
            (false, false) => ("EP_H", "Helvetica"),
        }
    }
}

/// Standard Adobe Type1 AFM character widths (in 1/1000 em) for ASCII 32..=126.
/// Gives ~0.1pt precision for line wrapping and true Rata Kanan-Kiri (Justify) word spacing.
fn afm_char_width_1000(ch: char, family: &str, bold: bool) -> f32 {
    let fam = family.to_lowercase();
    if fam.contains("courier") || fam.contains("mono") || fam.contains("code") {
        return 600.0;
    }
    let code = ch as u32;
    if fam.contains("times") || fam.contains("serif") || fam.contains("georgia") {
        // Times-Roman / Times-Bold AFM widths for ASCII 32..=126
        const TIMES: [u16; 95] = [
            250, 333, 408, 500, 500, 833, 778, 180, 333, 333, 500, 564, 250, 333, 250, 278,
            500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 278, 278, 564, 564, 564, 444,
            921, 722, 667, 667, 722, 611, 556, 722, 722, 333, 389, 722, 611, 889, 722, 722,
            556, 722, 667, 556, 611, 722, 722, 944, 722, 722, 611, 333, 278, 333, 469, 500,
            333, 444, 500, 444, 500, 444, 333, 500, 500, 278, 278, 500, 278, 778, 500, 500,
            500, 500, 333, 389, 278, 500, 500, 722, 500, 500, 444, 480, 200, 480, 541,
        ];
        let base = if (32..=126).contains(&code) {
            TIMES[(code - 32) as usize] as f32
        } else {
            500.0
        };
        return if bold { base * 1.04 } else { base };
    }
    // Helvetica / Arial AFM widths for ASCII 32..=126
    const HELV: [u16; 95] = [
        278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
        556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
        1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
        667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
        333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
        556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
    ];
    let base = if (32..=126).contains(&code) {
        HELV[(code - 32) as usize] as f32
    } else {
        556.0
    };
    if bold { base * 1.03 } else { base }
}

fn measure_pdf_text_width_pt(text: &str, family: &str, font_size: f32, bold: bool) -> f32 {
    let sum: f32 = text
        .chars()
        .map(|c| afm_char_width_1000(c, family, bold))
        .sum();
    sum * font_size / 1000.0
}

struct WrappedLine {
    text: String,
    is_first_line: bool,
    is_last_line: bool,
}

fn wrap_paragraph_exact(
    text: &str,
    max_width_pt: f32,
    first_line_indent_pt: f32,
    family: &str,
    font_size: f32,
    bold: bool,
) -> Vec<WrappedLine> {
    let mut out = Vec::new();
    let space_w = afm_char_width_1000(' ', family, bold) * font_size / 1000.0;

    for raw_para in text.split('\n') {
        let trimmed = raw_para.trim();
        if trimmed.is_empty() {
            out.push(WrappedLine {
                text: String::new(),
                is_first_line: true,
                is_last_line: true,
            });
            continue;
        }

        let words: Vec<&str> = trimmed.split_whitespace().collect();
        let mut current = String::new();
        let mut current_w = 0.0_f32;
        let mut is_first = true;
        let mut para_lines: Vec<(String, bool)> = Vec::new();

        for word in words {
            let w_pt = measure_pdf_text_width_pt(word, family, font_size, bold);
            let avail = if is_first {
                (max_width_pt - first_line_indent_pt).max(40.0)
            } else {
                max_width_pt.max(40.0)
            };

            if current.is_empty() {
                current.push_str(word);
                current_w = w_pt;
            } else if current_w + space_w + w_pt <= avail + 0.5 {
                current.push(' ');
                current.push_str(word);
                current_w += space_w + w_pt;
            } else {
                para_lines.push((current, is_first));
                is_first = false;
                current = word.to_string();
                current_w = w_pt;
            }
        }
        if !current.is_empty() {
            para_lines.push((current, is_first));
        }

        let total = para_lines.len();
        for (i, (line_txt, first_flag)) in para_lines.into_iter().enumerate() {
            out.push(WrappedLine {
                text: line_txt,
                is_first_line: first_flag,
                is_last_line: i + 1 == total,
            });
        }
    }

    if out.is_empty() {
        out.push(WrappedLine {
            text: String::new(),
            is_first_line: true,
            is_last_line: true,
        });
    }
    out
}

fn approx_char_width(family: &str, font_size: f32, bold: bool) -> f32 {
    let base = if family.to_lowercase().contains("courier") || family.to_lowercase().contains("mono")
    {
        0.60
    } else if family.to_lowercase().contains("times") || family.to_lowercase().contains("serif") {
        0.46
    } else {
        0.50
    };
    let weight = if bold { 1.05 } else { 1.0 };
    font_size * base * weight
}

fn wrap_text(text: &str, max_width_pt: f32, family: &str, font_size: f32, bold: bool) -> Vec<String> {
    let char_w = approx_char_width(family, font_size, bold).max(2.0);
    let max_chars = ((max_width_pt / char_w).floor() as usize).max(8);
    let mut lines = Vec::new();

    for raw_para in text.split('\n') {
        let trimmed = raw_para.trim_end();
        if trimmed.is_empty() {
            lines.push(String::new());
            continue;
        }
        let mut current = String::new();
        for word in trimmed.split_whitespace() {
            if current.is_empty() {
                if word.chars().count() > max_chars {
                    let mut chunk = String::new();
                    for ch in word.chars() {
                        chunk.push(ch);
                        if chunk.chars().count() >= max_chars {
                            lines.push(chunk);
                            chunk = String::new();
                        }
                    }
                    current = chunk;
                } else {
                    current.push_str(word);
                }
            } else if current.chars().count() + 1 + word.chars().count() <= max_chars {
                current.push(' ');
                current.push_str(word);
            } else {
                lines.push(current);
                current = word.to_string();
            }
        }
        if !current.is_empty() {
            lines.push(current);
        }
    }

    if lines.is_empty() {
        lines.push(String::new());
    }
    lines
}

fn ensure_page_resources_dict(doc: &mut Document, page_id: ObjectId) -> Result<ObjectId, String> {
    let existing = doc
        .get_dictionary(page_id)
        .map_err(|e| format!("Invalid page dictionary: {e}"))?
        .get(b"Resources")
        .ok()
        .cloned();

    match existing {
        Some(Object::Reference(res_id)) => Ok(res_id),
        Some(Object::Dictionary(res_dict)) => {
            let res_id = doc.add_object(Object::Dictionary(res_dict));
            if let Ok(page_dict) = doc.get_dictionary_mut(page_id) {
                page_dict.set("Resources", Object::Reference(res_id));
            }
            Ok(res_id)
        }
        _ => {
            // Check inherited Resources from parent /Pages before creating empty one
            let mut parent = doc
                .get_dictionary(page_id)
                .ok()
                .and_then(|d| d.get(b"Parent").ok())
                .and_then(|o| o.as_reference().ok());
            let mut inherited: Option<Object> = None;
            let mut depth = 0;
            while let Some(pid) = parent {
                if depth > 16 {
                    break;
                }
                depth += 1;
                if let Ok(pdict) = doc.get_dictionary(pid) {
                    if let Ok(res) = pdict.get(b"Resources") {
                        inherited = Some(res.clone());
                        break;
                    }
                    parent = pdict.get(b"Parent").ok().and_then(|o| o.as_reference().ok());
                } else {
                    break;
                }
            }

            let res_dict = match inherited {
                Some(Object::Reference(rid)) => {
                    doc.get_dictionary(rid).cloned().unwrap_or_else(|_| dictionary! {})
                }
                Some(Object::Dictionary(d)) => d,
                _ => dictionary! {},
            };
            let res_id = doc.add_object(Object::Dictionary(res_dict));
            if let Ok(page_dict) = doc.get_dictionary_mut(page_id) {
                page_dict.set("Resources", Object::Reference(res_id));
            }
            Ok(res_id)
        }
    }
}

fn ensure_subdict_on_resources(
    doc: &mut Document,
    res_id: ObjectId,
    key: &[u8],
) -> Result<ObjectId, String> {
    let existing = doc
        .get_dictionary(res_id)
        .map_err(|e| format!("Invalid Resources dictionary: {e}"))?
        .get(key)
        .ok()
        .cloned();

    match existing {
        Some(Object::Reference(sub_id)) => Ok(sub_id),
        Some(Object::Dictionary(sub_dict)) => {
            let sub_id = doc.add_object(Object::Dictionary(sub_dict));
            if let Ok(res_dict) = doc.get_dictionary_mut(res_id) {
                res_dict.set(key, Object::Reference(sub_id));
            }
            Ok(sub_id)
        }
        _ => {
            let sub_id = doc.add_object(dictionary! {});
            if let Ok(res_dict) = doc.get_dictionary_mut(res_id) {
                res_dict.set(key, Object::Reference(sub_id));
            }
            Ok(sub_id)
        }
    }
}

fn add_standard_font(
    doc: &mut Document,
    font_dict_id: ObjectId,
    font_key: &str,
    base_font: &str,
) {
    let already_present = doc
        .get_dictionary(font_dict_id)
        .ok()
        .and_then(|d| d.get(font_key.as_bytes()).ok())
        .is_some();
    if already_present {
        return;
    }
    let font_obj_id = doc.add_object(dictionary! {
        "Type" => "Font",
        "Subtype" => "Type1",
        "BaseFont" => base_font,
        "Encoding" => "WinAnsiEncoding",
    });
    if let Ok(font_dict) = doc.get_dictionary_mut(font_dict_id) {
        font_dict.set(font_key, Object::Reference(font_obj_id));
    }
}

fn add_ext_gstate_alpha(doc: &mut Document, gs_dict_id: ObjectId, alpha: f32) -> String {
    let clamped = alpha.clamp(0.05, 1.0);
    let pct = (clamped * 100.0).round() as u32;
    let key = format!("EP_GS_{pct}");

    let already_present = doc
        .get_dictionary(gs_dict_id)
        .ok()
        .and_then(|d| d.get(key.as_bytes()).ok())
        .is_some();

    if !already_present {
        let gs_id = doc.add_object(dictionary! {
            "Type" => "ExtGState",
            "ca" => clamped,
            "CA" => clamped,
        });
        if let Ok(gs_dict) = doc.get_dictionary_mut(gs_dict_id) {
            gs_dict.set(key.as_str(), Object::Reference(gs_id));
        }
    }
    key
}

/// Safely wraps existing page content streams inside `q ... Q` BEFORE appending our overlay.
/// This guarantees that uploaded PDFs with unbalanced `cm` transforms (flipped Y-axis,
/// scaled matrices, clipping paths, etc.) NEVER corrupt our overlay coordinates or text!
fn append_isolated_overlay_stream(
    doc: &mut Document,
    page_id: ObjectId,
    overlay_ops: String,
) -> Result<(), String> {
    let push_id = doc.add_object(Stream::new(dictionary! {}, b"q\n".to_vec()));
    let pop_and_overlay = format!("\nQ\n{overlay_ops}");
    let overlay_id = doc.add_object(Stream::new(dictionary! {}, pop_and_overlay.into_bytes()));

    let existing = doc
        .get_dictionary(page_id)
        .map_err(|e| format!("Invalid page dictionary: {e}"))?
        .get(b"Contents")
        .ok()
        .cloned();

    let new_contents = match existing {
        Some(Object::Array(mut arr)) => {
            arr.insert(0, Object::Reference(push_id));
            arr.push(Object::Reference(overlay_id));
            Object::Array(arr)
        }
        Some(single) => Object::Array(vec![
            Object::Reference(push_id),
            single,
            Object::Reference(overlay_id),
        ]),
        None => Object::Reference(doc.add_object(Stream::new(dictionary! {}, overlay_ops.into_bytes()))),
    };

    let page_dict = doc
        .get_dictionary_mut(page_id)
        .map_err(|e| format!("Failed updating Contents: {e}"))?;
    page_dict.set("Contents", new_contents);
    Ok(())
}

/// Computes the visual (displayed) width & height and the PDF `cm` matrix that maps
/// standard upright visual coordinates (origin bottom-left of visible CropBox/MediaBox,
/// size `vis_w × vis_h`) into the page's raw unrotated PDF user space.
fn visual_to_pdf_transform(
    x0: f32,
    y0: f32,
    raw_w: f32,
    raw_h: f32,
    rotation: i64,
) -> (f32, f32, String) {
    match rotation.rem_euclid(360) {
        90 => {
            // Page rotated 90° clockwise: visual width = raw_h, visual height = raw_w
            // visual (vx, vy) -> raw (x0 + raw_w - vy, y0 + raw_h - vx)? Wait:
            // PDF Rotate 90 CW maps raw (0,0) -> top-left of screen, raw +x -> screen down, raw +y -> screen right!
            // Therefore: raw_x = x0 + (vis_h - vy), raw_y = y0 + vx  => Wait:
            // Let's check exact corners for Rotate 90 CW:
            // Screen bottom-left (vx=0, vy=0) = raw bottom-right (x0 + raw_w, y0)
            // Screen bottom-right (vx=raw_h, vy=0) = raw top-right (x0 + raw_w, y0 + raw_h)
            // Screen top-left (vx=0, vy=raw_w) = raw bottom-left (x0, y0)
            // So raw_x = x0 + raw_w - vy, raw_y = y0 + vx  => matrix [0 1 -1 0 (x0+raw_w) y0] cm!
            (
                raw_h,
                raw_w,
                format!("0 1 -1 0 {:.3} {:.3} cm\n", x0 + raw_w, y0),
            )
        }
        180 => {
            // Rotate 180: raw_x = x0 + raw_w - vx, raw_y = y0 + raw_h - vy
            (
                raw_w,
                raw_h,
                format!("-1 0 0 -1 {:.3} {:.3} cm\n", x0 + raw_w, y0 + raw_h),
            )
        }
        270 => {
            // Rotate 270 CW (90 CCW):
            // Screen bottom-left (0, 0) = raw top-left (x0, y0 + raw_h)
            // Screen bottom-right (raw_h, 0) = raw bottom-left (x0, y0)
            // Screen top-left (0, raw_w) = raw top-right (x0 + raw_w, y0 + raw_h)
            // So raw_x = x0 + vy, raw_y = y0 + raw_h - vx => matrix [0 -1 1 0 x0 (y0+raw_h)] cm!
            (
                raw_h,
                raw_w,
                format!("0 -1 1 0 {:.3} {:.3} cm\n", x0, y0 + raw_h),
            )
        }
        _ => {
            // Rotate 0: translate by (x0, y0) if MediaBox/CropBox has non-zero origin
            let cm = if x0.abs() > 0.01 || y0.abs() > 0.01 {
                format!("1 0 0 1 {:.3} {:.3} cm\n", x0, y0)
            } else {
                String::new()
            };
            (raw_w, raw_h, cm)
        }
    }
}

pub fn apply_annotations_bytes(
    bytes: &[u8],
    annotations: &[CanvasAnnotation],
) -> Result<Vec<u8>, String> {
    if annotations.is_empty() {
        return Ok(bytes.to_vec());
    }

    let mut doc = load_document(bytes)?;
    let pages = doc.get_pages();

    let mut grouped: HashMap<u32, Vec<&CanvasAnnotation>> = HashMap::new();
    for ann in annotations {
        grouped.entry(ann.page).or_default().push(ann);
    }

    let mut image_counter: u32 = 1;

    for (page_num, items) in grouped {
        let Some(&page_id) = pages.get(&page_num) else {
            continue;
        };

        let (x0, y0, raw_w, raw_h, rotation) = get_page_geometry(&doc, page_id);
        let (page_w, page_h, page_cm) = visual_to_pdf_transform(x0, y0, raw_w, raw_h, rotation);

        let res_id = ensure_page_resources_dict(&mut doc, page_id)?;
        let font_dict_id = ensure_subdict_on_resources(&mut doc, res_id, b"Font")?;
        let gs_dict_id = ensure_subdict_on_resources(&mut doc, res_id, b"ExtGState")?;
        let xobj_dict_id = ensure_subdict_on_resources(&mut doc, res_id, b"XObject")?;

        let mut ops = format!("q\n{page_cm}");

        for ann in items {
            let x_pt = ann.x.clamp(0.0, 1.0) * page_w;
            let y_top_pt = ann.y.clamp(0.0, 1.0) * page_h;
            let w_pt = (ann.width.clamp(0.0, 1.0) * page_w).max(1.0);
            let h_pt = (ann.height.clamp(0.0, 1.0) * page_h).max(1.0);
            let y_bottom_pt = (page_h - y_top_pt - h_pt).max(0.0);

            let gs_key = add_ext_gstate_alpha(&mut doc, gs_dict_id, ann.opacity);

            match ann.kind.as_str() {
                "whiteout" | "redact" => {
                    let (r, g, b) = if ann.kind == "whiteout" {
                        (1.0, 1.0, 1.0)
                    } else {
                        parse_hex_color(if ann.color.is_empty() {
                            "#000000"
                        } else {
                            &ann.color
                        })
                    };
                    ops.push_str(&format!(
                        "q /{gs_key} gs {r:.3} {g:.3} {b:.3} rg {x_pt:.2} {y_bottom_pt:.2} {w_pt:.2} {h_pt:.2} re f Q\n"
                    ));
                }
                "highlight" => {
                    let (r, g, b) = parse_hex_color(if ann.color.is_empty() {
                        "#fde047"
                    } else {
                        &ann.color
                    });
                    let hl_gs = add_ext_gstate_alpha(
                        &mut doc,
                        gs_dict_id,
                        ann.opacity.min(0.45).max(0.15),
                    );
                    ops.push_str(&format!(
                        "q /{hl_gs} gs {r:.3} {g:.3} {b:.3} rg {x_pt:.2} {y_bottom_pt:.2} {w_pt:.2} {h_pt:.2} re f Q\n"
                    ));
                }
                "rect" => {
                    let (sr, sg, sb) = parse_hex_color(&ann.color);
                    let sw = ann.stroke_width.max(0.5);
                    ops.push_str(&format!("q /{gs_key} gs {sw:.2} w {sr:.3} {sg:.3} {sb:.3} RG "));
                    if !ann.fill_color.is_empty() && ann.fill_color != "transparent" {
                        let (fr, fg, fb) = parse_hex_color(&ann.fill_color);
                        ops.push_str(&format!(
                            "{fr:.3} {fg:.3} {fb:.3} rg {x_pt:.2} {y_bottom_pt:.2} {w_pt:.2} {h_pt:.2} re B Q\n"
                        ));
                    } else {
                        ops.push_str(&format!(
                            "{x_pt:.2} {y_bottom_pt:.2} {w_pt:.2} {h_pt:.2} re S Q\n"
                        ));
                    }
                }
                "line" => {
                    let (sr, sg, sb) = parse_hex_color(&ann.color);
                    let sw = ann.stroke_width.max(0.5);
                    let x1 = x_pt;
                    let y1 = page_h - y_top_pt;
                    let x2 = x_pt + ann.width * page_w;
                    let y2 = page_h - (y_top_pt + ann.height * page_h);
                    ops.push_str(&format!(
                        "q /{gs_key} gs {sw:.2} w 1 J {sr:.3} {sg:.3} {sb:.3} RG {x1:.2} {y1:.2} m {x2:.2} {y2:.2} l S Q\n"
                    ));
                }
                "freehand" => {
                    if ann.points.len() >= 2 {
                        let (sr, sg, sb) = parse_hex_color(&ann.color);
                        let sw = ann.stroke_width.max(0.75);
                        ops.push_str(&format!(
                            "q /{gs_key} gs {sw:.2} w 1 J 1 j {sr:.3} {sg:.3} {sb:.3} RG "
                        ));
                        let first = &ann.points[0];
                        ops.push_str(&format!(
                            "{:.2} {:.2} m ",
                            first.x * page_w,
                            page_h - first.y * page_h
                        ));
                        for pt in &ann.points[1..] {
                            ops.push_str(&format!(
                                "{:.2} {:.2} l ",
                                pt.x * page_w,
                                page_h - pt.y * page_h
                            ));
                        }
                        ops.push_str("S Q\n");
                    }
                }
                "text" => {
                    let (font_key, base_font) =
                        select_font_key(&ann.font_family, ann.bold, ann.italic);
                    add_standard_font(&mut doc, font_dict_id, font_key, base_font);

                    // Erase tight per-line original PDF text bounding boxes first
                    let pad = 0.6_f32;
                    let mut draw_cover = |cover: &crate::types::CoverRect| {
                        let (cr, cg, cb) = parse_hex_color(&cover.color);
                        let cx = (cover.x.clamp(0.0, 1.0) * page_w - pad).max(0.0);
                        let cw = (cover.width.clamp(0.0, 1.0) * page_w + pad * 2.0).max(1.0);
                        let ch = (cover.height.clamp(0.0, 1.0) * page_h + pad * 2.0).max(1.0);
                        let cy_top = cover.y.clamp(0.0, 1.0) * page_h;
                        let cy_bot = (page_h - cy_top - ch + pad).max(0.0);
                        ops.push_str(&format!(
                            "q {cr:.3} {cg:.3} {cb:.3} rg {cx:.2} {cy_bot:.2} {cw:.2} {ch:.2} re f Q\n"
                        ));
                    };

                    if !ann.cover_rects.is_empty() {
                        for cr in &ann.cover_rects {
                            draw_cover(cr);
                        }
                    } else if let Some(cover) = &ann.cover_rect {
                        draw_cover(cover);
                    }

                    // Optional explicit fill color (only drawn if the user turned on Latar Putih)
                    if !ann.fill_color.is_empty() && ann.fill_color != "transparent" {
                        let (fr, fg, fb) = parse_hex_color(&ann.fill_color);
                        ops.push_str(&format!(
                            "q /{gs_key} gs {fr:.3} {fg:.3} {fb:.3} rg {x_pt:.2} {y_bottom_pt:.2} {w_pt:.2} {h_pt:.2} re f Q\n"
                        ));
                    }

                    if !ann.text.is_empty() {
                        let (tr, tg, tb) = parse_hex_color(&ann.color);
                        let font_size = ann.font_size.clamp(6.0, 96.0);
                        let lh_ratio = if ann.line_height > 0.8 && ann.line_height < 3.0 {
                            ann.line_height
                        } else {
                            1.28
                        };
                        let leading = font_size * lh_ratio;
                        let indent_pt = (ann.first_line_indent.max(0.0) * page_w).min(w_pt * 0.45);

                        let wrapped_lines: Vec<WrappedLine> = if ann.is_paragraph {
                            wrap_paragraph_exact(
                                &ann.text,
                                w_pt,
                                indent_pt,
                                &ann.font_family,
                                font_size,
                                ann.bold,
                            )
                        } else if ann.text.contains('\n') {
                            let parts: Vec<&str> = ann.text.split('\n').collect();
                            let len = parts.len();
                            parts
                                .into_iter()
                                .enumerate()
                                .map(|(idx, s)| WrappedLine {
                                    text: s.to_string(),
                                    is_first_line: idx == 0,
                                    is_last_line: idx + 1 == len,
                                })
                                .collect()
                        } else {
                            vec![WrappedLine {
                                text: ann.text.clone(),
                                is_first_line: true,
                                is_last_line: true,
                            }]
                        };

                        let first_baseline_y = (page_h - y_top_pt - font_size * 0.88).max(4.0);
                        for (i, line) in wrapped_lines.iter().enumerate() {
                            let line_y = (first_baseline_y - (i as f32) * leading).max(2.0);
                            let line_indent = if line.is_first_line { indent_pt } else { 0.0 };
                            let avail_w = (w_pt - line_indent).max(20.0);
                            let exact_w = measure_pdf_text_width_pt(
                                &line.text,
                                &ann.font_family,
                                font_size,
                                ann.bold,
                            );

                            let (line_x, word_spacing) = match ann.align.as_str() {
                                "justify" => {
                                    let spaces = line.text.matches(' ').count();
                                    if !line.is_last_line && spaces > 0 && exact_w < avail_w {
                                        let extra = ((avail_w - exact_w) / spaces as f32)
                                            .clamp(0.0, font_size * 1.4);
                                        (x_pt + line_indent, extra)
                                    } else {
                                        (x_pt + line_indent, 0.0)
                                    }
                                }
                                "center" => (x_pt + ((w_pt - exact_w).max(0.0) * 0.5), 0.0),
                                "right" => (x_pt + (w_pt - exact_w).max(0.0), 0.0),
                                _ => (x_pt + line_indent, 0.0),
                            };

                            let escaped = pdf_escape_winansi(&line.text);
                            ops.push_str(&format!(
                                "q /{gs_key} gs BT /{font_key} {font_size:.2} Tf {word_spacing:.3} Tw {tr:.3} {tg:.3} {tb:.3} rg 1 0 0 1 {line_x:.2} {line_y:.2} Tm ({escaped}) Tj 0 Tw ET Q\n"
                            ));

                            if ann.underline && !line.text.trim().is_empty() {
                                let ul_y = (line_y - font_size * 0.14).max(1.0);
                                let spaces = line.text.matches(' ').count() as f32;
                                let ul_w = exact_w + spaces * word_spacing;
                                let ul_thick = (font_size * 0.065).max(0.6);
                                ops.push_str(&format!(
                                    "q /{gs_key} gs {tr:.3} {tg:.3} {tb:.3} RG {ul_thick:.2} w {line_x:.2} {ul_y:.2} m {:.2} {ul_y:.2} l S Q\n",
                                    line_x + ul_w
                                ));
                            }
                        }
                    }
                }
                "note" => {
                    let note_size = 18.0_f32;
                    let nx = x0 + x_pt;
                    let ny = y0 + (page_h - y_top_pt - note_size).max(0.0);
                    let annot_id = doc.add_object(dictionary! {
                        "Type" => "Annot",
                        "Subtype" => "Text",
                        "Rect" => vec![nx.into(), ny.into(), (nx + note_size).into(), (ny + note_size).into()],
                        "Contents" => Object::string_literal(ann.text.as_str()),
                        "Name" => "Comment",
                        "C" => vec![0.98.into(), 0.78.into(), 0.16.into()],
                    });

                    let existing_annots = doc
                        .get_dictionary(page_id)
                        .ok()
                        .and_then(|d| d.get(b"Annots").ok())
                        .cloned();

                    let next_annots = match existing_annots {
                        Some(Object::Array(mut arr)) => {
                            arr.push(Object::Reference(annot_id));
                            Object::Array(arr)
                        }
                        _ => Object::Array(vec![Object::Reference(annot_id)]),
                    };
                    if let Ok(page_dict) = doc.get_dictionary_mut(page_id) {
                        page_dict.set("Annots", next_annots);
                    }
                }
                "image" => {
                    if !ann.image_jpeg_bytes.is_empty()
                        && ann.image_width_px > 0
                        && ann.image_height_px > 0
                    {
                        let im_key = format!("EP_Im_{image_counter}");
                        image_counter += 1;

                        let expected_pixels =
                            (ann.image_width_px as usize).saturating_mul(ann.image_height_px as usize);
                        let mut smask_ref: Option<ObjectId> = None;

                        if !ann.image_alpha_base64.is_empty() && expected_pixels > 0 {
                            let alpha_raw = decode_base64(&ann.image_alpha_base64);
                            if alpha_raw.len() == expected_pixels {
                                let mut encoder = ZlibEncoder::new(Vec::new(), Compression::default());
                                if encoder.write_all(&alpha_raw).is_ok() {
                                    if let Ok(compressed_alpha) = encoder.finish() {
                                        let smask_stream = Stream::new(
                                            dictionary! {
                                                "Type" => "XObject",
                                                "Subtype" => "Image",
                                                "Width" => ann.image_width_px as i64,
                                                "Height" => ann.image_height_px as i64,
                                                "ColorSpace" => "DeviceGray",
                                                "BitsPerComponent" => 8,
                                                "Filter" => "FlateDecode",
                                            },
                                            compressed_alpha,
                                        );
                                        smask_ref = Some(doc.add_object(smask_stream));
                                    }
                                }
                            }
                        }

                        let mut img_dict = dictionary! {
                            "Type" => "XObject",
                            "Subtype" => "Image",
                            "Width" => ann.image_width_px as i64,
                            "Height" => ann.image_height_px as i64,
                            "ColorSpace" => "DeviceRGB",
                            "BitsPerComponent" => 8,
                            "Filter" => "DCTDecode",
                        };
                        if let Some(sid) = smask_ref {
                            img_dict.set("SMask", Object::Reference(sid));
                        }

                        let img_stream = Stream::new(img_dict, ann.image_jpeg_bytes.clone());
                        let img_id = doc.add_object(img_stream);
                        if let Ok(xdict) = doc.get_dictionary_mut(xobj_dict_id) {
                            xdict.set(im_key.as_str(), Object::Reference(img_id));
                        }

                        ops.push_str(&format!(
                            "q /{gs_key} gs {w_pt:.2} 0 0 {h_pt:.2} {x_pt:.2} {y_bottom_pt:.2} cm /{im_key} Do Q\n"
                        ));
                    }
                }
                _ => {}
            }
        }

        ops.push_str("Q\n");
        append_isolated_overlay_stream(&mut doc, page_id, ops)?;
    }

    doc.compress();
    save_document(&mut doc)
}

pub fn add_watermark_bytes(
    bytes: &[u8],
    text: &str,
    font_size: f32,
    opacity: f32,
    angle_deg: f32,
    color_hex: &str,
) -> Result<Vec<u8>, String> {
    if text.trim().is_empty() {
        return Ok(bytes.to_vec());
    }

    let mut doc = load_document(bytes)?;
    let pages = doc.get_pages();
    let (r, g, b) = parse_hex_color(color_hex);
    let size = font_size.clamp(12.0, 140.0);
    let rad = angle_deg.to_radians();
    let cos = rad.cos();
    let sin = rad.sin();
    let escaped = pdf_escape_winansi(text);

    for (_, page_id) in pages {
        let (x0, y0, raw_w, raw_h, rotation) = get_page_geometry(&doc, page_id);
        let (page_w, page_h, page_cm) = visual_to_pdf_transform(x0, y0, raw_w, raw_h, rotation);

        let res_id = ensure_page_resources_dict(&mut doc, page_id)?;
        let font_dict_id = ensure_subdict_on_resources(&mut doc, res_id, b"Font")?;
        let gs_dict_id = ensure_subdict_on_resources(&mut doc, res_id, b"ExtGState")?;

        add_standard_font(&mut doc, font_dict_id, "EP_HB", "Helvetica-Bold");
        let gs_key = add_ext_gstate_alpha(&mut doc, gs_dict_id, opacity.clamp(0.05, 0.9));

        let approx_w = text.chars().count() as f32 * size * 0.55;
        let cx = page_w * 0.5;
        let cy = page_h * 0.5;
        let tx = cx - (approx_w * 0.5) * cos;
        let ty = cy - (approx_w * 0.5) * sin;

        let ops = format!(
            "q\n{page_cm}/{gs_key} gs BT /EP_HB {size:.2} Tf {r:.3} {g:.3} {b:.3} rg {cos:.4} {sin:.4} {:.4} {cos:.4} {tx:.2} {ty:.2} Tm ({escaped}) Tj ET Q\n",
            -sin
        );
        append_isolated_overlay_stream(&mut doc, page_id, ops)?;
    }

    doc.compress();
    save_document(&mut doc)
}

/// Generates a clean multi-page vector PDF from structured Word-like document blocks,
/// preserving exact page margins, Adobe AFM character widths, Rata Kanan-Kiri (`Tw` justify),
/// Word tab stops (`\t` on 36pt grid), blank spacing lines (`spacer`), and multi-column tables (`table_row`).
pub fn create_document_pdf_bytes(spec: &RichDocumentSpec) -> Result<Vec<u8>, String> {
    let page_w = if spec.page_width > 100.0 {
        spec.page_width
    } else {
        595.28
    };
    let page_h = if spec.page_height > 100.0 {
        spec.page_height
    } else {
        841.89
    };
    let default_m = spec.margin.clamp(24.0, 144.0);
    let margin_top = spec.margin_top.unwrap_or(default_m).clamp(24.0, 144.0);
    let margin_right = spec.margin_right.unwrap_or(default_m).clamp(24.0, 144.0);
    let margin_bottom = spec.margin_bottom.unwrap_or(default_m).clamp(24.0, 144.0);
    let margin_left = spec.margin_left.unwrap_or(default_m).clamp(24.0, 144.0);
    let content_w = (page_w - margin_left - margin_right).max(120.0);
    let top_y = page_h - margin_top;
    let bottom_y = if !spec.footer_text.trim().is_empty() || spec.show_page_numbers {
        (margin_bottom + 14.0).min(page_h * 0.25)
    } else {
        margin_bottom
    };

    let mut page_streams: Vec<String> = vec![String::new()];
    let mut cursor_y = top_y;
    let mut numbered_idx: usize = 0;

    let start_new_page = |streams: &mut Vec<String>, cy: &mut f32| {
        streams.push(String::new());
        *cy = top_y;
    };

    for block in &spec.blocks {
        if block.kind != "numbered" {
            numbered_idx = 0;
        }

        // Empty blank paragraph / vertical spacer (matches Word Enter-spacing cleanly)
        if block.kind == "spacer" {
            if cursor_y < top_y - 1.0 {
                let fs = block.font_size.unwrap_or(spec.body_font_size).clamp(7.0, 48.0);
                let lh = block.line_height.unwrap_or(spec.line_height).clamp(1.05, 2.2);
                let step = block.space_after.unwrap_or(fs * lh);
                if cursor_y - step >= bottom_y {
                    cursor_y -= step;
                }
            }
            continue;
        }

        if block.kind == "divider" {
            if cursor_y - 18.0 < bottom_y {
                start_new_page(&mut page_streams, &mut cursor_y);
            }
            let y_line = cursor_y - 8.0;
            if let Some(stream) = page_streams.last_mut() {
                stream.push_str(&format!(
                    "q 0.80 0.84 0.88 RG 0.8 w {margin_left:.2} {y_line:.2} m {:.2} {y_line:.2} l S Q\n",
                    page_w - margin_right
                ));
            }
            cursor_y -= 20.0;
            continue;
        }

        // Multi-column table row (supports borderless Word signature blocks & bordered tables)
        if block.kind == "table_row" && !block.cells.is_empty() {
            let cell_count = block.cells.len();
            let total_frac: f32 = block
                .cells
                .iter()
                .map(|c| if c.width_frac > 0.01 { c.width_frac } else { 1.0 / cell_count as f32 })
                .sum();
            let pad_x = if block.show_borders { 5.0_f32 } else { 3.0_f32 };
            let pad_y = if block.show_borders { 4.0_f32 } else { 2.0_f32 };
            let row_lh = block.line_height.unwrap_or(spec.line_height).clamp(1.1, 2.0);
            let default_cell_fs = block.font_size.unwrap_or(spec.body_font_size).clamp(7.0, 48.0);

            struct LaidCell {
                x: f32,
                w: f32,
                lines: Vec<WrappedLine>,
                font_key: &'static str,
                font_family: String,
                font_size: f32,
                bold: bool,
                underline: bool,
                align: String,
                color: (f32, f32, f32),
                leading: f32,
            }

            let mut laid: Vec<LaidCell> = Vec::with_capacity(cell_count);
            let mut cur_x = margin_left + block.indent_left.max(0.0);
            let avail_table_w = (content_w - block.indent_left.max(0.0)).max(80.0);
            let mut max_cell_h = default_cell_fs * row_lh;

            for cell in &block.cells {
                let raw_frac = if cell.width_frac > 0.01 {
                    cell.width_frac
                } else {
                    1.0 / cell_count as f32
                };
                let col_w = (avail_table_w * (raw_frac / total_frac.max(0.01))).max(24.0);
                let cell_fam = cell
                    .font_family
                    .as_deref()
                    .or(block.font_family.as_deref())
                    .unwrap_or(&spec.font_family)
                    .to_string();
                let cell_fs = cell.font_size.unwrap_or(default_cell_fs).clamp(7.0, 48.0);
                let cell_bold = cell.bold || block.bold;
                let cell_italic = cell.italic || block.italic;
                let (font_key, _) = select_font_key(&cell_fam, cell_bold, cell_italic);
                let leading = cell_fs * row_lh;
                let inner_w = (col_w - pad_x * 2.0).max(16.0);

                let lines = if cell.text.trim().is_empty() {
                    // Empty cell (e.g. signature space row) still reserves vertical height!
                    let empty_count = cell.text.matches('\n').count() + 1;
                    (0..empty_count)
                        .map(|_| WrappedLine {
                            text: String::new(),
                            is_first_line: true,
                            is_last_line: true,
                        })
                        .collect()
                } else {
                    wrap_paragraph_exact(&cell.text, inner_w, 0.0, &cell_fam, cell_fs, cell_bold)
                };

                let h_needed = (lines.len().max(1) as f32) * leading;
                if h_needed > max_cell_h {
                    max_cell_h = h_needed;
                }
                let color = if cell.color.is_empty() {
                    if block.color.is_empty() {
                        (0.06, 0.09, 0.16)
                    } else {
                        parse_hex_color(&block.color)
                    }
                } else {
                    parse_hex_color(&cell.color)
                };

                laid.push(LaidCell {
                    x: cur_x,
                    w: col_w,
                    lines,
                    font_key,
                    font_family: cell_fam,
                    font_size: cell_fs,
                    bold: cell_bold,
                    underline: cell.underline,
                    align: cell.align.clone(),
                    color,
                    leading,
                });
                cur_x += col_w;
            }

            let row_h = max_cell_h + pad_y * 2.0;
            let sp_before = block.space_before.unwrap_or(0.0).max(0.0);
            if cursor_y < top_y - 1.0 && sp_before > 0.0 {
                cursor_y -= sp_before;
            }
            if cursor_y - row_h < bottom_y {
                start_new_page(&mut page_streams, &mut cursor_y);
            }

            let row_top = cursor_y;
            let row_bottom = cursor_y - row_h;

            if let Some(stream) = page_streams.last_mut() {
                for lc in &laid {
                    if block.show_borders {
                        stream.push_str(&format!(
                            "q 0.78 0.82 0.87 RG 0.5 w {:.2} {:.2} {:.2} {:.2} re S Q\n",
                            lc.x, row_bottom, lc.w, row_h
                        ));
                    }
                    let inner_w = (lc.w - pad_x * 2.0).max(16.0);
                    let mut ly = row_top - pad_y;
                    let (r, g, b) = lc.color;
                    for wl in &lc.lines {
                        if !wl.text.is_empty() {
                            let baseline_y = ly - lc.font_size * 0.88;
                            let line_w = measure_pdf_text_width_pt(
                                &wl.text,
                                &lc.font_family,
                                lc.font_size,
                                lc.bold,
                            );
                            let spaces = wl.text.chars().filter(|&c| c == ' ').count();
                            let use_justify = lc.align == "justify" && !wl.is_last_line && spaces > 0;
                            let tw = if use_justify {
                                let extra = (inner_w - line_w).max(0.0);
                                let per_sp = extra / spaces as f32;
                                if per_sp <= lc.font_size * 1.4 { per_sp } else { 0.0 }
                            } else {
                                0.0
                            };
                            let lx = match lc.align.as_str() {
                                "center" => lc.x + pad_x + ((inner_w - line_w).max(0.0) * 0.5),
                                "right" => lc.x + pad_x + (inner_w - line_w).max(0.0),
                                _ => lc.x + pad_x,
                            };
                            let escaped = pdf_escape_winansi(&wl.text);
                            stream.push_str(&format!(
                                "BT /{} {:.2} Tf {:.3} Tw {r:.3} {g:.3} {b:.3} rg {lx:.2} {baseline_y:.2} Td ({escaped}) Tj 0 Tw ET\n",
                                lc.font_key, lc.font_size, tw
                            ));
                            if lc.underline {
                                let uy = baseline_y - lc.font_size * 0.14;
                                let uw = if tw > 0.0 { inner_w } else { line_w };
                                stream.push_str(&format!(
                                    "q {r:.3} {g:.3} {b:.3} RG {:.2} w {lx:.2} {uy:.2} m {:.2} {uy:.2} l S Q\n",
                                    (lc.font_size * 0.06).max(0.6),
                                    lx + uw
                                ));
                            }
                        }
                        ly -= lc.leading;
                    }
                }
            }

            cursor_y = row_bottom - block.space_after.unwrap_or(0.0).max(0.0);
            continue;
        }

        let block_font = block
            .font_family
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&spec.font_family);

        let (font_size, is_bold, is_italic, def_before, def_after, def_indent, prefix) =
            match block.kind.as_str() {
                "heading1" => (
                    block.font_size.unwrap_or(spec.body_font_size * 1.65),
                    true,
                    block.italic,
                    10.0,
                    6.0,
                    0.0,
                    String::new(),
                ),
                "heading2" => (
                    block.font_size.unwrap_or(spec.body_font_size * 1.35),
                    true,
                    block.italic,
                    8.0,
                    5.0,
                    0.0,
                    String::new(),
                ),
                "heading3" => (
                    block.font_size.unwrap_or(spec.body_font_size * 1.15),
                    true,
                    block.italic,
                    6.0,
                    4.0,
                    0.0,
                    String::new(),
                ),
                "bullet" => (
                    block.font_size.unwrap_or(spec.body_font_size),
                    block.bold,
                    block.italic,
                    1.0,
                    3.0,
                    22.0,
                    "\u{2022}  ".to_string(),
                ),
                "numbered" => {
                    numbered_idx += 1;
                    (
                        block.font_size.unwrap_or(spec.body_font_size),
                        block.bold,
                        block.italic,
                        1.0,
                        3.0,
                        22.0,
                        format!("{numbered_idx}.  "),
                    )
                }
                "quote" => (
                    block.font_size.unwrap_or(spec.body_font_size),
                    block.bold,
                    true,
                    5.0,
                    6.0,
                    16.0,
                    String::new(),
                ),
                _ => (
                    block.font_size.unwrap_or(spec.body_font_size),
                    block.bold,
                    block.italic,
                    0.0,
                    6.0,
                    0.0,
                    String::new(),
                ),
            };

        let space_before = block.space_before.unwrap_or(def_before).max(0.0);
        let space_after = block.space_after.unwrap_or(def_after).max(0.0);
        let indent_x = if block.indent_left > 0.01 {
            block.indent_left
        } else {
            def_indent
        };
        let first_indent = block.first_line_indent.max(0.0);

        let (font_key, _) = select_font_key(block_font, is_bold, is_italic);
        let block_lh = block.line_height.unwrap_or(spec.line_height).clamp(1.08, 2.2);
        let leading = font_size * block_lh;
        let (r, g, b) = if block.color.is_empty() {
            if block.kind == "quote" {
                (0.28, 0.33, 0.41)
            } else {
                (0.06, 0.09, 0.16)
            }
        } else {
            parse_hex_color(&block.color)
        };

        if cursor_y < top_y - 1.0 {
            cursor_y -= space_before;
        }

        // Exact Word Tab-Stop layout when the paragraph contains literal `\t` characters
        // (e.g. "NPM\t: 50423698" or "Mengetahui,\t\t\t\t\t\t\t\tHormat kami,")
        if block.text.contains('\t') && prefix.is_empty() {
            let tab_step = 36.0_f32; // Word default 0.5-inch (720 twips) tab grid
            for raw_line in block.text.split('\n') {
                if cursor_y - leading < bottom_y {
                    start_new_page(&mut page_streams, &mut cursor_y);
                }
                let text_y = cursor_y - font_size * 0.88;
                let mut cur_x = margin_left + indent_x;

                if let Some(stream) = page_streams.last_mut() {
                    for (seg_idx, seg) in raw_line.split('\t').enumerate() {
                        if seg_idx > 0 {
                            let rel = (cur_x - margin_left).max(0.0);
                            let next_stop = ((rel / tab_step).floor() + 1.0) * tab_step;
                            cur_x = (margin_left + next_stop).min(page_w - margin_right - 12.0);
                        }
                        if !seg.is_empty() {
                            let escaped = pdf_escape_winansi(seg);
                            let seg_w = measure_pdf_text_width_pt(seg, block_font, font_size, is_bold);
                            stream.push_str(&format!(
                                "BT /{font_key} {font_size:.2} Tf {r:.3} {g:.3} {b:.3} rg {cur_x:.2} {text_y:.2} Td ({escaped}) Tj ET\n"
                            ));
                            if block.underline {
                                let uy = text_y - font_size * 0.14;
                                stream.push_str(&format!(
                                    "q {r:.3} {g:.3} {b:.3} RG {:.2} w {cur_x:.2} {uy:.2} m {:.2} {uy:.2} l S Q\n",
                                    (font_size * 0.06).max(0.6),
                                    cur_x + seg_w
                                ));
                            }
                            cur_x += seg_w;
                        }
                    }
                }
                cursor_y -= leading;
            }
            cursor_y -= space_after;
            continue;
        }

        // Standard / List / Justified paragraph with exact Adobe AFM wrapping
        let prefix_w = if prefix.is_empty() {
            0.0
        } else {
            measure_pdf_text_width_pt(&prefix, block_font, font_size, is_bold)
        };
        let effective_w = (content_w - indent_x - prefix_w).max(80.0);
        let wrapped = wrap_paragraph_exact(
            &block.text,
            effective_w,
            if prefix.is_empty() { first_indent } else { 0.0 },
            block_font,
            font_size,
            is_bold,
        );

        let quote_start_y = cursor_y;
        let quote_start_page = page_streams.len() - 1;

        for (line_idx, wl) in wrapped.iter().enumerate() {
            if cursor_y - leading < bottom_y {
                start_new_page(&mut page_streams, &mut cursor_y);
            }
            let text_y = cursor_y - font_size * 0.88;

            // Draw list bullet/number cleanly on line 0 with hanging indent for continuation lines
            if line_idx == 0 && !prefix.is_empty() {
                let px = margin_left + indent_x;
                let esc_pref = pdf_escape_winansi(&prefix);
                if let Some(stream) = page_streams.last_mut() {
                    stream.push_str(&format!(
                        "BT /{font_key} {font_size:.2} Tf {r:.3} {g:.3} {b:.3} rg {px:.2} {text_y:.2} Td ({esc_pref}) Tj ET\n"
                    ));
                }
            }

            if !wl.text.is_empty() {
                let base_x = margin_left + indent_x + prefix_w;
                let line_indent = if wl.is_first_line && prefix.is_empty() {
                    first_indent
                } else {
                    0.0
                };
                let avail_w = (effective_w - line_indent).max(40.0);
                let line_w = measure_pdf_text_width_pt(&wl.text, block_font, font_size, is_bold);
                let spaces = wl.text.chars().filter(|&c| c == ' ').count();
                let use_justify = block.align == "justify" && !wl.is_last_line && spaces > 0;
                let tw = if use_justify {
                    let extra = (avail_w - line_w).max(0.0);
                    let per_sp = extra / spaces as f32;
                    if per_sp <= font_size * 1.4 { per_sp } else { 0.0 }
                } else {
                    0.0
                };

                let x_pos = match block.align.as_str() {
                    "center" => base_x + ((effective_w - line_w).max(0.0) * 0.5),
                    "right" => base_x + (effective_w - line_w).max(0.0),
                    _ => base_x + line_indent,
                };

                let escaped = pdf_escape_winansi(&wl.text);
                if let Some(stream) = page_streams.last_mut() {
                    stream.push_str(&format!(
                        "BT /{font_key} {font_size:.2} Tf {tw:.3} Tw {r:.3} {g:.3} {b:.3} rg {x_pos:.2} {text_y:.2} Td ({escaped}) Tj 0 Tw ET\n"
                    ));
                    if block.underline {
                        let uy = text_y - font_size * 0.14;
                        let uw = if tw > 0.0 { avail_w } else { line_w };
                        stream.push_str(&format!(
                            "q {r:.3} {g:.3} {b:.3} RG {:.2} w {x_pos:.2} {uy:.2} m {:.2} {uy:.2} l S Q\n",
                            (font_size * 0.06).max(0.6),
                            x_pos + uw
                        ));
                    }
                }
            }
            cursor_y -= leading;
        }

        if block.kind == "quote" && quote_start_page == page_streams.len() - 1 {
            let bar_x = margin_left + 4.0;
            if let Some(stream) = page_streams.last_mut() {
                stream.push_str(&format!(
                    "q 0.17 0.34 0.60 RG 2.5 w {bar_x:.2} {:.2} m {bar_x:.2} {:.2} l S Q\n",
                    cursor_y + 4.0,
                    quote_start_y - 2.0
                ));
            }
        }

        cursor_y -= space_after;
    }

    let total_pages = page_streams.len();
    let mut doc = Document::with_version("1.7");
    let pages_id = doc.new_object_id();

    let mut font_map = lopdf::Dictionary::new();
    let standard_fonts = [
        ("EP_H", "Helvetica"),
        ("EP_HB", "Helvetica-Bold"),
        ("EP_HO", "Helvetica-Oblique"),
        ("EP_HBO", "Helvetica-BoldOblique"),
        ("EP_T", "Times-Roman"),
        ("EP_TB", "Times-Bold"),
        ("EP_TI", "Times-Italic"),
        ("EP_TBI", "Times-BoldItalic"),
        ("EP_C", "Courier"),
        ("EP_CB", "Courier-Bold"),
        ("EP_CO", "Courier-Oblique"),
        ("EP_CBO", "Courier-BoldOblique"),
    ];
    for (k, base) in standard_fonts {
        let fid = doc.add_object(dictionary! {
            "Type" => "Font",
            "Subtype" => "Type1",
            "BaseFont" => base,
            "Encoding" => "WinAnsiEncoding",
        });
        font_map.set(k, Object::Reference(fid));
    }
    let resources_id = doc.add_object(dictionary! {
        "Font" => font_map,
    });

    let mut kids = Vec::with_capacity(total_pages);
    for (idx, mut stream_str) in page_streams.into_iter().enumerate() {
        let page_num = idx + 1;

        if !spec.header_text.trim().is_empty() {
            let hy = page_h - (margin_top * 0.52);
            let esc = pdf_escape_winansi(&spec.header_text);
            stream_str.push_str(&format!(
                "BT /EP_H 9 Tf 0.45 0.50 0.58 rg {margin_left:.2} {hy:.2} Td ({esc}) Tj ET\n"
            ));
        }

        let footer_y = (margin_bottom * 0.48).max(16.0);
        if !spec.footer_text.trim().is_empty() {
            let esc = pdf_escape_winansi(&spec.footer_text);
            stream_str.push_str(&format!(
                "BT /EP_H 9 Tf 0.45 0.50 0.58 rg {margin_left:.2} {footer_y:.2} Td ({esc}) Tj ET\n"
            ));
        }
        if spec.show_page_numbers {
            let label = format!("Page {page_num} of {total_pages}");
            let label_w = measure_pdf_text_width_pt(&label, "Helvetica", 9.0, false);
            let px = (page_w - margin_right - label_w).max(margin_left);
            stream_str.push_str(&format!(
                "BT /EP_H 9 Tf 0.45 0.50 0.58 rg {px:.2} {footer_y:.2} Td ({label}) Tj ET\n"
            ));
        }

        let content_id = doc.add_object(Stream::new(dictionary! {}, stream_str.into_bytes()));
        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "MediaBox" => vec![0.into(), 0.into(), page_w.into(), page_h.into()],
            "Resources" => resources_id,
            "Contents" => content_id,
        });
        kids.push(Object::Reference(page_id));
    }

    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Kids" => kids,
            "Count" => total_pages as i64,
        }),
    );

    let catalog_id = doc.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => pages_id,
    });
    doc.trailer.set("Root", catalog_id);

    let info_id = doc.add_object(dictionary! {
        "Title" => Object::string_literal(spec.title.as_str()),
        "Author" => Object::string_literal(spec.author.as_str()),
        "Creator" => Object::string_literal("EditPDF Document Studio (Rust/WASM)"),
        "Producer" => Object::string_literal("EditPDF pdf-core"),
    });
    doc.trailer.set("Info", info_id);

    doc.compress();
    save_document(&mut doc)
}
