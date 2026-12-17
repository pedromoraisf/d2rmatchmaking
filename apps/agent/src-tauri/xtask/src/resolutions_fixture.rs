//! The drawn resolution matrix (any-resolution-reading ARR-06; ADR 042): `cargo run -p xtask -- draw-fixture resolutions`
//! draws `apps/agent/fixtures/resolutions/<screen>-<w>x<h>-<client>-<lang>.png` and its sidecar `<png>.json` for the selection
//! screen and the in-game screen at the eight sizes of the game's video menu, with the full client (`full`: the client is the
//! resolution) and with the client shortened by a title bar (`window`: 44 px shorter, as 1080 became 1033 to 1056 on the real
//! prints), in English and in Brazilian Portuguese. The text sits where `layout.rs` resolves its boxes for that client, except on
//! the selection screens of 1440×900, drawn at the positions read by eye from the maintainer's print (approximate): they are the
//! one place the drawn matrix disagrees with the height rule, on purpose. Made-up names, an openly licensed font, flat ink on
//! the dark background: the repository publishes no game asset and no real print. The sidecar holds `width` (absent = 1920),
//! `height`, the `lines` with their boxes and the `gold` border of the selected card.

use std::error::Error;
use std::fs;
use std::path::PathBuf;

use ab_glyph::FontRef;
use d2rmm_agent_domain::layout::{ScreenRegion, screen_region};
use d2rmm_agent_domain::vision::Region;
use serde_json::{Value, json};

use crate::character_fixture::{BACKGROUND, GOLD_BORDER, NAME_INK, draw_left_wide};
use crate::fixture::{FONT, WIDTH, encode_wide};
use crate::repo_root;

/// The sizes of the game's video menu (width, height).
pub const MENU_SIZES: [(u32, u32); 8] = [
    (1280, 720),
    (1280, 800),
    (1366, 768),
    (1440, 900),
    (1600, 900),
    (1760, 990),
    (1680, 1050),
    (1920, 1080),
];

/// The height a title bar takes from a window's client.
pub const TITLE_BAR: u32 = 44;

/// The screens drawn.
pub const SCREENS: [&str; 2] = ["select", "in-game"];

/// The clients drawn: the full one and the one shortened by a title bar.
pub const CLIENTS: [&str; 2] = ["full", "window"];

/// The languages drawn.
pub const LANGUAGES: [&str; 2] = ["en", "pt-br"];

/// One fixture of the matrix.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ResolutionFixture {
    pub screen: &'static str,
    pub menu: (u32, u32),
    pub client: &'static str,
    pub language: &'static str,
}

impl ResolutionFixture {
    /// The file stem: `select-1440x900-window-pt-br`.
    pub fn stem(&self) -> String {
        format!(
            "{}-{}x{}-{}-{}",
            self.screen, self.menu.0, self.menu.1, self.client, self.language
        )
    }

    /// The size of the frame: the menu size, or its height less the title bar.
    pub fn frame(&self) -> (u32, u32) {
        let (width, height) = self.menu;
        if self.client == "window" {
            (width, height - TITLE_BAR)
        } else {
            (width, height)
        }
    }
}

/// The 64 fixtures, in the order screen, size, client, language.
pub fn resolution_fixtures() -> Vec<ResolutionFixture> {
    let mut all = Vec::new();
    for screen in SCREENS {
        for menu in MENU_SIZES {
            for client in CLIENTS {
                for language in LANGUAGES {
                    all.push(ResolutionFixture {
                        screen,
                        menu,
                        client,
                        language,
                    });
                }
            }
        }
    }
    all
}

/// The directory of the fixtures, relative to the repository root.
pub fn resolution_fixture_dir() -> PathBuf {
    repo_root().join("apps/agent/fixtures/resolutions")
}

const fn region(x: u32, y: u32, width: u32, height: u32) -> Region {
    Region {
        x,
        y,
        width,
        height,
    }
}

fn line(text: &str, area: Region) -> Value {
    json!({
        "text": text,
        "x": area.x,
        "y": area.y,
        "width": area.width,
        "height": area.height,
    })
}

/// The words of one language: the card lines, the button and the HUD label.
struct Words {
    title: &'static str,
    levels: [&'static str; 2],
    create_new: &'static str,
    life: &'static str,
}

fn words(language: &str) -> Words {
    if language == "pt-br" {
        Words {
            title: "Matriarca",
            levels: ["Nv. 88 Maga", "Nv. 11 Maga"],
            create_new: "Criar novo",
            life: "Vida: 925 / 925",
        }
    } else {
        Words {
            title: "Matriarch",
            levels: ["Level 88 Sorceress", "Level 11 Sorceress"],
            create_new: "Create New",
            life: "Life: 925 / 925",
        }
    }
}

/// The names of the two cards: made up.
const NAMES: [&str; 2] = ["vukVuka", "vukaDao"];

/// The area of a layout region in a client, or an error naming the region.
fn area(what: ScreenRegion, (width, height): (u32, u32)) -> Result<Region, Box<dyn Error>> {
    screen_region(what, width, height)
        .ok_or_else(|| format!("{what:?} has no box in a {width}x{height} client").into())
}

/// The selection screen drawn where the maintainer's 1440×900 print puts it (read by eye, approximate): the tabs at y 20, the
/// first card's title at y 47, name at y 73 and level at y 92, the second card's name at y 149 and level at y 169, the cards
/// between x 1140 and 1392, "Create New" centred on (1272, 757).
fn print_1440_select(words: &Words) -> (Vec<Value>, Region) {
    let tabs = line("ONLINE OFFLINE", region(1146, 20, 240, 16));
    let lines = vec![
        tabs,
        line(words.title, region(1146, 47, 130, 16)),
        line(NAMES[0], region(1146, 73, 100, 16)),
        line(words.levels[0], region(1146, 92, 200, 16)),
        line(NAMES[1], region(1146, 149, 100, 16)),
        line(words.levels[1], region(1146, 169, 200, 16)),
        line(words.create_new, region(1197, 746, 150, 22)),
    ];
    (lines, region(1146, 45, 20, 3))
}

/// The sidecar of a fixture.
pub fn resolution_sidecar(fixture: &ResolutionFixture) -> Result<Value, Box<dyn Error>> {
    let frame = fixture.frame();
    let words = words(fixture.language);
    let (lines, gold) = if fixture.screen == "in-game" {
        (
            vec![line(words.life, area(ScreenRegion::Life, frame)?)],
            None,
        )
    } else if fixture.menu == (1440, 900) {
        let (lines, gold) = print_1440_select(&words);
        (lines, Some(gold))
    } else {
        let lines = vec![
            line(words.title, area(ScreenRegion::CardTitle(0), frame)?),
            line(NAMES[0], area(ScreenRegion::CardName(0), frame)?),
            line(words.levels[0], area(ScreenRegion::CardLevel(0), frame)?),
            line(NAMES[1], area(ScreenRegion::CardName(1), frame)?),
            line(words.levels[1], area(ScreenRegion::CardLevel(1), frame)?),
            line(words.create_new, area(ScreenRegion::CreateNew, frame)?),
        ];
        (lines, Some(area(ScreenRegion::CardSelected(0), frame)?))
    };
    let mut sidecar = serde_json::Map::new();
    // The width is left out at 1920, so every sidecar drawn before this one keeps its meaning.
    if frame.0 != WIDTH {
        sidecar.insert("width".to_string(), json!(frame.0));
    }
    sidecar.insert("height".to_string(), json!(frame.1));
    if let Some(gold) = gold {
        sidecar.insert(
            "gold".to_string(),
            json!({"x": gold.x, "y": gold.y, "width": gold.width, "height": gold.height}),
        );
    }
    sidecar.insert("lines".to_string(), Value::Array(lines));
    Ok(Value::Object(sidecar))
}

/// The text of a sidecar line and its box.
fn lines_of(sidecar: &Value) -> Vec<(String, Region)> {
    let number = |value: &Value, key: &str| {
        value[key]
            .as_u64()
            .and_then(|number| u32::try_from(number).ok())
            .unwrap_or(0)
    };
    sidecar["lines"]
        .as_array()
        .map(|lines| {
            lines
                .iter()
                .map(|entry| {
                    (
                        entry["text"].as_str().unwrap_or_default().to_string(),
                        region(
                            number(entry, "x"),
                            number(entry, "y"),
                            number(entry, "width"),
                            number(entry, "height"),
                        ),
                    )
                })
                .collect()
        })
        .unwrap_or_default()
}

/// The PNG of a fixture drawn from its sidecar. Deterministic.
pub fn render_resolution_png(sidecar: &Value) -> Result<Vec<u8>, Box<dyn Error>> {
    let number = |key: &str, default: u32| {
        sidecar[key]
            .as_u64()
            .and_then(|number| u32::try_from(number).ok())
            .unwrap_or(default)
    };
    let (width, height) = (number("width", WIDTH), number("height", 0));
    if height == 0 {
        return Err("the sidecar has no height".into());
    }
    let mut pixels = vec![0u8; (width * height * 4) as usize];
    let (rgba, _remainder) = pixels.as_chunks_mut::<4>();
    for pixel in rgba {
        pixel.copy_from_slice(&BACKGROUND);
    }
    if let Some(gold) = sidecar.get("gold").filter(|gold| gold.is_object()) {
        let (x0, y0) = (number_of(gold, "x"), number_of(gold, "y"));
        let (w, h) = (number_of(gold, "width"), number_of(gold, "height"));
        for y in y0..(y0 + h).min(height) {
            for x in x0..(x0 + w).min(width) {
                let at = ((y * width + x) * 4) as usize;
                pixels[at..at + 3].copy_from_slice(&GOLD_BORDER);
            }
        }
    }
    let font =
        FontRef::try_from_slice(FONT).map_err(|_| "the fixture font is not a readable font")?;
    // The letters scale with the client, as the game's do: 18 px at 1080.
    let size = 18.0 * height as f32 / 1080.0;
    for (text, area) in lines_of(sidecar) {
        draw_left_wide(&mut pixels, width, &font, &text, size, area, NAME_INK);
    }
    encode_wide(&pixels, width)
}

fn number_of(value: &Value, key: &str) -> u32 {
    value[key]
        .as_u64()
        .and_then(|number| u32::try_from(number).ok())
        .unwrap_or(0)
}

/// The sidecar as committed: indented JSON, a newline at the end.
pub fn sidecar_text(sidecar: &Value) -> Result<String, Box<dyn Error>> {
    Ok(format!("{}\n", serde_json::to_string_pretty(sidecar)?))
}

/// Writes the 64 fixtures and their sidecars into `resolution_fixture_dir`.
pub fn draw_resolution_fixtures() -> Result<Vec<PathBuf>, Box<dyn Error>> {
    let dir = resolution_fixture_dir();
    fs::create_dir_all(&dir)?;
    let mut written = Vec::new();
    for fixture in resolution_fixtures() {
        let sidecar = resolution_sidecar(&fixture)?;
        let image = dir.join(format!("{}.png", fixture.stem()));
        fs::write(&image, render_resolution_png(&sidecar)?)?;
        fs::write(
            dir.join(format!("{}.png.json", fixture.stem())),
            sidecar_text(&sidecar)?,
        )?;
        written.push(image);
    }
    Ok(written)
}
