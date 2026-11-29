//! The committed game-search fixtures are what `draw-fixture game-search` renders from their sidecars, byte for byte, and the
//! font draws every glyph of their words, the pt-BR accents included (game-search-reading GSR-07, GSR-12).

use std::fs;

use ab_glyph::{Font, FontRef};
use xtask::game_search_fixture::{
    GAME_SEARCH_FIXTURES, game_search_fixture_dir, game_search_sidecar, render_game_search_png,
};

const FONT: &[u8] = include_bytes!("../../../fixtures/fonts/SourceSans3-VF.ttf");

#[test]
fn game_search_fixtures_are_reproducible() {
    for file in GAME_SEARCH_FIXTURES {
        let name = format!("{file}.png");
        let committed = fs::read(game_search_fixture_dir().join(&name)).unwrap_or_else(|_| {
            panic!(
                "{name} is committed; `cargo run -p xtask -- draw-fixture game-search` writes it"
            )
        });
        let rendered = render_game_search_png(file).expect("the game-search fixture renders");
        assert!(
            committed == rendered,
            "{name} is not what draw-fixture game-search renders"
        );
    }
}

#[test]
fn every_sidecar_is_listed_and_every_listed_fixture_has_a_sidecar() {
    let mut on_disk: Vec<String> = fs::read_dir(game_search_fixture_dir())
        .expect("the directory reads")
        .filter_map(|entry| {
            let name = entry.ok()?.file_name().into_string().ok()?;
            name.strip_suffix(".png.json").map(str::to_string)
        })
        .collect();
    on_disk.sort();
    let mut listed: Vec<String> = GAME_SEARCH_FIXTURES
        .iter()
        .map(|f| (*f).to_string())
        .collect();
    listed.sort();
    assert_eq!(on_disk, listed);
}

#[test]
fn the_font_draws_every_glyph_of_every_word_in_every_fixture() {
    let font = FontRef::try_from_slice(FONT).expect("the fixture font parses");
    for file in GAME_SEARCH_FIXTURES {
        let sidecar = game_search_sidecar(file).expect("the sidecar reads");
        for line in sidecar["lines"].as_array().expect("lines") {
            let text = line["text"].as_str().expect("a text");
            let missing: Vec<char> = text
                .chars()
                .filter(|c| !c.is_whitespace() && font.glyph_id(*c).0 == 0)
                .collect();
            assert!(
                missing.is_empty(),
                "{file}: no outline for {missing:?} in {text:?}"
            );
        }
    }
}

/// No fixture shows a name that could be a real player's game: every row is `Drawn NN`, and the fixture frames hold the
/// counts and words the screen shows, nothing else (GSR-12).
#[test]
fn drawn_rows_carry_only_made_up_names() {
    for file in GAME_SEARCH_FIXTURES {
        let sidecar = game_search_sidecar(file).expect("the sidecar reads");
        for line in sidecar["lines"].as_array().expect("lines") {
            let text = line["text"].as_str().expect("a text");
            if text.starts_with("Drawn") {
                let number = text.strip_prefix("Drawn ").expect("the shape");
                assert!(
                    number.len() == 2 && number.bytes().all(|b| b.is_ascii_digit()),
                    "{file}: {text:?}"
                );
            }
        }
    }
}

/// The words the fixtures draw are the words the reader looks for (GSR-07): a fixture that drew other words would prove nothing,
/// and the font draws every glyph of them, the pt-BR accents included.
#[test]
fn the_fixtures_draw_the_words_the_reader_reads() {
    use d2rmm_agent_domain::game_search::{ENGLISH, GameSearchWords, PORTUGUESE};
    let font = FontRef::try_from_slice(FONT).expect("the fixture font parses");
    let texts = |file: &str| -> Vec<String> {
        game_search_sidecar(file).expect("the sidecar reads")["lines"]
            .as_array()
            .expect("lines")
            .iter()
            .map(|line| line["text"].as_str().expect("a text").to_string())
            .collect()
    };
    let cases: [(&str, &GameSearchWords); 2] = [
        ("game-search-window", &ENGLISH),
        ("game-search-pt-br-window", &PORTUGUESE),
    ];
    for (file, words) in cases {
        let lines = texts(file);
        assert!(
            lines.iter().any(|line| line == words.tab),
            "{file}: the tab"
        );
        assert!(
            lines.iter().any(|line| line == words.players_heading),
            "{file}: the heading"
        );
    }
    assert!(
        texts("game-search-answer-full")
            .iter()
            .any(|line| line == ENGLISH.answer_full)
    );
    assert!(
        texts("game-search-answer-missing")
            .iter()
            .any(|line| line == ENGLISH.answer_missing)
    );
    assert!(
        texts("game-search-answer-pt-br-full")
            .iter()
            .any(|line| line == PORTUGUESE.answer_full)
    );
    for words in [ENGLISH, PORTUGUESE] {
        for word in [
            words.tab,
            words.players_heading,
            words.dialog_ok,
            words.answer_missing,
            words.answer_full,
        ] {
            let missing: Vec<char> = word
                .chars()
                .filter(|c| !c.is_whitespace() && font.glyph_id(*c).0 == 0)
                .collect();
            assert!(missing.is_empty(), "no outline for {missing:?} in {word:?}");
        }
    }
}
