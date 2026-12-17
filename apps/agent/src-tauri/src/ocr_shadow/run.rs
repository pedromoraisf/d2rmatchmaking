//! THROWAWAY (x3, stage A): `ocr-check --label-shadow`. Finds the Party panel's "Game Name" label by image comparison
//! (`template::best_match`) in the production search area of every variation of the Party prints (positives) and of the
//! selection and other-screen prints (negatives, where the panel cannot be), and counts how many positives score above the
//! best negative. The only OCR use is one read of the unaltered reference print, for the label's box. Nothing but counts,
//! family names, print file names and variant ids is printed or written; no image is written.
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::Instant;

use d2rmm_agent_core::ports::{Rgba, TextReader};
use d2rmm_agent_domain::anchors;
use d2rmm_agent_domain::language::LanguagePack;
use d2rmm_agent_domain::layout::{PanelRegion, panel_region, supported_size};

use super::template::{Gray, Match, best_match, gray_crop};
use crate::ocr_check::read_screenshot;
use crate::ocr_variations::catalogue::{DEFAULT_COMBOS, Variation, catalogue};
use crate::ocr_variations::run::SEED;

/// The print the template is cut from.
pub const REFERENCE_PRINT: &str = "maintainer-party-revealed.png";
/// The prints a template is cut from, one per appearance of the label. A search takes the best score over the templates.
pub const REFERENCE_PRINTS: [&str; 2] = [REFERENCE_PRINT, "maintainer-party-mmchaosh-20.png"];
/// Negative prints beyond the selection ones are searched on one variation in this many, to keep the run inside its job.
const NEGATIVE_STEP: usize = 4;
/// Padding around the label's box, in pixels of the reference print.
pub const PAD: u32 = 3;
/// The template scales, relative to frame height over reference height.
pub const SCALE_FACTORS: [f32; 9] = [0.80, 0.85, 0.90, 0.95, 1.00, 1.05, 1.10, 1.15, 1.20];
/// The threshold margin above the best negative.
const MARGIN: f32 = 0.02;
/// Fixed thresholds the negatives are counted against.
pub const FIXED_THRESHOLDS: [f32; 5] = [0.5, 0.6, 0.7, 0.8, 0.9];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Options {
    pub summary: Option<PathBuf>,
    pub json: Option<PathBuf>,
    pub folder: PathBuf,
}

/// `--label-shadow [--summary <file.md>] [--json <file.json>] <folder>`.
pub fn parse_args(args: &[String]) -> Result<Options, String> {
    let (mut summary, mut json, mut folder) = (None, None, None);
    let mut iter = args.iter();
    while let Some(arg) = iter.next() {
        match arg.as_str() {
            "--label-shadow" => {}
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

/// The template and the height of the frame it was cut from.
pub struct Reference {
    pub template: Gray,
    pub frame_height: u32,
}

/// The "Game Name" label of the reference print as production finds it: the lines of the Party panel's wide area, read as the
/// Party step reads them (`read_line_variants`), and the label found by `anchors::find_party_in_variants` with the English words.
pub fn reference(frame: &Rgba, reader: &dyn TextReader) -> Result<Reference, String> {
    let area = panel_region(PanelRegion::PartyPanel, frame.width, frame.height)
        .ok_or("the reference print has no Party panel area")?;
    let lines = reader.read_line_variants(frame, area);
    let shipped = crate::language_pack::shipped();
    let mut packs = vec![LanguagePack::english(), shipped.clone()];
    packs.extend(shipped.fallback().cloned());
    let label = packs
        .iter()
        .find_map(|pack| anchors::find_party_in_variants(pack, &lines, frame.height).label)
        .ok_or("production does not find the Game Name label on the reference print")?;
    let x = label.x.saturating_sub(PAD);
    let y = label.y.saturating_sub(PAD);
    let width = label.width + (label.x - x) + PAD;
    let height = label.height + (label.y - y) + PAD;
    let template = gray_crop(frame, x, y, width, height);
    if template.width < 4 || template.height < 4 {
        return Err("the reference label box is empty".to_string());
    }
    Ok(Reference {
        template,
        frame_height: frame.height,
    })
}

/// Searches the production Party panel area of `frame` for the template; `None` when the size has no area.
pub fn search(frame: &Rgba, references: &[Reference]) -> Option<Match> {
    references
        .iter()
        .filter_map(|reference| search_one(frame, reference))
        .max_by(|a, b| a.score.total_cmp(&b.score))
}

/// Searches with one template.
pub fn search_one(frame: &Rgba, reference: &Reference) -> Option<Match> {
    let area = panel_region(PanelRegion::PartyPanel, frame.width, frame.height)?;
    let gray = gray_crop(frame, area.x, area.y, area.width, area.height);
    let base = frame.height as f32 / reference.frame_height as f32;
    let scales: Vec<f32> = SCALE_FACTORS.iter().map(|f| base * f).collect();
    Some(best_match(&gray, &reference.template, &scales))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Kind {
    Positive,
    Negative,
}

/// One variation searched.
#[derive(Debug, Clone, PartialEq)]
pub struct Sample {
    pub print: String,
    pub kind: Kind,
    pub id: String,
    pub family: String,
    pub score: f32,
    pub millis: f64,
}

#[derive(Debug, Default)]
pub struct Measurement {
    pub samples: Vec<Sample>,
    /// The score of each print unaltered, by file name.
    pub unaltered: Vec<(String, Kind, f32)>,
    pub unsupported: usize,
    pub no_area: usize,
}

/// The prints of the folder by kind: `maintainer-party-*.png` positives; `maintainer-select-*.png` and
/// `maintainer-gamesearch-*.png` negatives. Sorted.
pub fn prints(dir: &Path) -> Vec<(String, Kind)> {
    let mut found: Vec<(String, Kind)> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter_map(|name| Some((kind_of(&name)?, name)))
        .map(|(kind, name)| (name, kind))
        .collect();
    found.sort();
    found
}

pub fn kind_of(name: &str) -> Option<Kind> {
    if !name.ends_with(".png") {
        return None;
    }
    if name.starts_with("maintainer-party-") {
        Some(Kind::Positive)
    } else if name.starts_with("maintainer-select-") || name.starts_with("maintainer-gamesearch-") {
        Some(Kind::Negative)
    } else {
        None
    }
}

/// One print: its unaltered score and every supported variation searched. Returns the progress line too.
fn measure_print(
    dir: &Path,
    name: &str,
    kind: Kind,
    references: &[Reference],
    variations: &[Variation],
) -> (Measurement, String) {
    let mut measurement = Measurement::default();
    let image = match read_screenshot(&dir.join(name)) {
        Ok(image) => image,
        Err(error) => return (measurement, format!("  {name}: skipped, {error}")),
    };
    let started = Instant::now();
    if let Some(found) = search(&image, references) {
        measurement
            .unaltered
            .push((name.to_string(), kind, found.score));
    }
    let each: Vec<String> = references
        .iter()
        .map(|reference| {
            search_one(&image, reference).map_or("-".to_string(), |m| format!("{:.3}", m.score))
        })
        .collect();
    let step = if kind == Kind::Negative && !name.starts_with("maintainer-select-") {
        NEGATIVE_STEP
    } else {
        1
    };
    for variation in variations.iter().step_by(step) {
        let varied = variation.apply(&image);
        if !supported_size(varied.width, varied.height) {
            measurement.unsupported += 1;
            continue;
        }
        let begun = Instant::now();
        let Some(found) = search(&varied, references) else {
            measurement.no_area += 1;
            continue;
        };
        measurement.samples.push(Sample {
            print: name.to_string(),
            kind,
            id: variation.id.clone(),
            family: variation.family.to_string(),
            score: found.score,
            millis: begun.elapsed().as_secs_f64() * 1000.0,
        });
    }
    let line = format!(
        "  {name}: {}x{}, unaltered per template [{}], {} variations searched, {:.1} s",
        image.width,
        image.height,
        each.join(", "),
        measurement.samples.len(),
        started.elapsed().as_secs_f64()
    );
    (measurement, line)
}

/// Runs the whole measurement. `reader` is used once, on the reference print.
pub fn run_folder(
    dir: &Path,
    reader: &dyn TextReader,
    progress: &mut dyn FnMut(&str),
) -> Result<Measurement, String> {
    if !dir.is_dir() {
        return Err(format!("{} is not a folder", dir.display()));
    }
    let mut references = Vec::new();
    for print in REFERENCE_PRINTS {
        let frame =
            read_screenshot(&dir.join(print)).map_err(|error| format!("{print}: {error}"))?;
        match reference(&frame, reader) {
            Ok(found) => {
                progress(&format!(
                    "  reference {print}: template {} x {} px, frame height {}",
                    found.template.width, found.template.height, found.frame_height
                ));
                references.push(found);
            }
            Err(error) => progress(&format!("  reference {print}: no template, {error}")),
        }
    }
    if references.is_empty() {
        return Err("no reference print gave a template".to_string());
    }
    let variations = catalogue(SEED, DEFAULT_COMBOS);
    progress(&format!(
        "  {} variations per print, seed {SEED}",
        variations.len()
    ));
    // The prints are searched in parallel, one per worker; the results are joined in the prints' order.
    let prints = prints(dir);
    let next = std::sync::atomic::AtomicUsize::new(0);
    let workers = std::thread::available_parallelism()
        .map_or(1, usize::from)
        .min(prints.len().max(1));
    let mut parts: Vec<(usize, Measurement, String)> = std::thread::scope(|scope| {
        let handles: Vec<_> = (0..workers)
            .map(|_| {
                scope.spawn(|| {
                    let mut done = Vec::new();
                    loop {
                        let index = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                        let Some((name, kind)) = prints.get(index) else {
                            break;
                        };
                        let (part, line) =
                            measure_print(dir, name, *kind, &references, &variations);
                        done.push((index, part, line));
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
    parts.sort_by_key(|(index, _, _)| *index);
    let mut measurement = Measurement::default();
    for (_, part, line) in parts {
        measurement.samples.extend(part.samples);
        measurement.unaltered.extend(part.unaltered);
        measurement.unsupported += part.unsupported;
        measurement.no_area += part.no_area;
        progress(&line);
    }
    Ok(measurement)
}

/// Bins of 0.05 from -1 to 1: bin `i` holds `[-1 + 0.05 i, -1 + 0.05 (i + 1))`, the last also holds 1.
pub const BINS: usize = 40;

pub fn bin_of(score: f32) -> usize {
    (((score.clamp(-1.0, 1.0) + 1.0) / 0.05).floor() as usize).min(BINS - 1)
}

pub fn histogram(scores: &[f32]) -> [usize; BINS] {
    let mut bins = [0; BINS];
    for score in scores {
        bins[bin_of(*score)] += 1;
    }
    bins
}

/// `p` in 0..=1, nearest rank; 0 for an empty list.
pub fn percentile(values: &[f64], p: f64) -> f64 {
    if values.is_empty() {
        return 0.0;
    }
    let mut sorted = values.to_vec();
    sorted.sort_by(f64::total_cmp);
    let rank = ((p * sorted.len() as f64).ceil() as usize).clamp(1, sorted.len());
    sorted[rank - 1]
}

/// `found / total` of a group of positives at `tau`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Rate {
    pub found: usize,
    pub total: usize,
}

impl Rate {
    fn text(&self) -> String {
        let percent = if self.total == 0 {
            0.0
        } else {
            100.0 * self.found as f64 / self.total as f64
        };
        format!("{} / {} ({percent:.1}%)", self.found, self.total)
    }
}

/// The figures of a measurement.
pub struct Summary<'a> {
    pub measurement: &'a Measurement,
    pub tau: f32,
    pub max_negative: Option<f32>,
}

impl<'a> Summary<'a> {
    pub fn new(measurement: &'a Measurement) -> Self {
        let max_negative = measurement
            .samples
            .iter()
            .filter(|s| s.kind == Kind::Negative)
            .map(|s| s.score)
            .max_by(f32::total_cmp);
        Summary {
            measurement,
            tau: max_negative.unwrap_or(0.0) + MARGIN,
            max_negative,
        }
    }

    fn scores(&self, kind: Kind) -> Vec<f32> {
        self.measurement
            .samples
            .iter()
            .filter(|s| s.kind == kind)
            .map(|s| s.score)
            .collect()
    }

    fn positives(&self) -> impl Iterator<Item = &Sample> {
        self.measurement
            .samples
            .iter()
            .filter(|s| s.kind == Kind::Positive)
    }

    fn rate(&self, keep: impl Fn(&Sample) -> bool) -> Rate {
        let mut rate = Rate::default();
        for sample in self.positives().filter(|s| keep(s)) {
            rate.total += 1;
            if sample.score >= self.tau {
                rate.found += 1;
            }
        }
        rate
    }

    pub fn overall(&self) -> Rate {
        self.rate(|_| true)
    }

    pub fn by_family(&self) -> BTreeMap<String, Rate> {
        let families: std::collections::BTreeSet<&str> =
            self.positives().map(|s| s.family.as_str()).collect();
        families
            .into_iter()
            .map(|f| (f.to_string(), self.rate(|s| s.family == f)))
            .collect()
    }

    /// `scale-720`..: the single variations of the scale family, by id.
    pub fn by_scale_height(&self) -> BTreeMap<String, Rate> {
        let ids: std::collections::BTreeSet<&str> = self
            .positives()
            .filter(|s| s.family == "scale")
            .map(|s| s.id.as_str())
            .collect();
        ids.into_iter()
            .map(|id| (id.to_string(), self.rate(|s| s.id == id)))
            .collect()
    }

    pub fn by_print(&self) -> BTreeMap<String, Rate> {
        let prints: std::collections::BTreeSet<&str> =
            self.positives().map(|s| s.print.as_str()).collect();
        prints
            .into_iter()
            .map(|p| (p.to_string(), self.rate(|s| s.print == p)))
            .collect()
    }

    /// Negatives at or above each fixed threshold, with the number of negatives.
    pub fn negatives_at(&self) -> Vec<(f32, usize)> {
        let negatives = self.scores(Kind::Negative);
        FIXED_THRESHOLDS
            .iter()
            .map(|t| (*t, negatives.iter().filter(|s| **s >= *t).count()))
            .collect()
    }

    pub fn times(&self) -> (f64, f64) {
        let millis: Vec<f64> = self.measurement.samples.iter().map(|s| s.millis).collect();
        (percentile(&millis, 0.5), percentile(&millis, 0.95))
    }

    pub fn markdown(&self) -> String {
        let m = self.measurement;
        let mut out = String::from("## Label by image comparison (x3, stage A)\n\n");
        let positives = self.scores(Kind::Positive);
        let negatives = self.scores(Kind::Negative);
        out += &format!(
            "Supported variations searched: {} positive, {} negative ({} unsupported-size left out, {} without a search area).\n\n",
            positives.len(),
            negatives.len(),
            m.unsupported,
            m.no_area
        );
        match self.max_negative {
            Some(max) => out += &format!("max negative score {max:.3}; tau = {:.3}\n\n", self.tau),
            None => out += "no negative print was found; tau = 0.020\n\n",
        }
        out += &format!("**found / positives: {}**\n\n", self.overall().text());
        out += "### Per family\n\n| family | found / positives |\n| --- | --- |\n";
        for (family, rate) in self.by_family() {
            out += &format!("| {family} | {} |\n", rate.text());
        }
        out += "\n### Scale family by height\n\n| variation | found / positives |\n| --- | --- |\n";
        for (id, rate) in self.by_scale_height() {
            out += &format!("| {id} | {} |\n", rate.text());
        }
        out += "\n### Per print\n\n| print | found / positives |\n| --- | --- |\n";
        for (print, rate) in self.by_print() {
            out += &format!("| {print} | {} |\n", rate.text());
        }
        out +=
            "\n### Negatives at or above a threshold\n\n| threshold | negatives |\n| --- | --- |\n";
        for (threshold, count) in self.negatives_at() {
            out += &format!("| {threshold:.1} | {count} / {} |\n", negatives.len());
        }
        let (median, p95) = self.times();
        out += &format!("\nSearch time: median {median:.1} ms, p95 {p95:.1} ms.\n");
        out += "\n### Histograms of the best score (bins of 0.05)\n\n| from | positives | negatives |\n| --- | --- | --- |\n";
        let (hp, hn) = (histogram(&positives), histogram(&negatives));
        for bin in 0..BINS {
            if hp[bin] + hn[bin] > 0 {
                out += &format!(
                    "| {:.2} | {} | {} |\n",
                    -1.0 + 0.05 * bin as f32,
                    hp[bin],
                    hn[bin]
                );
            }
        }
        out += "\n### Unaltered prints\n\n| print | kind | score |\n| --- | --- | --- |\n";
        for (print, kind, score) in &m.unaltered {
            let kind = if *kind == Kind::Positive {
                "positive"
            } else {
                "negative"
            };
            out += &format!("| {print} | {kind} | {score:.3} |\n");
        }
        out
    }

    pub fn json(&self) -> serde_json::Value {
        let rates = |map: BTreeMap<String, Rate>| -> serde_json::Value {
            map.into_iter()
                .map(|(k, r)| (k, serde_json::json!({ "found": r.found, "total": r.total })))
                .collect::<serde_json::Map<_, _>>()
                .into()
        };
        let (median, p95) = self.times();
        let overall = self.overall();
        serde_json::json!({
            "tau": self.tau,
            "max_negative": self.max_negative,
            "positives": self.scores(Kind::Positive).len(),
            "negatives": self.scores(Kind::Negative).len(),
            "unsupported": self.measurement.unsupported,
            "no_area": self.measurement.no_area,
            "found": overall.found,
            "found_of": overall.total,
            "by_family": rates(self.by_family()),
            "by_scale_height": rates(self.by_scale_height()),
            "by_print": rates(self.by_print()),
            "negatives_at": self.negatives_at().into_iter()
                .map(|(t, n)| serde_json::json!({ "threshold": t, "count": n })).collect::<Vec<_>>(),
            "histogram_positive": histogram(&self.scores(Kind::Positive)).to_vec(),
            "histogram_negative": histogram(&self.scores(Kind::Negative)).to_vec(),
            "time_ms": { "median": median, "p95": p95 },
            "unaltered": self.measurement.unaltered.iter().map(|(p, k, s)| serde_json::json!({
                "print": p,
                "kind": if *k == Kind::Positive { "positive" } else { "negative" },
                "score": s,
            })).collect::<Vec<_>>(),
        })
    }

    /// The lines of the log: the same figures, short.
    pub fn log_lines(&self) -> Vec<String> {
        let mut lines = vec![format!(
            "label-shadow: tau {:.3}, found / positives {}",
            self.tau,
            self.overall().text()
        )];
        for (family, rate) in self.by_family() {
            lines.push(format!("  {family}: {}", rate.text()));
        }
        for (id, rate) in self.by_scale_height() {
            lines.push(format!("  {id}: {}", rate.text()));
        }
        for (print, rate) in self.by_print() {
            lines.push(format!("  {print}: {}", rate.text()));
        }
        let negatives = self.scores(Kind::Negative).len();
        for (threshold, count) in self.negatives_at() {
            lines.push(format!(
                "  negatives >= {threshold:.1}: {count} / {negatives}"
            ));
        }
        let (median, p95) = self.times();
        lines.push(format!(
            "  search time: median {median:.1} ms, p95 {p95:.1} ms"
        ));
        for (print, kind, score) in &self.measurement.unaltered {
            let kind = if *kind == Kind::Positive {
                "positive"
            } else {
                "negative"
            };
            lines.push(format!("  unaltered {kind} {print}: {score:.3}"));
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

    fn sample(print: &str, kind: Kind, id: &str, family: &str, score: f32) -> Sample {
        Sample {
            print: print.to_string(),
            kind,
            id: id.to_string(),
            family: family.to_string(),
            score,
            millis: 10.0,
        }
    }

    fn measurement() -> Measurement {
        Measurement {
            samples: vec![
                sample("p1.png", Kind::Positive, "scale-720", "scale", 0.95),
                sample("p1.png", Kind::Positive, "blur-1", "blur", 0.40),
                sample("p2.png", Kind::Positive, "scale-720", "scale", 0.70),
                sample("n1.png", Kind::Negative, "scale-720", "scale", 0.55),
                sample("n1.png", Kind::Negative, "blur-1", "blur", 0.30),
            ],
            unaltered: vec![("p1.png".to_string(), Kind::Positive, 1.0)],
            unsupported: 2,
            no_area: 0,
        }
    }

    #[test]
    fn tau_is_the_best_negative_plus_the_margin_and_found_counts_positives_at_it() {
        let m = measurement();
        let summary = Summary::new(&m);
        assert!((summary.tau - 0.57).abs() < 1e-6);
        assert_eq!(summary.overall(), Rate { found: 2, total: 3 });
        assert_eq!(summary.by_family()["scale"], Rate { found: 2, total: 2 });
        assert_eq!(summary.by_family()["blur"], Rate { found: 0, total: 1 });
        assert_eq!(
            summary.by_scale_height()["scale-720"],
            Rate { found: 2, total: 2 }
        );
        assert_eq!(summary.by_print()["p1.png"], Rate { found: 1, total: 2 });
        assert_eq!(summary.negatives_at()[0], (0.5, 1));
        assert_eq!(summary.negatives_at()[1], (0.6, 0));
    }

    #[test]
    fn the_report_holds_counts_and_names_only() {
        let m = measurement();
        let summary = Summary::new(&m);
        let markdown = summary.markdown();
        assert!(markdown.contains("found / positives: 2 / 3 (66.7%)"));
        assert!(markdown.contains("| p1.png | positive | 1.000 |"));
        let json = summary.json();
        assert_eq!(json["found"], 2);
        assert_eq!(json["histogram_positive"].as_array().unwrap().len(), BINS);
        assert!(summary.log_lines().iter().any(|l| l.contains("tau 0.570")));
    }

    #[test]
    fn bins_percentiles_and_kinds() {
        assert_eq!(bin_of(-1.0), 0);
        assert_eq!(bin_of(1.0), BINS - 1);
        assert_eq!(bin_of(0.0), 20);
        assert_eq!(bin_of(0.97), 39);
        assert_eq!(percentile(&[], 0.5), 0.0);
        assert_eq!(percentile(&[1.0, 2.0, 3.0, 4.0], 0.5), 2.0);
        assert_eq!(percentile(&[1.0, 2.0, 3.0, 4.0], 0.95), 4.0);
        assert_eq!(kind_of("maintainer-party-masked.png"), Some(Kind::Positive));
        assert_eq!(
            kind_of("maintainer-select-screen.png"),
            Some(Kind::Negative)
        );
        assert_eq!(kind_of("maintainer-gamesearch-a.png"), Some(Kind::Negative));
        assert_eq!(kind_of("maintainer-party-masked.txt"), None);
        assert_eq!(kind_of("maintainer-chat-x.png"), None);
    }

    #[test]
    fn the_arguments() {
        let args: Vec<String> = [
            "--label-shadow",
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
        assert!(parse_args(&["--label-shadow".to_string()]).is_err());
        assert!(parse_args(&["--nope".to_string(), "d".to_string()]).is_err());
    }
}
