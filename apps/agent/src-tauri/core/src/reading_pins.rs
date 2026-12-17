//! game-search-reading T1: today's reading, pinned before any game-search line exists (AGENTS.md rule 14, "pinning tests
//! first"). Each test reads a drawn fixture with the production `ScreenReader` and a counting sidecar reader, and pins the
//! screen it reads and the OCR calls a look makes at it: the numbers `design.md`'s budget table calls N and M. A change that
//! makes a known screen cost more calls, or reads a fixture as another screen, fails here. Test code only.

use std::sync::Arc;

use d2rmm_agent_domain::language::LanguagePack;
use d2rmm_agent_domain::presence::Screen;

use crate::ports::FrameReader;
use crate::screen_reader::ScreenReader;
use crate::sidecar_reader::SidecarText;

const IN_GAME_WINDOW: &str = include_str!("../../../fixtures/screens/in-game-window.png.json");
const IN_GAME_FULLSCREEN: &str =
    include_str!("../../../fixtures/screens/in-game-fullscreen.png.json");
const SELECT_PT_BR_WINDOW: &str =
    include_str!("../../../fixtures/screens/select-pt-br-window.png.json");
const BOTTOM_TEXT_ONLY: &str = include_str!("../../../fixtures/screens/bottom-text-only.png.json");

/// What the production reader makes of a sidecar's frame, `looks` times in a row: the screen of each look and the calls it
/// asked.
fn looks_at(json: &str, looks: usize) -> Vec<(Screen, usize)> {
    looks_with(json, looks, LanguagePack::english())
}

fn looks_with(json: &str, looks: usize, pack: LanguagePack) -> Vec<(Screen, usize)> {
    let text = Arc::new(SidecarText::of(json));
    let frame = text.frame();
    let reader = ScreenReader::new(
        Arc::clone(&text) as Arc<dyn crate::ports::TextReader + Send + Sync>,
        Arc::new(pack),
    );
    (0..looks)
        .map(|_| {
            let screen = reader.read(&frame).screen;
            (screen, text.take())
        })
        .collect()
}

fn brazilian() -> LanguagePack {
    let words = [
        ("party", "Grupo"),
        ("gameName", "Nome"),
        ("password", "Senha"),
        ("characterLevel", "Nv."),
        ("classAmazon", "Amazona"),
        ("classAssassin", "Assassina"),
        ("classNecromancer", "Necromante"),
        ("classSorceress", "Maga"),
        ("titleMatriarch", "Matriarca"),
        ("createNew", "Criar novo"),
        ("life", "Vida:"),
        ("mana", "Mana:"),
        ("difficultyLabel", "Dificuldade:"),
        ("selectDifficulty", "Selecionar dificuldade"),
        ("difficultyNormal", "Normal"),
        ("difficultyNightmare", "Pesadelo"),
        ("difficultyHell", "Tormento"),
        ("tabOnline", "Online"),
        ("tabOffline", "Offline"),
    ]
    .map(|(key, word)| (key.to_string(), word.to_string()));
    LanguagePack::from_words("pt-BR", words).expect("the pack builds")
}

/// The in-game screen: found by its Life or Mana line, two OCR calls a look (the tracked box, then the field), in a window and
/// in full screen, on every look.
#[test]
fn the_in_game_screen_reads_as_in_game_for_two_calls_a_look() {
    for json in [IN_GAME_WINDOW, IN_GAME_FULLSCREEN] {
        assert_eq!(looks_at(json, 6), vec![(Screen::InGame, 2); 6]);
    }
}

/// The character selection screen (a pt-BR client, window): read for 15 calls on the first look and 14 on the next, and the
/// pattern holds. This is `N` of `design.md`'s budget table: the game-search reader is never asked about it.
#[test]
fn the_selection_screen_reads_for_fifteen_and_fourteen_calls_a_look() {
    let looks = looks_with(SELECT_PT_BR_WINDOW, 6, brazilian());
    let expected: Vec<(Screen, usize)> = [15, 14, 15, 14, 15, 14]
        .into_iter()
        .map(|calls| (Screen::CharacterSelect, calls))
        .collect();
    assert_eq!(looks, expected);
}

/// A frame no marker places (text at the bottom that is no HUD line): `Unknown`, for 7 calls on a search look and 5 on the
/// look that rests, alternating. This is `M` of `design.md`'s budget table: the game-search reader adds one read of its
/// header band on a search look and nothing on a resting one, over these numbers.
#[test]
fn an_unplaced_frame_reads_as_unknown_for_seven_and_five_calls_a_look() {
    let looks = looks_at(BOTTOM_TEXT_ONLY, 6);
    let expected: Vec<(Screen, usize)> = [7, 5, 7, 5, 7, 5]
        .into_iter()
        .map(|calls| (Screen::Unknown, calls))
        .collect();
    assert_eq!(looks, expected);
}

/// The fixture of a game-search screen is, today, a frame no marker places; once the game-search reader is asked after
/// `Unknown`, the existing reader's answer for it must not change.
#[test]
fn a_frame_without_a_known_marker_stays_unknown_whatever_text_it_shows() {
    let json = r#"{"height":1056,"lines":[
        {"text":"Join Game","x":700,"y":60,"width":120,"height":22},
        {"text":"Players","x":1100,"y":150,"width":100,"height":22}
    ]}"#;
    assert!(
        looks_at(json, 4)
            .iter()
            .all(|(screen, _)| *screen == Screen::Unknown)
    );
}
