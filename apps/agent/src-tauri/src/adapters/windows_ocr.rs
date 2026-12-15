//! The Windows OCR reader (design.md § Vision and fusion; AGS-16, AGS-20). The engine is fixed to en-US. The crop is
//! copied into an in-process bitmap and read there, so no image and no text leaves the process. The WinRT calls are
//! safe wrappers; this file is one of the two that may allow unsafe code (ADR 010 policy).
#![allow(unsafe_code)]

use d2rmm_agent_core::ports::{ReadError, Rgba, TextReader};
use d2rmm_agent_domain::vision::{ReadText, Region, TextLine};
use windows::Globalization::Language;
use windows::Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap};
use windows::Media::Ocr::OcrEngine;
use windows::Storage::Streams::DataWriter;

use crate::adapters::ocr_pixels::{
    Upscale, fit_scale, frame_region_of_boxes, padded_region, single_variant, upscaled_bgra,
    variant_plan,
};

/// The scale a region is read at: bilinear, 3×, so the Party panel's text (about 12 px high) reaches the size the
/// engine reads. A decision of the agent-game-name feature, pinned by the maintainer's screenshots (windows test); T11's
/// bilinear blur lost the drawn fixtures' text in CI, so production stays nearest (T14).
const OCR_SCALE: u32 = 3;
const OCR_FILTER: Upscale = Upscale::Nearest;

/// The other ways the agent reads a region besides nearest 3x (characters-reading T21). The engine's text is noisy and the
/// ways err differently on the maintainer's real screenshots (`ocr-real`, 2026-11-11): the Game Name field matches only in
/// bilinear 3x; the popup's "Normal" reads only in bilinear 4x; a card name's two agreeing readings only at 4x or 5x. The
/// set is the six combinations of nearest and bilinear at 3x, 4x and 5x (T24: a name settles on two agreeing readings).
const EXTRA_VARIANTS: [(u32, Upscale); 5] = [
    (3, Upscale::Bilinear),
    (4, Upscale::Nearest),
    (4, Upscale::Bilinear),
    (5, Upscale::Nearest),
    (5, Upscale::Bilinear),
];

/// The one language the reader reads. The automap's game name is Latin text in English.
const LANGUAGE: &str = "en-US";

/// The Windows OCR engine for `en-US`. `new` fails when the engine is not installed; it never falls back to another.
pub struct WindowsOcr {
    engine: OcrEngine,
    scale: u32,
    filter: Upscale,
    /// The other ways `read_variants` reads a region besides `scale` and `filter`.
    extra: Vec<(u32, Upscale)>,
    /// True for the agent's reader: a single reading (`read`, `read_lines`) is at the factor of the frame's height
    /// (`single_variant`, ARR-01) and the variants are `variant_plan`, the same six at every height. False for the `ocr-check`
    /// comparison readers, which read at the one scale they were made with.
    follows_frame: bool,
    /// `OcrEngine::MaxImageDimension()`, read once: no enlarged bitmap is wider or taller than this (T17).
    max_dimension: u32,
}

impl WindowsOcr {
    /// The agent's reader: the legacy six variants (3x, 4x, 5x, nearest and bilinear) at every height, and for a single reading
    /// a factor that grows as the frame gets shorter (ARR-01).
    pub fn new() -> Result<Self, ReadError> {
        let mut ocr = Self::with_upscale(OCR_SCALE, OCR_FILTER)?;
        ocr.extra = EXTRA_VARIANTS.to_vec();
        ocr.follows_frame = true;
        Ok(ocr)
    }

    /// The variants of a read, in order: `variant_plan` for the agent's reader, the one scale and filter the reader
    /// was made with, then its extras, otherwise.
    fn plan(&self) -> Vec<(u32, Upscale)> {
        if self.follows_frame {
            return variant_plan();
        }
        std::iter::once((self.scale, self.filter))
            .chain(self.extra.iter().copied())
            .collect()
    }

    /// What `read` and `read_lines` ask for: the agent's reader reads at the larger factor of a small frame (ARR-01), the
    /// others at the one scale they were made with. The variants (`plan`) keep their own order.
    fn first(&self, image: &Rgba) -> (u32, Upscale) {
        if self.follows_frame {
            return single_variant(image.height);
        }
        self.plan()[0]
    }

    /// The engine reading at another scale and filter: the `ocr-check` comparison only; the agent uses `new`.
    pub fn with_upscale(scale: u32, filter: Upscale) -> Result<Self, ReadError> {
        // Throwaway language experiment (never merged): D2RMM_OCR_LANG picks the engine's language, en-US when unset.
        let tag = std::env::var("D2RMM_OCR_LANG").unwrap_or_else(|_| LANGUAGE.to_string());
        let language = Language::CreateLanguage(&tag.as_str().into())
            .map_err(|_| ReadError::EngineUnavailable)?;
        let engine = OcrEngine::TryCreateFromLanguage(&language)
            .map_err(|_| ReadError::EngineUnavailable)?;
        // The engine's documented minimum maximum is 2600 px, used if it cannot say.
        let max_dimension = OcrEngine::MaxImageDimension().unwrap_or(2600);
        Ok(Self {
            engine,
            scale,
            filter,
            extra: Vec::new(),
            follows_frame: false,
            max_dimension,
        })
    }

    /// The text of the region read at `scale` and `filter`.
    fn read_at(
        &self,
        image: &Rgba,
        region: Region,
        scale: u32,
        filter: Upscale,
    ) -> Result<ReadText, ReadError> {
        let (bitmap, _) = crop_to_bitmap(image, region, scale, filter, self.max_dimension)?;
        let result = self
            .engine
            .RecognizeAsync(&bitmap)
            .and_then(|operation| operation.join())
            .map_err(|_| ReadError::Failed)?;
        let text = result.Text().map_err(|_| ReadError::Failed)?.to_string();
        let confidence = if text.trim().is_empty() { 0.0 } else { 1.0 };
        Ok(ReadText { text, confidence })
    }

    /// The lines of the region read at `scale` and `filter`: one per OCR line, placed in the frame by the union of its words'
    /// boxes (the engine measures them in the padded, enlarged crop it read).
    fn lines_at(
        &self,
        image: &Rgba,
        region: Region,
        scale: u32,
        filter: Upscale,
    ) -> Result<Vec<TextLine>, ReadError> {
        // The scale the crop was really read at: lowered when the wanted one would exceed the engine's maximum.
        let (bitmap, scale) = crop_to_bitmap(image, region, scale, filter, self.max_dimension)?;
        let result = self
            .engine
            .RecognizeAsync(&bitmap)
            .and_then(|operation| operation.join())
            .map_err(|_| ReadError::Failed)?;
        let crop = padded_region(region, image.width, image.height, OCR_PAD_X, 0);
        let mut lines = Vec::new();
        for line in result.Lines().map_err(|_| ReadError::Failed)? {
            let text = line.Text().map_err(|_| ReadError::Failed)?.to_string();
            let mut boxes = Vec::new();
            for word in line.Words().map_err(|_| ReadError::Failed)? {
                let rect = word.BoundingRect().map_err(|_| ReadError::Failed)?;
                boxes.push((rect.X, rect.Y, rect.Width, rect.Height));
            }
            if text.trim().is_empty() {
                continue;
            }
            if let Some(found) = frame_region_of_boxes(crop, scale, &boxes) {
                lines.push(TextLine {
                    text,
                    region: found,
                });
            }
        }
        Ok(lines)
    }
}

impl TextReader for WindowsOcr {
    fn read(&self, image: &Rgba, region: Region) -> Result<ReadText, ReadError> {
        let (scale, filter) = self.first(image);
        self.read_at(image, region, scale, filter)
    }

    fn read_lines(&self, image: &Rgba, region: Region) -> Vec<TextLine> {
        let (scale, filter) = self.first(image);
        self.lines_at(image, region, scale, filter)
            .unwrap_or_default()
    }

    /// The factor and filter of each variant of a read of `image`, in reading order (ARR-02), before the engine's size limit.
    fn enlargements(&self, _image: &Rgba) -> Vec<(u32, &'static str)> {
        self.plan().into_iter().map(fixed_word).collect()
    }

    /// The factor and filter of a single reading of `image` (ARR-02), before the engine's size limit.
    fn single_enlargement(&self, image: &Rgba) -> Option<(u32, &'static str)> {
        Some(fixed_word(self.first(image)))
    }

    /// The lines of the region read at each variant, in the legacy order (3x nearest first, whatever the frame's height: the
    /// cards' boxes come from the first variant that found them, `anchors::find_cards_in_variants`); a variant that fails is
    /// left out.
    fn read_line_variants(&self, image: &Rgba, region: Region) -> Vec<Vec<TextLine>> {
        self.plan()
            .into_iter()
            .filter_map(|(scale, filter)| self.lines_at(image, region, scale, filter).ok())
            .collect()
    }

    /// The region read at each variant, in the legacy order; a variant that fails is left out.
    fn read_variants(&self, image: &Rgba, region: Region) -> Vec<ReadText> {
        self.plan()
            .into_iter()
            .filter_map(|(scale, filter)| self.read_at(image, region, scale, filter).ok())
            .collect()
    }
}

/// A scale and filter as the telemetry spells them: the factor and the filter's fixed word.
fn fixed_word((scale, filter): (u32, Upscale)) -> (u32, &'static str) {
    let word = match filter {
        Upscale::Nearest => "nearest",
        Upscale::Bilinear => "bilinear",
    };
    (scale, word)
}

/// The readings `ocr-check` prints for every region, labelled: nearest and bilinear, at 2× to 5× (T14, T21). They only
/// feed the diagnostics; the verdict is the production reader's. A variant whose engine cannot be created is left out.
pub fn comparison_readers() -> Vec<(String, std::sync::Arc<dyn TextReader + Send + Sync>)> {
    let mut readers: Vec<(String, std::sync::Arc<dyn TextReader + Send + Sync>)> = Vec::new();
    for (filter, name) in [
        (Upscale::Nearest, "nearest"),
        (Upscale::Bilinear, "bilinear"),
    ] {
        for scale in [2, 3, 4, 5] {
            if let Ok(reader) = WindowsOcr::with_upscale(scale, filter) {
                readers.push((format!("{name} {scale}x"), std::sync::Arc::new(reader)));
            }
        }
    }
    readers
}

/// The frame's background kept beside each region, in pixels: the engine drops text that touches the crop's left or right
/// edge (T9). Rows are not padded: a crop that reaches the next row reads that row's text too.
const OCR_PAD_X: u32 = 16;

/// Copies the region with its background margin, scaled up by `scale`, into a BGRA8 software bitmap (`ocr_pixels`). The
/// scale is lowered to the largest whole one that keeps the bitmap within `max_dimension` (`fit_scale`); it fails only when
/// even 1x exceeds it. Returns the bitmap and the scale it was made at.
fn crop_to_bitmap(
    image: &Rgba,
    region: Region,
    scale: u32,
    filter: Upscale,
    max_dimension: u32,
) -> Result<(SoftwareBitmap, u32), ReadError> {
    let region = padded_region(region, image.width, image.height, OCR_PAD_X, 0);
    let scale =
        fit_scale(region.width, region.height, scale, max_dimension).ok_or(ReadError::Failed)?;
    let bgra = upscaled_bgra(image, region, scale, filter).ok_or(ReadError::Failed)?;
    // A region is checked against the frame before scaling; the scaled sizes are still checked, so a size that
    // overflows `u32` fails the read instead of wrapping.
    let width = region.width.checked_mul(scale).ok_or(ReadError::Failed)?;
    let height = region.height.checked_mul(scale).ok_or(ReadError::Failed)?;
    let bitmap = SoftwareBitmap::Create(
        BitmapPixelFormat::Bgra8,
        i32::try_from(width).map_err(|_| ReadError::Failed)?,
        i32::try_from(height).map_err(|_| ReadError::Failed)?,
    )
    .map_err(|_| ReadError::Failed)?;
    let writer = DataWriter::new().map_err(|_| ReadError::Failed)?;
    writer.WriteBytes(&bgra).map_err(|_| ReadError::Failed)?;
    let buffer = writer.DetachBuffer().map_err(|_| ReadError::Failed)?;
    bitmap
        .CopyFromBuffer(&buffer)
        .map_err(|_| ReadError::Failed)?;
    Ok((bitmap, scale))
}

#[cfg(test)]
mod tests {
    use std::path::Path;
    use std::sync::Arc;

    use d2rmm_agent_core::ports::{Rgba, TextReader};
    use d2rmm_agent_core::read_frame::read_game_name;
    use d2rmm_agent_domain::game_name_match::FieldRead;

    use super::{EXTRA_VARIANTS, OCR_FILTER, OCR_SCALE, WindowsOcr, comparison_readers};
    use crate::adapters::ocr_pixels::Upscale;
    use crate::ocr_check::{check_folder, check_party, decode_png};

    // What only the drawn-fixture OCR tests use (characters-reading T32).
    #[cfg(feature = "drawn-fixtures-ocr")]
    use crate::ocr_check::{Card, MAINTAINER_CARDS, check_screen};
    #[cfg(feature = "drawn-fixtures-ocr")]
    use d2rmm_agent_core::messages::FrameReading;
    #[cfg(feature = "drawn-fixtures-ocr")]
    use d2rmm_agent_core::ports::FrameReader;
    #[cfg(feature = "drawn-fixtures-ocr")]
    use d2rmm_agent_core::screen_reader::ScreenReader;
    #[cfg(feature = "drawn-fixtures-ocr")]
    use d2rmm_agent_domain::characters::{Class, Difficulty, Title};
    #[cfg(feature = "drawn-fixtures-ocr")]
    use d2rmm_agent_domain::language::LanguagePack;
    #[cfg(feature = "drawn-fixtures-ocr")]
    use d2rmm_agent_domain::layout::{ScreenRegion, screen_region};
    #[cfg(feature = "drawn-fixtures-ocr")]
    use d2rmm_agent_domain::presence::Screen;

    /// ARR-01 (T1): today's enlargement, pinned before the factor follows the frame. The reader asks nearest 3x first, then
    /// bilinear 3x, then 4x and 5x of both filters, in that order; frames of 1033 to 1080 px keep this exact list.
    #[test]
    fn the_reader_asks_nearest_3x_then_bilinear_3x_then_4x_and_5x_of_both() {
        let asked: Vec<(u32, Upscale)> = std::iter::once((OCR_SCALE, OCR_FILTER))
            .chain(EXTRA_VARIANTS)
            .collect();
        assert_eq!(
            asked,
            vec![
                (3, Upscale::Nearest),
                (3, Upscale::Bilinear),
                (4, Upscale::Nearest),
                (4, Upscale::Bilinear),
                (5, Upscale::Nearest),
                (5, Upscale::Bilinear),
            ]
        );
    }

    /// The committed F0 reference image (AD-047), decoded to RGBA8.
    fn reference_image() -> Rgba {
        decode_png(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../fixtures/automap-game-name.png"
        ))
    }

    /// Fails, rather than skips, without the en-US engine.
    fn engine() -> WindowsOcr {
        WindowsOcr::new().expect(
            "the en-US Windows OCR engine is installed (this test fails, it never skips, without it)",
        )
    }

    /// Reads a committed character fixture (`fixtures/characters`) with the screen reader and the en-US engine.
    #[cfg(feature = "drawn-fixtures-ocr")]
    fn read_character(reader: &ScreenReader, name: &str) -> FrameReading {
        let image = decode_png(&format!(
            "{}/../fixtures/characters/{name}",
            env!("CARGO_MANIFEST_DIR")
        ));
        reader.read(&image)
    }

    /// Prints what the engine reads of each marker, popup and first-card region of a drawn fixture, with the region's box
    /// (T9 diagnostic). The CI log shows which region reads nothing, and what the engine returned for it.
    #[cfg(feature = "drawn-fixtures-ocr")]
    fn print_marker_regions(engine: &WindowsOcr, name: &str) {
        let image = decode_png(&format!(
            "{}/../fixtures/characters/{name}",
            env!("CARGO_MANIFEST_DIR")
        ));
        let regions = [
            ScreenRegion::CreateNew,
            ScreenRegion::Life,
            ScreenRegion::AreaDifficulty,
            ScreenRegion::SelectDifficulty,
            ScreenRegion::PopupNormal,
            ScreenRegion::PopupNightmare,
            ScreenRegion::PopupHell,
            ScreenRegion::CardTitle(0),
            ScreenRegion::CardName(0),
            ScreenRegion::CardLevel(0),
        ];
        for region in regions {
            let Some(area) = screen_region(region, image.width, image.height) else {
                println!(
                    "{name} {region:?}: no region in {}x{}",
                    image.width, image.height
                );
                continue;
            };
            let text = match engine.read(&image, area) {
                Ok(read) => format!("{:?}", read.text),
                Err(_) => "the engine failed".to_string(),
            };
            println!(
                "{name} {region:?} box {}x{} at {},{} in {}x{}: {text}",
                area.width, area.height, area.x, area.y, image.width, image.height
            );
        }
    }

    /// The character fixtures xtask draws (CHR-04, CHR-06, CHR-08, CHR-18): every screen, read with the en-US engine. The
    /// selection screen's cards, the popup's difficulties, the in-game and automap markers and the unknown menu. Every
    /// fixture is read before the test fails, so one run shows every mismatch.
    #[test]
    #[cfg(feature = "drawn-fixtures-ocr")]
    fn ocr_reads_the_drawn_character_fixtures() {
        let engine = Arc::new(engine());
        for name in [
            "select-normal.png",
            "select-titles.png",
            "select-full.png",
            "select-difficulty.png",
            "select-difficulty-dimmed.png",
            "in-game.png",
            "automap.png",
            "menu.png",
        ] {
            print_marker_regions(&engine, name);
        }
        let reader = ScreenReader::new(
            Arc::clone(&engine) as Arc<dyn TextReader + Send + Sync>,
            Arc::new(LanguagePack::english()),
        );
        let full: Vec<Card> = vec![
            ("Aldric", Class::Paladin, 12, Some(Title::Sir)),
            ("Morrow", Class::Druid, 40, Some(Title::Lady)),
            ("Vexa", Class::Assassin, 7, None),
            ("Tharn", Class::Necromancer, 73, Some(Title::Destroyer)),
            ("Kessa", Class::Warlock, 55, Some(Title::Slayer)),
            ("Orrin", Class::Barbarian, 99, None),
            ("Liora", Class::Amazon, 81, Some(Title::Baroness)),
            ("Dresk", Class::Paladin, 66, Some(Title::Guardian)),
            ("Nyx", Class::Druid, 2, None),
        ];
        let titles: Vec<Card> = MAINTAINER_CARDS
            .into_iter()
            .chain([("Ember", Class::Barbarian, 45, Some(Title::Countess))])
            .collect();
        let cases: [(&str, Screen, Vec<Card>); 6] = [
            (
                "select-normal.png",
                Screen::CharacterSelect,
                MAINTAINER_CARDS.to_vec(),
            ),
            ("select-titles.png", Screen::CharacterSelect, titles.clone()),
            ("select-full.png", Screen::CharacterSelect, full),
            ("select-difficulty.png", Screen::CharacterSelect, titles),
            ("in-game.png", Screen::InGame, Vec::new()),
            ("automap.png", Screen::AutomapOpen, Vec::new()),
        ];
        let mut mismatches: Vec<String> = cases
            .into_iter()
            .filter_map(|(name, screen, cards)| {
                let reading = read_character(&reader, name);
                check_screen(&reading, screen, &cards)
                    .err()
                    .map(|error| format!("{name}: {error}"))
            })
            .collect();
        let menu = read_character(&reader, "menu.png");
        if let Err(error) = check_screen(&menu, Screen::Unknown, &[]) {
            mismatches.push(format!("menu.png: {error}"));
        }
        let popup = read_character(&reader, "select-difficulty.png");
        let matriarch = popup.cards.first();
        if matriarch.map(|card| card.unlocked_difficulties())
            != Some(vec![
                Difficulty::Normal,
                Difficulty::Nightmare,
                Difficulty::Hell,
            ])
        {
            mismatches.push(format!(
                "select-difficulty.png: the popup's difficulties are not on vukVuka: {matriarch:?}"
            ));
        }
        assert!(
            mismatches.is_empty(),
            "{} of 8 drawn character fixtures mismatch:\n{}",
            mismatches.len(),
            mismatches.join("\n")
        );
    }

    /// The full-screen fixtures xtask draws (`fixtures/fullscreen`, 0.1.3): the cards, the popup and the Party panel at the
    /// offsets of a full-screen 1920×1080 client, read by their content. Informational with the other drawn-fixture tests.
    #[test]
    #[cfg(feature = "drawn-fixtures-ocr")]
    fn ocr_reads_the_drawn_full_screen_fixtures() {
        let engine = Arc::new(engine());
        let reader = ScreenReader::new(
            Arc::clone(&engine) as Arc<dyn TextReader + Send + Sync>,
            Arc::new(LanguagePack::english()),
        );
        let load = |name: &str| {
            decode_png(&format!(
                "{}/../fixtures/fullscreen/{name}",
                env!("CARGO_MANIFEST_DIR")
            ))
        };
        let mut mismatches = Vec::new();
        for name in ["select.png", "difficulty.png"] {
            let reading = reader.read(&load(name));
            if let Err(error) = check_screen(&reading, Screen::CharacterSelect, &MAINTAINER_CARDS) {
                mismatches.push(format!("{name}: {error}"));
            }
        }
        let party = load("party.png");
        if let Err(error) = check_party(&*engine, &party, "mmbaalh-12", FieldRead::Matched) {
            mismatches.push(format!("party.png: {error}"));
        }
        assert!(
            mismatches.is_empty(),
            "{} of 3 full-screen fixtures mismatch:\n{}",
            mismatches.len(),
            mismatches.join("\n")
        );
    }

    /// The popup with Nightmare and Hell drawn dim (CHR-18): their text may read, but their brightness is not an enabled
    /// label's, so the only enabled difficulty is Normal.
    #[test]
    #[cfg(feature = "drawn-fixtures-ocr")]
    fn ocr_reads_the_dimmed_popup_as_normal_only() {
        let reader = ScreenReader::new(Arc::new(engine()), Arc::new(LanguagePack::english()));
        let reading = read_character(&reader, "select-difficulty-dimmed.png");
        let matriarch = reading.cards.first();
        assert_eq!(
            reading.screen,
            Screen::CharacterSelect,
            "the screen is the selection screen"
        );
        assert_eq!(
            matriarch.map(|card| card.unlocked_difficulties()),
            Some(vec![Difficulty::Normal]),
            "the dimmed popup enables Normal alone: {matriarch:?}"
        );
    }

    /// The Party fixtures xtask draws (`fixtures/party`, AGN-02, AGN-04): the room's name revealed, the masked field and
    /// another name. Committed drawings only; the maintainer's screenshots are never committed (`ocr_check` below).
    #[test]
    fn ocr_reads_the_drawn_party_fixtures() {
        let reader = engine();
        let cases = [
            ("party-revealed.png", "mmbaalh-12", FieldRead::Matched),
            ("party-masked.png", "mmbaalh-12", FieldRead::Masked),
            ("party-other.png", "mmbaalh-12", FieldRead::Other),
        ];
        // Every fixture is read before the test fails, so one run shows every mismatch, not only the first.
        let mismatches: Vec<String> = cases
            .into_iter()
            .filter_map(|(name, expected_name, expected)| {
                let image = decode_png(&format!(
                    "{}/../fixtures/party/{name}",
                    env!("CARGO_MANIFEST_DIR")
                ));
                check_party(&reader, &image, expected_name, expected)
                    .err()
                    .map(|error| format!("{name}: {error}"))
            })
            .collect();
        assert!(
            mismatches.is_empty(),
            "{} of 3 drawn fixtures mismatch:\n{}",
            mismatches.len(),
            mismatches.join("\n")
        );
    }

    /// The maintainer's Windows check (apps/agent/README.md, `scripts/agent/ocr-check.mjs <dir>`): the shared check of
    /// `crate::ocr_check` reads the five screenshots in the folder named by `D2RMM_OCR_CHECK_DIR`, prints one verdict per
    /// file with what it read, and fails if any file fails. Ignored by default, so the committed suite never reads the
    /// maintainer's images.
    #[test]
    #[ignore = "the maintainer's Windows check: run scripts/agent/ocr-check.mjs <dir>"]
    fn ocr_check() {
        let dir = std::env::var("D2RMM_OCR_CHECK_DIR")
            .expect("D2RMM_OCR_CHECK_DIR names the screenshot folder");
        // Local runs only: the names the engine read are printed when D2RMM_OCR_SHOW_READS is set.
        let show_reads = std::env::var_os("D2RMM_OCR_SHOW_READS").is_some();
        let reader: Arc<dyn TextReader + Send + Sync> = Arc::new(engine());
        if let Err(failed) = check_folder(Path::new(&dir), reader, comparison_readers(), show_reads)
        {
            panic!("{} file(s) failed: {failed:?}", failed.len());
        }
    }

    /// Fails, rather than skips, when the en-US OCR engine is not installed on the machine.
    #[test]
    fn ocr_reads_the_reference_image() {
        let reader = WindowsOcr::new().expect(
            "the en-US Windows OCR engine is installed (this test fails, it never skips, without it)",
        );
        let read =
            read_game_name(&reference_image(), &reader).expect("the reference image is read");
        assert_eq!(read.text.trim().to_lowercase(), "mmbaalh-12");
    }
}
