//! What the engine's lines look like without their text (ARR-03, ARR-04; ADR 042). Three pure rules for the telemetry of a
//! reading, none of which lets a name out: the **shape** of a line (capitals as `A`, other letters as `a`, digits as `9`,
//! any other mark as `_`), the **nearest tag** of a line (which fixed word of the vocabulary it is closest to, and how many
//! edits away), and the **vocabulary word** a line equals, if any. A shape keeps the length and the case of a text and
//! nothing else; a tag is one of a closed list; a word is the vocabulary's own spelling, never the read text. No I/O.

use crate::language::{LanguagePack, same_label};
use crate::layout::{PanelRegion, ScreenRegion, panel_region, screen_region};
use crate::vision::Region;
use crate::vocabulary::{edit_distance, squash, threshold};

/// The tags a line can be closest to: each is the fixed name of one word of the language pack (the pack's key in kebab
/// case), so a tag names the same word in every language. The list is closed: no player's text can be one of them.
pub const TAGS: [(&str, &str); 43] = [
    ("party", "party"),
    ("game-name", "gameName"),
    ("password", "password"),
    ("character-level", "characterLevel"),
    ("class-amazon", "classAmazon"),
    ("class-assassin", "classAssassin"),
    ("class-barbarian", "classBarbarian"),
    ("class-druid", "classDruid"),
    ("class-necromancer", "classNecromancer"),
    ("class-paladin", "classPaladin"),
    ("class-sorceress", "classSorceress"),
    ("class-warlock", "classWarlock"),
    ("title-sir", "titleSir"),
    ("title-dame", "titleDame"),
    ("title-lord", "titleLord"),
    ("title-lady", "titleLady"),
    ("title-baron", "titleBaron"),
    ("title-baroness", "titleBaroness"),
    ("title-count", "titleCount"),
    ("title-countess", "titleCountess"),
    ("title-duke", "titleDuke"),
    ("title-duchess", "titleDuchess"),
    ("title-king", "titleKing"),
    ("title-queen", "titleQueen"),
    ("title-slayer", "titleSlayer"),
    ("title-champion", "titleChampion"),
    ("title-patriarch", "titlePatriarch"),
    ("title-matriarch", "titleMatriarch"),
    ("title-destroyer", "titleDestroyer"),
    ("title-conqueror", "titleConqueror"),
    ("title-guardian", "titleGuardian"),
    ("create-new", "createNew"),
    ("life", "life"),
    ("mana", "mana"),
    ("difficulty-label", "difficultyLabel"),
    ("select-difficulty", "selectDifficulty"),
    ("difficulty-normal", "difficultyNormal"),
    ("difficulty-nightmare", "difficultyNightmare"),
    ("difficulty-hell", "difficultyHell"),
    ("tab-online", "tabOnline"),
    ("tab-offline", "tabOffline"),
    ("joined-game", "joinedGame"),
    ("left-game", "leftGame"),
];

/// The fixed tags, for the sanitizer to check a value against.
pub fn tag_names() -> impl Iterator<Item = &'static str> {
    TAGS.iter().map(|(tag, _)| *tag)
}

/// The shape of a text: a capital letter as `A`, any other letter as `a`, a digit as `9`, whitespace as a space and every
/// other mark as `_`. No letter or digit of the text survives.
pub fn shape(text: &str) -> String {
    text.chars()
        .map(|c| {
            if c.is_uppercase() {
                'A'
            } else if c.is_alphabetic() {
                'a'
            } else if c.is_numeric() {
                '9'
            } else if c.is_whitespace() {
                ' '
            } else {
                '_'
            }
        })
        .collect()
}

/// The word of the vocabulary a line is closest to.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Nearest {
    /// The fixed tag of the word (one of `TAGS`).
    pub tag: &'static str,
    /// The edits between the line and the word, both squashed (case, accents, spaces and punctuation ignored).
    pub distance: usize,
    /// Whether the distance is within what the reader accepts as that word (`vocabulary::threshold`).
    pub matched: bool,
}

/// The tag of the word of `pack` that `text` is nearest to, the first in the list on a tie. `None` for a text with no
/// letter, or a pack without any tagged word.
pub fn nearest_tag(text: &str, pack: &LanguagePack) -> Option<Nearest> {
    let read = squash(text);
    if read.is_empty() {
        return None;
    }
    let mut best: Option<Nearest> = None;
    for (tag, key) in TAGS {
        let Some(word) = pack.word(key) else {
            continue;
        };
        let word = squash(word);
        let distance = edit_distance(&read, &word);
        if best.is_none_or(|nearest| distance < nearest.distance) {
            best = Some(Nearest {
                tag,
                distance,
                matched: distance <= threshold(word.chars().count()),
            });
        }
    }
    best
}

/// The vocabulary's own spelling of the word `text` equals (`same_label`: case, accents and spacing ignored), if it equals
/// one. The returned word is the pack's, never the read text, so only a vocabulary word can come out of it.
pub fn vocabulary_word(text: &str, pack: &LanguagePack) -> Option<String> {
    TAGS.iter().find_map(|(_, key)| {
        pack.word(key)
            .filter(|word| same_label(text, word))
            .map(str::to_string)
    })
}

/// Whether `text` has the shape of a generated game name (ADR 017): `mm`, an activity and difficulty code in lowercase
/// letters, `-` and a number. Such a name is public (the site wrote it), unlike a name a player chose.
pub fn is_generated_name(text: &str) -> bool {
    let Some(rest) = text.strip_prefix("mm") else {
        return false;
    };
    let Some((head, number)) = rest.split_once('-') else {
        return false;
    };
    !head.is_empty()
        && head.bytes().all(|byte| byte.is_ascii_lowercase())
        && !number.is_empty()
        && number.bytes().all(|byte| byte.is_ascii_digit())
}

/// The text of a line the telemetry may carry in every tier: the vocabulary word it equals, or the generated game name it
/// is. `None` for any other line, whatever it says (ARR-04).
pub fn public_text(text: &str, pack: &LanguagePack) -> Option<String> {
    let trimmed = text.trim();
    if is_generated_name(trimmed) {
        return Some(trimmed.to_string());
    }
    vocabulary_word(trimmed, pack)
}

/// The fixed word of `ocr.area` when the box asked is none of the layout's.
pub const OTHER_AREA: &str = "other";

/// The screen regions an area is named after.
const SCREEN_AREAS: [(&str, ScreenRegion); 11] = [
    ("create-new", ScreenRegion::CreateNew),
    ("life", ScreenRegion::Life),
    ("area-difficulty", ScreenRegion::AreaDifficulty),
    ("card-column", ScreenRegion::CardColumn),
    ("popup-area", ScreenRegion::PopupArea),
    ("hud-band", ScreenRegion::HudBand),
    ("automap-area", ScreenRegion::AutomapArea),
    ("automap-name", ScreenRegion::AutomapName),
    ("chat-area", ScreenRegion::ChatArea),
    ("create-new-area", ScreenRegion::CreateNewArea),
    ("select-difficulty", ScreenRegion::SelectDifficulty),
];

/// The Party panel's regions an area is named after.
const PANEL_AREAS: [(&str, PanelRegion); 2] = [
    ("party-panel", PanelRegion::PartyPanel),
    ("party-fixed", PanelRegion::PartyFixed),
];

/// Every name `area_name` can return.
pub fn area_names() -> impl Iterator<Item = &'static str> {
    SCREEN_AREAS
        .iter()
        .map(|(name, _)| *name)
        .chain(PANEL_AREAS.iter().map(|(name, _)| *name))
        .chain(std::iter::once(OTHER_AREA))
}

/// The name of the layout region that is exactly `asked` in a client of `width` x `height`, else `other`: which area of the
/// layout a read searched, as a fixed word (ARR-02).
pub fn area_name(asked: Region, width: u32, height: u32) -> &'static str {
    SCREEN_AREAS
        .iter()
        .find(|(_, region)| screen_region(*region, width, height) == Some(asked))
        .map(|(name, _)| *name)
        .or_else(|| {
            PANEL_AREAS
                .iter()
                .find(|(_, region)| panel_region(*region, width, height) == Some(asked))
                .map(|(name, _)| *name)
        })
        .unwrap_or(OTHER_AREA)
}

#[cfg(test)]
mod tests {
    use super::{
        OTHER_AREA, TAGS, area_name, area_names, is_generated_name, nearest_tag, public_text,
        shape, tag_names, vocabulary_word,
    };
    use crate::layout::{ScreenRegion, screen_region};
    use crate::vision::Region;

    #[test]
    fn the_box_of_a_layout_region_is_named_and_any_other_box_is_other() {
        let create_new = screen_region(ScreenRegion::CreateNewArea, 1920, 1080).expect("resolves");
        assert_eq!(area_name(create_new, 1920, 1080), "create-new-area");
        let card_column = screen_region(ScreenRegion::CardColumn, 1280, 720).expect("resolves");
        assert_eq!(area_name(card_column, 1280, 720), "card-column");
        let elsewhere = Region {
            x: 3,
            y: 5,
            width: 7,
            height: 11,
        };
        assert_eq!(area_name(elsewhere, 1920, 1080), OTHER_AREA);
        assert!(area_names().any(|name| name == "other"));
        assert!(area_names().any(|name| name == "party-panel"));
    }

    use crate::language::LanguagePack;

    #[test]
    fn a_shape_keeps_the_length_and_the_case_and_no_letter_or_digit() {
        assert_eq!(shape("Create New"), "Aaaaaa Aaa");
        assert_eq!(shape("Bob_77 x"), "Aaa_99 a");
        assert_eq!(shape("Ação"), "Aaaa");
        assert_eq!(shape(""), "");
        for text in ["Create New", "xX_Slayer_Xx", "Lvl 99 Müller", "Σίσυφος 12"] {
            let shaped = shape(text);
            assert_eq!(shaped.chars().count(), text.chars().count(), "{text}");
            assert!(
                shaped.chars().all(|c| "Aa9_ ".contains(c)),
                "{text} -> {shaped}"
            );
        }
    }

    #[test]
    fn every_tag_names_a_word_of_the_english_pack_and_is_unique() {
        let english = LanguagePack::english();
        for (tag, key) in TAGS {
            assert!(english.word(key).is_some(), "{tag}: no word for {key}");
            assert!(
                tag.bytes().all(|b| b.is_ascii_lowercase() || b == b'-'),
                "{tag}"
            );
        }
        let mut seen: Vec<&str> = tag_names().collect();
        seen.sort_unstable();
        seen.dedup();
        assert_eq!(seen.len(), TAGS.len(), "a tag appears twice");
    }

    #[test]
    fn a_misread_label_is_nearest_to_its_word_with_the_edits() {
        let english = LanguagePack::english();
        let nearest = nearest_tag("Create Nsw", &english).expect("letters");
        assert_eq!((nearest.tag, nearest.distance), ("create-new", 1));
        assert!(nearest.matched);
        let exact = nearest_tag("CREATE NEW", &english).expect("letters");
        assert_eq!((exact.tag, exact.distance), ("create-new", 0));
    }

    #[test]
    fn a_text_as_near_to_two_words_is_the_first_of_the_list() {
        // Two tagged words that are the same word: a tie, which `nearest_tag` settles for the first in the list.
        let english = LanguagePack::english();
        let party = english.word("party").expect("the English party word");
        let words = TAGS.iter().map(|(_, key)| {
            let word = if *key == "gameName" {
                party
            } else {
                english.word(key).unwrap_or(party)
            };
            ((*key).to_string(), word.to_string())
        });
        let pack = LanguagePack::from_words("test", words).expect("the pack builds");
        let nearest = nearest_tag(party, &pack).expect("letters");
        assert_eq!((nearest.tag, nearest.distance), ("party", 0));
    }

    #[test]
    fn a_name_is_far_from_every_word_and_the_tag_is_still_one_of_the_list() {
        let english = LanguagePack::english();
        let nearest = nearest_tag("Zzyzxqvk", &english).expect("letters");
        assert!(!nearest.matched, "{nearest:?}");
        assert!(tag_names().any(|tag| tag == nearest.tag));
        assert_eq!(nearest_tag("12 ::", &english), None, "no letter, no tag");
        assert_eq!(nearest_tag("", &english), None);
    }

    #[test]
    fn only_a_vocabulary_word_or_a_generated_name_is_public_text() {
        let english = LanguagePack::english();
        assert_eq!(
            vocabulary_word("  CREATE   new ", &english).as_deref(),
            Some("Create New"),
            "the pack's spelling, not the read text"
        );
        assert_eq!(
            public_text("mmbaalh-19", &english).as_deref(),
            Some("mmbaalh-19")
        );
        assert_eq!(
            public_text("Sorceress", &english).as_deref(),
            Some("Sorceress")
        );
        for text in [
            "Alice",
            "Create Nsw",
            "mmBob-1",
            "mm-1",
            "mmbaal-",
            "Hello mmbaalh-19",
            "",
        ] {
            assert_eq!(public_text(text, &english), None, "{text}");
        }
    }

    #[test]
    fn a_generated_name_is_mm_a_code_a_hyphen_and_a_number() {
        assert!(is_generated_name("mmbaalh-19"));
        assert!(is_generated_name("mmpvpn-2"));
        for text in [
            "",
            "mm",
            "mm-1",
            "mmx-",
            "MMbaalh-19",
            "mmbaal-1a",
            "xmmbaalh-19",
        ] {
            assert!(!is_generated_name(text), "{text}");
        }
    }
}
