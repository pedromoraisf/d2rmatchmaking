//! A test reader over a drawn fixture's sidecar (`<png>.json`): the lines it lists, with their boxes, answer the area that
//! holds them, and every ask is counted, so a test can pin how many OCR calls a look makes. Linux has no OCR; the real font is
//! proved by `ocr-real` on Windows. Test code only.

use std::sync::atomic::{AtomicUsize, Ordering};

use d2rmm_agent_domain::vision::{ReadText, Region, TextLine};
use serde_json::Value;

use crate::ports::{ReadError, Rgba, TextReader};

/// The width of a drawn fixture whose sidecar names none.
const WIDTH: u32 = 1920;

/// The lines of a sidecar and the number of times a reader was asked for text.
pub struct SidecarText {
    pub width: u32,
    pub height: u32,
    pub lines: Vec<TextLine>,
    gold: Vec<Region>,
    asked: AtomicUsize,
}

fn region_of(value: &Value) -> Region {
    let get = |key: &str| u32::try_from(value[key].as_u64().expect("a number")).expect("fits");
    Region {
        x: get("x"),
        y: get("y"),
        width: get("width"),
        height: get("height"),
    }
}

impl SidecarText {
    pub fn of(json: &str) -> Self {
        let value: Value = serde_json::from_str(json).expect("the sidecar is JSON");
        let height = value["height"]
            .as_u64()
            .and_then(|height| u32::try_from(height).ok())
            .expect("the sidecar has a height");
        let lines = value["lines"]
            .as_array()
            .map(|lines| {
                lines
                    .iter()
                    .map(|line| TextLine {
                        text: line["text"].as_str().expect("a text").to_string(),
                        region: region_of(line),
                    })
                    .collect()
            })
            .unwrap_or_default();
        let mut gold = Vec::new();
        match &value["gold"] {
            Value::Object(_) => gold.push(region_of(&value["gold"])),
            Value::Array(list) => gold.extend(list.iter().map(region_of)),
            _ => {}
        }
        // A sidecar of the resolution matrix names its width; every other one is 1920 wide.
        let width = value["width"]
            .as_u64()
            .and_then(|width| u32::try_from(width).ok())
            .unwrap_or(WIDTH);
        Self {
            width,
            height,
            lines,
            gold,
            asked: AtomicUsize::new(0),
        }
    }

    /// The reads asked since the last call.
    pub fn take(&self) -> usize {
        self.asked.swap(0, Ordering::Relaxed)
    }

    /// A flat frame of the sidecar's size with its gold marks painted.
    pub fn frame(&self) -> Rgba {
        let mut pixels = vec![60_u8; (self.width * self.height * 4) as usize];
        for area in &self.gold {
            for y in area.y..area.bottom() {
                for x in area.x..area.right() {
                    let at = ((y * self.width + x) * 4) as usize;
                    pixels[at..at + 4].copy_from_slice(&[227, 201, 97, 255]);
                }
            }
        }
        Rgba {
            width: self.width,
            height: self.height,
            pixels,
        }
    }

    /// The lines that meet `area`, each cut to it, as an engine reading a crop returns them.
    fn lines_in(&self, area: Region) -> Vec<TextLine> {
        self.lines
            .iter()
            .filter_map(|line| {
                let left = line.region.x.max(area.x);
                let top = line.region.y.max(area.y);
                let right = line.region.right().min(area.right());
                let bottom = line.region.bottom().min(area.bottom());
                (left < right && top < bottom).then(|| TextLine {
                    text: line.text.clone(),
                    region: Region {
                        x: left,
                        y: top,
                        width: right - left,
                        height: bottom - top,
                    },
                })
            })
            .collect()
    }
}

impl TextReader for SidecarText {
    fn read(&self, _image: &Rgba, region: Region) -> Result<ReadText, ReadError> {
        self.asked.fetch_add(1, Ordering::Relaxed);
        let lines = self.lines_in(region);
        if lines.is_empty() {
            return Err(ReadError::Failed);
        }
        let text = lines
            .iter()
            .map(|line| line.text.as_str())
            .collect::<Vec<_>>()
            .join("\n");
        Ok(ReadText {
            text,
            confidence: 1.0,
        })
    }

    fn read_lines(&self, _image: &Rgba, region: Region) -> Vec<TextLine> {
        self.asked.fetch_add(1, Ordering::Relaxed);
        self.lines_in(region)
    }
}
