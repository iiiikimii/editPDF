use std::collections::HashMap;

use lopdf::{dictionary, Document, Object, ObjectId, Stream};

use crate::ops::{get_page_box_and_rotation, load_document, save_document};
use crate::types::{CanvasAnnotation, RichDocumentSpec};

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

/// Escapes text for PDF Type1 WinAnsi / StandardEncoding literal strings.
fn pdf_escape_text(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 8);
    for ch in input.chars() {
        let mapped = match ch {
            '\u{2018}' | '\u{2019}' => '\'',
            '\u{201C}' | '\u{201D}' => '"',
            '\u{2013}' | '\u{2014}' => '-',
            '\u{2022}' => '*',
            '\u{00A0}' => ' ',
            c if (c as u32) >= 32 && (c as u32) <= 126 => c,
            c if (c as u32) >= 160 && (c as u32) <= 255 => c,
            _ => ' ',
        };
        match mapped {
            '\\' => out.push_str("\\\\"),
            '(' => out.push_str("\\("),
            ')' => out.push_str("\\)"),
            c => out.push(c),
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

fn approx_char_width(family: &str, font_size: f32, bold: bool) -> f32 {
    let base = if family.to_lowercase().contains("courier") || family.to_lowercase().contains("mono")
    {
        0.60
    } else if family.to_lowercase().contains("times") || family.to_lowercase().contains("serif") {
        0.48
    } else {
        0.52
    };
    let weight = if bold { 1.06 } else { 1.0 };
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
            let res_id = doc.add_object(dictionary! {});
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

fn append_content_stream(
    doc: &mut Document,
    page_id: ObjectId,
    overlay_ops: String,
) -> Result<(), String> {
    let stream_id = doc.add_object(Stream::new(dictionary! {}, overlay_ops.into_bytes()));
    let existing = doc
        .get_dictionary(page_id)
        .map_err(|e| format!("Invalid page dictionary: {e}"))?
        .get(b"Contents")
        .ok()
        .cloned();

    let new_contents = match existing {
        Some(Object::Array(mut arr)) => {
            arr.push(Object::Reference(stream_id));
            Object::Array(arr)
        }
        Some(other) => Object::Array(vec![other, Object::Reference(stream_id)]),
        None => Object::Reference(stream_id),
    };

    let page_dict = doc
        .get_dictionary_mut(page_id)
        .map_err(|e| format!("Failed updating Contents: {e}"))?;
    page_dict.set("Contents", new_contents);
    Ok(())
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

        let (page_w, page_h, _) = get_page_box_and_rotation(&doc, page_id);
        let res_id = ensure_page_resources_dict(&mut doc, page_id)?;
        let font_dict_id = ensure_subdict_on_resources(&mut doc, res_id, b"Font")?;
        let gs_dict_id = ensure_subdict_on_resources(&mut doc, res_id, b"ExtGState")?;
        let xobj_dict_id = ensure_subdict_on_resources(&mut doc, res_id, b"XObject")?;

        let mut ops = String::from("q\n");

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

                    // Erase ONLY the exact original PDF text bounding box (tight 0.4pt margin so adjacent lines/borders stay untouched)
                    if let Some(cover) = &ann.cover_rect {
                        let (cr, cg, cb) = parse_hex_color(&cover.color);
                        let pad = 0.4_f32;
                        let cx = (cover.x.clamp(0.0, 1.0) * page_w - pad).max(0.0);
                        let cw = (cover.width.clamp(0.0, 1.0) * page_w + pad * 2.0).max(1.0);
                        let ch = (cover.height.clamp(0.0, 1.0) * page_h + pad * 2.0).max(1.0);
                        let cy_top = cover.y.clamp(0.0, 1.0) * page_h;
                        let cy_bot = (page_h - cy_top - ch + pad).max(0.0);
                        ops.push_str(&format!(
                            "q {cr:.3} {cg:.3} {cb:.3} rg {cx:.2} {cy_bot:.2} {cw:.2} {ch:.2} re f Q\n"
                        ));
                    }

                    if !ann.fill_color.is_empty() && ann.fill_color != "transparent" {
                        let (fr, fg, fb) = parse_hex_color(&ann.fill_color);
                        // Slight 1.5pt padding cleanly covers underlying original PDF glyph edges
                        let pad = 1.5_f32;
                        let bx = (x_pt - pad).max(0.0);
                        let by = (y_bottom_pt - pad).max(0.0);
                        let bw = w_pt + pad * 2.0;
                        let bh = h_pt + pad * 2.0;
                        ops.push_str(&format!(
                            "q /{gs_key} gs {fr:.3} {fg:.3} {fb:.3} rg {bx:.2} {by:.2} {bw:.2} {bh:.2} re f Q\n"
                        ));
                    }

                    if !ann.text.is_empty() {
                        let (tr, tg, tb) = parse_hex_color(&ann.color);
                        let font_size = ann.font_size.clamp(6.0, 96.0);
                        let leading = font_size * 1.28;
                        let wrap_w = if ann.width > 0.04 {
                            (w_pt - 2.0).max(40.0)
                        } else {
                            (page_w - x_pt - 24.0).max(120.0)
                        };
                        let lines =
                            wrap_text(&ann.text, wrap_w, &ann.font_family, font_size, ann.bold);

                        let first_baseline_y = (page_h - y_top_pt - font_size * 0.88).max(8.0);
                        for (i, line) in lines.iter().enumerate() {
                            let line_y = (first_baseline_y - (i as f32) * leading).max(4.0);
                            let approx_w = line.chars().count() as f32
                                * approx_char_width(&ann.font_family, font_size, ann.bold);
                            let line_x = match ann.align.as_str() {
                                "center" => x_pt + ((w_pt - approx_w).max(0.0) * 0.5),
                                "right" => x_pt + (w_pt - approx_w).max(0.0),
                                _ => x_pt,
                            };
                            let escaped = pdf_escape_text(line);
                            ops.push_str(&format!(
                                "q /{gs_key} gs BT /{font_key} {font_size:.2} Tf {tr:.3} {tg:.3} {tb:.3} rg {line_x:.2} {line_y:.2} Td ({escaped}) Tj ET Q\n"
                            ));
                            if ann.underline && !line.trim().is_empty() {
                                let ul_y = (line_y - font_size * 0.14).max(1.0);
                                let ul_w = approx_w.min(w_pt.max(approx_w));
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
                    // Add an Acrobat-compatible sticky note annotation + visual indicator
                    let note_size = 18.0_f32;
                    let nx = x_pt;
                    let ny = (page_h - y_top_pt - note_size).max(0.0);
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

                        let img_stream = Stream::new(
                            dictionary! {
                                "Type" => "XObject",
                                "Subtype" => "Image",
                                "Width" => ann.image_width_px as i64,
                                "Height" => ann.image_height_px as i64,
                                "ColorSpace" => "DeviceRGB",
                                "BitsPerComponent" => 8,
                                "Filter" => "DCTDecode",
                            },
                            ann.image_jpeg_bytes.clone(),
                        );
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
        append_content_stream(&mut doc, page_id, ops)?;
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
    let escaped = pdf_escape_text(text);

    for (_, page_id) in pages {
        let (page_w, page_h, _) = get_page_box_and_rotation(&doc, page_id);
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
            "q /{gs_key} gs BT /EP_HB {size:.2} Tf {r:.3} {g:.3} {b:.3} rg {cos:.4} {sin:.4} {:.4} {cos:.4} {tx:.2} {ty:.2} Tm ({escaped}) Tj ET Q\n",
            -sin
        );
        append_content_stream(&mut doc, page_id, ops)?;
    }

    doc.compress();
    save_document(&mut doc)
}

/// Generates a clean multi-page vector PDF from structured Word-like document blocks.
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
    let margin = spec.margin.clamp(24.0, 144.0);
    let content_w = (page_w - margin * 2.0).max(120.0);
    let top_y = page_h - margin;
    let bottom_y = margin + 22.0;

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

        if block.kind == "divider" {
            if cursor_y - 18.0 < bottom_y {
                start_new_page(&mut page_streams, &mut cursor_y);
            }
            let y_line = cursor_y - 8.0;
            if let Some(stream) = page_streams.last_mut() {
                stream.push_str(&format!(
                    "q 0.80 0.84 0.88 RG 0.8 w {margin:.2} {y_line:.2} m {:.2} {y_line:.2} l S Q\n",
                    page_w - margin
                ));
            }
            cursor_y -= 20.0;
            continue;
        }

        let (font_size, is_bold, is_italic, space_before, space_after, indent_x, prefix) =
            match block.kind.as_str() {
                "heading1" => (
                    block.font_size.unwrap_or(spec.body_font_size * 1.95),
                    true,
                    block.italic,
                    14.0,
                    8.0,
                    0.0,
                    String::new(),
                ),
                "heading2" => (
                    block.font_size.unwrap_or(spec.body_font_size * 1.48),
                    true,
                    block.italic,
                    12.0,
                    6.0,
                    0.0,
                    String::new(),
                ),
                "heading3" => (
                    block.font_size.unwrap_or(spec.body_font_size * 1.22),
                    true,
                    block.italic,
                    8.0,
                    4.0,
                    0.0,
                    String::new(),
                ),
                "bullet" => (
                    block.font_size.unwrap_or(spec.body_font_size),
                    block.bold,
                    block.italic,
                    2.0,
                    4.0,
                    18.0,
                    "* ".to_string(),
                ),
                "numbered" => {
                    numbered_idx += 1;
                    (
                        block.font_size.unwrap_or(spec.body_font_size),
                        block.bold,
                        block.italic,
                        2.0,
                        4.0,
                        18.0,
                        format!("{numbered_idx}. "),
                    )
                }
                "quote" => (
                    block.font_size.unwrap_or(spec.body_font_size),
                    block.bold,
                    true,
                    6.0,
                    8.0,
                    16.0,
                    String::new(),
                ),
                _ => (
                    block.font_size.unwrap_or(spec.body_font_size),
                    block.bold,
                    block.italic,
                    2.0,
                    8.0,
                    0.0,
                    String::new(),
                ),
            };

        let (font_key, _) = select_font_key(&spec.font_family, is_bold, is_italic);
        let leading = font_size * spec.line_height.clamp(1.15, 2.2);
        let full_text = if prefix.is_empty() {
            block.text.clone()
        } else {
            format!("{prefix}{}", block.text)
        };

        let effective_w = (content_w - indent_x).max(80.0);
        let lines = wrap_text(&full_text, effective_w, &spec.font_family, font_size, is_bold);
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

        let quote_start_y = cursor_y;
        let quote_start_page = page_streams.len() - 1;

        for line in &lines {
            if cursor_y - leading < bottom_y {
                start_new_page(&mut page_streams, &mut cursor_y);
            }
            let text_y = cursor_y - font_size;
            let approx_line_w =
                line.chars().count() as f32 * approx_char_width(&spec.font_family, font_size, is_bold);
            let x_pos = match block.align.as_str() {
                "center" => margin + indent_x + ((effective_w - approx_line_w).max(0.0) * 0.5),
                "right" => margin + indent_x + (effective_w - approx_line_w).max(0.0),
                _ => margin + indent_x,
            };

            let escaped = pdf_escape_text(line);
            if let Some(stream) = page_streams.last_mut() {
                stream.push_str(&format!(
                    "BT /{font_key} {font_size:.2} Tf {r:.3} {g:.3} {b:.3} rg {x_pos:.2} {text_y:.2} Td ({escaped}) Tj ET\n"
                ));
            }
            cursor_y -= leading;
        }

        if block.kind == "quote" && quote_start_page == page_streams.len() - 1 {
            let bar_x = margin + 4.0;
            if let Some(stream) = page_streams.last_mut() {
                stream.push_str(&format!(
                    "q 0.31 0.27 0.90 RG 2.5 w {bar_x:.2} {:.2} m {bar_x:.2} {:.2} l S Q\n",
                    cursor_y + 4.0,
                    quote_start_y - 2.0
                ));
            }
        }

        cursor_y -= space_after;
    }

    // Build final lopdf Document with headers, footers, and page numbers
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
            let hy = page_h - (margin * 0.52);
            let esc = pdf_escape_text(&spec.header_text);
            stream_str.push_str(&format!(
                "BT /EP_H 9 Tf 0.45 0.50 0.58 rg {margin:.2} {hy:.2} Td ({esc}) Tj ET\n"
            ));
        }

        let footer_y = margin * 0.48;
        if !spec.footer_text.trim().is_empty() {
            let esc = pdf_escape_text(&spec.footer_text);
            stream_str.push_str(&format!(
                "BT /EP_H 9 Tf 0.45 0.50 0.58 rg {margin:.2} {footer_y:.2} Td ({esc}) Tj ET\n"
            ));
        }
        if spec.show_page_numbers {
            let label = format!("Page {page_num} of {total_pages}");
            let label_w = label.len() as f32 * 4.8;
            let px = (page_w - margin - label_w).max(margin);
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
