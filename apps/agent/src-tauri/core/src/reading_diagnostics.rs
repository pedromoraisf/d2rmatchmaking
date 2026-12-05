//! What the OCR engine saw, on a span (ARR-02, ARR-03, ARR-04; ADR 042). `DiagnosingReader` wraps the `TextReader` of the
//! composition root and, for each call, opens a child span `agent.vision.ocr` of the look that asked: the area searched, the
//! enlargements asked, how many lines came back, where they sit and how tall they are, their shapes and nearest vocabulary
//! tags, and the words that equal the vocabulary. The text of a line leaves only as a vocabulary word or a generated game
//! name (`line_diagnosis::public_text`); raw lines and the shape of every line go on the span in the full tier only. What the
//! wrapped reader returns is returned unchanged. No pixel is read or recorded.

use std::sync::Arc;
use std::time::Instant;

use d2rmm_agent_domain::language::LanguagePack;
use d2rmm_agent_domain::line_diagnosis::{area_name, nearest_tag, public_text, shape};
use d2rmm_agent_domain::vision::{ReadText, Region, TextLine};
use tracing::Span;

use crate::detail::{full_tier, ocr_span, record_duration, record_ocr_full};
use crate::ports::{ReadError, Rgba, TextReader};

/// The most lines a span describes: the longest `agent.vision.ocr` span stays bounded (ARR-02).
pub const MAX_LINES: usize = 40;

/// The longest shape one line sends, in characters: the sanitizer drops a list whose shape is longer (`ocr_values`).
const MAX_SHAPE_CHARS: usize = 32;

/// The shape of a line, cut at `MAX_SHAPE_CHARS`.
fn bounded_shape(text: &str) -> String {
    shape(text).chars().take(MAX_SHAPE_CHARS).collect()
}

/// A line the engine returned: its text and, when the reader knows it, where it sits in the frame.
struct Seen {
    text: String,
    region: Option<Region>,
}

/// What a call's lines come to, as the span's values. Built from the first `MAX_LINES` lines.
struct Summary {
    lines: usize,
    boxes: String,
    heights: String,
    shapes: String,
    shapes_all: String,
    nearest: String,
    words: String,
    text: String,
}

fn summarize(seen: &[Seen], pack: &LanguagePack) -> Summary {
    let mut boxes = Vec::new();
    let mut heights = Vec::new();
    let mut shapes = Vec::new();
    let mut shapes_all = Vec::new();
    let mut nearest = Vec::new();
    let mut words = Vec::new();
    let mut text = Vec::new();
    for line in seen.iter().take(MAX_LINES) {
        if let Some(region) = line.region {
            boxes.push(format!(
                "{},{},{},{}",
                region.x, region.y, region.width, region.height
            ));
            heights.push(region.height.to_string());
        }
        let close = nearest_tag(&line.text, pack);
        let public = public_text(&line.text, pack);
        nearest.push(close.map_or_else(
            || "-".to_string(),
            |near| format!("{}/{}", near.tag, near.distance),
        ));
        // The shape of a line goes to production only when the line is game-written text: matched against an expected label,
        // or a generated name. The shape of any other line is staging only (ADR 037).
        let game_written = public.is_some() || close.is_some_and(|near| near.matched);
        shapes.push(if game_written {
            bounded_shape(&line.text)
        } else {
            "-".to_string()
        });
        shapes_all.push(bounded_shape(&line.text));
        words.extend(public);
        text.push(line.text.clone());
    }
    Summary {
        lines: seen.len(),
        boxes: boxes.join(";"),
        heights: heights.join(","),
        shapes: shapes.join("|"),
        shapes_all: shapes_all.join("|"),
        nearest: nearest.join(","),
        words: words.join("|"),
        text: text.join("|"),
    }
}

/// A `TextReader` that describes each call on an `agent.vision.ocr` span and returns what the wrapped reader returned.
pub struct DiagnosingReader<R> {
    inner: R,
    pack: Arc<LanguagePack>,
    /// Whether this process runs the full tier (staging, preview), which alone may carry raw lines and every line's shape.
    full: bool,
}

impl<R: TextReader> DiagnosingReader<R> {
    /// Wraps `inner`; `pack` holds the words the lines are compared with.
    pub fn new(inner: R, pack: Arc<LanguagePack>) -> Self {
        Self::with_tier(inner, pack, full_tier())
    }

    /// `new` for a given tier, whatever the process runs.
    pub fn with_tier(inner: R, pack: Arc<LanguagePack>, full: bool) -> Self {
        Self { inner, pack, full }
    }

    /// Opens the span of a call: the area asked and the enlargements it asks for (`variants` of them, or the first only).
    fn open(&self, image: &Rgba, region: Region, all_variants: bool) -> Span {
        let span = ocr_span();
        if span.is_disabled() {
            return span;
        }
        let asked: Vec<(u32, &'static str)> = if all_variants {
            self.inner.enlargements(image)
        } else {
            self.inner.single_enlargement(image).into_iter().collect()
        };
        span.record("ocr.area", area_name(region, image.width, image.height));
        span.record(
            "ocr.area.box",
            format!(
                "{},{},{},{}",
                region.x, region.y, region.width, region.height
            ),
        );
        if !asked.is_empty() {
            let scales: Vec<String> = asked.iter().map(|(scale, _)| scale.to_string()).collect();
            let filters: Vec<&str> = asked.iter().map(|(_, filter)| *filter).collect();
            span.record("ocr.scale", scales.join(","));
            span.record("ocr.filter", filters.join(","));
        }
        span
    }

    /// Records what the lines came to and how long the call took, then leaves the span.
    fn close(&self, span: &Span, seen: &[Seen], started: Instant) {
        if span.is_disabled() {
            return;
        }
        let summary = summarize(seen, &self.pack);
        span.record(
            "ocr.lines",
            i64::try_from(summary.lines).unwrap_or(i64::MAX),
        );
        for (key, value) in [
            ("ocr.line.boxes", &summary.boxes),
            ("ocr.line.heights", &summary.heights),
            ("ocr.line.shapes", &summary.shapes),
            ("ocr.nearest", &summary.nearest),
            ("ocr.words", &summary.words),
        ] {
            if !value.is_empty() {
                span.record(key, value.as_str());
            }
        }
        record_ocr_full(span, self.full, || {
            (summary.shapes_all.clone(), summary.text.clone())
        });
        record_duration(span, started.elapsed());
    }
}

fn seen_lines(lines: &[TextLine]) -> Vec<Seen> {
    lines
        .iter()
        .map(|line| Seen {
            text: line.text.clone(),
            region: Some(line.region),
        })
        .collect()
}

fn seen_text(text: &str) -> Vec<Seen> {
    text.lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(|line| Seen {
            text: line.to_string(),
            region: None,
        })
        .collect()
}

impl<R: TextReader> TextReader for DiagnosingReader<R> {
    fn read(&self, image: &Rgba, region: Region) -> Result<ReadText, ReadError> {
        let span = self.open(image, region, false);
        let started = Instant::now();
        let read = {
            let _entered = span.enter();
            self.inner.read(image, region)
        };
        let seen = read
            .as_ref()
            .map(|read| seen_text(&read.text))
            .unwrap_or_default();
        self.close(&span, &seen, started);
        read
    }

    fn read_variants(&self, image: &Rgba, region: Region) -> Vec<ReadText> {
        let span = self.open(image, region, true);
        let started = Instant::now();
        let reads = {
            let _entered = span.enter();
            self.inner.read_variants(image, region)
        };
        let seen = reads
            .first()
            .map(|read| seen_text(&read.text))
            .unwrap_or_default();
        self.close(&span, &seen, started);
        reads
    }

    fn read_lines(&self, image: &Rgba, region: Region) -> Vec<TextLine> {
        let span = self.open(image, region, false);
        let started = Instant::now();
        let lines = {
            let _entered = span.enter();
            self.inner.read_lines(image, region)
        };
        self.close(&span, &seen_lines(&lines), started);
        lines
    }

    fn read_line_variants(&self, image: &Rgba, region: Region) -> Vec<Vec<TextLine>> {
        let span = self.open(image, region, true);
        let started = Instant::now();
        let variants = {
            let _entered = span.enter();
            self.inner.read_line_variants(image, region)
        };
        let seen = variants
            .first()
            .map(|lines| seen_lines(lines))
            .unwrap_or_default();
        self.close(&span, &seen, started);
        variants
    }

    fn enlargements(&self, image: &Rgba) -> Vec<(u32, &'static str)> {
        self.inner.enlargements(image)
    }

    fn single_enlargement(&self, image: &Rgba) -> Option<(u32, &'static str)> {
        self.inner.single_enlargement(image)
    }
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, Mutex};

    use d2rmm_agent_domain::language::LanguagePack;
    use d2rmm_agent_domain::vision::{ReadText, Region, TextLine};

    use super::{DiagnosingReader, MAX_LINES};
    use crate::event_probe::{EventProbe, Recorded};
    use crate::ports::{ReadError, Rgba, TextReader};

    /// A reader that answers as told and counts its calls.
    struct Fake {
        lines: Vec<TextLine>,
        calls: Mutex<usize>,
    }

    fn line(text: &str, y: u32) -> TextLine {
        TextLine {
            text: text.to_string(),
            region: Region {
                x: 1544,
                y,
                width: 120,
                height: 14,
            },
        }
    }

    fn fake(lines: Vec<TextLine>) -> Fake {
        Fake {
            lines,
            calls: Mutex::new(0),
        }
    }

    impl TextReader for Fake {
        fn read(&self, _image: &Rgba, _region: Region) -> Result<ReadText, ReadError> {
            *self.calls.lock().expect("calls") += 1;
            let text = self
                .lines
                .iter()
                .map(|line| line.text.as_str())
                .collect::<Vec<_>>()
                .join("\n");
            Ok(ReadText {
                text,
                confidence: 1.0,
            })
        }

        fn read_lines(&self, _image: &Rgba, _region: Region) -> Vec<TextLine> {
            *self.calls.lock().expect("calls") += 1;
            self.lines.clone()
        }

        fn enlargements(&self, _image: &Rgba) -> Vec<(u32, &'static str)> {
            vec![(3, "nearest"), (3, "bilinear"), (4, "nearest")]
        }

        fn single_enlargement(&self, _image: &Rgba) -> Option<(u32, &'static str)> {
            Some((5, "nearest"))
        }
    }

    fn frame() -> Rgba {
        Rgba {
            width: 1280,
            height: 720,
            pixels: vec![0; 1280 * 720 * 4],
        }
    }

    fn area() -> Region {
        Region {
            x: 1500,
            y: 90,
            width: 300,
            height: 400,
        }
    }

    fn reader(lines: Vec<TextLine>, full: bool) -> DiagnosingReader<Fake> {
        DiagnosingReader::with_tier(fake(lines), Arc::new(LanguagePack::english()), full)
    }

    fn ocr_span(probe: &EventProbe) -> Recorded {
        let mut spans: Vec<Recorded> = probe
            .spans()
            .into_iter()
            .filter(|span| span.message == "agent.vision.ocr")
            .collect();
        assert_eq!(spans.len(), 1, "one span per call");
        spans.remove(0)
    }

    fn lines() -> Vec<TextLine> {
        vec![
            line("Create Nsw", 700),
            line("Xx_Alice_xX", 720),
            line("mmbaalh-19", 740),
        ]
    }

    #[test]
    fn what_the_wrapped_reader_returns_is_returned_unchanged() {
        let wrapped = reader(lines(), true);
        let probe = EventProbe::default();
        let _guard = probe.install();
        assert_eq!(wrapped.read_lines(&frame(), area()), lines());
        assert_eq!(
            wrapped.read(&frame(), area()).expect("reads").text,
            "Create Nsw\nXx_Alice_xX\nmmbaalh-19"
        );
        assert_eq!(*wrapped.inner.calls.lock().expect("calls"), 2);
    }

    #[test]
    fn a_call_is_one_child_span_with_the_area_the_factors_and_the_geometry() {
        let wrapped = reader(lines(), false);
        let probe = EventProbe::default();
        let _guard = probe.install();
        wrapped.read_lines(&frame(), area());
        let fields = ocr_span(&probe).fields;
        assert_eq!(fields["ocr.area"], "\"other\"");
        assert_eq!(fields["ocr.area.box"], "\"1500,90,300,400\"");
        assert_eq!(
            fields["ocr.scale"], "\"5\"",
            "a single read says its own factor, not the first variant's"
        );
        assert_eq!(fields["ocr.filter"], "\"nearest\"");
        assert_eq!(fields["ocr.lines"], "3");
        assert_eq!(
            fields["ocr.line.boxes"],
            "\"1544,700,120,14;1544,720,120,14;1544,740,120,14\""
        );
        assert_eq!(fields["ocr.line.heights"], "\"14,14,14\"");
        assert!(fields.contains_key("d2r.step.duration_ms"));
    }

    #[test]
    fn a_variant_call_reports_every_factor_it_asks() {
        let wrapped = reader(lines(), false);
        let probe = EventProbe::default();
        let _guard = probe.install();
        wrapped.read_variants(&frame(), area());
        let fields = ocr_span(&probe).fields;
        assert_eq!(fields["ocr.scale"], "\"3,3,4\"");
        assert_eq!(fields["ocr.filter"], "\"nearest,bilinear,nearest\"");
    }

    #[test]
    fn production_carries_the_shape_only_of_game_written_lines_and_never_the_raw_text() {
        let wrapped = reader(lines(), false);
        let probe = EventProbe::default();
        let _guard = probe.install();
        wrapped.read_lines(&frame(), area());
        let fields = ocr_span(&probe).fields;
        assert_eq!(fields["ocr.line.shapes"], "\"Aaaaaa Aaa|-|aaaaaaa_99\"");
        assert!(fields["ocr.nearest"].starts_with("\"create-new/1,"));
        assert_eq!(fields["ocr.words"], "\"mmbaalh-19\"");
        assert!(!fields.contains_key("ocr.line.shapes.all"));
        assert!(!fields.contains_key("d2r.ocr.text"));
        let everything = format!("{fields:?}");
        assert!(!everything.contains("Alice"), "no name in production");
    }

    #[test]
    fn the_full_tier_adds_every_shape_and_the_raw_lines() {
        let wrapped = reader(lines(), true);
        let probe = EventProbe::default();
        let _guard = probe.install();
        wrapped.read_lines(&frame(), area());
        let fields = ocr_span(&probe).fields;
        assert_eq!(
            fields["ocr.line.shapes.all"],
            "\"Aaaaaa Aaa|Aa_Aaaaa_aA|aaaaaaa_99\""
        );
        assert_eq!(
            fields["d2r.ocr.text"],
            "\"Create Nsw|Xx_Alice_xX|mmbaalh-19\""
        );
    }

    #[test]
    fn a_vocabulary_word_is_sent_as_the_packs_own_spelling() {
        let wrapped = reader(vec![line("  CREATE   new ", 700)], false);
        let probe = EventProbe::default();
        let _guard = probe.install();
        wrapped.read_lines(&frame(), area());
        assert_eq!(ocr_span(&probe).fields["ocr.words"], "\"Create New\"");
    }

    #[test]
    fn a_long_line_sends_a_shape_of_at_most_thirty_two_characters() {
        let long = "Create New ".repeat(10);
        let wrapped = reader(vec![line(long.trim(), 700)], true);
        let probe = EventProbe::default();
        let _guard = probe.install();
        wrapped.read_lines(&frame(), area());
        let all = &ocr_span(&probe).fields["ocr.line.shapes.all"];
        assert_eq!(all.trim_matches('"').chars().count(), 32);
    }

    #[test]
    fn no_more_than_forty_lines_are_described() {
        let many: Vec<TextLine> = (0..60).map(|index| line("Party", 10 + index)).collect();
        let wrapped = reader(many, false);
        let probe = EventProbe::default();
        let _guard = probe.install();
        wrapped.read_lines(&frame(), area());
        let fields = ocr_span(&probe).fields;
        assert_eq!(fields["ocr.lines"], "60", "the count is the whole");
        assert_eq!(
            fields["ocr.line.heights"].matches(',').count() + 1,
            MAX_LINES
        );
    }

    #[test]
    fn a_read_that_gives_no_line_still_says_so() {
        let wrapped = reader(Vec::new(), false);
        let probe = EventProbe::default();
        let _guard = probe.install();
        wrapped.read_lines(&frame(), area());
        let fields = ocr_span(&probe).fields;
        assert_eq!(fields["ocr.lines"], "0");
        assert!(!fields.contains_key("ocr.line.boxes"));
    }
}
