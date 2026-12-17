//! THROWAWAY (x3, stage B): `ocr-check --name-shadow`. Given the label found by stage A's template search, decides by image
//! comparison, with no OCR on the varied frame, whether the game-name field next to the label shows the EXPECTED generated
//! name. The field's box is derived from the template match (position and scale) and offsets measured once on the two reference
//! prints; the box is cut into glyphs by column projection; each glyph is compared (zero-mean normalised correlation) with an
//! atlas of glyphs cut from the unaltered prints of the OTHER names (leave-one-print-out), and a candidate name scores the
//! minimum over its positions of the best correlation with an atlas glyph of that character. Nothing but counts, scores,
//! family names, print file names and variant ids is printed or written; no image, glyph or text read is.
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::Instant;

use d2rmm_agent_core::ports::{Rgba, TextReader};
use d2rmm_agent_domain::anchors;
use d2rmm_agent_domain::language::LanguagePack;
use d2rmm_agent_domain::layout::{PanelRegion, panel_region, supported_size};
use d2rmm_agent_domain::vision::Region;

use super::run::{
    BINS, FIXED_THRESHOLDS, PAD, REFERENCE_PRINTS, Reference, histogram, percentile, search_one,
};
use super::template::{Gray, Match, gray_crop, resize};
use crate::ocr_check::{generated_name_of, read_screenshot};
use crate::ocr_variations::catalogue::{DEFAULT_COMBOS, catalogue};
use crate::ocr_variations::run::SEED;

/// The label counts as found by the template search at or above this score (stage A's search; a wrong placement is
/// rejected by the verification anyway).
pub const LABEL_TAU: f32 = 0.6;
/// The threshold margin above the best impostor.
const MARGIN: f32 = 0.02;
/// Every glyph is resized to this height; its width follows its aspect.
pub const GLYPH_H: usize = 16;
/// The field box is grown by this many label heights on every side before the glyphs are cut.
const BOX_MARGIN: f32 = 0.15;
/// A glyph is compared at these horizontal shifts, in pixels of the normalised glyph.
const SHIFTS: [i32; 3] = [-1, 0, 1];
/// At most this many near-miss impostors per name.
const NEAR_MISSES: usize = 10;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Options {
    pub summary: Option<PathBuf>,
    pub json: Option<PathBuf>,
    pub folder: PathBuf,
}

/// `--name-shadow [--summary <file.md>] [--json <file.json>] <folder>`.
pub fn parse_args(args: &[String]) -> Result<Options, String> {
    let (mut summary, mut json, mut folder) = (None, None, None);
    let mut iter = args.iter();
    while let Some(arg) = iter.next() {
        match arg.as_str() {
            "--name-shadow" => {}
            "--summary" => {
                summary = Some(PathBuf::from(iter.next().ok_or("--summary needs a file")?));
            }
            "--json" => json = Some(PathBuf::from(iter.next().ok_or("--json needs a file")?)),
            flag if flag.starts_with("--") => return Err(format!("unknown option {flag}")),
            other => {
                if folder.replace(PathBuf::from(other)).is_some() {
                    return Err("only one folder is read".to_string());
                }
            }
        }
    }
    Ok(Options {
        summary,
        json,
        folder: folder.ok_or("the folder with the screenshots is missing")?,
    })
}

// ---------------------------------------------------------------------------------------------------------------------
// The field box, relative to the label template
// ---------------------------------------------------------------------------------------------------------------------

/// A field line measured on a reference print, in units of the template's height, relative to the template's top-left.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RawField {
    pub dx: f32,
    pub top: f32,
    pub bottom: f32,
    pub width: f32,
}

/// The field's box relative to a label template, in units of the template's height (the label height as matched).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FieldBox {
    pub dx: f32,
    pub dy: f32,
    pub w: f32,
    pub h: f32,
}

/// `field` measured against a template whose top-left is (`origin_x`, `origin_y`) and whose height is `template_height`.
pub fn raw_field(origin_x: u32, origin_y: u32, template_height: u32, field: Region) -> RawField {
    let unit = template_height.max(1) as f32;
    RawField {
        dx: (field.x as f32 - origin_x as f32) / unit,
        top: (field.y as f32 - origin_y as f32) / unit,
        bottom: (field.bottom() as f32 - origin_y as f32) / unit,
        width: field.width as f32 / unit,
    }
}

/// One box per reference: its own left edge, the vertical extent and the width shared by all (the union of what the references'
/// field lines cover, grown by the margin), so a name's length does not decide the box.
pub fn merge(raws: &[RawField]) -> Vec<FieldBox> {
    if raws.is_empty() {
        return Vec::new();
    }
    let top = raws.iter().map(|r| r.top).fold(f32::INFINITY, f32::min) - BOX_MARGIN;
    let bottom = raws
        .iter()
        .map(|r| r.bottom)
        .fold(f32::NEG_INFINITY, f32::max)
        + BOX_MARGIN;
    let width = raws
        .iter()
        .map(|r| r.width)
        .fold(f32::NEG_INFINITY, f32::max)
        + 2.0 * BOX_MARGIN;
    raws.iter()
        .map(|r| FieldBox {
            dx: r.dx - BOX_MARGIN,
            dy: top,
            w: width,
            h: bottom - top,
        })
        .collect()
}

/// A label template with the field box next to it.
pub struct NameRef {
    pub base: Reference,
    pub field: FieldBox,
}

/// The pixel box (x, y, width, height) of the field on a frame where `found` is the template's match: the template's top-left
/// plus the offsets, times the template's height at the matched scale. `None` when it is under 4 px on a side.
pub fn box_on(found: &Match, reference: &NameRef) -> Option<(u32, u32, u32, u32)> {
    let unit = reference.base.template.height as f32 * found.scale;
    let f = &reference.field;
    let x = (found.x as f32 + f.dx * unit).round().max(0.0);
    let y = (found.y as f32 + f.dy * unit).round().max(0.0);
    let (w, h) = ((f.w * unit).round(), (f.h * unit).round());
    if w < 4.0 || h < 4.0 {
        return None;
    }
    Some((x as u32, y as u32, w as u32, h as u32))
}

/// The label's template and the field line under it, as production reads the reference print (`find_party_in_variants`, the
/// English pack, the shipped one and its fallback). One OCR read (the line variants of the wide Party area).
pub fn reference_with_field(
    frame: &Rgba,
    reader: &dyn TextReader,
) -> Result<(Reference, RawField), String> {
    let area = panel_region(PanelRegion::PartyPanel, frame.width, frame.height)
        .ok_or("the reference print has no Party panel area")?;
    let lines = reader.read_line_variants(frame, area);
    let shipped = crate::language_pack::shipped();
    let mut packs = vec![LanguagePack::english(), shipped.clone()];
    packs.extend(shipped.fallback().cloned());
    let found = packs
        .iter()
        .map(|pack| anchors::find_party_in_variants(pack, &lines, frame.height))
        .find(|party| party.label.is_some() && party.field.is_some())
        .ok_or("production does not find the label with a field under it on the reference print")?;
    let (Some(label), Some(field)) = (found.label, found.field) else {
        return Err("no label or field".to_string());
    };
    let x = label.x.saturating_sub(PAD);
    let y = label.y.saturating_sub(PAD);
    let width = label.width + (label.x - x) + PAD;
    let height = label.height + (label.y - y) + PAD;
    let template = gray_crop(frame, x, y, width, height);
    if template.width < 4 || template.height < 4 {
        return Err("the reference label box is empty".to_string());
    }
    let raw = raw_field(x, y, template.height as u32, field);
    Ok((
        Reference {
            template,
            frame_height: frame.height,
        },
        raw,
    ))
}

/// The best match over the references and the index of the reference that gave it; `None` when the size has no area.
pub fn search_named(frame: &Rgba, references: &[NameRef]) -> Option<(usize, Match)> {
    references
        .iter()
        .enumerate()
        .filter_map(|(i, r)| search_one(frame, &r.base).map(|m| (i, m)))
        .max_by(|a, b| a.1.score.total_cmp(&b.1.score))
}

// ---------------------------------------------------------------------------------------------------------------------
// Segmentation into glyphs
// ---------------------------------------------------------------------------------------------------------------------

/// A glyph normalised to `GLYPH_H` rows, ink bright on a dark background (0..=255).
#[derive(Debug, Clone, PartialEq)]
pub struct Glyph {
    pub width: usize,
    pub data: Vec<f32>,
}

/// Otsu's threshold of the values (clamped to 0..=255): `v > t` is the brighter class.
fn otsu(values: &[f32]) -> f32 {
    let mut hist = [0.0f64; 256];
    for v in values {
        hist[v.clamp(0.0, 255.0).round() as usize] += 1.0;
    }
    let total = values.len() as f64;
    let sum: f64 = hist.iter().enumerate().map(|(i, c)| i as f64 * c).sum();
    let (mut weight_b, mut sum_b, mut best, mut threshold) = (0.0, 0.0, -1.0, 0usize);
    for (t, count) in hist.iter().enumerate() {
        weight_b += count;
        if weight_b == 0.0 {
            continue;
        }
        let weight_f = total - weight_b;
        if weight_f == 0.0 {
            break;
        }
        sum_b += t as f64 * count;
        let (mean_b, mean_f) = (sum_b / weight_b, (sum - sum_b) / weight_f);
        let between = weight_b * weight_f * (mean_b - mean_f) * (mean_b - mean_f);
        if between > best {
            best = between;
            threshold = t;
        }
    }
    threshold as f32 + 0.5
}

/// The ink pixels of a crop: the minority class of Otsu's split, and whether that class is the darker one. A flat crop has no ink.
pub fn ink_mask(crop: &Gray) -> (Vec<bool>, bool) {
    let t = otsu(&crop.data);
    let bright = crop.data.iter().filter(|v| **v > t).count();
    let dark = crop.data.len() - bright;
    if bright == 0 || dark == 0 {
        return (vec![false; crop.data.len()], false);
    }
    let ink_is_dark = dark < bright;
    let mask = crop.data.iter().map(|v| (*v <= t) == ink_is_dark).collect();
    (mask, ink_is_dark)
}

/// The first and one-past-last row holding ink, `None` without ink.
fn ink_rows(mask: &[bool], width: usize) -> Option<(usize, usize)> {
    if width == 0 {
        return None;
    }
    let rows: Vec<usize> = mask
        .chunks(width)
        .enumerate()
        .filter(|(_, row)| row.iter().any(|ink| *ink))
        .map(|(y, _)| y)
        .collect();
    Some((*rows.first()?, rows.last()? + 1))
}

/// The height of the ink of a crop in label heights (`unit` pixels); `None` without ink.
pub fn ink_height_in_units(crop: &Gray, unit: f32) -> Option<f32> {
    let (mask, _) = ink_mask(crop);
    let (top, bottom) = ink_rows(&mask, crop.width)?;
    Some((bottom - top) as f32 / unit.max(1.0))
}

/// The glyphs of a field crop, left to right: the rows from the first ink row for `cap` label heights (`unit` pixels, so a
/// descender is cut and every name is cut to the same height), split on the columns with no ink. Each glyph is resized to
/// `GLYPH_H` rows keeping its aspect and made ink-bright.
pub fn glyphs_of(crop: &Gray, unit: f32, cap: f32) -> Vec<Glyph> {
    let (mask, dark) = ink_mask(crop);
    let Some((top, _)) = ink_rows(&mask, crop.width) else {
        return Vec::new();
    };
    let rows = ((cap * unit).round() as usize).min(crop.height - top);
    if rows < 4 {
        return Vec::new();
    }
    let inked: Vec<bool> = (0..crop.width)
        .map(|x| (top..top + rows).any(|y| mask[y * crop.width + x]))
        .collect();
    let mut glyphs = Vec::new();
    let mut x = 0;
    while x < crop.width {
        if !inked[x] {
            x += 1;
            continue;
        }
        let start = x;
        while x < crop.width && inked[x] {
            x += 1;
        }
        let width = x - start;
        let mut data = Vec::with_capacity(width * rows);
        for y in top..top + rows {
            for column in start..x {
                let v = crop.data[y * crop.width + column];
                data.push(if dark { 255.0 - v } else { v });
            }
        }
        let normal_width = ((width * GLYPH_H) as f32 / rows as f32).round().max(1.0) as usize;
        let resized = resize(&Gray::new(width, rows, data), normal_width, GLYPH_H);
        glyphs.push(Glyph {
            width: normal_width,
            data: resized.data,
        });
    }
    glyphs
}

/// Zero-mean normalised correlation of two glyphs centred on a common canvas, the second shifted by each of `SHIFTS`; the best.
/// The canvas outside a glyph is filled with the mean of that glyph's first column.
pub fn glyph_ncc(a: &Glyph, b: &Glyph) -> f32 {
    let canvas = a.width.max(b.width) + 2;
    let place = |g: &Glyph, shift: i32| -> Vec<f32> {
        let fill = (0..GLYPH_H).map(|y| g.data[y * g.width]).sum::<f32>() / GLYPH_H as f32;
        let left = ((canvas - g.width) / 2) as i32 + shift;
        let mut out = vec![fill; canvas * GLYPH_H];
        for y in 0..GLYPH_H {
            for x in 0..g.width {
                let cx = left + x as i32;
                if (0..canvas as i32).contains(&cx) {
                    out[y * canvas + cx as usize] = g.data[y * g.width + x];
                }
            }
        }
        out
    };
    let first = place(a, 0);
    SHIFTS
        .iter()
        .map(|shift| ncc(&first, &place(b, *shift)))
        .fold(-1.0, f32::max)
}

fn ncc(a: &[f32], b: &[f32]) -> f32 {
    let n = a.len() as f64;
    let (ma, mb) = (
        a.iter().map(|v| f64::from(*v)).sum::<f64>() / n,
        b.iter().map(|v| f64::from(*v)).sum::<f64>() / n,
    );
    let (mut dot, mut va, mut vb) = (0.0, 0.0, 0.0);
    for (x, y) in a.iter().zip(b) {
        let (x, y) = (f64::from(*x) - ma, f64::from(*y) - mb);
        dot += x * y;
        va += x * x;
        vb += y * y;
    }
    if va < n * 1e-4 || vb < n * 1e-4 {
        return 0.0;
    }
    (dot / (va.sqrt() * vb.sqrt())).clamp(-1.0, 1.0) as f32
}

// ---------------------------------------------------------------------------------------------------------------------
// The atlas and the verification score
// ---------------------------------------------------------------------------------------------------------------------

/// The glyphs of known characters.
#[derive(Debug, Clone, Default)]
pub struct Atlas(pub BTreeMap<char, Vec<Glyph>>);

impl Atlas {
    /// The atlas of the entries whose glyph count equals the name's length; the others add nothing.
    pub fn build(entries: &[(&str, &[Glyph])]) -> Atlas {
        let mut map: BTreeMap<char, Vec<Glyph>> = BTreeMap::new();
        for (name, glyphs) in entries {
            if glyphs.len() != name.chars().count() {
                continue;
            }
            for (c, glyph) in name.chars().zip(glyphs.iter()) {
                map.entry(c).or_default().push(glyph.clone());
            }
        }
        Atlas(map)
    }

    /// How many characters of `name` have no glyph in the atlas.
    pub fn uncovered(&self, name: &str) -> usize {
        name.chars().filter(|c| !self.0.contains_key(c)).count()
    }

    pub fn chars(&self) -> Vec<char> {
        self.0.keys().copied().collect()
    }
}

/// What the verification of a candidate gave.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Verdict {
    /// The glyph count is not the candidate's length.
    WrongLength,
    /// A character of the candidate has no glyph in the atlas.
    Uncovered,
    /// The minimum over positions of the best correlation with an atlas glyph of that character.
    Score(f32),
}

pub fn verify(glyphs: &[Glyph], candidate: &str, atlas: &Atlas) -> Verdict {
    if glyphs.len() != candidate.chars().count() {
        return Verdict::WrongLength;
    }
    if atlas.uncovered(candidate) > 0 {
        return Verdict::Uncovered;
    }
    let mut worst = f32::INFINITY;
    for (c, glyph) in candidate.chars().zip(glyphs) {
        let best = atlas.0[&c]
            .iter()
            .map(|known| glyph_ncc(glyph, known))
            .fold(-1.0, f32::max);
        worst = worst.min(best);
    }
    if worst.is_finite() {
        Verdict::Score(worst)
    } else {
        Verdict::WrongLength
    }
}

fn class_of(c: char) -> u8 {
    if c.is_ascii_digit() {
        0
    } else if c.is_ascii_alphabetic() {
        1
    } else {
        2
    }
}

/// Names a verification must reject for `truth`: the other names, and near misses made by changing one character to the next
/// and the previous character of its class (digit, letter) in `alphabet`; at most `NEAR_MISSES` near misses, spread evenly.
/// Deterministic.
pub fn impostors(truth: &str, others: &[&str], alphabet: &[char]) -> Vec<String> {
    let chars: Vec<char> = truth.chars().collect();
    let mut near: Vec<String> = Vec::new();
    for (i, c) in chars.iter().enumerate() {
        let class = class_of(*c);
        if class == 2 {
            continue;
        }
        let mut same: Vec<char> = alphabet
            .iter()
            .copied()
            .filter(|a| class_of(*a) == class)
            .collect();
        same.sort_unstable();
        same.dedup();
        let Some(at) = same.iter().position(|a| a > c) else {
            // The character is the last of its class: the previous one only.
            if let Some(previous) = same.iter().rev().find(|a| *a < c) {
                near.push(replace_at(&chars, i, *previous));
            }
            continue;
        };
        near.push(replace_at(&chars, i, same[at]));
        if let Some(previous) = same.iter().rev().find(|a| *a < c) {
            near.push(replace_at(&chars, i, *previous));
        }
    }
    near.sort();
    near.dedup();
    let picked: Vec<String> = if near.len() <= NEAR_MISSES {
        near
    } else {
        (0..NEAR_MISSES)
            .map(|k| near[k * near.len() / NEAR_MISSES].clone())
            .collect()
    };
    others
        .iter()
        .filter(|name| **name != truth)
        .map(|name| (*name).to_string())
        .chain(picked)
        .collect()
}

fn replace_at(chars: &[char], index: usize, with: char) -> String {
    chars
        .iter()
        .enumerate()
        .map(|(i, c)| if i == index { with } else { *c })
        .collect()
}

// ---------------------------------------------------------------------------------------------------------------------
// The measurement
// ---------------------------------------------------------------------------------------------------------------------

/// The atlas a name is verified against.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Mode {
    /// Built from the other prints only (the question asked).
    LeaveOneOut,
    /// Built from every print, the tested one too: a diagnostic of the pipeline with no coverage gap.
    FullAtlas,
}

impl Mode {
    pub const ALL: [Mode; 2] = [Mode::LeaveOneOut, Mode::FullAtlas];

    pub fn label(self) -> &'static str {
        match self {
            Mode::LeaveOneOut => "leave-one-print-out",
            Mode::FullAtlas => "full atlas (diagnostic)",
        }
    }

    fn key(self) -> &'static str {
        match self {
            Mode::LeaveOneOut => "leave_one_out",
            Mode::FullAtlas => "full_atlas",
        }
    }
}

/// The scores of one variation in one mode.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct ModeResult {
    /// The true name's score; `None` when it was refused (wrong glyph count or an uncovered character).
    pub truth: Option<f32>,
    /// The scores of the impostors that were scored; the others were refused.
    pub impostors: Vec<f32>,
    pub impostor_trials: usize,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Outcome {
    /// The template search did not find the label (its score is under `LABEL_TAU`).
    LabelNotFound,
    Verified {
        glyphs: usize,
        name_len: usize,
        loo: ModeResult,
        full: ModeResult,
    },
}

#[derive(Debug, Clone, PartialEq)]
pub struct Sample {
    pub print: String,
    pub id: String,
    pub family: String,
    pub outcome: Outcome,
    /// The verification step alone (box, glyphs, scores), not the template search.
    pub millis: f64,
}

impl Sample {
    fn result(&self, mode: Mode) -> Option<&ModeResult> {
        match &self.outcome {
            Outcome::Verified { loo, full, .. } => Some(match mode {
                Mode::LeaveOneOut => loo,
                Mode::FullAtlas => full,
            }),
            Outcome::LabelNotFound => None,
        }
    }
}

/// What the unaltered print gave, for the atlas.
#[derive(Debug, Clone, PartialEq)]
pub struct PrintInfo {
    pub print: String,
    pub name_len: usize,
    /// The label's score on the unaltered print.
    pub label_score: f32,
    /// The glyph count of the unaltered field; `None` when the label was not found.
    pub glyphs: Option<usize>,
    /// Characters of the name no OTHER print has (the name is refused).
    pub uncovered: usize,
    pub impostors_loo: usize,
}

impl PrintInfo {
    pub fn in_atlas(&self) -> bool {
        self.glyphs == Some(self.name_len)
    }
}

#[derive(Debug, Default)]
pub struct Measurement {
    pub prints: Vec<PrintInfo>,
    pub samples: Vec<Sample>,
    pub unsupported: usize,
    pub no_area: usize,
    /// The cap height cut from every field, in label heights.
    pub cap: f32,
}

/// What a worker needs for one print.
struct Setup {
    name: String,
    expected: String,
    atlas_loo: Atlas,
    atlas_full: Atlas,
    impostors_loo: Vec<String>,
    impostors_full: Vec<String>,
}

struct Unaltered {
    label_score: f32,
    /// The field crop and the label height in pixels at the matched scale.
    crop: Option<(Gray, f32)>,
}

fn field_crop(image: &Rgba, references: &[NameRef]) -> (Option<Match>, Option<(Gray, f32)>) {
    let Some((index, found)) = search_named(image, references) else {
        return (None, None);
    };
    if found.score < LABEL_TAU {
        return (Some(found), None);
    }
    let reference = &references[index];
    let Some((x, y, w, h)) = box_on(&found, reference) else {
        return (Some(found), None);
    };
    let unit = reference.base.template.height as f32 * found.scale;
    (Some(found), Some((gray_crop(image, x, y, w, h), unit)))
}

fn parallel<T: Sync, R: Send>(items: &[T], work: &(dyn Fn(&T) -> R + Sync)) -> Vec<R> {
    let next = std::sync::atomic::AtomicUsize::new(0);
    let workers = std::thread::available_parallelism()
        .map_or(1, usize::from)
        .min(items.len().max(1));
    let mut parts: Vec<(usize, R)> = std::thread::scope(|scope| {
        let handles: Vec<_> = (0..workers)
            .map(|_| {
                scope.spawn(|| {
                    let mut done = Vec::new();
                    loop {
                        let index = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                        let Some(item) = items.get(index) else { break };
                        done.push((index, work(item)));
                    }
                    done
                })
            })
            .collect();
        handles
            .into_iter()
            .flat_map(|handle| handle.join().expect("a print worker panicked"))
            .collect()
    });
    parts.sort_by_key(|(index, _)| *index);
    parts.into_iter().map(|(_, r)| r).collect()
}

/// The positive prints that carry a generated name, sorted.
pub fn name_prints(dir: &Path) -> Vec<(String, String)> {
    let mut found: Vec<(String, String)> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter_map(|file| {
            let name = generated_name_of(&file)?.to_string();
            Some((file, name))
        })
        .collect();
    found.sort();
    found
}

fn verify_mode(
    glyphs: &[Glyph],
    expected: &str,
    atlas: &Atlas,
    impostors: &[String],
) -> ModeResult {
    let truth = match verify(glyphs, expected, atlas) {
        Verdict::Score(score) => Some(score),
        _ => None,
    };
    let scores = impostors
        .iter()
        .filter_map(|name| match verify(glyphs, name, atlas) {
            Verdict::Score(score) => Some(score),
            _ => None,
        })
        .collect();
    ModeResult {
        truth,
        impostors: scores,
        impostor_trials: impostors.len(),
    }
}

/// One print: every supported variation, the label searched, the field cut and every candidate scored.
fn measure_print(
    dir: &Path,
    setup: &Setup,
    references: &[NameRef],
    variations: &[crate::ocr_variations::catalogue::Variation],
    cap: f32,
) -> (Measurement, String) {
    let mut measurement = Measurement::default();
    let image = match read_screenshot(&dir.join(&setup.name)) {
        Ok(image) => image,
        Err(error) => return (measurement, format!("  {}: skipped, {error}", setup.name)),
    };
    let started = Instant::now();
    let name_len = setup.expected.chars().count();
    for variation in variations {
        let varied = variation.apply(&image);
        if !supported_size(varied.width, varied.height) {
            measurement.unsupported += 1;
            continue;
        }
        let Some((index, found)) = search_named(&varied, references) else {
            measurement.no_area += 1;
            continue;
        };
        let begun = Instant::now();
        let outcome = if found.score < LABEL_TAU {
            Outcome::LabelNotFound
        } else {
            let reference = &references[index];
            let glyphs = box_on(&found, reference)
                .map(|(x, y, w, h)| {
                    let unit = reference.base.template.height as f32 * found.scale;
                    glyphs_of(&gray_crop(&varied, x, y, w, h), unit, cap)
                })
                .unwrap_or_default();
            Outcome::Verified {
                glyphs: glyphs.len(),
                name_len,
                loo: verify_mode(
                    &glyphs,
                    &setup.expected,
                    &setup.atlas_loo,
                    &setup.impostors_loo,
                ),
                full: verify_mode(
                    &glyphs,
                    &setup.expected,
                    &setup.atlas_full,
                    &setup.impostors_full,
                ),
            }
        };
        measurement.samples.push(Sample {
            print: setup.name.clone(),
            id: variation.id.clone(),
            family: variation.family.to_string(),
            outcome,
            millis: begun.elapsed().as_secs_f64() * 1000.0,
        });
    }
    let line = format!(
        "  {}: {}x{}, {} variations verified, {:.1} s",
        setup.name,
        image.width,
        image.height,
        measurement.samples.len(),
        started.elapsed().as_secs_f64()
    );
    (measurement, line)
}

/// Runs the whole measurement. `reader` is used on the two reference prints only.
pub fn run_folder(
    dir: &Path,
    reader: &dyn TextReader,
    progress: &mut dyn FnMut(&str),
) -> Result<Measurement, String> {
    if !dir.is_dir() {
        return Err(format!("{} is not a folder", dir.display()));
    }
    let (mut bases, mut raws) = (Vec::new(), Vec::new());
    for print in REFERENCE_PRINTS {
        let frame =
            read_screenshot(&dir.join(print)).map_err(|error| format!("{print}: {error}"))?;
        match reference_with_field(&frame, reader) {
            Ok((base, raw)) => {
                progress(&format!(
                    "  reference {print}: template {} x {} px, field box measured",
                    base.template.width, base.template.height
                ));
                bases.push(base);
                raws.push(raw);
            }
            Err(error) => progress(&format!("  reference {print}: no template, {error}")),
        }
    }
    if bases.is_empty() {
        return Err("no reference print gave a template and a field".to_string());
    }
    let references: Vec<NameRef> = bases
        .into_iter()
        .zip(merge(&raws))
        .map(|(base, field)| NameRef { base, field })
        .collect();
    let prints = name_prints(dir);
    if prints.len() < 2 {
        return Err("fewer than two prints with a generated name".to_string());
    }
    // The unaltered prints: the label, the field crop, the ink height.
    let unaltered: Vec<Unaltered> = parallel(&prints, &|(file, _)| {
        let Ok(image) = read_screenshot(&dir.join(file)) else {
            return Unaltered {
                label_score: 0.0,
                crop: None,
            };
        };
        let (found, crop) = field_crop(&image, &references);
        Unaltered {
            label_score: found.map_or(0.0, |m| m.score),
            crop,
        }
    });
    let cap = unaltered
        .iter()
        .filter_map(|u| u.crop.as_ref())
        .filter_map(|(crop, unit)| ink_height_in_units(crop, *unit))
        .fold(f32::INFINITY, f32::min);
    if !cap.is_finite() {
        return Err("no unaltered print gave a field with ink".to_string());
    }
    progress(&format!(
        "  cap height {cap:.3} label heights, {} prints with a generated name",
        prints.len()
    ));
    let glyph_lists: Vec<Vec<Glyph>> = unaltered
        .iter()
        .map(|u| {
            u.crop
                .as_ref()
                .map(|(crop, unit)| glyphs_of(crop, *unit, cap))
                .unwrap_or_default()
        })
        .collect();
    let names: Vec<&str> = prints.iter().map(|(_, name)| name.as_str()).collect();
    let mut setups = Vec::new();
    let mut infos = Vec::new();
    for (i, (file, name)) in prints.iter().enumerate() {
        let entries = |skip: Option<usize>| -> Vec<(&str, &[Glyph])> {
            (0..prints.len())
                .filter(|j| Some(*j) != skip)
                .map(|j| (names[j], glyph_lists[j].as_slice()))
                .collect()
        };
        let atlas_loo = Atlas::build(&entries(Some(i)));
        let atlas_full = Atlas::build(&entries(None));
        let impostors_loo = impostors(name, &names, &atlas_loo.chars());
        let impostors_full = impostors(name, &names, &atlas_full.chars());
        infos.push(PrintInfo {
            print: file.clone(),
            name_len: name.chars().count(),
            label_score: unaltered[i].label_score,
            glyphs: unaltered[i].crop.as_ref().map(|_| glyph_lists[i].len()),
            uncovered: atlas_loo.uncovered(name),
            impostors_loo: impostors_loo.len(),
        });
        setups.push(Setup {
            name: file.clone(),
            expected: name.clone(),
            atlas_loo,
            atlas_full,
            impostors_loo,
            impostors_full,
        });
    }
    let variations = catalogue(SEED, DEFAULT_COMBOS);
    progress(&format!(
        "  {} variations per print, seed {SEED}",
        variations.len()
    ));
    let parts = parallel(&setups, &|setup| {
        measure_print(dir, setup, &references, &variations, cap)
    });
    let mut measurement = Measurement {
        prints: infos,
        cap,
        ..Measurement::default()
    };
    for (part, line) in parts {
        measurement.samples.extend(part.samples);
        measurement.unsupported += part.unsupported;
        measurement.no_area += part.no_area;
        progress(&line);
    }
    Ok(measurement)
}

// ---------------------------------------------------------------------------------------------------------------------
// The figures
// ---------------------------------------------------------------------------------------------------------------------

fn rate_text(found: usize, total: usize) -> String {
    let percent = if total == 0 {
        0.0
    } else {
        100.0 * found as f64 / total as f64
    };
    format!("{found} / {total} ({percent:.1}%)")
}

/// The figures of one mode.
pub struct ModeSummary<'a> {
    pub measurement: &'a Measurement,
    pub mode: Mode,
    pub tau: f32,
    pub max_impostor: Option<f32>,
}

impl<'a> ModeSummary<'a> {
    pub fn new(measurement: &'a Measurement, mode: Mode) -> Self {
        let max_impostor = measurement
            .samples
            .iter()
            .filter_map(|s| s.result(mode))
            .flat_map(|r| r.impostors.iter().copied())
            .max_by(f32::total_cmp);
        ModeSummary {
            measurement,
            mode,
            tau: max_impostor.unwrap_or(0.0) + MARGIN,
            max_impostor,
        }
    }

    fn accepted(&self, sample: &Sample) -> bool {
        sample
            .result(self.mode)
            .and_then(|r| r.truth)
            .is_some_and(|score| score >= self.tau)
    }

    /// (accepted, total) of the samples kept, the total being every supported variation of them.
    fn rate(&self, keep: impl Fn(&Sample) -> bool) -> (usize, usize) {
        let kept = self.measurement.samples.iter().filter(|s| keep(s));
        kept.fold((0, 0), |(a, t), s| {
            (a + usize::from(self.accepted(s)), t + 1)
        })
    }

    pub fn overall(&self) -> (usize, usize) {
        self.rate(|_| true)
    }

    fn grouped(&self, key: impl Fn(&Sample) -> Option<String>) -> BTreeMap<String, (usize, usize)> {
        let keys: std::collections::BTreeSet<String> =
            self.measurement.samples.iter().filter_map(&key).collect();
        keys.into_iter()
            .map(|k| {
                let rate = self.rate(|s| key(s).as_deref() == Some(k.as_str()));
                (k, rate)
            })
            .collect()
    }

    pub fn by_family(&self) -> BTreeMap<String, (usize, usize)> {
        self.grouped(|s| Some(s.family.clone()))
    }

    pub fn by_scale_height(&self) -> BTreeMap<String, (usize, usize)> {
        self.grouped(|s| (s.family == "scale").then(|| s.id.clone()))
    }

    pub fn by_print(&self) -> BTreeMap<String, (usize, usize)> {
        self.grouped(|s| Some(s.print.clone()))
    }

    /// Impostors scored at or above each fixed threshold, with the number of impostor trials.
    pub fn impostors_at(&self) -> (Vec<(f32, usize)>, usize) {
        let results: Vec<&ModeResult> = self
            .measurement
            .samples
            .iter()
            .filter_map(|s| s.result(self.mode))
            .collect();
        let trials = results.iter().map(|r| r.impostor_trials).sum();
        let counts = FIXED_THRESHOLDS
            .iter()
            .map(|t| {
                let n = results
                    .iter()
                    .flat_map(|r| r.impostors.iter())
                    .filter(|s| **s >= *t)
                    .count();
                (*t, n)
            })
            .collect();
        (counts, trials)
    }

    pub fn counts(&self) -> Counts {
        let mut counts = Counts::default();
        for sample in &self.measurement.samples {
            match &sample.outcome {
                Outcome::LabelNotFound => counts.label_not_found += 1,
                Outcome::Verified {
                    glyphs, name_len, ..
                } if glyphs != name_len => counts.segmentation += 1,
                Outcome::Verified { .. } => {
                    if sample.result(self.mode).is_some_and(|r| r.truth.is_none()) {
                        counts.uncovered += 1;
                    } else {
                        counts.scored += 1;
                    }
                }
            }
        }
        counts
    }

    fn true_scores(&self) -> Vec<f32> {
        self.measurement
            .samples
            .iter()
            .filter_map(|s| s.result(self.mode)?.truth)
            .collect()
    }

    fn impostor_scores(&self) -> Vec<f32> {
        self.measurement
            .samples
            .iter()
            .filter_map(|s| s.result(self.mode))
            .flat_map(|r| r.impostors.iter().copied())
            .collect()
    }

    pub fn times(&self) -> (f64, f64) {
        let millis: Vec<f64> = self
            .measurement
            .samples
            .iter()
            .filter(|s| matches!(s.outcome, Outcome::Verified { .. }))
            .map(|s| s.millis)
            .collect();
        (percentile(&millis, 0.5), percentile(&millis, 0.95))
    }

    pub fn markdown(&self) -> String {
        let mut out = format!("### Mode: {}\n\n", self.mode.label());
        match self.max_impostor {
            Some(max) => out += &format!("max impostor score {max:.3}; tau = {:.3}\n\n", self.tau),
            None => out += "no impostor was scored; tau = 0.020\n\n",
        }
        let (found, total) = self.overall();
        out += &format!(
            "**true name accepted / variations: {}**\n\n",
            rate_text(found, total)
        );
        let c = self.counts();
        out += &format!(
            "Variations: {} scored, {} label not found, {} glyph count differs from the name's length, {} refused for a character no atlas print has.\n\n",
            c.scored, c.label_not_found, c.segmentation, c.uncovered
        );
        out += "| family | accepted / variations |\n| --- | --- |\n";
        for (family, (a, t)) in self.by_family() {
            out += &format!("| {family} | {} |\n", rate_text(a, t));
        }
        out += "\n| scale variation | accepted / variations |\n| --- | --- |\n";
        for (id, (a, t)) in self.by_scale_height() {
            out += &format!("| {id} | {} |\n", rate_text(a, t));
        }
        out += "\n| print | accepted / variations |\n| --- | --- |\n";
        for (print, (a, t)) in self.by_print() {
            out += &format!("| {print} | {} |\n", rate_text(a, t));
        }
        let (at, trials) = self.impostors_at();
        out += "\n| threshold | impostors accepted |\n| --- | --- |\n";
        for (threshold, n) in at {
            out += &format!("| {threshold:.1} | {n} / {trials} |\n");
        }
        let (median, p95) = self.times();
        out += &format!(
            "\nVerification time (without the template search): median {median:.2} ms, p95 {p95:.2} ms.\n"
        );
        out += "\n| from | true name | impostors |\n| --- | --- | --- |\n";
        let (ht, hi) = (
            histogram(&self.true_scores()),
            histogram(&self.impostor_scores()),
        );
        for bin in 0..BINS {
            if ht[bin] + hi[bin] > 0 {
                out += &format!(
                    "| {:.2} | {} | {} |\n",
                    -1.0 + 0.05 * bin as f32,
                    ht[bin],
                    hi[bin]
                );
            }
        }
        out + "\n"
    }

    pub fn json(&self) -> serde_json::Value {
        let rates = |map: BTreeMap<String, (usize, usize)>| -> serde_json::Value {
            map.into_iter()
                .map(|(k, (a, t))| (k, serde_json::json!({ "accepted": a, "total": t })))
                .collect::<serde_json::Map<_, _>>()
                .into()
        };
        let (median, p95) = self.times();
        let (accepted, total) = self.overall();
        let (at, trials) = self.impostors_at();
        let c = self.counts();
        serde_json::json!({
            "tau": self.tau,
            "max_impostor": self.max_impostor,
            "accepted": accepted,
            "total": total,
            "scored": c.scored,
            "label_not_found": c.label_not_found,
            "segmentation_failures": c.segmentation,
            "uncovered_refused": c.uncovered,
            "by_family": rates(self.by_family()),
            "by_scale_height": rates(self.by_scale_height()),
            "by_print": rates(self.by_print()),
            "impostor_trials": trials,
            "impostors_at": at.into_iter()
                .map(|(t, n)| serde_json::json!({ "threshold": t, "count": n })).collect::<Vec<_>>(),
            "histogram_true": histogram(&self.true_scores()).to_vec(),
            "histogram_impostor": histogram(&self.impostor_scores()).to_vec(),
            "time_ms": { "median": median, "p95": p95 },
        })
    }

    pub fn log_lines(&self) -> Vec<String> {
        let (found, total) = self.overall();
        let c = self.counts();
        let mut lines = vec![format!(
            "name-shadow [{}]: tau {:.3}, true name accepted {}; scored {}, label not found {}, glyph count differs {}, uncovered {}",
            self.mode.label(),
            self.tau,
            rate_text(found, total),
            c.scored,
            c.label_not_found,
            c.segmentation,
            c.uncovered
        )];
        for (family, (a, t)) in self.by_family() {
            lines.push(format!("  {family}: {}", rate_text(a, t)));
        }
        for (id, (a, t)) in self.by_scale_height() {
            lines.push(format!("  {id}: {}", rate_text(a, t)));
        }
        for (print, (a, t)) in self.by_print() {
            lines.push(format!("  {print}: {}", rate_text(a, t)));
        }
        let (at, trials) = self.impostors_at();
        for (threshold, n) in at {
            lines.push(format!("  impostors >= {threshold:.1}: {n} / {trials}"));
        }
        let (median, p95) = self.times();
        lines.push(format!(
            "  verification time: median {median:.2} ms, p95 {p95:.2} ms"
        ));
        lines
    }
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct Counts {
    pub scored: usize,
    pub label_not_found: usize,
    pub segmentation: usize,
    pub uncovered: usize,
}

/// The figures of a measurement in both modes.
pub struct Summary<'a> {
    pub measurement: &'a Measurement,
}

impl<'a> Summary<'a> {
    pub fn new(measurement: &'a Measurement) -> Self {
        Summary { measurement }
    }

    pub fn modes(&self) -> Vec<ModeSummary<'a>> {
        Mode::ALL
            .iter()
            .map(|mode| ModeSummary::new(self.measurement, *mode))
            .collect()
    }

    pub fn markdown(&self) -> String {
        let m = self.measurement;
        let mut out = String::from("## Game name by image comparison (x3, stage B)\n\n");
        out += &format!(
            "Supported variations of {} prints verified: {} ({} unsupported-size left out, {} without a search area). Label found at a template score of {LABEL_TAU:.2} or more; field cut to {:.3} label heights.\n\n",
            m.prints.len(),
            m.samples.len(),
            m.unsupported,
            m.no_area,
            m.cap
        );
        out += "### Unaltered prints (the atlas)\n\n| print | name length | label score | glyphs | uncovered characters (leave-one-out) | impostors (leave-one-out) |\n| --- | --- | --- | --- | --- | --- |\n";
        for p in &m.prints {
            let glyphs = p.glyphs.map_or("label not found".to_string(), |g| {
                if g == p.name_len {
                    format!("{g}")
                } else {
                    format!("{g} (differs, left out of the atlas)")
                }
            });
            out += &format!(
                "| {} | {} | {:.3} | {glyphs} | {} | {} |\n",
                p.print, p.name_len, p.label_score, p.uncovered, p.impostors_loo
            );
        }
        out += "\n";
        for mode in self.modes() {
            out += &mode.markdown();
        }
        out
    }

    pub fn json(&self) -> serde_json::Value {
        let m = self.measurement;
        let mut modes = serde_json::Map::new();
        for mode in self.modes() {
            modes.insert(mode.mode.key().to_string(), mode.json());
        }
        serde_json::json!({
            "label_tau": LABEL_TAU,
            "cap": m.cap,
            "variations": m.samples.len(),
            "unsupported": m.unsupported,
            "no_area": m.no_area,
            "prints": m.prints.iter().map(|p| serde_json::json!({
                "print": p.print,
                "name_len": p.name_len,
                "label_score": p.label_score,
                "glyphs": p.glyphs,
                "uncovered": p.uncovered,
                "impostors": p.impostors_loo,
            })).collect::<Vec<_>>(),
            "modes": modes,
        })
    }

    pub fn log_lines(&self) -> Vec<String> {
        let mut lines = Vec::new();
        for p in &self.measurement.prints {
            lines.push(format!(
                "  unaltered {}: name length {}, label {:.3}, glyphs {}, uncovered {}",
                p.print,
                p.name_len,
                p.label_score,
                p.glyphs.map_or("-".to_string(), |g| g.to_string()),
                p.uncovered
            ));
        }
        for mode in self.modes() {
            lines.extend(mode.log_lines());
        }
        lines
    }
}

pub fn write_outputs(summary: &Summary<'_>, options: &Options) -> Result<(), String> {
    if let Some(path) = &options.summary {
        std::fs::write(path, summary.markdown())
            .map_err(|error| format!("cannot write {}: {error}", path.display()))?;
    }
    if let Some(path) = &options.json {
        let text = serde_json::to_string_pretty(&summary.json())
            .map_err(|error| format!("cannot encode the JSON: {error}"))?;
        std::fs::write(path, text)
            .map_err(|error| format!("cannot write {}: {error}", path.display()))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ocr_variations::transforms::SplitMix64;

    const BACKGROUND: f32 = 30.0;
    const INK: f32 = 220.0;

    /// A 5 x 7 pattern per character, seeded by the character; every column holds ink (no gap inside a glyph) and the top row
    /// does (every glyph is cap height).
    fn pattern(c: char) -> Vec<Vec<bool>> {
        let mut rng = SplitMix64(u64::from(c) * 7919 + 13);
        let mut rows: Vec<Vec<bool>> = (0..7)
            .map(|_| (0..5).map(|_| rng.next_u64().is_multiple_of(2)).collect())
            .collect();
        for x in 0..5 {
            rows[(x * 3) % 7][x] = true;
        }
        rows[0][0] = true;
        rows[6][4] = true;
        rows
    }

    /// The name drawn at `scale` px per cell: one empty column between glyphs, a margin of 3 px around.
    fn render(name: &str, scale: usize, ink: f32, background: f32) -> Gray {
        let count = name.chars().count();
        let width = (count * 6 + 1) * scale + 6;
        let height = 7 * scale + 6;
        let mut data = vec![background; width * height];
        for (i, c) in name.chars().enumerate() {
            for (y, row) in pattern(c).iter().enumerate() {
                for (x, on) in row.iter().enumerate() {
                    if !*on {
                        continue;
                    }
                    for dy in 0..scale {
                        for dx in 0..scale {
                            let px = 3 + (i * 6 + x) * scale + dx;
                            let py = 3 + y * scale + dy;
                            data[py * width + px] = ink;
                        }
                    }
                }
            }
        }
        Gray::new(width, height, data)
    }

    /// The cap height of a rendering at `scale`, in units of `UNIT_PER_CELL` px per cell.
    fn cap(scale: usize) -> (f32, f32) {
        let unit = 10.0 * scale as f32;
        (unit, 0.7)
    }

    fn glyphs(name: &str, scale: usize) -> Vec<Glyph> {
        let (unit, cap) = cap(scale);
        glyphs_of(&render(name, scale, INK, BACKGROUND), unit, cap)
    }

    fn atlas_of(names: &[&str], scale: usize) -> Atlas {
        let lists: Vec<Vec<Glyph>> = names.iter().map(|n| glyphs(n, scale)).collect();
        let entries: Vec<(&str, &[Glyph])> = names
            .iter()
            .zip(&lists)
            .map(|(n, g)| (*n, g.as_slice()))
            .collect();
        Atlas::build(&entries)
    }

    #[test]
    fn a_rendered_name_is_cut_into_one_glyph_per_character() {
        assert_eq!(glyphs("ab-12", 3).len(), 5);
        assert_eq!(glyphs("ab-12", 2).len(), 5);
        assert!(
            glyphs("ab-12", 3)
                .iter()
                .all(|g| g.data.len() == g.width * GLYPH_H)
        );
    }

    #[test]
    fn dark_ink_on_a_bright_background_gives_the_same_glyphs() {
        let (unit, cap) = cap(3);
        let dark = glyphs_of(&render("ab-12", 3, 20.0, 230.0), unit, cap);
        let bright = glyphs("ab-12", 3);
        assert_eq!(dark.len(), 5);
        for (d, b) in dark.iter().zip(&bright) {
            assert!(glyph_ncc(d, b) > 0.99);
        }
    }

    #[test]
    fn a_flat_crop_has_no_ink_and_no_glyphs() {
        let flat = Gray::new(20, 10, vec![50.0; 200]);
        assert_eq!(ink_mask(&flat).0, vec![false; 200]);
        assert!(glyphs_of(&flat, 10.0, 0.7).is_empty());
        assert_eq!(ink_height_in_units(&flat, 10.0), None);
    }

    #[test]
    fn a_descender_below_the_cap_height_is_cut() {
        let (unit, cap) = cap(3);
        let mut tall = render("a", 3, INK, BACKGROUND);
        // Extend the crop downwards with ink under the glyph: cut at the cap height, so the glyph is unchanged.
        let width = tall.width;
        tall.data.extend(vec![BACKGROUND; width * 6]);
        tall.height += 6;
        for x in 5..9 {
            let last = tall.data.len() - width * 2 + x;
            tall.data[last] = INK;
        }
        let with = glyphs_of(&tall, unit, cap);
        let without = glyphs("a", 3);
        assert_eq!(with.len(), 1);
        assert!(glyph_ncc(&with[0], &without[0]) > 0.99);
    }

    #[test]
    fn the_true_name_scores_high_and_impostors_low() {
        let atlas = atlas_of(&["ab-12", "cd-34", "ef-56", "gh-78"], 3);
        // Another print's name drawn at another scale, from the atlas' characters.
        let varied = glyphs("ad-35", 2);
        let truth = match verify(&varied, "ad-35", &atlas) {
            Verdict::Score(s) => s,
            other => panic!("{other:?}"),
        };
        assert!(truth > 0.8, "{truth}");
        for wrong in ["ad-36", "bd-35", "ad-45", "ed-35"] {
            match verify(&varied, wrong, &atlas) {
                Verdict::Score(s) => assert!(s < 0.7, "{wrong}: {s}"),
                other => panic!("{other:?}"),
            }
        }
    }

    #[test]
    fn a_wrong_length_or_an_uncovered_character_is_refused() {
        let atlas = atlas_of(&["ab-12", "cd-34"], 3);
        let seen = glyphs("ab-34", 3);
        assert_eq!(verify(&seen, "ab-3", &atlas), Verdict::WrongLength);
        assert_eq!(verify(&seen, "ab-345", &atlas), Verdict::WrongLength);
        assert_eq!(verify(&seen, "ab-35", &atlas), Verdict::Uncovered);
        assert_eq!(atlas.uncovered("ab-35"), 1);
        assert_eq!(atlas.uncovered("ab-34"), 0);
    }

    #[test]
    fn an_entry_whose_glyph_count_differs_adds_nothing_to_the_atlas() {
        let good = glyphs("ab-12", 3);
        let short = glyphs("ab-1", 3);
        let atlas = Atlas::build(&[("ab-12", good.as_slice()), ("xyz-99", short.as_slice())]);
        assert_eq!(atlas.chars(), vec!['-', '1', '2', 'a', 'b']);
    }

    #[test]
    fn leave_one_print_out_leaves_a_character_only_the_print_has_uncovered() {
        let names = ["ab-12", "cd-34", "ef-12"];
        let lists: Vec<Vec<Glyph>> = names.iter().map(|n| glyphs(n, 3)).collect();
        let entry = |skip: usize| -> Vec<(&str, &[Glyph])> {
            (0..3)
                .filter(|j| *j != skip)
                .map(|j| (names[j], lists[j].as_slice()))
                .collect()
        };
        let loo = Atlas::build(&entry(1));
        assert_eq!(loo.uncovered("cd-34"), 4);
        assert_eq!(loo.uncovered("ab-12"), 0);
        assert!(Atlas::build(&entry(9)).uncovered("cd-34") == 0);
    }

    #[test]
    fn impostors_are_the_other_names_and_one_character_changes() {
        let alphabet: Vec<char> = "-0123456789abcdefgh".chars().collect();
        let others = ["mmbaalh-19", "mmcowsh-38", "mmpvpn-10"];
        let found = impostors("mmbaalh-19", &others, &alphabet);
        assert_eq!(found, impostors("mmbaalh-19", &others, &alphabet));
        assert!(found.contains(&"mmcowsh-38".to_string()));
        assert!(!found.contains(&"mmbaalh-19".to_string()));
        let near: Vec<&String> = found.iter().skip(2).collect();
        assert!(!near.is_empty() && near.len() <= NEAR_MISSES);
        for name in near {
            let differing = name
                .chars()
                .zip("mmbaalh-19".chars())
                .filter(|(a, b)| a != b)
                .count();
            assert_eq!((name.chars().count(), differing), (10, 1), "{name}");
            let changed = name
                .chars()
                .zip("mmbaalh-19".chars())
                .find(|(a, b)| a != b)
                .unwrap();
            assert_eq!(class_of(changed.0), class_of(changed.1));
        }
    }

    #[test]
    fn impostors_without_an_alphabet_are_the_other_names_only() {
        assert_eq!(impostors("ab", &["ab", "cd"], &[]), vec!["cd".to_string()]);
    }

    fn unit_box() -> NameRef {
        let raws = [
            RawField {
                dx: 0.5,
                top: 1.0,
                bottom: 2.0,
                width: 6.0,
            },
            RawField {
                dx: 0.6,
                top: 1.1,
                bottom: 2.2,
                width: 8.0,
            },
        ];
        let merged = merge(&raws);
        NameRef {
            base: Reference {
                template: Gray::new(40, 10, vec![0.0; 400]),
                frame_height: 100,
            },
            field: merged[0],
        }
    }

    #[test]
    fn the_field_box_follows_the_match_position_and_scale() {
        let reference = unit_box();
        // Union of the two lines, grown by the margin; the width is the widest.
        assert!((reference.field.dy - (1.0 - BOX_MARGIN)).abs() < 1e-6);
        assert!((reference.field.h - (1.2 + 2.0 * BOX_MARGIN)).abs() < 1e-6);
        assert!((reference.field.w - (8.0 + 2.0 * BOX_MARGIN)).abs() < 1e-6);
        let at = |x, y, scale| Match {
            score: 1.0,
            x,
            y,
            scale,
        };
        let (x, y, w, h) = box_on(&at(100, 50, 1.0), &reference).unwrap();
        // 10 px tall template: dx 0.35 -> 3.5, dy 0.85 -> 8.5 (both round up), w 8.3 -> 83, h 1.5 -> 15.
        assert_eq!((x, y, w, h), (104, 59, 83, 15));
    }

    #[test]
    fn the_field_box_scales_with_the_matched_template() {
        let reference = unit_box();
        let one = box_on(
            &Match {
                score: 1.0,
                x: 0,
                y: 0,
                scale: 1.0,
            },
            &reference,
        )
        .unwrap();
        let two = box_on(
            &Match {
                score: 1.0,
                x: 0,
                y: 0,
                scale: 2.0,
            },
            &reference,
        )
        .unwrap();
        assert!(two.2.abs_diff(one.2 * 2) <= 1 && two.3.abs_diff(one.3 * 2) <= 1);
        let tiny = box_on(
            &Match {
                score: 1.0,
                x: 0,
                y: 0,
                scale: 0.01,
            },
            &reference,
        );
        assert_eq!(tiny, None);
    }

    #[test]
    fn a_field_measured_on_the_reference_is_found_again_at_the_same_place() {
        let region = Region {
            x: 130,
            y: 90,
            width: 120,
            height: 14,
        };
        let raw = raw_field(100, 70, 20, region);
        assert!((raw.dx - 1.5).abs() < 1e-6 && (raw.top - 1.0).abs() < 1e-6);
        assert!((raw.bottom - 1.7).abs() < 1e-6 && (raw.width - 6.0).abs() < 1e-6);
        let reference = NameRef {
            base: Reference {
                template: Gray::new(60, 20, vec![0.0; 1200]),
                frame_height: 1033,
            },
            field: merge(&[raw])[0],
        };
        let found = Match {
            score: 1.0,
            x: 100,
            y: 70,
            scale: 1.0,
        };
        let (x, y, w, h) = box_on(&found, &reference).unwrap();
        // The box is the field line grown by the margin (3 px on every side).
        assert_eq!((x, y, w, h), (127, 87, 126, 20));
        // On a frame twice as big the same box doubles from the doubled match.
        let doubled = Match {
            score: 1.0,
            x: 200,
            y: 140,
            scale: 2.0,
        };
        let (x2, y2, w2, h2) = box_on(&doubled, &reference).unwrap();
        assert_eq!((x2, y2, w2, h2), (254, 174, 252, 40));
    }

    fn verified(print: &str, family: &str, id: &str, loo: ModeResult, full: ModeResult) -> Sample {
        Sample {
            print: print.to_string(),
            id: id.to_string(),
            family: family.to_string(),
            outcome: Outcome::Verified {
                glyphs: 3,
                name_len: 3,
                loo,
                full,
            },
            millis: 2.0,
        }
    }

    fn result(truth: Option<f32>, impostors: &[f32], trials: usize) -> ModeResult {
        ModeResult {
            truth,
            impostors: impostors.to_vec(),
            impostor_trials: trials,
        }
    }

    fn measurement() -> Measurement {
        let mut not_found = verified(
            "p2.png",
            "blur",
            "blur-1",
            result(None, &[], 0),
            result(None, &[], 0),
        );
        not_found.outcome = Outcome::LabelNotFound;
        let mut broken = verified(
            "p2.png",
            "noise",
            "noise-1",
            result(None, &[], 2),
            result(None, &[], 2),
        );
        broken.outcome = Outcome::Verified {
            glyphs: 2,
            name_len: 3,
            loo: result(None, &[], 2),
            full: result(None, &[], 2),
        };
        Measurement {
            prints: vec![PrintInfo {
                print: "p1.png".to_string(),
                name_len: 3,
                label_score: 1.0,
                glyphs: Some(3),
                uncovered: 1,
                impostors_loo: 4,
            }],
            samples: vec![
                verified(
                    "p1.png",
                    "scale",
                    "scale-720",
                    result(Some(0.95), &[0.55, 0.3], 4),
                    result(Some(0.98), &[0.2], 4),
                ),
                verified(
                    "p1.png",
                    "blur",
                    "blur-1",
                    result(Some(0.40), &[0.45], 4),
                    result(Some(0.9), &[], 4),
                ),
                verified(
                    "p2.png",
                    "scale",
                    "scale-720",
                    result(None, &[0.5], 4),
                    result(Some(0.92), &[0.3], 4),
                ),
                not_found,
                broken,
            ],
            unsupported: 2,
            no_area: 0,
            cap: 0.7,
        }
    }

    #[test]
    fn tau_is_the_best_impostor_plus_the_margin_and_accepts_count_the_true_name_at_it() {
        let m = measurement();
        let loo = ModeSummary::new(&m, Mode::LeaveOneOut);
        assert!((loo.tau - 0.57).abs() < 1e-6);
        assert_eq!(loo.overall(), (1, 5));
        assert_eq!(loo.by_family()["scale"], (1, 2));
        assert_eq!(loo.by_family()["blur"], (0, 2));
        assert_eq!(loo.by_scale_height()["scale-720"], (1, 2));
        assert_eq!(loo.by_print()["p1.png"], (1, 2));
        assert_eq!(
            loo.counts(),
            Counts {
                scored: 2,
                label_not_found: 1,
                segmentation: 1,
                uncovered: 1
            }
        );
        let (at, trials) = loo.impostors_at();
        assert_eq!(trials, 4 + 4 + 4 + 2);
        assert_eq!(at[0], (0.5, 2));
        assert_eq!(at[1], (0.6, 0));
        let full = ModeSummary::new(&m, Mode::FullAtlas);
        assert!((full.tau - 0.32).abs() < 1e-6);
        assert_eq!(full.overall(), (3, 5));
    }

    #[test]
    fn no_impostor_gives_the_margin_alone() {
        let m = Measurement {
            cap: 0.5,
            ..Measurement::default()
        };
        let summary = ModeSummary::new(&m, Mode::LeaveOneOut);
        assert!((summary.tau - 0.02).abs() < 1e-6);
        assert_eq!(summary.overall(), (0, 0));
        assert_eq!(summary.times(), (0.0, 0.0));
    }

    #[test]
    fn the_report_holds_counts_and_names_only() {
        let m = measurement();
        let summary = Summary::new(&m);
        let markdown = summary.markdown();
        assert!(markdown.contains("true name accepted / variations: 1 / 5 (20.0%)"));
        assert!(markdown.contains("| p1.png | 3 | 1.000 | 3 | 1 | 4 |"));
        assert!(markdown.contains("leave-one-print-out"));
        let json = summary.json();
        assert_eq!(json["modes"]["leave_one_out"]["accepted"], 1);
        assert_eq!(json["modes"]["full_atlas"]["accepted"], 3);
        assert_eq!(
            json["modes"]["full_atlas"]["histogram_true"]
                .as_array()
                .unwrap()
                .len(),
            BINS
        );
        assert!(summary.log_lines().iter().any(|l| l.contains("tau 0.570")));
    }

    #[test]
    fn the_arguments() {
        let args: Vec<String> = [
            "--name-shadow",
            "--summary",
            "s.md",
            "--json",
            "j.json",
            "dir",
        ]
        .iter()
        .map(|s| s.to_string())
        .collect();
        let options = parse_args(&args).unwrap();
        assert_eq!(options.folder, PathBuf::from("dir"));
        assert_eq!(options.summary, Some(PathBuf::from("s.md")));
        assert_eq!(options.json, Some(PathBuf::from("j.json")));
        assert!(parse_args(&["--name-shadow".to_string()]).is_err());
        assert!(parse_args(&["--nope".to_string(), "d".to_string()]).is_err());
        assert!(parse_args(&["a".to_string(), "b".to_string()]).is_err());
    }

    #[test]
    fn otsu_splits_two_levels() {
        let values = [20.0, 20.0, 20.0, 220.0, 220.0];
        let t = otsu(&values);
        assert!(t > 20.0 && t < 220.0, "{t}");
    }
}
