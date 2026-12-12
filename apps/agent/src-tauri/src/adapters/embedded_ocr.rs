//! SPIKE (throwaway, never merged): a second text reader embedded in the process, PP-OCRv5 mobile over ONNX Runtime
//! (`oar-ocr`). It is compared with the Windows OCR reader on the maintainer's prints in the `ocr-real` workflow; nothing in
//! the agent uses it. Compiled only with the `embedded-ocr` feature.

use std::path::Path;
use std::sync::Mutex;

use d2rmm_agent_core::ports::{ReadError, Rgba, TextReader};
use d2rmm_agent_domain::vision::{ReadText, Region, TextLine};
use oar_ocr::oarocr::{OAROCR, OAROCRBuilder};

use super::ocr_pixels::scaled_bgra;

/// The model files, by name, in `models_dir`.
pub const DETECTOR_FILE: &str = "pp-ocrv5_mobile_det.onnx";
pub const RECOGNIZER_FILE: &str = "latin_pp-ocrv5_mobile_rec.onnx";
pub const DICTIONARY_FILE: &str = "ppocrv5_latin_dict.txt";

/// The PP-OCRv5 mobile pipeline: text detection, then Latin recognition.
pub struct EmbeddedOcr {
    engine: Mutex<OAROCR>,
    scale: u32,
}

/// One recognised box, in pixels of the image the engine read.
#[derive(Debug, Clone, PartialEq)]
struct Piece {
    row: usize,
    left: f32,
    top: f32,
    right: f32,
    bottom: f32,
    text: String,
    confidence: f32,
}

/// The pieces of one row, left to right.
#[derive(Debug, Clone, PartialEq)]
struct Row {
    text: String,
    left: f32,
    top: f32,
    right: f32,
    bottom: f32,
    confidences: Vec<f32>,
}

/// The pieces grouped by their row id, rows top to bottom and the pieces of a row left to right.
fn rows_of(pieces: &[Piece]) -> Vec<Row> {
    let mut ids: Vec<usize> = pieces.iter().map(|piece| piece.row).collect();
    ids.sort_unstable();
    ids.dedup();
    let mut rows: Vec<Row> = ids
        .into_iter()
        .map(|id| {
            let mut members: Vec<&Piece> = pieces.iter().filter(|piece| piece.row == id).collect();
            members.sort_by(|a, b| a.left.total_cmp(&b.left));
            Row {
                text: members
                    .iter()
                    .map(|piece| piece.text.as_str())
                    .collect::<Vec<_>>()
                    .join(" "),
                left: members.iter().map(|p| p.left).fold(f32::MAX, f32::min),
                top: members.iter().map(|p| p.top).fold(f32::MAX, f32::min),
                right: members.iter().map(|p| p.right).fold(f32::MIN, f32::max),
                bottom: members.iter().map(|p| p.bottom).fold(f32::MIN, f32::max),
                confidences: members.iter().map(|p| p.confidence).collect(),
            }
        })
        .collect();
    rows.sort_by(|a, b| a.top.total_cmp(&b.top));
    rows
}

/// The mean of the confidences, 0 when there are none.
fn mean_confidence(rows: &[Row]) -> f32 {
    let all: Vec<f32> = rows
        .iter()
        .flat_map(|row| row.confidences.iter().copied())
        .collect();
    if all.is_empty() {
        return 0.0;
    }
    all.iter().sum::<f32>() / all.len() as f32
}

/// The frame rectangle of a row measured in the crop read at `scale`: divided by the scale, moved by the crop's origin and
/// clamped to the frame. `None` when nothing is left.
fn frame_rectangle(
    row: &Row,
    crop: Region,
    scale: u32,
    frame_width: u32,
    frame_height: u32,
) -> Option<Region> {
    let scale = scale.max(1) as f32;
    let x0 = ((row.left / scale).floor().max(0.0) as u32).saturating_add(crop.x);
    let y0 = ((row.top / scale).floor().max(0.0) as u32).saturating_add(crop.y);
    let x1 = ((row.right / scale).ceil().max(0.0) as u32)
        .saturating_add(crop.x)
        .min(frame_width);
    let y1 = ((row.bottom / scale).ceil().max(0.0) as u32)
        .saturating_add(crop.y)
        .min(frame_height);
    (x1 > x0 && y1 > y0).then(|| Region {
        x: x0,
        y: y0,
        width: x1 - x0,
        height: y1 - y0,
    })
}

/// `region` cut to the frame; `None` when nothing of it is inside.
fn clamped(region: Region, image: &Rgba) -> Option<Region> {
    let x1 = region.x.saturating_add(region.width).min(image.width);
    let y1 = region.y.saturating_add(region.height).min(image.height);
    (region.x < x1 && region.y < y1).then(|| Region {
        x: region.x,
        y: region.y,
        width: x1 - region.x,
        height: y1 - region.y,
    })
}

impl EmbeddedOcr {
    /// Loads the three model files of `models_dir`. `scale` enlarges the cropped region (bilinear) before reading; 1 reads it
    /// as it is.
    pub fn from_dir(models_dir: &Path, scale: u32) -> Result<Self, ReadError> {
        let path = |file: &str| models_dir.join(file).to_string_lossy().into_owned();
        let engine = OAROCRBuilder::new(
            path(DETECTOR_FILE),
            path(RECOGNIZER_FILE),
            path(DICTIONARY_FILE),
        )
        .build()
        .map_err(|_| ReadError::EngineUnavailable)?;
        Ok(Self {
            engine: Mutex::new(engine),
            scale: scale.max(1),
        })
    }

    /// The rows the engine reads in `region`, and the crop they were measured in.
    fn rows(&self, image: &Rgba, region: Region) -> Result<(Vec<Row>, Region), ReadError> {
        let crop = clamped(region, image).ok_or(ReadError::Failed)?;
        let bgra = scaled_bgra(image, crop, self.scale).ok_or(ReadError::Failed)?;
        let width = crop
            .width
            .checked_mul(self.scale)
            .ok_or(ReadError::Failed)?;
        let height = crop
            .height
            .checked_mul(self.scale)
            .ok_or(ReadError::Failed)?;
        let rgb: Vec<u8> = bgra
            .as_chunks::<4>()
            .0
            .iter()
            .flat_map(|pixel| [pixel[2], pixel[1], pixel[0]])
            .collect();
        let picture = image::RgbImage::from_raw(width, height, rgb).ok_or(ReadError::Failed)?;
        let pages = self
            .engine
            .lock()
            .map_err(|_| ReadError::Failed)?
            .predict_with_rows(vec![picture])
            .map_err(|_| ReadError::Failed)?;
        let page = pages.into_iter().next().ok_or(ReadError::Failed)?;
        let mut pieces = Vec::new();
        for (region, row) in page.page.text_regions.iter().zip(page.row_ids.iter()) {
            let Some(text) = region.text.as_deref() else {
                continue;
            };
            let points = &region.bounding_box.points;
            if points.is_empty() {
                continue;
            }
            pieces.push(Piece {
                row: *row,
                left: points.iter().map(|p| p.x).fold(f32::MAX, f32::min),
                top: points.iter().map(|p| p.y).fold(f32::MAX, f32::min),
                right: points.iter().map(|p| p.x).fold(f32::MIN, f32::max),
                bottom: points.iter().map(|p| p.y).fold(f32::MIN, f32::max),
                text: text.to_string(),
                confidence: region.confidence.unwrap_or(0.0),
            });
        }
        Ok((rows_of(&pieces), crop))
    }
}

impl TextReader for EmbeddedOcr {
    fn read(&self, image: &Rgba, region: Region) -> Result<ReadText, ReadError> {
        let (rows, _) = self.rows(image, region)?;
        let text = rows
            .iter()
            .map(|row| row.text.as_str())
            .collect::<Vec<_>>()
            .join("\n");
        Ok(ReadText {
            text,
            confidence: f64::from(mean_confidence(&rows)),
        })
    }

    fn read_lines(&self, image: &Rgba, region: Region) -> Vec<TextLine> {
        let Ok((rows, crop)) = self.rows(image, region) else {
            return Vec::new();
        };
        rows.iter()
            .filter_map(|row| {
                Some(TextLine {
                    text: row.text.clone(),
                    region: frame_rectangle(row, crop, self.scale, image.width, image.height)?,
                })
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn piece(row: usize, left: f32, top: f32, text: &str, confidence: f32) -> Piece {
        Piece {
            row,
            left,
            top,
            right: left + 10.0,
            bottom: top + 5.0,
            text: text.to_string(),
            confidence,
        }
    }

    #[test]
    fn rows_run_top_to_bottom_and_pieces_left_to_right() {
        let pieces = [
            piece(1, 30.0, 40.0, "low", 0.5),
            piece(0, 20.0, 5.0, "b", 1.0),
            piece(0, 0.0, 5.0, "a", 0.5),
        ];
        let rows = rows_of(&pieces);
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].text, "a b");
        assert_eq!(rows[1].text, "low");
        assert_eq!((rows[0].left, rows[0].right), (0.0, 30.0));
        assert!((mean_confidence(&rows) - (2.0 / 3.0)).abs() < 1e-6);
        assert_eq!(mean_confidence(&[]), 0.0);
    }

    #[test]
    fn a_row_maps_back_to_the_frame_inside_it() {
        let row = rows_of(&[piece(0, 20.0, 10.0, "x", 1.0)]).remove(0);
        let crop = Region {
            x: 100,
            y: 50,
            width: 200,
            height: 40,
        };
        let rect = frame_rectangle(&row, crop, 2, 1920, 1080).expect("a rectangle");
        assert_eq!(
            rect,
            Region {
                x: 110,
                y: 55,
                width: 5,
                height: 3
            }
        );
        let edge = Region {
            x: 1915,
            y: 50,
            width: 200,
            height: 40,
        };
        assert_eq!(frame_rectangle(&row, edge, 2, 1920, 1080), None);
    }

    #[test]
    fn a_region_is_cut_to_the_frame() {
        let frame = Rgba {
            width: 10,
            height: 10,
            pixels: vec![0; 400],
        };
        let cut = clamped(
            Region {
                x: 8,
                y: 8,
                width: 10,
                height: 10,
            },
            &frame,
        );
        assert_eq!(
            cut,
            Some(Region {
                x: 8,
                y: 8,
                width: 2,
                height: 2
            })
        );
        assert_eq!(
            clamped(
                Region {
                    x: 10,
                    y: 0,
                    width: 5,
                    height: 5
                },
                &frame
            ),
            None
        );
    }

    /// Needs the models: skipped, with a message, when `D2RMM_EMBEDDED_OCR_MODELS` is unset. Reads a synthetic image (white
    /// with a dark bar) and asserts only that every line comes back inside the region.
    #[test]
    fn lines_come_back_inside_the_region() {
        let Ok(models) = std::env::var("D2RMM_EMBEDDED_OCR_MODELS") else {
            eprintln!("skipped: D2RMM_EMBEDDED_OCR_MODELS is not set");
            return;
        };
        let (width, height) = (400u32, 200u32);
        let mut pixels = vec![255u8; (width * height * 4) as usize];
        for y in 80..100u32 {
            for x in 60..300u32 {
                let at = ((y * width + x) * 4) as usize;
                pixels[at..at + 3].copy_from_slice(&[10, 10, 10]);
            }
        }
        let frame = Rgba {
            width,
            height,
            pixels,
        };
        let region = Region {
            x: 20,
            y: 40,
            width: 300,
            height: 120,
        };
        for scale in [1, 2] {
            let reader = EmbeddedOcr::from_dir(Path::new(&models), scale).expect("the models load");
            let lines = reader.read_lines(&frame, region);
            for line in &lines {
                let r = line.region;
                assert!(r.x >= region.x && r.y >= region.y);
                assert!(r.x + r.width <= region.x + region.width + 1);
                assert!(r.y + r.height <= region.y + region.height + 1);
            }
            assert!(reader.read(&frame, region).is_ok());
        }
    }
}
