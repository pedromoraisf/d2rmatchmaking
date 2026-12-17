//! The drawn game-search fixtures (game-search-reading GSR-01 to GSR-12; the lobby-corner pair, agent-reading-fixes ARF-01): `cargo run -p xtask -- draw-fixture game-search`
//! draws each screen of `apps/agent/fixtures/game-search/` from its sidecar (`<png>.json`), the way `draw-fixture screens`
//! does. A sidecar holds the frame's `height` (the width is always 1920), the `lines` it shows (text and box) and, for a
//! selected game, the `gold` mark beside its row. The rows carry made-up names (`Drawn 01`…): no real player's game is drawn,
//! and no capture is ever read or committed. Drawn with an openly licensed font.

use std::error::Error;
use std::fs;
use std::path::PathBuf;

use serde_json::Value;

use crate::repo_root;
use crate::screen_fixture::render_sidecar_png;

/// The screens `draw-fixture game-search` writes, by file stem. The sidecars are committed next to them.
pub const GAME_SEARCH_FIXTURES: [&str; 19] = [
    "game-search-window",
    "game-search-fullscreen",
    "game-search-pt-br-window",
    "game-search-pt-br-fullscreen",
    "game-search-list",
    "game-search-selected",
    "game-search-details-ambiguous",
    "game-search-answer-missing",
    "game-search-answer-full",
    "game-search-answer-other",
    "game-search-answer-pt-br-full",
    "game-search-answer-blurred",
    "game-search-low-contrast",
    "game-search-covered-by-popup",
    "game-search-unsupported-size",
    "game-search-only-words",
    "game-search-impossible-count",
    "game-search-lobby-corner",
    "game-search-pt-br-lobby-corner",
];

/// The directory of the game-search fixtures, relative to the repository root.
pub fn game_search_fixture_dir() -> PathBuf {
    repo_root().join("apps/agent/fixtures/game-search")
}

/// The sidecar of a fixture, parsed.
pub fn game_search_sidecar(file: &str) -> Result<Value, Box<dyn Error>> {
    let path = game_search_fixture_dir().join(format!("{file}.png.json"));
    let text = fs::read_to_string(&path)
        .map_err(|error| format!("cannot read {}: {error}", path.display()))?;
    Ok(serde_json::from_str(&text)?)
}

/// The PNG of one fixture, drawn from its sidecar. Deterministic.
pub fn render_game_search_png(file: &str) -> Result<Vec<u8>, Box<dyn Error>> {
    render_sidecar_png(&game_search_sidecar(file)?)
}

/// Writes every game-search fixture (`<file>.png`) into `game_search_fixture_dir`. The sidecars are read, never written.
pub fn draw_game_search_fixtures() -> Result<Vec<PathBuf>, Box<dyn Error>> {
    let dir = game_search_fixture_dir();
    let mut written = Vec::new();
    for file in GAME_SEARCH_FIXTURES {
        let image = dir.join(format!("{file}.png"));
        fs::write(&image, render_game_search_png(file)?)?;
        written.push(image);
    }
    Ok(written)
}
