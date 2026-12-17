//! The fixture font draws every glyph of the pt-BR words (pt-br-select-screen PBS-06): a character the font lacks would be
//! drawn as a blank box, and a drawn fixture would then prove nothing about the accents of the real client. Lessons: prove OCR
//! on the real font with every glyph.

use ab_glyph::{Font, FontRef};

const FONT: &[u8] = include_bytes!("../../../fixtures/fonts/SourceSans3-VF.ttf");
const PT_BR_FILE: &str = include_str!("../../resources/lang/pt-BR.json");

/// Every accented letter pt-BR text can show, lower and upper case, plus the ordinal and degree signs.
const PT_BR_LETTERS: &str = "ãâáàäéêèíìóôõòúùüçñÃÂÁÀÄÉÊÈÍÌÓÔÕÒÚÙÜÇÑ";
const PT_BR_SIGNS: &str = "ºª°.:/-";

fn missing(font: &FontRef, text: &str) -> Vec<String> {
    text.chars()
        .filter(|c| !c.is_whitespace() && font.glyph_id(*c).0 == 0)
        .map(|c| format!("U+{:04X} {c}", c as u32))
        .collect()
}

#[test]
fn the_font_has_an_outline_for_every_character_of_the_shipped_pt_br_words() {
    let font = FontRef::try_from_slice(FONT).expect("the fixture font is readable");
    let file: serde_json::Value = serde_json::from_str(PT_BR_FILE).expect("the pt-BR file parses");
    let words = file["words"].as_object().expect("the file has words");
    assert!(!words.is_empty());
    for (key, word) in words {
        let word = word.as_str().expect("a word is text");
        assert!(
            missing(&font, word).is_empty(),
            "the font lacks {:?} of {key} ({word})",
            missing(&font, word)
        );
    }
}

#[test]
fn the_font_has_an_outline_for_every_accent_and_sign_of_pt_br() {
    let font = FontRef::try_from_slice(FONT).expect("the fixture font is readable");
    for text in [PT_BR_LETTERS, PT_BR_SIGNS] {
        assert!(
            missing(&font, text).is_empty(),
            "the font lacks {:?}",
            missing(&font, text)
        );
    }
}

#[test]
fn a_character_the_font_lacks_is_reported_with_its_code_point() {
    let font = FontRef::try_from_slice(FONT).expect("the fixture font is readable");
    assert_eq!(missing(&font, "a\u{10FFFD}"), ["U+10FFFD \u{10FFFD}"]);
}
