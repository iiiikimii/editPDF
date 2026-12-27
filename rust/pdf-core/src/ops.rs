use std::collections::{BTreeMap, HashSet};

use lopdf::{dictionary, Document, Object, ObjectId, Stream};

use crate::types::{ExtractedPageText, PageInfo, PdfInfo, PdfMetadata};

pub fn load_document(bytes: &[u8]) -> Result<Document, String> {
    Document::load_mem(bytes).map_err(|e| format!("Failed to parse PDF: {e}"))
}

pub fn save_document(doc: &mut Document) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    doc.save_to(&mut out)
        .map_err(|e| format!("Failed to serialize PDF: {e}"))?;
    Ok(out)
}

fn object_to_f32(obj: &Object) -> Option<f32> {
    match obj {
        Object::Real(v) => Some(*v),
        Object::Integer(v) => Some(*v as f32),
        _ => None,
    }
}

fn resolve_inheritable_key<'a>(
    doc: &'a Document,
    start_id: ObjectId,
    key: &[u8],
) -> Option<&'a Object> {
    let mut current = Some(start_id);
    let mut depth = 0;
    while let Some(id) = current {
        if depth > 32 {
            break;
        }
        depth += 1;
        let dict = doc.get_dictionary(id).ok()?;
        if let Ok(val) = dict.get(key) {
            if let Ok(ref_id) = val.as_reference() {
                return doc.get_object(ref_id).ok();
            }
            return Some(val);
        }
        current = dict.get(b"Parent").ok().and_then(|o| o.as_reference().ok());
    }
    None
}

pub fn get_page_geometry(doc: &Document, page_id: ObjectId) -> (f32, f32, f32, f32, i64) {
    let rotation = resolve_inheritable_key(doc, page_id, b"Rotate")
        .and_then(|o| o.as_i64().ok())
        .unwrap_or(0)
        .rem_euclid(360);

    let box_obj = resolve_inheritable_key(doc, page_id, b"CropBox")
        .or_else(|| resolve_inheritable_key(doc, page_id, b"MediaBox"));

    let (x0, y0, width, height) = box_obj
        .and_then(|o| o.as_array().ok())
        .and_then(|arr| {
            if arr.len() == 4 {
                let ax0 = object_to_f32(&arr[0])?;
                let ay0 = object_to_f32(&arr[1])?;
                let ax1 = object_to_f32(&arr[2])?;
                let ay1 = object_to_f32(&arr[3])?;
                let min_x = ax0.min(ax1);
                let min_y = ay0.min(ay1);
                Some((min_x, min_y, (ax1 - ax0).abs(), (ay1 - ay0).abs()))
            } else {
                None
            }
        })
        .unwrap_or((0.0, 0.0, 595.28, 841.89));

    (x0, y0, width, height, rotation)
}

pub fn get_page_box_and_rotation(doc: &Document, page_id: ObjectId) -> (f32, f32, i64) {
    let (_, _, width, height, rotation) = get_page_geometry(doc, page_id);
    (width, height, rotation)
}

fn read_info_string(doc: &Document, info_id: ObjectId, key: &[u8]) -> String {
    let Ok(dict) = doc.get_dictionary(info_id) else {
        return String::new();
    };
    let Ok(obj) = dict.get(key) else {
        return String::new();
    };
    match obj {
        Object::String(bytes, _) => {
            if bytes.len() >= 2 && bytes[0] == 0xFE && bytes[1] == 0xFF {
                let utf16: Vec<u16> = bytes[2..]
                    .chunks_exact(2)
                    .map(|c| u16::from_be_bytes([c[0], c[1]]))
                    .collect();
                String::from_utf16_lossy(&utf16)
            } else {
                String::from_utf8_lossy(bytes).to_string()
            }
        }
        _ => String::new(),
    }
}

pub fn inspect_pdf_bytes(bytes: &[u8]) -> Result<PdfInfo, String> {
    let doc = load_document(bytes)?;
    let pages_map = doc.get_pages();
    let mut pages = Vec::with_capacity(pages_map.len());

    for (page_number, page_id) in &pages_map {
        let (width, height, rotation) = get_page_box_and_rotation(&doc, *page_id);
        pages.push(PageInfo {
            page_number: *page_number,
            width,
            height,
            rotation,
        });
    }

    let metadata = doc
        .trailer
        .get(b"Info")
        .ok()
        .and_then(|o| o.as_reference().ok())
        .map(|info_id| PdfMetadata {
            title: read_info_string(&doc, info_id, b"Title"),
            author: read_info_string(&doc, info_id, b"Author"),
            subject: read_info_string(&doc, info_id, b"Subject"),
            keywords: read_info_string(&doc, info_id, b"Keywords"),
            creator: read_info_string(&doc, info_id, b"Creator"),
        })
        .unwrap_or_default();

    Ok(PdfInfo {
        page_count: pages.len() as u32,
        file_size: bytes.len(),
        version: doc.version.clone(),
        pages,
        metadata,
    })
}

pub fn create_blank_pdf_bytes(
    width_pt: f32,
    height_pt: f32,
    page_count: u32,
    title: &str,
) -> Result<Vec<u8>, String> {
    let count = page_count.max(1).min(200);
    let w = if width_pt > 50.0 { width_pt } else { 595.28 };
    let h = if height_pt > 50.0 { height_pt } else { 841.89 };

    let mut doc = Document::with_version("1.7");
    let pages_id = doc.new_object_id();
    let mut kids = Vec::with_capacity(count as usize);

    for _ in 0..count {
        let content_id = doc.add_object(Stream::new(dictionary! {}, Vec::new()));
        let resources_id = doc.add_object(dictionary! {});
        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "MediaBox" => vec![0.into(), 0.into(), w.into(), h.into()],
            "Resources" => resources_id,
            "Contents" => content_id,
        });
        kids.push(page_id.into());
    }

    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Kids" => kids,
            "Count" => count as i64,
        }),
    );

    let catalog_id = doc.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => pages_id,
    });
    doc.trailer.set("Root", catalog_id);

    let info_id = doc.add_object(dictionary! {
        "Title" => Object::string_literal(title),
        "Creator" => Object::string_literal("EditPDF (Rust/WASM)"),
        "Producer" => Object::string_literal("EditPDF pdf-core"),
    });
    doc.trailer.set("Info", info_id);

    save_document(&mut doc)
}

pub fn rotate_page_bytes(
    bytes: &[u8],
    page_number: u32,
    delta_degrees: i64,
) -> Result<Vec<u8>, String> {
    let mut doc = load_document(bytes)?;
    let pages = doc.get_pages();
    let page_id = *pages
        .get(&page_number)
        .ok_or_else(|| format!("Page {page_number} out of range"))?;

    let (_, _, current_rot) = get_page_box_and_rotation(&doc, page_id);
    let next_rot = (current_rot + delta_degrees).rem_euclid(360);

    let dict = doc
        .get_dictionary_mut(page_id)
        .map_err(|e| format!("Invalid page dictionary: {e}"))?;
    dict.set("Rotate", next_rot);

    save_document(&mut doc)
}

pub fn delete_pages_bytes(bytes: &[u8], pages_to_delete: &[u32]) -> Result<Vec<u8>, String> {
    let mut doc = load_document(bytes)?;
    let total = doc.get_pages().len() as u32;
    let unique: HashSet<u32> = pages_to_delete
        .iter()
        .copied()
        .filter(|p| *p >= 1 && *p <= total)
        .collect();

    if unique.is_empty() {
        return Ok(bytes.to_vec());
    }
    if unique.len() as u32 >= total {
        return Err("Cannot delete every page in a PDF document.".to_string());
    }

    let list: Vec<u32> = unique.into_iter().collect();
    doc.delete_pages(&list);
    doc.prune_objects();
    save_document(&mut doc)
}

pub fn reorder_pages_bytes(bytes: &[u8], new_order: &[u32]) -> Result<Vec<u8>, String> {
    if new_order.is_empty() {
        return Err("New page order cannot be empty.".to_string());
    }

    let mut doc = load_document(bytes)?;
    let pages_map = doc.get_pages();

    let catalog = doc
        .catalog()
        .map_err(|e| format!("Missing PDF catalog: {e}"))?
        .clone();
    let root_pages_id = catalog
        .get(b"Pages")
        .and_then(|o| o.as_reference())
        .map_err(|e| format!("Missing Pages tree root: {e}"))?;

    let mut used_ids: HashSet<ObjectId> = HashSet::new();
    let mut new_kids: Vec<Object> = Vec::with_capacity(new_order.len());

    for &page_num in new_order {
        let orig_id = *pages_map
            .get(&page_num)
            .ok_or_else(|| format!("Page {page_num} out of range"))?;

        let target_id = if used_ids.insert(orig_id) {
            // Preserve inherited MediaBox/Resources when flattening nested page trees
            let (w, h, rot) = get_page_box_and_rotation(&doc, orig_id);
            let inherited_resources = resolve_inheritable_key(&doc, orig_id, b"Resources").cloned();
            if let Ok(dict) = doc.get_dictionary_mut(orig_id) {
                dict.set("Parent", root_pages_id);
                if dict.get(b"MediaBox").is_err() {
                    dict.set("MediaBox", vec![0.into(), 0.into(), w.into(), h.into()]);
                }
                if rot != 0 && dict.get(b"Rotate").is_err() {
                    dict.set("Rotate", rot);
                }
                if dict.get(b"Resources").is_err() {
                    if let Some(res) = inherited_resources {
                        dict.set("Resources", res);
                    }
                }
            }
            orig_id
        } else {
            // Duplicate page entry cleanly
            let (w, h, rot) = get_page_box_and_rotation(&doc, orig_id);
            let inherited_resources = resolve_inheritable_key(&doc, orig_id, b"Resources").cloned();
            let mut cloned_dict = doc
                .get_dictionary(orig_id)
                .map_err(|e| format!("Failed to duplicate page {page_num}: {e}"))?
                .clone();
            cloned_dict.set("Parent", root_pages_id);
            if cloned_dict.get(b"MediaBox").is_err() {
                cloned_dict.set("MediaBox", vec![0.into(), 0.into(), w.into(), h.into()]);
            }
            if rot != 0 && cloned_dict.get(b"Rotate").is_err() {
                cloned_dict.set("Rotate", rot);
            }
            if cloned_dict.get(b"Resources").is_err() {
                if let Some(res) = inherited_resources {
                    cloned_dict.set("Resources", res);
                }
            }
            doc.add_object(Object::Dictionary(cloned_dict))
        };

        new_kids.push(Object::Reference(target_id));
    }

    let pages_dict = doc
        .get_dictionary_mut(root_pages_id)
        .map_err(|e| format!("Invalid Pages root dictionary: {e}"))?;
    pages_dict.set("Count", new_kids.len() as i64);
    pages_dict.set("Kids", new_kids);

    doc.prune_objects();
    save_document(&mut doc)
}

pub fn extract_pages_bytes(bytes: &[u8], pages: &[u32]) -> Result<Vec<u8>, String> {
    if pages.is_empty() {
        return Err("Select at least one page to extract.".to_string());
    }
    reorder_pages_bytes(bytes, pages)
}

pub fn insert_blank_page_bytes(
    bytes: &[u8],
    after_page: u32,
    width_pt: f32,
    height_pt: f32,
) -> Result<Vec<u8>, String> {
    let mut doc = load_document(bytes)?;
    let pages_map = doc.get_pages();
    let total = pages_map.len() as u32;

    let (default_w, default_h) = pages_map
        .get(&after_page.max(1).min(total.max(1)))
        .map(|id| {
            let (w, h, _) = get_page_box_and_rotation(&doc, *id);
            (w, h)
        })
        .unwrap_or((595.28, 841.89));

    let w = if width_pt > 50.0 { width_pt } else { default_w };
    let h = if height_pt > 50.0 { height_pt } else { default_h };

    let catalog = doc
        .catalog()
        .map_err(|e| format!("Missing PDF catalog: {e}"))?
        .clone();
    let root_pages_id = catalog
        .get(b"Pages")
        .and_then(|o| o.as_reference())
        .map_err(|e| format!("Missing Pages root: {e}"))?;

    let content_id = doc.add_object(Stream::new(dictionary! {}, Vec::new()));
    let resources_id = doc.add_object(dictionary! {});
    let blank_page_id = doc.add_object(dictionary! {
        "Type" => "Page",
        "Parent" => root_pages_id,
        "MediaBox" => vec![0.into(), 0.into(), w.into(), h.into()],
        "Resources" => resources_id,
        "Contents" => content_id,
    });

    // Flatten existing pages under root_pages_id while preserving inherited attributes
    let mut ordered_kids: Vec<Object> = Vec::with_capacity(pages_map.len() + 1);
    let insert_idx = (after_page as usize).min(pages_map.len());

    for (idx, (_, orig_id)) in pages_map.iter().enumerate() {
        if idx == insert_idx {
            ordered_kids.push(Object::Reference(blank_page_id));
        }
        let (pw, ph, rot) = get_page_box_and_rotation(&doc, *orig_id);
        let inherited_resources = resolve_inheritable_key(&doc, *orig_id, b"Resources").cloned();
        if let Ok(dict) = doc.get_dictionary_mut(*orig_id) {
            dict.set("Parent", root_pages_id);
            if dict.get(b"MediaBox").is_err() {
                dict.set("MediaBox", vec![0.into(), 0.into(), pw.into(), ph.into()]);
            }
            if rot != 0 && dict.get(b"Rotate").is_err() {
                dict.set("Rotate", rot);
            }
            if dict.get(b"Resources").is_err() {
                if let Some(res) = inherited_resources {
                    dict.set("Resources", res);
                }
            }
        }
        ordered_kids.push(Object::Reference(*orig_id));
    }

    if insert_idx >= pages_map.len() {
        ordered_kids.push(Object::Reference(blank_page_id));
    }

    let pages_dict = doc
        .get_dictionary_mut(root_pages_id)
        .map_err(|e| format!("Invalid Pages root: {e}"))?;
    pages_dict.set("Count", ordered_kids.len() as i64);
    pages_dict.set("Kids", ordered_kids);

    save_document(&mut doc)
}

pub fn merge_pdf_docs(docs_bytes: &[Vec<u8>]) -> Result<Vec<u8>, String> {
    if docs_bytes.is_empty() {
        return Err("No PDF files provided for merging.".to_string());
    }
    if docs_bytes.len() == 1 {
        return Ok(docs_bytes[0].clone());
    }

    let mut merged = Document::with_version("1.7");
    let pages_id = merged.new_object_id();
    let catalog_id = merged.new_object_id();
    let mut max_id = catalog_id.0.max(pages_id.0) + 1;
    let mut all_page_ids: Vec<Object> = Vec::new();

    for (idx, bytes) in docs_bytes.iter().enumerate() {
        let mut src = load_document(bytes)
            .map_err(|e| format!("PDF #{} could not be parsed: {e}", idx + 1))?;
        src.renumber_objects_with(max_id);
        max_id = src.max_id + 1;

        let src_pages: BTreeMap<u32, ObjectId> = src.get_pages();

        // Capture inherited page attributes before copying objects
        let mut page_patches: Vec<(ObjectId, f32, f32, i64, Option<Object>)> = Vec::new();
        for (_, pid) in &src_pages {
            let (w, h, rot) = get_page_box_and_rotation(&src, *pid);
            let res = resolve_inheritable_key(&src, *pid, b"Resources").cloned();
            page_patches.push((*pid, w, h, rot, res));
        }

        let skip_catalog = src
            .trailer
            .get(b"Root")
            .ok()
            .and_then(|o| o.as_reference().ok());

        for (oid, obj) in src.objects {
            if Some(oid) == skip_catalog {
                continue;
            }
            merged.objects.insert(oid, obj);
        }

        for (pid, w, h, rot, res) in page_patches {
            if let Ok(dict) = merged.get_dictionary_mut(pid) {
                dict.set("Parent", pages_id);
                if dict.get(b"MediaBox").is_err() {
                    dict.set("MediaBox", vec![0.into(), 0.into(), w.into(), h.into()]);
                }
                if rot != 0 && dict.get(b"Rotate").is_err() {
                    dict.set("Rotate", rot);
                }
                if dict.get(b"Resources").is_err() {
                    if let Some(r) = res {
                        dict.set("Resources", r);
                    }
                }
            }
            all_page_ids.push(Object::Reference(pid));
        }
    }

    merged.max_id = max_id;
    merged.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Kids" => all_page_ids.clone(),
            "Count" => all_page_ids.len() as i64,
        }),
    );
    merged.objects.insert(
        catalog_id,
        Object::Dictionary(dictionary! {
            "Type" => "Catalog",
            "Pages" => pages_id,
        }),
    );
    merged.trailer.set("Root", catalog_id);

    let info_id = merged.add_object(dictionary! {
        "Creator" => Object::string_literal("EditPDF (Rust/WASM)"),
        "Producer" => Object::string_literal("EditPDF pdf-core"),
    });
    merged.trailer.set("Info", info_id);

    merged.prune_objects();
    merged.compress();
    save_document(&mut merged)
}

pub fn update_metadata_bytes(bytes: &[u8], meta: &PdfMetadata) -> Result<Vec<u8>, String> {
    let mut doc = load_document(bytes)?;
    let info_id = if let Ok(id) = doc.trailer.get(b"Info").and_then(|o| o.as_reference()) {
        id
    } else {
        let id = doc.add_object(dictionary! {});
        doc.trailer.set("Info", id);
        id
    };

    let dict = doc
        .get_dictionary_mut(info_id)
        .map_err(|e| format!("Invalid Info dictionary: {e}"))?;
    dict.set("Title", Object::string_literal(meta.title.as_str()));
    dict.set("Author", Object::string_literal(meta.author.as_str()));
    dict.set("Subject", Object::string_literal(meta.subject.as_str()));
    dict.set("Keywords", Object::string_literal(meta.keywords.as_str()));
    let creator = if meta.creator.is_empty() {
        "EditPDF (Rust/WASM)"
    } else {
        meta.creator.as_str()
    };
    dict.set("Creator", Object::string_literal(creator));

    save_document(&mut doc)
}

pub fn compress_pdf_bytes(bytes: &[u8]) -> Result<Vec<u8>, String> {
    let mut doc = load_document(bytes)?;
    doc.prune_objects();
    doc.renumber_objects();
    doc.compress();
    save_document(&mut doc)
}

pub fn extract_all_text_bytes(bytes: &[u8]) -> Result<Vec<ExtractedPageText>, String> {
    let doc = load_document(bytes)?;
    let pages = doc.get_pages();
    let mut results = Vec::with_capacity(pages.len());

    for &page_num in pages.keys() {
        let text = doc.extract_text(&[page_num]).unwrap_or_default();
        results.push(ExtractedPageText {
            page: page_num,
            text: text.trim().to_string(),
        });
    }

    Ok(results)
}
