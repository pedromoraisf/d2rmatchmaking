//! The resolution matrix (any-resolution-reading ARR-06; ADR 042): the 64 drawn fixtures of `apps/agent/fixtures/resolutions`
//! read by the production `ScreenReader` through the sidecar reader. Test code only: it proves the code at each size, not the
//! game (the fixtures are drawn where `layout.rs` believes the text is, but for the 1440x900 selection screens).

use std::sync::Arc;

use d2rmm_agent_domain::characters::{Class, Title};
use d2rmm_agent_domain::language::LanguagePack;
use d2rmm_agent_domain::presence::Screen;
use serde_json::Value;

use crate::messages::FrameReading;
use crate::ports::{FrameReader, TextReader};
use crate::screen_reader::ScreenReader;
use crate::sidecar_reader::SidecarText;

const DIR: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../fixtures/resolutions");
const PORTUGUESE: &str = include_str!("../../resources/lang/pt-BR.json");

/// The Brazilian pack the agent ships, as the Party step's fallback of the English one.
fn pack() -> LanguagePack {
    let file: Value = serde_json::from_str(PORTUGUESE).expect("the pt-BR file is JSON");
    let words = file["words"]
        .as_object()
        .expect("the file holds words")
        .iter()
        .map(|(key, word)| (key.clone(), word.as_str().expect("a word").to_string()));
    let portuguese = LanguagePack::from_words("pt-BR", words).expect("the pack builds");
    LanguagePack::english().with_fallback(portuguese)
}

/// Every fixture's stem, from the folder.
fn stems() -> Vec<String> {
    let mut stems: Vec<String> = std::fs::read_dir(DIR)
        .expect("the folder")
        .filter_map(|entry| {
            let name = entry
                .expect("an entry")
                .file_name()
                .to_string_lossy()
                .into_owned();
            name.strip_suffix(".png.json").map(str::to_string)
        })
        .collect();
    stems.sort();
    stems
}

fn read(stem: &str) -> (FrameReading, (u32, u32)) {
    let json = std::fs::read_to_string(format!("{DIR}/{stem}.png.json")).expect("the sidecar");
    let text = Arc::new(SidecarText::of(&json));
    let frame = text.frame();
    let size = (frame.width, frame.height);
    let reader = ScreenReader::new(text as Arc<dyn TextReader + Send + Sync>, Arc::new(pack()));
    (reader.read(&frame), size)
}

fn names(reading: &FrameReading) -> Vec<String> {
    reading
        .cards
        .iter()
        .map(|card| card.name().to_string())
        .collect()
}

#[test]
fn the_folder_holds_the_whole_matrix() {
    assert_eq!(stems().len(), 64);
}

#[test]
fn every_selection_screen_reads_as_the_selection_screen_with_its_two_cards() {
    for stem in stems()
        .into_iter()
        .filter(|stem| stem.starts_with("select-"))
    {
        let (reading, _) = read(&stem);
        assert_eq!(reading.screen, Screen::CharacterSelect, "{stem}");
        assert_eq!(names(&reading), ["vukVuka", "vukaDao"], "{stem}");
        let first = &reading.cards[0];
        assert_eq!(first.title(), Some(Title::Matriarch), "{stem}");
        assert_eq!(first.level(), 88, "{stem}");
        assert_eq!(first.class(), Class::Sorceress, "{stem}");
        assert_eq!(reading.cards[1].level(), 11, "{stem}");
        assert!(
            reading.rejected.is_empty(),
            "{stem}: {:?}",
            reading.rejected
        );
    }
}

#[test]
fn every_in_game_screen_reads_as_the_game_and_no_card() {
    for stem in stems()
        .into_iter()
        .filter(|stem| stem.starts_with("in-game-"))
    {
        let (reading, _) = read(&stem);
        assert_eq!(reading.screen, Screen::InGame, "{stem}");
        assert!(reading.cards.is_empty(), "{stem}");
    }
}

#[test]
fn a_frame_is_the_size_its_sidecar_names() {
    for stem in stems() {
        let (_, (width, height)) = read(&stem);
        let size = stem.split('-').find(|part| {
            part.contains('x') && part.chars().next().is_some_and(|c| c.is_ascii_digit())
        });
        let (menu_width, menu_height) = size
            .and_then(|size| size.split_once('x'))
            .map(|(w, h)| {
                (
                    w.parse::<u32>().expect("a width"),
                    h.parse::<u32>().expect("a height"),
                )
            })
            .expect("a size in the stem");
        assert_eq!(width, menu_width, "{stem}");
        let shortened = stem.contains("-window-");
        assert_eq!(
            height,
            if shortened {
                menu_height - 44
            } else {
                menu_height
            },
            "{stem}"
        );
    }
}
