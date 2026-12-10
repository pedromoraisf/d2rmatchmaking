//! The lobby-corner fixtures (agent-reading-fixes ARF-01) are what `draw-fixture screens` renders from their sidecars, byte
//! for byte, and the corner line they add is the lobby's false automap line: it ends at 0.858 of the width, short of the
//! right part of the client where the real label sits.

use std::fs;

use d2rmm_agent_domain::anchors::AUTOMAP_LABEL_MIN_RIGHT_END_PERMILLE;
use xtask::fullscreen_fixture::sidecar_lines;
use xtask::screen_fixture::{
    LOBBY_CORNER_FIXTURES, render_screen_png, screen_fixture_dir, screen_sidecar,
};

#[test]
fn lobby_corner_fixtures_are_reproducible() {
    for file in LOBBY_CORNER_FIXTURES {
        let name = format!("{file}.png");
        let committed = fs::read(screen_fixture_dir().join(&name)).unwrap_or_else(|_| {
            panic!("{name} is committed; `cargo run -p xtask -- draw-fixture screens` writes it")
        });
        let rendered = render_screen_png(file).expect("the fixture renders");
        assert!(
            committed == rendered,
            "{name} is not what draw-fixture screens renders"
        );
    }
}

#[test]
fn the_fixtures_are_the_two_named_by_the_scenario() {
    assert_eq!(
        LOBBY_CORNER_FIXTURES,
        ["game-search-lobby-corner", "game-search-pt-br-lobby-corner"]
    );
}

#[test]
fn the_corner_line_sits_where_the_lobby_shows_it_and_short_of_the_automap_label() {
    for (file, text) in [
        ("game-search-lobby-corner", "Difficulty: Hell"),
        ("game-search-pt-br-lobby-corner", "Dificuldade: Inferno"),
    ] {
        let sidecar = screen_sidecar(file).expect("the sidecar reads");
        let lines = sidecar_lines(&sidecar).expect("lines");
        let corner: Vec<_> = lines.iter().filter(|(line, _)| line == text).collect();
        assert_eq!(corner.len(), 1, "{file}: one corner line");
        let area = corner[0].1;
        assert_eq!((area.x, area.y, area.width), (1464, 156, 183), "{file}");
        assert!(
            u64::from(area.x + area.width) * 1000
                < u64::from(AUTOMAP_LABEL_MIN_RIGHT_END_PERMILLE) * 1920,
            "{file}: the corner line ends short of the automap label's place"
        );
        // A game-search screen: its rows are still there.
        assert!(lines.iter().any(|(line, _)| line == "Drawn 01"), "{file}");
    }
}
