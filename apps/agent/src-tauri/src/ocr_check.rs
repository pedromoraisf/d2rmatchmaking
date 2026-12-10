//! The maintainer's Windows OCR check of the screenshots in one folder (apps/agent/README.md, "The Party panel check"). The
//! `ocr_check` test (adapters/windows_ocr.rs) and the standalone `ocr-check.exe` (examples/ocr-check.rs) both call
//! `check_folder`, so both read the five files with the same production reading code. The screenshots are the
//! maintainer's own: nothing here commits, copies or keeps them (ADR 010: the agent reads only the files it is given).
use std::path::Path;
use std::sync::Arc;

use d2rmm_agent_core::game_search_reader::GameSearchReader;
use d2rmm_agent_core::messages::FrameReading;
use d2rmm_agent_core::party::read_panel_for;
use d2rmm_agent_core::ports::{FrameReader, Rgba, TextReader};
use d2rmm_agent_core::screen_reader::ScreenReader;
use d2rmm_agent_domain::anchors;
use d2rmm_agent_domain::characters::{Class, Difficulty, Title};
use d2rmm_agent_domain::game_name_match::{FieldRead, read_field, read_panel_field};
use d2rmm_agent_domain::game_search::{self};
use d2rmm_agent_domain::game_search_layout::{
    GameSearchRegion, fragment_reach, game_search_region, grid_tolerance,
};
use d2rmm_agent_domain::language::LanguagePack;
use d2rmm_agent_domain::layout::{PanelRegion, ScreenRegion, panel_region, screen_region};
use d2rmm_agent_domain::name_diff::closest_reading_diff;
use d2rmm_agent_domain::presence::Screen;
use d2rmm_agent_domain::vision::{Region, TextLine};

use crate::game_search_check::{
    check_game_search, dialog_lines, expectations, game_search_print, layout_lines,
};

/// The five screenshots the check reads, in the order it prints them: three Party frames, then the selection screen and its
/// difficulty popup. `scripts/agent/ocr-check.mjs` names the same five files.
pub const SCREENSHOTS: [&str; 5] = [
    "maintainer-party-revealed.png",
    "maintainer-party-revealed-tooltip.png",
    "maintainer-party-masked.png",
    "maintainer-select-screen.png",
    "maintainer-select-difficulty.png",
];

/// The room's name the maintainer's Party screenshots show when the name is revealed.
pub const PARTY_ROOM_NAME: &str = "DUEL NK LOCKS";

const PARTY_PREFIX: &str = "maintainer-party-";
const PNG_SUFFIX: &str = ".png";

/// The expected game name of a `maintainer-party-<gamename>.png` file: the name exactly as typed in game
/// (`maintainer-party-mmbaalh-19.png` is `mmbaalh-19`). `None` for the five known files, for any other file, and for a name
/// that is empty, holds a path separator or lacks the shape of a generated game name.
pub fn generated_name_of(file: &str) -> Option<&str> {
    if SCREENSHOTS.contains(&file) {
        return None;
    }
    let name = file.strip_prefix(PARTY_PREFIX)?.strip_suffix(PNG_SUFFIX)?;
    if name.is_empty() || name.contains(['/', '\\']) || !is_generated_game_name(name) {
        return None;
    }
    Some(name)
}

/// What a Party file expects: the public room name revealed or masked for the three known files, the generated name revealed
/// for a `maintainer-party-<gamename>.png`. `None` for any other file.
pub fn party_expectation(file: &str) -> Option<(&str, FieldRead)> {
    match file {
        "maintainer-party-revealed.png" | "maintainer-party-revealed-tooltip.png" => {
            Some((PARTY_ROOM_NAME, FieldRead::Matched))
        }
        "maintainer-party-masked.png" => Some((PARTY_ROOM_NAME, FieldRead::Masked)),
        _ => generated_name_of(file).map(|name| (name, FieldRead::Matched)),
    }
}

/// Whether `name` has the shape of a generated game name (`mm` + activity + difficulty code + `-` + number): such a name is
/// not personal data, so a reason may print the edits against it.
pub fn is_generated_game_name(name: &str) -> bool {
    let Some(rest) = name.strip_prefix("mm") else {
        return false;
    };
    let Some((head, number)) = rest.split_once('-') else {
        return false;
    };
    !head.is_empty()
        && head.bytes().all(|b| b.is_ascii_lowercase())
        && !number.is_empty()
        && number.bytes().all(|b| b.is_ascii_digit())
}

const AUTOMAP_PREFIX: &str = "maintainer-automap-";
const CHAT_PREFIX: &str = "maintainer-chat-";

/// The language of the client a print was taken on, from its file name (`en` or `pt`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PrintLanguage {
    English,
    Portuguese,
}

/// What a chat line says happened: a player joined the game or left it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChatClass {
    Joined,
    Left,
    /// A print that holds a joined and a left line, and whose file name names no event (`maintainer-chat-en-mmbaalh-19.png`).
    /// Only a verdict reports it, for a file that says no event; a file name never expects it.
    Both,
}

impl ChatClass {
    fn word(self) -> &'static str {
        match self {
            ChatClass::Joined => "joined",
            ChatClass::Left => "left",
            ChatClass::Both => "both",
        }
    }
}

/// What a chat print expects: the client's language, and the event class when the file name says it (`joined-` or `left-`
/// after the language). `None` for the class means the file does not say: the verdict then only needs exactly one class found,
/// and its diagnostics print which (a class is a fixed word, never a read text).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ChatExpectation {
    pub language: PrintLanguage,
    pub class: Option<ChatClass>,
}

/// The language and the rest of a `<prefix><language>-<rest>.png` file name.
fn language_and_rest<'a>(file: &'a str, prefix: &str) -> Option<(PrintLanguage, &'a str)> {
    let tail = file.strip_prefix(prefix)?.strip_suffix(PNG_SUFFIX)?;
    let (language, rest) = tail.split_once('-')?;
    let language = match language {
        "en" => PrintLanguage::English,
        "pt" => PrintLanguage::Portuguese,
        _ => return None,
    };
    (!rest.is_empty()).then_some((language, rest))
}

/// The generated game name the automap of `maintainer-automap-<language>-<gamename>.png` shows
/// (`maintainer-automap-en-mmbaalh-19.png` is `mmbaalh-19`). `None` for any other file and for a name that lacks the shape of
/// a generated game name.
pub fn automap_expectation(file: &str) -> Option<&str> {
    let (_, name) = language_and_rest(file, AUTOMAP_PREFIX)?;
    is_generated_game_name(name).then_some(name)
}

/// What `maintainer-chat-<language>-<what>.png` expects. `<what>` is `joined-...` or `left-...` (the event), or any other
/// lower-case word, digit and dash run (a generated name, for a print whose event the file does not say). `None` for any
/// other file.
pub fn chat_expectation(file: &str) -> Option<ChatExpectation> {
    let (language, rest) = language_and_rest(file, CHAT_PREFIX)?;
    if !rest
        .bytes()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
    {
        return None;
    }
    let class = if rest.starts_with("joined-") {
        Some(ChatClass::Joined)
    } else if rest.starts_with("left-") {
        Some(ChatClass::Left)
    } else {
        None
    };
    Some(ChatExpectation { language, class })
}

/// The wide area the automap check reads for the game name line: the whole width of the top quarter of the client. The name
/// sits at the top of the automap, and where it sits across window and full screen is what the first `ocr-real` diagnostics
/// measure (game-name-reading O1), so this is a band, never one box. Diagnostics only until `ScreenRegion::AutomapName`.
pub fn automap_band(width: u32, height: u32) -> Region {
    Region {
        x: 0,
        y: 0,
        width,
        height: height / 4,
    }
}

/// The wide area the chat check reads: the left three fifths of the client, from half its height to 95%. D2R draws the chat at
/// the bottom left, open or fading; where its lines sit is what the first `ocr-real` diagnostics measure (game-name-reading
/// O1). Diagnostics only until `ScreenRegion::ChatArea`.
pub fn chat_band(width: u32, height: u32) -> Region {
    Region {
        x: 0,
        y: height / 2,
        width: width * 3 / 5,
        height: height * 45 / 100,
    }
}

/// The candidate phrases of the chat's joined and left lines, in game text (never a player name). They are not product data:
/// a candidate only becomes one when `ocr-real` shows it found on the matching print (game-name-reading, O1 note). Compared
/// lower-case with the whitespace removed on both sides, since the engine spaces the words unevenly.
const CHAT_CANDIDATES: [(PrintLanguage, ChatClass, &str); 6] = [
    (
        PrintLanguage::English,
        ChatClass::Joined,
        "joined our world",
    ),
    (PrintLanguage::English, ChatClass::Left, "left our world"),
    (
        PrintLanguage::Portuguese,
        ChatClass::Joined,
        "entrou em nosso mundo",
    ),
    (
        PrintLanguage::Portuguese,
        ChatClass::Joined,
        "entrou no nosso mundo",
    ),
    (
        PrintLanguage::Portuguese,
        ChatClass::Left,
        "saiu do nosso mundo",
    ),
    (
        PrintLanguage::Portuguese,
        ChatClass::Left,
        "saiu de nosso mundo",
    ),
];

fn compact(text: &str) -> String {
    text.chars()
        .filter(|c| !c.is_whitespace())
        .flat_map(char::to_lowercase)
        .collect()
}

/// What the chat band showed, with no text: per variant the number of lines, which candidates were found in some line, whether
/// a line holding one had something before it (the player's name was read) and the boxes of the lines holding one.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct ChatReading {
    pub lines_per_variant: Vec<usize>,
    pub found: [bool; CHAT_CANDIDATES.len()],
    pub name_read: bool,
    pub boxes: Vec<Region>,
    /// Per language, the edit operations of the nearest read to a candidate phrase when no candidate was found: a stretch of
    /// a line within one or two edits of a phrase, as `sub(read>expected)@i` (the phrases are game text, never a player
    /// name; a character outside `[a-z0-9]` prints as `?`, or `~` when it is not ASCII).
    pub near_phrase: Vec<(PrintLanguage, String)>,
}

/// A character of a chat read as it may be printed: `[a-z0-9]` as is, `~` outside ASCII, `?` for any other ASCII character.
fn chat_glyph(c: char) -> char {
    if c.is_ascii_lowercase() || c.is_ascii_digit() {
        c
    } else if c.is_ascii() {
        '?'
    } else {
        '~'
    }
}

/// The fixed end of a candidate phrase of `language`, which sits at the end of its line: the stretch the diagnostic anchors on.
fn phrase_tail(language: PrintLanguage) -> &'static str {
    match language {
        PrintLanguage::English => "ourworld",
        PrintLanguage::Portuguese => "nossomundo",
    }
}

/// The substitutions that turn `window` into `part` (equal lengths) as `sub(read>expected)@i`, `i` counting from `offset` in
/// the phrase; `None` unless one or two characters differ.
fn substitutions(window: &[char], part: &[char], offset: usize) -> Option<String> {
    if window.len() != part.len() {
        return None;
    }
    let ops: Vec<String> = window
        .iter()
        .zip(part)
        .enumerate()
        .filter(|(_, (read, want))| read != want)
        .map(|(i, (read, want))| format!("sub({}>{want})@{}", chat_glyph(*read), offset + i))
        .collect();
    (1..=2).contains(&ops.len()).then(|| ops.join(","))
}

/// The substitutions of the stretch of `line` that is the misread part of `phrase` (a candidate of `language`), or `None`.
/// A read character is printed only from the phrase's own span, never from the text before it where a player's name sits:
/// - the line ends with the phrase's exact tail (`ourworld`, `nossomundo`): the stretch just before it as long as the rest of
///   the phrase is compared with that rest, whose first two characters must be exact, and which must begin at the line's
///   start, after whitespace or after a non-alphanumeric character (so no character of the text before the phrase, a name
///   included, can fall on a printed position);
/// - or the line holds the phrase's exact rest right before its last characters: those last characters are compared with the
///   tail. They follow the rest, so the name (which precedes it) is never among them.
///
/// Anything else, including a stretch that would need to begin in the text before the phrase, gives `None`.
fn nearest_phrase_ops(language: PrintLanguage, line: &str, phrase: &str) -> Option<String> {
    let tail: Vec<char> = phrase_tail(language).chars().collect();
    let phrase_chars: Vec<char> = phrase.chars().collect();
    let rest_len = phrase_chars.len().checked_sub(tail.len())?;
    let (rest, want_tail) = phrase_chars.split_at(rest_len);
    // The line without its whitespace and lower-cased (as `compact`), with for each character whether whitespace or the line's
    // start came right before it.
    let mut chars: Vec<char> = Vec::new();
    let mut after_gap: Vec<bool> = Vec::new();
    let mut gap = true;
    for c in line.chars() {
        if c.is_whitespace() {
            gap = true;
        } else {
            for lower in c.to_lowercase() {
                chars.push(lower);
                after_gap.push(gap);
                gap = false;
            }
        }
    }
    if chars.ends_with(want_tail) {
        let before = chars.len() - tail.len();
        let start = before.checked_sub(rest_len)?;
        // The stretch must begin where the phrase begins: at the line's start, after whitespace, or after a character that is
        // no letter or digit. Otherwise it may begin inside a player's name (one that ends in the phrase's first letters), and a
        // character of the name could print as a substitution.
        let begins_the_phrase =
            start == 0 || after_gap[start] || !chars[start - 1].is_alphanumeric();
        if !begins_the_phrase {
            return None;
        }
        let window = &chars[start..before];
        return if window.len() >= 2 && window[..2] == rest[..2] {
            substitutions(window, rest, 0)
        } else {
            None
        };
    }
    let from = chars.len().checked_sub(tail.len())?;
    let rest_at = from.checked_sub(rest_len)?;
    if chars[rest_at..from] == *rest {
        return substitutions(&chars[from..], want_tail, rest_len);
    }
    None
}

/// Reads the chat band as the agent reads a text area (every variant's lines) and keeps no text.
pub fn read_chat(reader: &dyn TextReader, image: &Rgba) -> ChatReading {
    let area = chat_band(image.width, image.height);
    chat_reading(&reader.read_line_variants(image, area))
}

/// `read_chat` over lines already read.
pub fn chat_reading(variants: &[Vec<TextLine>]) -> ChatReading {
    let mut reading = ChatReading {
        lines_per_variant: variants.iter().map(Vec::len).collect(),
        ..ChatReading::default()
    };
    for line in variants.iter().flatten() {
        let text = compact(&line.text);
        let mut holds_one = false;
        for (index, (_, _, phrase)) in CHAT_CANDIDATES.iter().enumerate() {
            if let Some(at) = text.find(&compact(phrase)) {
                reading.found[index] = true;
                reading.name_read |= at > 0;
                holds_one = true;
            }
        }
        if holds_one {
            reading.boxes.push(line.region);
        }
    }
    if !reading.found.iter().any(|found| *found) {
        for language in [PrintLanguage::English, PrintLanguage::Portuguese] {
            let near = CHAT_CANDIDATES
                .iter()
                .filter(|(l, _, _)| *l == language)
                .flat_map(|(_, _, phrase)| {
                    let phrase = compact(phrase);
                    variants
                        .iter()
                        .flatten()
                        .filter_map(move |line| nearest_phrase_ops(language, &line.text, &phrase))
                })
                .min_by_key(|ops| ops.matches("sub(").count());
            if let Some(ops) = near {
                reading.near_phrase.push((language, ops));
            }
        }
    }
    reading
}

impl ChatReading {
    /// Whether a candidate phrase of `language` and `class` was found.
    pub fn found_class(&self, language: PrintLanguage, class: ChatClass) -> bool {
        CHAT_CANDIDATES
            .iter()
            .zip(self.found)
            .any(|((l, c, _), found)| *l == language && *c == class && found)
    }

    /// The class found among the candidates of `language`: `Ok` when exactly one class was found, else `none` or `both`.
    pub fn class_for(&self, language: PrintLanguage) -> Result<ChatClass, &'static str> {
        match (
            self.found_class(language, ChatClass::Joined),
            self.found_class(language, ChatClass::Left),
        ) {
            (true, false) => Ok(ChatClass::Joined),
            (false, true) => Ok(ChatClass::Left),
            (true, true) => Err("both"),
            (false, false) => Err("none"),
        }
    }
}

/// The chat verdict: exactly one class found among the candidates of the print's language, equal to the expected class when the
/// file names it, with the player's name read before the phrase. The error holds counts, classes and booleans only.
pub fn check_chat_reading(
    reading: &ChatReading,
    expected: ChatExpectation,
) -> Result<ChatClass, String> {
    let lines: usize = reading.lines_per_variant.iter().sum();
    let found = match reading.class_for(expected.language) {
        Ok(class) => class,
        // A print whose file names no event may hold both a joined and a left line.
        Err("both") if expected.class.is_none() => ChatClass::Both,
        Err(which) => {
            return Err(format!(
                "joined or left phrase: {which} found among the candidates of the print's language, {lines} chat lines over {} variants",
                reading.lines_per_variant.len()
            ));
        }
    };
    if let Some(class) = expected.class
        && class != found
    {
        return Err(format!(
            "the event is {}, expected {}",
            found.word(),
            class.word()
        ));
    }
    if !reading.name_read {
        return Err(format!(
            "the {} phrase is found but nothing is read before it (no name)",
            found.word()
        ));
    }
    Ok(found)
}

/// The chat diagnostics of one print: per variant the line count, then one boolean per candidate phrase (`found` or
/// `not found`, never the text read), the class found per language, whether a name was read before the phrase, and the pixel
/// box of every line that holds a candidate. No line's text is printed.
pub fn chat_diagnostics(reading: &ChatReading) -> Vec<String> {
    let mut out = Vec::new();
    for (index, lines) in reading.lines_per_variant.iter().enumerate() {
        out.push(format!("  chat band, variant {index}: {lines} lines"));
    }
    for (index, ((language, class, _), found)) in
        CHAT_CANDIDATES.iter().zip(reading.found).enumerate()
    {
        let language = match language {
            PrintLanguage::English => "en",
            PrintLanguage::Portuguese => "pt",
        };
        out.push(format!(
            "  phrase-candidate-{}={} ({language}, {})",
            index + 1,
            if found { "found" } else { "not found" },
            class.word()
        ));
    }
    for (name, language) in [
        ("en", PrintLanguage::English),
        ("pt", PrintLanguage::Portuguese),
    ] {
        let class = match reading.class_for(language) {
            Ok(class) => class.word(),
            Err(which) => which,
        };
        out.push(format!("  chat event class ({name} candidates): {class}"));
    }
    out.push(format!(
        "  chat name read before the phrase: {}",
        if reading.name_read { "yes" } else { "no" }
    ));
    for line_box in &reading.boxes {
        out.push(format!(
            "  chat line holding a phrase: x {} y {} width {} height {}",
            line_box.x, line_box.y, line_box.width, line_box.height
        ));
    }
    out
}

/// The lines the automap band's line pass returned, per variant.
pub fn read_automap(reader: &dyn TextReader, image: &Rgba) -> Vec<Vec<TextLine>> {
    reader.read_line_variants(image, automap_band(image.width, image.height))
}

/// Whether a line of the automap band has the shape of a generated game name (public, so its text may be printed).
fn name_shaped(text: &str) -> bool {
    is_generated_game_name(&text.trim().to_lowercase())
}

/// What of a line may be the name: the whole line, what follows its last `:` or `;` (the automap writes `<label>: <name>`), and
/// its last word, the same three reads `anchors::find_name_line` makes.
fn name_candidates(text: &str) -> [&str; 3] {
    [
        text,
        text.rsplit([':', ';']).next().unwrap_or(text),
        text.split_whitespace().next_back().unwrap_or(""),
    ]
}

/// Per variant, how the closest read of the band differs from the expected generated name (public: the name is generated), as
/// edit operations in the fixed alphabet of `name_diff` (`far` past four edits). It names the glyph the engine returned for a
/// letter or digit of the name, never a line's text.
pub fn automap_edit_diagnostics(variants: &[Vec<TextLine>], expected_name: &str) -> Vec<String> {
    variants
        .iter()
        .enumerate()
        .map(|(index, lines)| {
            let reads: Vec<&str> = lines
                .iter()
                .flat_map(|line| name_candidates(&line.text))
                .collect();
            let diff = closest_reading_diff(&reads, expected_name)
                .unwrap_or_else(|| "no text".to_string());
            format!("  automap name line, variant {index}: closest read differs by [{diff}]")
        })
        .collect()
}

/// The automap verdict: some line of some variant reads as the room's generated name by the production match
/// (`read_field`). The error holds counts and the name-shaped reads (a generated name is public); every other line's text
/// stays out, the band holding other players' text.
pub fn check_automap_reading(
    variants: &[Vec<TextLine>],
    expected_name: &str,
) -> Result<(), String> {
    let lines: Vec<&TextLine> = variants.iter().flatten().collect();
    if lines.iter().any(|line| {
        name_candidates(&line.text)
            .iter()
            .any(|candidate| read_field(candidate, expected_name) == FieldRead::Matched)
    }) {
        return Ok(());
    }
    let shaped: Vec<&str> = lines
        .iter()
        .map(|line| line.text.trim())
        .filter(|text| name_shaped(text))
        .collect();
    Err(format!(
        "no line of the automap band reads as the expected name: {} lines over {} variants, {} shaped like a generated name {shaped:?}",
        lines.len(),
        variants.len(),
        shaped.len()
    ))
}

/// The automap diagnostics of one print: per variant the number of lines, and per line its box and whether it is shaped like a
/// generated name. A shaped line prints its text (a generated name is public); any other line prints its shape (a letter,
/// a digit or another character each) and never its text.
pub fn automap_diagnostics(variants: &[Vec<TextLine>]) -> Vec<String> {
    let mut out = Vec::new();
    for (index, lines) in variants.iter().enumerate() {
        out.push(format!(
            "  automap band, variant {index}: {} lines",
            lines.len()
        ));
        for line in lines {
            let shaped = name_shaped(&line.text);
            let shown: String = if shaped {
                line.text.trim().to_string()
            } else {
                line.text
                    .chars()
                    .map(|c| {
                        if c.is_alphabetic() {
                            'a'
                        } else if c.is_numeric() {
                            '9'
                        } else {
                            c
                        }
                    })
                    .collect()
            };
            out.push(format!(
                "    x {} y {} width {} height {}: name-shaped {} [{}]",
                line.region.x,
                line.region.y,
                line.region.width,
                line.region.height,
                if shaped { "yes" } else { "no" },
                shown
            ));
        }
    }
    out
}

/// The files the check reads in `dir`: the five known ones, then every `maintainer-party-<gamename>.png`,
/// `maintainer-automap-<language>-<gamename>.png` and `maintainer-chat-<language>-<what>.png` found there, sorted by name. A
/// file of any other name is left alone.
pub fn folder_screenshots(dir: &Path) -> Vec<String> {
    let mut extra: Vec<String> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|file| {
            generated_name_of(file).is_some()
                || select_expectation(file)
                    .is_some_and(|expected| expected.language == PrintLanguage::Portuguese)
                || automap_expectation(file).is_some()
                || chat_expectation(file).is_some()
                || game_search_print(file).is_some()
        })
        .collect();
    extra.sort();
    SCREENSHOTS
        .iter()
        .map(|name| name.to_string())
        .chain(extra)
        .collect()
}

/// A card as the character checks compare it: name, class, level and title.
pub type Card = (&'static str, Class, u8, Option<Title>);

/// The first two cards of the maintainer's selection screen (2026-11-10): a titled Matriarch and an untitled Sorceress.
pub const MAINTAINER_CARDS: [Card; 2] = [
    ("vukVuka", Class::Sorceress, 88, Some(Title::Matriarch)),
    ("vukaDao", Class::Sorceress, 11, None),
];

/// The first two cards of the maintainer's pt-BR selection print `maintainer-select-pt-screen.png`, as the maintainer's print
/// shows them (confirmed 2026-11-30; the game draws names in small caps, so the case of a name is a reading and names are
/// compared without case): a titled Matriarca (selected) and an untitled Maga, ONLINE tab, no ladder or hardcore mark. The
/// difficulty popup print's cards are whatever CI reads, in counts (pt-br-select-screen T9).
pub const PT_CARDS: [Card; 2] = [
    ("vukVuka", Class::Sorceress, 88, Some(Title::Matriarch)),
    ("vukaDao", Class::Sorceress, 11, None),
];

/// What a selection print expects: the language of the client it was taken on, whether the difficulty popup is open on it, and
/// the cards its first two slots show.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SelectExpectation {
    pub language: PrintLanguage,
    pub popup: bool,
    pub cards: &'static [Card],
}

/// What a selection print's file name expects (pt-br-select-screen PBS-05): `maintainer-select-screen.png` and
/// `maintainer-select-difficulty.png` are the English client's, `maintainer-select-pt-screen.png` and
/// `maintainer-select-pt-difficulty.png` the Brazilian client's. `None` for any other file.
pub fn select_expectation(file: &str) -> Option<SelectExpectation> {
    let (language, popup) = match file {
        "maintainer-select-screen.png" => (PrintLanguage::English, false),
        "maintainer-select-difficulty.png" => (PrintLanguage::English, true),
        "maintainer-select-pt-screen.png" => (PrintLanguage::Portuguese, false),
        "maintainer-select-pt-difficulty.png" => (PrintLanguage::Portuguese, true),
        _ => return None,
    };
    let cards: &'static [Card] = match language {
        PrintLanguage::English => &MAINTAINER_CARDS,
        PrintLanguage::Portuguese => &PT_CARDS,
    };
    Some(SelectExpectation {
        language,
        popup,
        cards,
    })
}

/// The bright list print that comes before a popup print in the same session (pt-br-select-screen b2): the list whose cards a card
/// refused under the dimming popup but named alike takes its class, level and title from. `None` for any other file.
pub fn list_print_of(popup_print: &str) -> Option<&'static str> {
    match popup_print {
        "maintainer-select-difficulty.png" => Some("maintainer-select-screen.png"),
        "maintainer-select-pt-difficulty.png" => Some("maintainer-select-pt-screen.png"),
        _ => None,
    }
}

/// A PNG, decoded to RGBA8. The error names what failed, so the check prints it for the file.
pub fn read_screenshot(path: &Path) -> Result<Rgba, String> {
    let bytes = std::fs::read(path).map_err(|error| format!("cannot be read: {error}"))?;
    let mut decoder = png::Decoder::new(std::io::Cursor::new(bytes))
        .read_info()
        .map_err(|error| format!("is not a PNG: {error}"))?;
    let mut pixels = vec![
        0;
        decoder
            .output_buffer_size()
            .ok_or_else(|| "is too large to decode".to_string())?
    ];
    let info = decoder
        .next_frame(&mut pixels)
        .map_err(|error| format!("does not decode: {error}"))?;
    Ok(Rgba {
        width: info.width,
        height: info.height,
        pixels,
    })
}

/// A committed PNG, decoded to RGBA8. Used by the tests, where a committed image that does not decode is a bug.
pub fn decode_png(path: &str) -> Rgba {
    read_screenshot(Path::new(path)).expect("the committed image decodes")
}

/// Reads one Party frame: the panel must be open, and the Game Name field must read as `expected` for the room's name
/// `expected_name`, with the readings combined as the agent combines them (`read_field_variants`). The error names what was
/// read, so a failure shows the OCR text.
pub fn check_party(
    reader: &dyn TextReader,
    image: &Rgba,
    expected_name: &str,
    expected: FieldRead,
) -> Result<(), String> {
    check_party_reads(reader, image, expected_name, expected, true)
}

/// `check_party`, with the error's text chosen by `show_reads`. Without it the error names no text the engine read from the
/// Game Name field (it is a player's game name): only whether the panel is open and the field's kind (Matched, Masked, Other).
pub fn check_party_reads(
    reader: &dyn TextReader,
    image: &Rgba,
    expected_name: &str,
    expected: FieldRead,
    show_reads: bool,
) -> Result<(), String> {
    let language = crate::language_pack::shipped();
    if panel_region(PanelRegion::PartyPanel, image.width, image.height).is_none() {
        return Err(format!(
            "the Party panel layout is unknown for a {}x{} screenshot",
            image.width, image.height
        ));
    }
    // The panel is read as the agent reads it: by the lines of its area, the field being the line under the label.
    let panel = read_panel_for(reader, &language, image, Some(expected_name), None);
    let field: Vec<String> = panel.field.iter().map(|read| read.text.clone()).collect();
    let field_text = if show_reads {
        format!(", field {field:?}")
    } else {
        String::new()
    };
    let anchors = format!(
        "title found: {}, label found: {}",
        panel.open, panel.label_found
    );
    if !panel.open {
        return Err(format!("the panel is not open: {anchors}{field_text}"));
    }
    let fields: Vec<&str> = field.iter().map(String::as_str).collect();
    let got = read_panel_field(panel.field_source, &fields, expected_name);
    if got == expected {
        Ok(())
    } else {
        Err(format!(
            "the field is {got:?}, expected {expected:?}: {anchors}{field_text}"
        ))
    }
}

/// Checks one character frame: its screen, and its cards in order. Names are compared without case: the game draws them in
/// small caps, so the case of a name is not on the screen (decisions.md, 2026-11-12). The error names what was read.
pub fn check_screen(reading: &FrameReading, screen: Screen, cards: &[Card]) -> Result<(), String> {
    check_screen_reads(reading, screen, cards, true)
}

/// `check_screen`, with the error's text chosen by `show_reads`. Without it the error names no character name: it counts the
/// cards and says, per expected card, whether its name, class, level and title settled to the expected value.
pub fn check_screen_reads(
    reading: &FrameReading,
    screen: Screen,
    cards: &[Card],
    show_reads: bool,
) -> Result<(), String> {
    if reading.screen != screen {
        return Err(format!(
            "the screen is {:?}, expected {screen:?}",
            reading.screen
        ));
    }
    let listed: Vec<String> = reading
        .cards
        .iter()
        .map(|card| {
            format!(
                "{} {:?} {} {:?}",
                card.name().to_lowercase(),
                card.class(),
                card.level(),
                card.title()
            )
        })
        .collect();
    let wanted: Vec<String> = cards
        .iter()
        .map(|(name, class, level, title)| {
            format!("{} {class:?} {level} {title:?}", name.to_lowercase())
        })
        .collect();
    if listed == wanted {
        Ok(())
    } else if show_reads {
        Err(format!("the cards are {listed:?}, expected {wanted:?}"))
    } else {
        Err(redacted_cards(reading, cards))
    }
}

/// What a card mismatch says without a name: the number of cards read and expected, then per expected card whether each
/// field settled to the expected value (`yes`), settled to another (`no`), or the card was not read at all.
fn redacted_cards(reading: &FrameReading, cards: &[Card]) -> String {
    let yes = |same: bool| if same { "yes" } else { "no" };
    let mut text = format!(
        "{} card(s) read, {} expected",
        reading.cards.len(),
        cards.len()
    );
    for (slot, (name, class, level, title)) in cards.iter().enumerate() {
        match reading.cards.get(slot) {
            Some(card) => text.push_str(&format!(
                "; card {slot}: name settled={} class={} level={} title={}",
                yes(card.name().to_lowercase() == name.to_lowercase()),
                yes(card.class() == *class),
                yes(card.level() == *level),
                yes(card.title() == *title),
            )),
            None => text.push_str(&format!("; card {slot}: not read")),
        }
    }
    text
}

/// A region the check reads, for the diagnostics: its name, its rectangle in the screenshot (`None` when the layout has
/// none for that size) and whether it shows a player's text (a character name, a game name), which only `--show-reads` prints.
type Spot = (String, Option<Region>, bool);

/// The regions a screenshot's check reads, by file name: the Party title, label and field for a Party frame; for the
/// selection screen the "Create New" marker and, for each of the first two cards, the title line, the name and the
/// "Level N Class" line; the difficulty popup also its title and three labels.
fn spots(name: &str, width: u32, height: u32) -> Vec<Spot> {
    let panel = |label: &str, region| {
        (
            label.to_string(),
            panel_region(region, width, height),
            label == "Game Name field",
        )
    };
    let screen = |label: String, region| {
        let personal = label.ends_with(" name");
        (label, screen_region(region, width, height), personal)
    };
    // The automap band and the chat area are wide areas whose text is personal until a name is told from it: their reads print
    // only with `--show-reads`, the boxes of what they find print always (`automap_diagnostics`, `chat_diagnostics`).
    if name.starts_with("maintainer-automap") {
        return vec![(
            "Automap name band".to_string(),
            Some(automap_band(width, height)),
            true,
        )];
    }
    if name.starts_with("maintainer-chat") {
        return vec![(
            "Chat area".to_string(),
            Some(chat_band(width, height)),
            true,
        )];
    }
    if name.starts_with("maintainer-party") {
        return vec![
            panel("Party title", PanelRegion::PartyTitle),
            panel("Game Name label", PanelRegion::GameNameLabel),
            panel("Game Name field", PanelRegion::GameNameField),
        ];
    }
    let mut regions = vec![screen("Create New".to_string(), ScreenRegion::CreateNew)];
    for slot in 0..2u8 {
        regions.push(screen(
            format!("card {slot} title line"),
            ScreenRegion::CardTitle(slot),
        ));
        regions.push(screen(
            format!("card {slot} name"),
            ScreenRegion::CardName(slot),
        ));
        regions.push(screen(
            format!("card {slot} class/level line"),
            ScreenRegion::CardLevel(slot),
        ));
    }
    if select_expectation(name).is_some_and(|expected| expected.popup) {
        regions.push(screen(
            "popup title".to_string(),
            ScreenRegion::SelectDifficulty,
        ));
        regions.push(screen(
            "popup Normal".to_string(),
            ScreenRegion::PopupNormal,
        ));
        regions.push(screen(
            "popup Nightmare".to_string(),
            ScreenRegion::PopupNightmare,
        ));
        regions.push(screen("popup Hell".to_string(), ScreenRegion::PopupHell));
    }
    regions
}

/// The anchors the agent finds in a screenshot, as one line of counts: the cards found by their level line and the popup
/// options found by their word for a selection screen; whether the panel's title and the "Game Name" label were found, and
/// whether the field was read, for a Party frame. Counts and yes/no only: no line of text, no pixel, so the CI log stays free
/// of other players' names.
pub fn anchor_line(
    name: &str,
    reader: &dyn TextReader,
    screens: &ScreenReader,
    image: &Rgba,
) -> String {
    let yes = |found: bool| if found { "yes" } else { "no" };
    if name.starts_with("maintainer-party") {
        let panel = read_panel_for(reader, &crate::language_pack::shipped(), image, None, None);
        return format!(
            "  anchors: title found {}, game-name label found {}, game-name field read {}",
            yes(panel.open),
            yes(panel.label_found),
            yes(!panel.field.is_empty())
        );
    }
    if name.starts_with("maintainer-automap") {
        let variants = read_automap(reader, image);
        let shaped = variants
            .iter()
            .flatten()
            .filter(|line| name_shaped(&line.text))
            .count();
        return format!("  anchors: name-shaped lines found {shaped}");
    }
    if name.starts_with("maintainer-chat") {
        let reading = read_chat(reader, image);
        return format!(
            "  anchors: phrase candidates found {} of {}, name read {}",
            reading.found.iter().filter(|found| **found).count(),
            reading.found.len(),
            yes(reading.name_read)
        );
    }
    let counts = screens.anchor_counts(image);
    format!(
        "  anchors: cards found {}, popup options found {}",
        counts.cards, counts.popup_options
    )
}

/// What the line pass found in a Party frame's panel area, per variant, with no text: the number of lines and, per line, its
/// y and height and the anchor it matched (title, label, password or none). Tells whether the pass returned the label as a
/// line of its own.
pub fn party_line_diagnostics(reader: &dyn TextReader, image: &Rgba) -> Vec<String> {
    let Some(area) = panel_region(PanelRegion::PartyPanel, image.width, image.height) else {
        return Vec::new();
    };
    let pack = LanguagePack::english();
    let mut out = Vec::new();
    for (index, lines) in reader.read_line_variants(image, area).iter().enumerate() {
        out.push(format!(
            "  line pass, variant {index}: {} lines",
            lines.len()
        ));
        for line in lines {
            out.push(format!(
                "    y {} height {}: {}",
                line.region.y,
                line.region.height,
                anchors::party_line_anchor(&pack, &line.text)
            ));
        }
    }
    out
}

/// What the line pass finds in a wide area of the client's top-left (screen-recognition T6, SCR-04): per variant, every line
/// with its box and the anchor it matched. The text of a line is printed in clear only when it reads as the Party title or the
/// Game Name label (either language) or as a generated game name; every other line, whatever its y, prints its shape (a
/// letter, a digit or another character each), never its text, so no player name or BattleTag reaches the public CI log.
pub fn party_wide_diagnostics(reader: &dyn TextReader, image: &Rgba) -> Vec<String> {
    let area = Region {
        x: 0,
        y: 0,
        width: image.width * 30 / 100,
        height: image.height * 40 / 100,
    };
    let pack = LanguagePack::english();
    let shipped = crate::language_pack::shipped();
    let brazilian = shipped
        .fallback()
        .expect("the shipped pack has the Brazilian fallback");
    let mut out = Vec::new();
    for (index, lines) in reader.read_line_variants(image, area).iter().enumerate() {
        out.push(format!(
            "  wide pass, variant {index}: {} lines",
            lines.len()
        ));
        for line in lines {
            let anchor = anchors::party_line_anchor(&pack, &line.text);
            let portuguese = anchors::party_line_anchor(brazilian, &line.text);
            let clear = matches!(anchor, "title" | "label")
                || matches!(portuguese, "title" | "label")
                || is_generated_game_name(line.text.trim());
            let shown: String = if clear {
                line.text.clone()
            } else {
                line.text
                    .chars()
                    .map(|c| {
                        if c.is_alphabetic() {
                            'a'
                        } else if c.is_numeric() {
                            '9'
                        } else {
                            c
                        }
                    })
                    .collect()
            };
            out.push(format!(
                "    x {} y {} width {} height {}: {} [{}]",
                line.region.x, line.region.y, line.region.width, line.region.height, anchor, shown
            ));
        }
    }
    out
}

/// The readers whose text the diagnostics print for each region, by label (nearest and bilinear at 2x, 3x, 4x and 5x); the agent
/// reads the six of 3x, 4x and 5x (characters-reading T24).
pub type Variants = Vec<(String, Arc<dyn TextReader + Send + Sync>)>;

/// What a hidden personal read prints instead of its text.
const HIDDEN: &str = "(read hidden: --show-reads prints it, local runs only)";

/// The diagnostic lines of one screenshot, printed before its verdict: the image size, then for each region it reads the
/// rectangle (`x,y WxH`) and, one line per variant, the raw text that variant's engine returned. The text of a character
/// name or of the Game Name field is printed only with `show_reads`: the CI log is public. They never change what counts as
/// PASS.
pub fn diagnostics(name: &str, variants: &Variants, image: &Rgba, show_reads: bool) -> Vec<String> {
    let mut lines = vec![format!("  {name}: image {}x{}", image.width, image.height)];
    for (label, region, personal) in spots(name, image.width, image.height) {
        let Some(area) = region else {
            lines.push(format!("  {label}: no region for this image size"));
            continue;
        };
        lines.push(format!(
            "  {label}: at {},{} size {}x{}",
            area.x, area.y, area.width, area.height
        ));
        if personal && !show_reads {
            lines.push(format!("    {HIDDEN}"));
            continue;
        }
        for (variant, reader) in variants {
            let text = match reader.read(image, area) {
                Ok(read) => format!("{:?}", read.text),
                Err(error) => format!("does not read: {error:?}"),
            };
            lines.push(format!("    {variant}: {text}"));
        }
    }
    lines
}

/// The verdict of one screenshot, by its file name. A file the check does not know has no verdict.
fn verdict(
    name: &str,
    reader: &dyn TextReader,
    screens: &ScreenReader,
    image: &Rgba,
    show_reads: bool,
) -> Result<(), String> {
    if let Some((expected_name, expected)) = party_expectation(name) {
        return check_party_reads(reader, image, expected_name, expected, show_reads);
    }
    if let Some(expected_name) = automap_expectation(name) {
        return check_automap_reading(&read_automap(reader, image), expected_name);
    }
    if let Some(expected) = chat_expectation(name) {
        return check_chat_reading(&read_chat(reader, image), expected).map(|_| ());
    }
    if let Some(expected) = select_expectation(name) {
        let reading = screens.read(image);
        check_screen_reads(
            &reading,
            Screen::CharacterSelect,
            expected.cards,
            show_reads,
        )
        .map_err(|error| {
            if expected.language == PrintLanguage::Portuguese {
                format!("{error}; {}", reading_summary(&reading))
            } else {
                error
            }
        })?;
        if !expected.popup {
            return Ok(());
        }
        let selected = reading
            .cards
            .first()
            .map(|card| card.unlocked_difficulties());
        return if selected
            == Some(vec![
                Difficulty::Normal,
                Difficulty::Nightmare,
                Difficulty::Hell,
            ]) {
            Ok(())
        } else {
            Err(format!("the popup's difficulties are {selected:?}"))
        };
    }
    Err(format!("{name} has no check"))
}

/// The text of a line as the public log may show it: the line itself when it is a fixed word of the UI the caller names, else its
/// shape (a letter as `a`, a digit as `9`, any other character as itself), so no character name or BattleTag reaches the log.
fn shape_of(text: &str) -> String {
    text.chars()
        .map(|c| {
            if c.is_alphabetic() {
                'a'
            } else if c.is_numeric() {
                '9'
            } else {
                c
            }
        })
        .collect()
}

/// An area a selection print is recognised by: its label in the log, its region, and the pack's rule for a line that is its marker.
type MarkerArea = (
    &'static str,
    ScreenRegion,
    fn(&LanguagePack, &str) -> bool,
    fn(&LanguagePack) -> Vec<String>,
);

/// A text without its whitespace, upper case: the form in which a read is compared with a fixed word of the UI to decide whether it
/// may print. Digits and punctuation stay, so `ONLINE1` is not the word `ONLINE`.
fn compact_upper(text: &str) -> String {
    text.chars()
        .filter(|c| !c.is_whitespace())
        .flat_map(char::to_uppercase)
        .collect()
}

/// What the line pass finds, per variant, in the three areas a selection print is recognised by (pt-br-select-screen, Q1, Q4, Q5):
/// the "Create New" area, the card column's ONLINE / OFFLINE tab, and the popup area's title. Each line prints its box and
/// whether the English and the Brazilian words match it (counts only). A line's text prints only when it EQUALS a fixed word of the
/// UI exactly (compared without case or spaces, never by prefix or edit distance: a character named `OnlineBob` matches the tab
/// by prefix and must not print); every other line prints its shape. The block prints for every Brazilian print whatever
/// `--show-reads`, so it is safe by construction: nothing read from the print leaves it except an exact fixed word.
pub fn select_marker_diagnostics(reader: &dyn TextReader, image: &Rgba) -> Vec<String> {
    let english = LanguagePack::english();
    let shipped = crate::language_pack::shipped();
    let Some(brazilian) = shipped.fallback() else {
        return vec!["  select markers: the shipped pack has no Brazilian fallback".to_string()];
    };
    let areas: [MarkerArea; 3] = [
        (
            "create-new area",
            ScreenRegion::CreateNewArea,
            |pack, text| {
                pack.is_word(text, d2rmm_agent_domain::language::CREATE_NEW)
                    || pack.is_squashed_word(text, d2rmm_agent_domain::language::CREATE_NEW)
            },
            |pack| {
                pack.word(d2rmm_agent_domain::language::CREATE_NEW)
                    .map(str::to_string)
                    .into_iter()
                    .collect()
            },
        ),
        (
            "card column tab",
            ScreenRegion::CardColumn,
            |pack, text| anchors::is_tab_line(pack, text),
            |pack| {
                let word = |key| pack.word(key).unwrap_or_default().to_string();
                let online = word(d2rmm_agent_domain::language::TAB_ONLINE);
                let offline = word(d2rmm_agent_domain::language::TAB_OFFLINE);
                vec![format!("{online} {offline}"), online, offline]
            },
        ),
        (
            "popup area title",
            ScreenRegion::PopupArea,
            |pack, text| anchors::is_popup_title(pack, text),
            |pack| {
                pack.word(d2rmm_agent_domain::language::SELECT_DIFFICULTY)
                    .map(str::to_string)
                    .into_iter()
                    .collect()
            },
        ),
    ];
    let mut out = Vec::new();
    for (label, region, matches, fixed) in areas {
        let Some(area) = screen_region(region, image.width, image.height) else {
            out.push(format!("  {label}: no region at this size"));
            continue;
        };
        for (index, lines) in reader.read_line_variants(image, area).iter().enumerate() {
            let found = |pack: &LanguagePack| {
                lines
                    .iter()
                    .filter(|line| matches(pack, &line.text))
                    .count()
            };
            out.push(format!(
                "  {label}, variant {index}: {} lines, English word found {}, Brazilian word found {}",
                lines.len(),
                found(&english),
                found(brazilian)
            ));
            for line in lines {
                let text = compact_upper(&line.text);
                let known = [&english, brazilian]
                    .into_iter()
                    .flat_map(fixed)
                    .any(|word| !word.is_empty() && compact_upper(&word) == text);
                let shown = if known {
                    line.text.clone()
                } else {
                    shape_of(&line.text)
                };
                out.push(format!(
                    "    y {} height {}: {shown}",
                    line.region.y, line.region.height
                ));
            }
        }
    }
    out
}

/// What a reading reached, in fixed words and counts only: the screen, the slots read, the popup options found and, per refused
/// slot, the reason code. Never a name, a level or any text the screen showed (the CI log is public).
fn reading_summary(reading: &FrameReading) -> String {
    let rejected: Vec<String> = reading
        .rejected
        .iter()
        .map(|rejection| format!("slot {}: {}", rejection.slot, rejection.reason.code()))
        .collect();
    format!(
        "reached {:?}, {} slot(s) read, {} popup option(s), rejected [{}]",
        reading.screen,
        reading.slots_read,
        reading.popup_options,
        rejected.join(", ")
    )
}

/// The "Nv. N <class>" lines of the card column, per variant (pt-br-select-screen T9c: the popup cards are refused with
/// `class-unread`, and how the class word was read decides why). Only a line whose first word is the pack's level word and whose
/// second is a level is described. It prints the shape of the line (a letter as `a`, a digit as `9`), the level, whether the card
/// parser settles it, and the edit distance of what follows the level to each class word of the pack: numbers and fixed words,
/// never a letter of the read, so a character name joined to the line by the engine cannot reach the public log.
pub fn level_line_diagnostics(reader: &dyn TextReader, image: &Rgba) -> Vec<String> {
    use d2rmm_agent_domain::characters::Class;
    use d2rmm_agent_domain::language::class_key;
    use d2rmm_agent_domain::vocabulary::{edit_distance, squash};

    let shipped = crate::language_pack::shipped();
    let Some(brazilian) = shipped.fallback() else {
        return Vec::new();
    };
    let Some(area) = screen_region(ScreenRegion::CardColumn, image.width, image.height) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for (index, lines) in reader.read_line_variants(image, area).iter().enumerate() {
        for line in lines {
            let mut words = line.text.split_whitespace();
            let Some(level) = words
                .next()
                .filter(|word| brazilian.is_level_word(word))
                .and_then(|_| words.next())
                .and_then(anchors_read_level)
            else {
                continue;
            };
            let rest = squash(&words.collect::<Vec<_>>().join(" "));
            let distances: Vec<String> = Class::ALL
                .into_iter()
                .filter_map(|class| {
                    let word = brazilian.word(class_key(class))?;
                    Some(format!("{class:?} {}", edit_distance(&rest, &squash(word))))
                })
                .collect();
            let parsed =
                d2rmm_agent_domain::character_screen::parse_level_and_class(&line.text, brazilian);
            out.push(format!(
                "  level line, variant {index}: y {} height {}: shape {}, level {level}, {}, class word {} letters, distance to [{}]",
                line.region.y,
                line.region.height,
                shape_of(&line.text),
                match parsed {
                    Some((_, class)) => format!("settles {class:?}"),
                    None => "does not settle".to_string(),
                },
                rest.chars().count(),
                distances.join(", ")
            ));
        }
    }
    out
}

/// The lines the engine returns in the card column of a selection print, per variant, with no text: the number of lines and,
/// per line from the top, its box and the gap to the line above (any-resolution-reading, step 3). Also, per variant, the median
/// height of the lines. These are the raw lines, before any anchor, so their heights give the reference line height of the
/// measured layout (`design.md`, step 3) and their gaps the pitch of the cards. Geometry only: no text, no shape.
pub fn card_column_diagnostics(reader: &dyn TextReader, image: &Rgba) -> Vec<String> {
    let Some(area) = screen_region(ScreenRegion::CardColumn, image.width, image.height) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for (index, lines) in reader.read_line_variants(image, area).iter().enumerate() {
        let mut ordered: Vec<&TextLine> = lines.iter().collect();
        ordered.sort_by_key(|line| (line.region.y, line.region.x));
        out.push(format!(
            "  card column pass, variant {index}: {} lines",
            ordered.len()
        ));
        let mut above: Option<u32> = None;
        for line in &ordered {
            out.push(format!(
                "    x {} y {} width {} height {} gap {}",
                line.region.x,
                line.region.y,
                line.region.width,
                line.region.height,
                above.map_or(0, |y| line.region.y.saturating_sub(y))
            ));
            above = Some(line.region.y);
        }
        let mut heights: Vec<u32> = ordered.iter().map(|line| line.region.height).collect();
        heights.sort_unstable();
        if let Some(median) = heights.get(heights.len() / 2) {
            out.push(format!(
                "  card column heights, variant {index}: median {median} over {} lines",
                heights.len()
            ));
        }
    }
    out
}

/// The level field of each card the Brazilian words locate, as the card reader reads it (pt-br-select-screen T9d): the box of the
/// located level line (its width against the card column's says whether it clips the class word) and, per variant read of that
/// box padded as the reader pads it, the shape, the level and whether the card parser settles it. Numbers and shapes only.
pub fn level_field_diagnostics(reader: &dyn TextReader, image: &Rgba) -> Vec<String> {
    use d2rmm_agent_domain::character_screen::parse_level_and_class;

    let shipped = crate::language_pack::shipped();
    let Some(brazilian) = shipped.fallback() else {
        return Vec::new();
    };
    let Some(column) = screen_region(ScreenRegion::CardColumn, image.width, image.height) else {
        return Vec::new();
    };
    let variants = reader.read_line_variants(image, column);
    let mut out = Vec::new();
    for (slot, anchor) in anchors::find_cards_in_variants(brazilian, &variants, image.height)
        .into_iter()
        .enumerate()
    {
        let area = anchors::padded(
            anchor.level,
            anchors::line_pad(image.height),
            image.width,
            image.height,
        );
        out.push(format!(
            "  card {slot} level field: box {}x{} at {},{} (column {} wide), padded {}x{}",
            anchor.level.width,
            anchor.level.height,
            anchor.level.x,
            anchor.level.y,
            column.width,
            area.width,
            area.height
        ));
        for (index, read) in reader.read_variants(image, area).iter().enumerate() {
            let text = read
                .text
                .lines()
                .map(str::trim)
                .collect::<Vec<_>>()
                .join(" ");
            let level = text
                .split_whitespace()
                .nth(1)
                .and_then(anchors_read_level)
                .map_or("none".to_string(), |level| level.to_string());
            let settled = match parse_level_and_class(&text, brazilian) {
                Some((_, class)) => format!("settles {class:?}"),
                None => "does not settle".to_string(),
            };
            out.push(format!(
                "    variant {index}: shape {}, level {level}, {settled}",
                shape_of(&text)
            ));
        }
    }
    out
}

/// What the lifted card column reads (pt-br-select-screen T12b): the reading of the lifted frame as a frame of its own, its level
/// lines and fields, and the title line of each located card per variant, as shapes and fixed words only. Empty text when the
/// column is not liftable.
pub fn lifted_diagnostics(
    reader: &dyn TextReader,
    screens: &ScreenReader,
    image: &Rgba,
) -> Vec<String> {
    let lifted = screen_region(ScreenRegion::CardColumn, image.width, image.height)
        .and_then(|column| crate::ocr_variations::popup_fields::lifted(image, column));
    let Some(lifted) = lifted else {
        return vec!["  lifted column: not liftable (already readable or too dark)".to_string()];
    };
    let mut out = vec![format!(
        "  lifted column, read as a frame: {}",
        reading_summary(&screens.read(&lifted))
    )];
    out.extend(level_line_diagnostics(reader, &lifted));
    out.extend(level_field_diagnostics(reader, &lifted));
    out.extend(name_field_diagnostics(reader, &lifted, "lifted"));
    let shipped = crate::language_pack::shipped();
    let Some(brazilian) = shipped.fallback() else {
        return out;
    };
    let Some(column) = screen_region(ScreenRegion::CardColumn, lifted.width, lifted.height) else {
        return out;
    };
    let variants = reader.read_line_variants(&lifted, column);
    for (slot, anchor) in anchors::find_cards_in_variants(brazilian, &variants, lifted.height)
        .into_iter()
        .enumerate()
    {
        let Some(region) = anchor.title.known() else {
            out.push(format!(
                "  card {slot} title line: none found ({:?})",
                anchor.title
            ));
            continue;
        };
        let area = anchors::padded(
            region,
            anchors::line_pad(lifted.height),
            lifted.width,
            lifted.height,
        );
        out.push(format!(
            "  card {slot} title field: box {}x{}",
            region.width, region.height
        ));
        for (index, read) in reader.read_variants(&lifted, area).iter().enumerate() {
            let text = read
                .text
                .lines()
                .map(str::trim)
                .collect::<Vec<_>>()
                .join(" ");
            out.push(format!(
                "    variant {index}: shape {}, {}",
                shape_of(&text),
                match brazilian.read_title_word(&text) {
                    Some(title) => format!("reads {title:?}"),
                    None if text.trim().is_empty() => "blank".to_string(),
                    None => "no title of the pack".to_string(),
                }
            ));
        }
    }
    out
}

/// The name field of each card the Brazilian words locate, under the dimmed popup (pt-br-select-screen T12d): per variant whether it
/// read anything, how many letters, and its edit distance to the name the maintainer's print shows in that slot (`PT_CARDS`, the
/// repository's own table), and how many variants agree on one name. Numbers only: no letter of a read is printed.
pub fn name_field_diagnostics(reader: &dyn TextReader, image: &Rgba, label: &str) -> Vec<String> {
    use d2rmm_agent_domain::vocabulary::edit_distance;

    let shipped = crate::language_pack::shipped();
    let Some(brazilian) = shipped.fallback() else {
        return Vec::new();
    };
    let Some(column) = screen_region(ScreenRegion::CardColumn, image.width, image.height) else {
        return Vec::new();
    };
    let variants = reader.read_line_variants(image, column);
    let mut out = Vec::new();
    for (slot, anchor) in anchors::find_cards_in_variants(brazilian, &variants, image.height)
        .into_iter()
        .enumerate()
    {
        let area = anchors::padded(
            anchor.name,
            anchors::line_pad(image.height),
            image.width,
            image.height,
        );
        let expected = PT_CARDS.get(slot).map(|card| card.0.to_uppercase());
        let reads: Vec<String> = reader
            .read_variants(image, area)
            .iter()
            .map(|read| {
                read.text
                    .split_whitespace()
                    .collect::<String>()
                    .to_uppercase()
            })
            .collect();
        let something = reads.iter().filter(|read| !read.is_empty()).count();
        let mut tallies: Vec<(&String, usize)> = Vec::new();
        for read in reads.iter().filter(|read| !read.is_empty()) {
            match tallies.iter_mut().find(|(seen, _)| *seen == read) {
                Some((_, count)) => *count += 1,
                None => tallies.push((read, 1)),
            }
        }
        let agree = tallies.iter().map(|(_, count)| *count).max().unwrap_or(0);
        out.push(format!(
            "  {label} card {slot} name field: {} variants, {something} read something, {agree} agree on one name",
            reads.len()
        ));
        for (index, read) in reads.iter().enumerate() {
            let distance = expected.as_ref().map_or("none".to_string(), |name| {
                edit_distance(read, name).to_string()
            });
            out.push(format!(
                "    variant {index}: {} letters, distance {distance} to the expected name",
                read.chars().count()
            ));
        }
    }
    out
}

fn anchors_read_level(token: &str) -> Option<u8> {
    d2rmm_agent_domain::character_screen::read_level(token)
}

/// The reader a print's verdict is read with: the shipped one (English words first, the Brazilian ones as fallback) for a print
/// whose expectation is Portuguese, the plain English one for every other print, so the English gate is structurally what it was.
fn screens_for_print<'a>(
    name: &str,
    english: &'a ScreenReader,
    shipped: &'a ScreenReader,
) -> &'a ScreenReader {
    match select_expectation(name) {
        Some(expected) if expected.language == PrintLanguage::Portuguese => shipped,
        _ => english,
    }
}

/// The verdict a game-search print must earn from the screen reader the agent ships (agent-reading-fixes ARF-01): the lobby's
/// game-search screen is neither the open automap nor the game. Any other answer (unknown, or a selection screen) passes here:
/// whether the game-search reader then reads the print is `check_game_search`'s verdict.
pub fn check_game_search_screen(screen: Screen) -> Result<(), String> {
    match screen {
        Screen::AutomapOpen | Screen::InGame => Err(format!(
            "the screen reader reads the game-search screen as {screen:?}, so the game-search reader never sees it"
        )),
        _ => Ok(()),
    }
}

/// A box as the log prints it: numbers only.
fn box_text(area: Region) -> String {
    format!(
        "box x={} y={} w={} h={}",
        area.x, area.y, area.width, area.height
    )
}

/// Which check of `read_screen` decides a frame, for one pack, in the order it asks (the fixed automap box, the fixed Life box, the
/// wide automap search, the HUD search; the searches only while the "Create New" box does not read): the kind of check, the label it
/// found, the decided line's box and how many of the reader's variants found it. Never the text of a line: a lobby frame's rows
/// are other players' game names (ARF-05).
fn deciding_check(reader: &dyn TextReader, pack: &LanguagePack, image: &Rgba) -> Option<String> {
    use d2rmm_agent_core::screen_reader::readings_of;
    use d2rmm_agent_domain::language::{CREATE_NEW, DIFFICULTY_LABEL, LIFE};

    let fixed = |region: ScreenRegion, key: &str, label: &str| -> Option<String> {
        let area = screen_region(region, image.width, image.height)?;
        let readings = readings_of(reader, image, area);
        let found = readings
            .iter()
            .filter(|read| pack.begins_with(read, key))
            .count();
        (found > 0).then(|| {
            format!(
                "fixed-box, {label}, {}, found by {found} of {} variants",
                box_text(area),
                readings.len()
            )
        })
    };
    let searched = |region: ScreenRegion,
                    find: fn(&LanguagePack, &[TextLine]) -> Option<Region>,
                    label: &str|
     -> Option<String> {
        let area = screen_region(region, image.width, image.height)?;
        let variants = reader.read_line_variants(image, area);
        let boxes: Vec<Region> = variants
            .iter()
            .filter_map(|lines| find(pack, lines))
            .collect();
        boxes.first().map(|first| {
            format!(
                "area-search, {label}, {}, found by {} of {} variants",
                box_text(*first),
                boxes.len(),
                variants.len()
            )
        })
    };
    if let Some(found) = fixed(
        ScreenRegion::AreaDifficulty,
        DIFFICULTY_LABEL,
        "automap label",
    ) {
        return Some(found);
    }
    if let Some(found) = fixed(ScreenRegion::Life, LIFE, "HUD label") {
        return Some(found);
    }
    let list =
        screen_region(ScreenRegion::CreateNew, image.width, image.height).is_some_and(|area| {
            readings_of(reader, image, area)
                .iter()
                .any(|read| pack.is_word(read, CREATE_NEW) || pack.is_near_word(read, CREATE_NEW))
        });
    if list {
        return None;
    }
    searched(
        ScreenRegion::AutomapArea,
        anchors::find_automap,
        "automap label",
    )
    .or_else(|| searched(ScreenRegion::HudBand, anchors::find_hud, "HUD label"))
}

/// One line per pack of the shipped pair (English, then the Brazilian fallback) naming the check that decides a frame: `{prefix}screen
/// check ({label} words): ...`, the kind of check, its label, the decided line's box and how many variants found it. Never any text
/// of the frame.
pub fn screen_check_lines(
    reader: &Arc<dyn TextReader + Send + Sync>,
    image: &Rgba,
    prefix: &str,
) -> Vec<String> {
    let shipped = crate::language_pack::shipped();
    let mut packs = vec![("english", &shipped)];
    if let Some(brazilian) = shipped.fallback() {
        packs.push(("brazilian", brazilian));
    }
    packs
        .into_iter()
        .map(|(label, pack)| {
            format!(
                "  {prefix}screen check ({label} words): {}",
                deciding_check(&**reader, pack, image)
                    .unwrap_or_else(|| "none decides".to_string())
            )
        })
        .collect()
}

/// What the screen reader the agent ships says of a game-search print, and why (ARF-01): the verdict, then one line per pack of the
/// shipped pair naming the check that decides it. A fresh reader per print, as the agent's first look at a frame. Never any text of
/// the frame.
pub fn game_search_screen_lines(
    reader: &Arc<dyn TextReader + Send + Sync>,
    image: &Rgba,
) -> (Screen, Vec<String>) {
    let shipped = crate::language_pack::shipped();
    let screens = ScreenReader::new(Arc::clone(reader), Arc::new(shipped.clone()));
    let screen = screens.read(image).screen;
    let mut lines = vec![format!("  gs screen reader says {screen:?}")];
    lines.extend(screen_check_lines(reader, image, "gs "));
    (screen, lines)
}

/// The height of the client the second read of a selection print is resampled to: a full-screen 1920x1080 client (D1).
pub const RESAMPLED_HEIGHT: u32 = 1080;

/// The size a print of `width` x `height` has at a 1080-high client, at its own aspect ratio (width rounded).
pub fn resampled_size(width: u32, height: u32) -> (u32, u32) {
    if height == 0 {
        return (width, height);
    }
    let scaled = (u64::from(width) * u64::from(RESAMPLED_HEIGHT) + u64::from(height) / 2)
        / u64::from(height);
    (u32::try_from(scaled).unwrap_or(u32::MAX), RESAMPLED_HEIGHT)
}

/// The print resampled in memory to a 1080-high client (never written anywhere).
pub fn resampled_to_client(image: &Rgba) -> Rgba {
    let (width, height) = resampled_size(image.width, image.height);
    crate::ocr_variations::transforms::resize(image, width, height)
}

/// The letters the game's round glyph reads as in some variants (`character_screen::ROUND_GLYPHS`, upper case).
const ROUND_LETTERS: [char; 5] = ['O', 'E', 'G', 'B', 'Q'];

/// The shape of the readings of one name line: how many agree on the settled spelling, which positions (1-based) the round-glyph
/// rivals differ at, how many name something else, how many name nothing. Counts only: the name never leaves this function.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NameSplit {
    pub agree: usize,
    pub rival_positions: Vec<usize>,
    pub other: usize,
    pub unread: usize,
}

/// One reading as a name, as the card reader takes it: a lone leading stroke dropped, the words joined, upper case.
fn name_of_reading(read: &str) -> Option<String> {
    let mut words = read.split_whitespace().peekable();
    if words
        .peek()
        .is_some_and(|first| matches!(*first, "i" | "l" | "|"))
    {
        words.next();
    }
    d2rmm_agent_domain::character_screen::read_name(&words.collect::<String>())
        .map(|name| name.to_uppercase())
}

/// The shape of the split of `readings` (see `NameSplit`).
pub fn name_split(readings: &[String]) -> NameSplit {
    let names: Vec<Option<String>> = readings.iter().map(|read| name_of_reading(read)).collect();
    let mut tallies: Vec<(&String, usize)> = Vec::new();
    for name in names.iter().flatten() {
        match tallies.iter_mut().find(|(seen, _)| *seen == name) {
            Some((_, count)) => *count += 1,
            None => tallies.push((name, 1)),
        }
    }
    let settled = tallies.iter().fold(
        None::<(&String, usize)>,
        |best, &(name, count)| match best {
            Some((_, most)) if most >= count => best,
            _ => Some((name, count)),
        },
    );
    let mut split = NameSplit {
        agree: 0,
        rival_positions: Vec::new(),
        other: 0,
        unread: names.iter().filter(|name| name.is_none()).count(),
    };
    let Some((settled, _)) = settled else {
        return split;
    };
    let settled: Vec<char> = settled.chars().collect();
    for name in names.iter().flatten() {
        let chars: Vec<char> = name.chars().collect();
        if chars.len() != settled.len() {
            split.other += 1;
            continue;
        }
        let differing: Vec<usize> = (0..chars.len())
            .filter(|&at| chars[at] != settled[at])
            .collect();
        match differing.as_slice() {
            [] => split.agree += 1,
            [at] if ROUND_LETTERS.contains(&chars[*at])
                && ROUND_LETTERS.contains(&settled[*at]) =>
            {
                split.rival_positions.push(at + 1);
            }
            _ => split.other += 1,
        }
    }
    split.rival_positions.sort_unstable();
    split
}

/// The line the log prints for a split: counts and positions, never a letter.
pub fn name_split_line(slot: usize, split: &NameSplit) -> String {
    let positions: Vec<String> = split
        .rival_positions
        .iter()
        .map(ToString::to_string)
        .collect();
    format!(
        "  resampled slot {slot}: {} readings agree, {} carry a round-glyph rival{}, {} read otherwise, {} read no name",
        split.agree,
        split.rival_positions.len(),
        if positions.is_empty() {
            String::new()
        } else {
            format!(" at position {}", positions.join(","))
        },
        split.other,
        split.unread
    )
}

/// How many readings of a level field read a level line (the level word then a level) and how many read a class word too.
pub fn level_split(pack: &LanguagePack, readings: &[String]) -> (usize, usize) {
    use d2rmm_agent_domain::character_screen::{parse_level_and_class, read_level};

    let level = readings
        .iter()
        .filter(|read| {
            let mut words = read.split_whitespace();
            words.next().is_some_and(|word| pack.is_level_word(word))
                && words.next().and_then(read_level).is_some()
        })
        .count();
    let class = readings
        .iter()
        .filter(|read| parse_level_and_class(read, pack).is_some())
        .count();
    (level, class)
}

/// The diagnostic lines of a selection print read again at a 1080-high client, informational only (agent-reading-fixes T2): the
/// print's size and the resampled size, the reading's summary, then per card slot the refusal code, and for `name-disagree` the
/// shape of the split of the name readings, for `class-unread` how many variants read a level line and how many a class word.
/// Counts and fixed words only: no name, no text of a card.
pub fn resampled_card_lines(
    reader: &Arc<dyn TextReader + Send + Sync>,
    image: &Rgba,
) -> Vec<String> {
    card_lines(reader, image, &resampled_to_client(image), "resampled")
}

/// The same lines for the print stretched in memory to exactly 1920x1080, whatever its aspect ratio (agent-reading-fixes T3c).
pub fn stretched_card_lines(
    reader: &Arc<dyn TextReader + Send + Sync>,
    image: &Rgba,
) -> Vec<String> {
    let stretched = crate::ocr_variations::transforms::resize(image, 1920, RESAMPLED_HEIGHT);
    card_lines(reader, image, &stretched, "stretched")
}

/// What one name-line reading is, as a fixed word: `no line` for a blank one, `name` when the card reader takes it for a name, else
/// `not a name (short|long|digits|space|other)`. The text never leaves this function.
pub fn name_class(read: &str) -> &'static str {
    if read.trim().is_empty() {
        return "no line";
    }
    let mut words: Vec<&str> = read.split_whitespace().collect();
    if words
        .first()
        .is_some_and(|first| matches!(*first, "i" | "l" | "|"))
    {
        words.remove(0);
    }
    let spaced = words.len() > 1;
    let joined: String = words.concat();
    if d2rmm_agent_domain::character_screen::read_name(&joined).is_some() {
        return "name";
    }
    let length = joined.chars().count();
    if length < 2 {
        "not a name (short)"
    } else if length > 15 {
        "not a name (long)"
    } else if joined.chars().any(|c| c.is_ascii_digit()) {
        "not a name (digits)"
    } else if spaced {
        "not a name (space)"
    } else {
        "not a name (other)"
    }
}

/// What one level-line reading is, as a fixed word: `level+class`, `level only`, `class only` or `neither`.
pub fn level_class(pack: &LanguagePack, read: &str) -> &'static str {
    use d2rmm_agent_domain::character_screen::{parse_level_and_class, read_level};

    if parse_level_and_class(read, pack).is_some() {
        return "level+class";
    }
    let words: Vec<&str> = read.split_whitespace().collect();
    let level = words.first().is_some_and(|word| pack.is_level_word(word))
        && words.get(1).and_then(|token| read_level(token)).is_some();
    if level {
        return "level only";
    }
    let class = (0..words.len()).any(|from| pack.read_class(&words[from..].join(" ")).is_some());
    if class { "class only" } else { "neither" }
}

/// A box relative to an anchor box, as signed offsets: how the found line's left, top, width and height differ from the anchor's.
fn relative_box(found: Region, anchor: Region) -> String {
    let delta = |a: u32, b: u32| i64::from(a) - i64::from(b);
    format!(
        "dx={:+} dy={:+} dw={:+} dh={:+}",
        delta(found.x, anchor.x),
        delta(found.y, anchor.y),
        delta(found.width, anchor.width),
        delta(found.height, anchor.height)
    )
}

/// One glyph of a name line, measured on its pixels (agent-reading-fixes T5, diagnostic): a column run of ink, as numbers only.
/// `top` and `bottom` are rows from the top and from the bottom of the line's ink; `thirds` is the ink share, in percent, of the
/// upper, middle and lower third of the line's ink rows (an `e` has a bar through the middle, an `o` does not).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GlyphInk {
    pub x: u32,
    pub width: u32,
    pub top: u32,
    pub bottom: u32,
    pub thirds: [u32; 3],
}

/// The glyphs of the line in `area`, left to right: ink is a pixel at least as light as the middle of the area's darkest and
/// lightest, and a glyph is a run of columns with ink. Empty when the area holds no ink or no contrast.
pub fn glyph_inks(image: &Rgba, area: Region) -> Vec<GlyphInk> {
    let right = area.right().min(image.width);
    let bottom = area.bottom().min(image.height);
    if area.x >= right || area.y >= bottom {
        return Vec::new();
    }
    let luma = |x: u32, y: u32| -> u32 {
        let at = (y as usize * image.width as usize + x as usize) * 4;
        let [r, g, b] =
            [image.pixels[at], image.pixels[at + 1], image.pixels[at + 2]].map(u32::from);
        (299 * r + 587 * g + 114 * b) / 1000
    };
    let mut lowest = u32::MAX;
    let mut highest = 0;
    for y in area.y..bottom {
        for x in area.x..right {
            let value = luma(x, y);
            lowest = lowest.min(value);
            highest = highest.max(value);
        }
    }
    if highest - lowest < 40 {
        return Vec::new();
    }
    let threshold = (lowest + highest) / 2;
    let ink = |x: u32, y: u32| luma(x, y) >= threshold;
    let column_has_ink = |x: u32| (area.y..bottom).any(|y| ink(x, y));
    let rows_with_ink: Vec<u32> = (area.y..bottom)
        .filter(|&y| (area.x..right).any(|x| ink(x, y)))
        .collect();
    let (Some(&first), Some(&last)) = (rows_with_ink.first(), rows_with_ink.last()) else {
        return Vec::new();
    };
    let span = last - first + 1;
    let mut glyphs = Vec::new();
    let mut x = area.x;
    while x < right {
        if !column_has_ink(x) {
            x += 1;
            continue;
        }
        let start = x;
        while x < right && column_has_ink(x) {
            x += 1;
        }
        let rows: Vec<u32> = (first..=last)
            .filter(|&y| (start..x).any(|column| ink(column, y)))
            .collect();
        let (Some(&top), Some(&low)) = (rows.first(), rows.last()) else {
            continue;
        };
        let mut counts = [0u32; 3];
        for y in first..=last {
            let third = (((y - first) * 3) / span).min(2) as usize;
            counts[third] += (start..x).filter(|&column| ink(column, y)).count() as u32;
        }
        let rows_of = |third: usize| {
            (first..=last)
                .filter(|&y| (((y - first) * 3) / span).min(2) as usize == third)
                .count() as u32
        };
        let share = |third: usize| {
            (counts[third] * 100 / ((x - start) * rows_of(third).max(1)).max(1)).min(100)
        };
        glyphs.push(GlyphInk {
            x: start - area.x,
            width: x - start,
            top: top - first,
            bottom: last - low,
            thirds: [share(0), share(1), share(2)],
        });
    }
    glyphs
}

/// The lines the log prints for one name line's glyphs: how many, then each one's offset, width, rows and thirds. Numbers only: no
/// letter, no name, no pixel.
pub fn glyph_ink_lines(image: &Rgba, area: Region, label: &str, slot: usize) -> Vec<String> {
    let glyphs = glyph_inks(image, area);
    let mut lines = vec![format!(
        "  {label} slot {slot} name glyphs: {} runs of ink",
        glyphs.len()
    )];
    for (at, glyph) in glyphs.iter().enumerate() {
        lines.push(format!(
            "  {label} slot {slot} name glyph {}: x+{} w{} top+{} bottom-{} ink {}/{}/{} %",
            at + 1,
            glyph.x,
            glyph.width,
            glyph.top,
            glyph.bottom,
            glyph.thirds[0],
            glyph.thirds[1],
            glyph.thirds[2]
        ));
    }
    lines
}

/// One line per variant of a field: the fixed-word class of the line nearest the anchor's middle and that line's box relative to the
/// anchor. `classify` sees the line's text and returns only a fixed word.
fn field_variant_lines(
    reader: &dyn TextReader,
    image: &Rgba,
    names: (&str, usize, &str),
    anchor: Region,
    classify: &dyn Fn(&str) -> &'static str,
) -> Vec<String> {
    let (label, slot, field) = names;
    let area = anchors::padded(
        anchor,
        anchors::line_pad(image.height),
        image.width,
        image.height,
    );
    reader
        .read_line_variants(image, area)
        .iter()
        .enumerate()
        .map(|(number, lines)| {
            let nearest = lines.iter().min_by_key(|line| {
                i64::from(line.region.middle_y()).abs_diff(i64::from(anchor.middle_y()))
            });
            match nearest {
                Some(line) if !line.text.trim().is_empty() => format!(
                    "  {label} slot {slot} {field} variant {number}: {}, line {}",
                    classify(&line.text),
                    relative_box(line.region, anchor)
                ),
                _ => format!("  {label} slot {slot} {field} variant {number}: no line"),
            }
        })
        .collect()
}

/// The card lines of one approximation of a 1080-high client (`label` says which): see `resampled_card_lines`. After a slot's
/// refusal, per variant the class of its name field and of its level field, with the found line's box relative to the anchor's.
fn card_lines(
    reader: &Arc<dyn TextReader + Send + Sync>,
    image: &Rgba,
    resampled: &Rgba,
    label: &str,
) -> Vec<String> {
    use d2rmm_agent_domain::character_screen::RejectReason;

    let shipped = crate::language_pack::shipped();
    let screens = ScreenReader::new(Arc::clone(reader), Arc::new(shipped.clone()));
    let reading = screens.read(resampled);
    let mut out = vec![
        format!(
            "  {label} read: print {}x{}, {label} to {}x{} in memory",
            image.width, image.height, resampled.width, resampled.height
        ),
        format!("  {label} read: {}", reading_summary(&reading)),
    ];
    let Some(column) = screen_region(ScreenRegion::CardColumn, resampled.width, resampled.height)
    else {
        return out;
    };
    let variants = reader.read_line_variants(resampled, column);
    // The pack that finds the most cards places the slots, as the reader's own or its fallback pack does.
    let mut packs = vec![&shipped];
    packs.extend(shipped.fallback());
    let mut placed: Vec<anchors::CardAnchor> = Vec::new();
    let mut placing = &shipped;
    for pack in packs {
        let found = anchors::find_cards_in_variants(pack, &variants, resampled.height);
        if found.len() > placed.len() {
            placed = found;
            placing = pack;
        }
    }
    for slot in 0..usize::from(reading.slots_read) {
        let rejection = reading
            .rejected
            .iter()
            .find(|rejection| usize::from(rejection.slot) == slot);
        match rejection {
            None => out.push(format!("  {label} slot {slot}: read")),
            Some(rejection) => out.push(format!(
                "  {label} slot {slot}: refused {}",
                rejection.reason.code()
            )),
        }
        let Some(anchor) = placed.get(slot) else {
            continue;
        };
        let readings = |region: Region| -> Vec<String> {
            let area = anchors::padded(
                region,
                anchors::line_pad(resampled.height),
                resampled.width,
                resampled.height,
            );
            d2rmm_agent_core::screen_reader::readings_of(&**reader, resampled, area)
        };
        match rejection.map(|rejection| rejection.reason) {
            Some(RejectReason::NameDisagree) => {
                out.push(
                    name_split_line(slot, &name_split(&readings(anchor.name))).replacen(
                        "resampled",
                        label,
                        1,
                    ),
                );
            }
            Some(RejectReason::ClassUnread) => {
                let level = readings(anchor.level);
                let (levels, classes) = level_split(placing, &level);
                out.push(format!(
                    "  {label} slot {slot}: {} variants, {levels} read a level line, {classes} read a class word",
                    level.len()
                ));
            }
            _ => {}
        }
        // What each variant made of the name field and of the class and level field, whether the slot was read or refused.
        out.extend(field_variant_lines(
            &**reader,
            resampled,
            (label, slot, "name"),
            anchor.name,
            &name_class,
        ));
        // The pixels of the name line, glyph by glyph: what the readings of a round glyph cannot tell (agent-reading-fixes T5).
        out.extend(glyph_ink_lines(
            resampled,
            anchors::padded(
                anchor.name,
                anchors::line_pad(resampled.height),
                resampled.width,
                resampled.height,
            ),
            label,
            slot,
        ));
        out.extend(field_variant_lines(
            &**reader,
            resampled,
            (label, slot, "level"),
            anchor.level,
            &|text| level_class(placing, text),
        ));
    }
    out
}

/// Reads the five screenshots in `dir` (and every `maintainer-party-<gamename>.png`) with `reader` (the production reader: it alone decides PASS or FAIL) and prints, per
/// region, the text of each of `variants` (T14); prints one PASS or FAIL line per file with why, and returns the failed file
/// names. Without `show_reads` nothing printed is a character name or a game name (the CI log is public); with it, local
/// runs see every read. A missing file is a failure that names the file. Every file is read before the result is
/// returned, so one run shows every mismatch.
pub fn check_folder(
    dir: &Path,
    reader: Arc<dyn TextReader + Send + Sync>,
    variants: Variants,
    show_reads: bool,
) -> Result<(), Vec<String>> {
    if !dir.is_dir() {
        println!("FAIL {}: is not a folder", dir.display());
        return Err(vec![dir.display().to_string()]);
    }
    // An English print is read by the plain English reader exactly as before: a print English cannot read is a regression the gate
    // must report, not one the Brazilian words may rescue. Only a Brazilian print is read with the pack the agent runs with
    // (English, with the Brazilian words as its fallback), as on a pt-BR client (pt-br-select-screen PBS-05).
    let english_screens = ScreenReader::new(Arc::clone(&reader), Arc::new(LanguagePack::english()));
    let shipped_screens = ScreenReader::new(
        Arc::clone(&reader),
        Arc::new(crate::language_pack::shipped()),
    );
    let mut failed = Vec::new();
    // What the game-search prints must read (never printed); empty when the archive carries no expected file.
    let game_search_expected = expectations(dir);
    for name in &folder_screenshots(dir) {
        let name = name.as_str();
        let path = dir.join(name);
        // The name of a generated-name print is public (the room's generated name): its reads are printed too.
        let show = show_reads || generated_name_of(name).is_some();
        let result = if path.is_file() {
            read_screenshot(&path).and_then(|image| {
                for line in diagnostics(name, &variants, &image, show) {
                    println!("{line}");
                }
                let counts = if select_expectation(name)
                    .is_some_and(|expected| expected.language == PrintLanguage::Portuguese)
                {
                    &shipped_screens
                } else {
                    &english_screens
                };
                println!("{}", anchor_line(name, &*reader, counts, &image));
                if name.starts_with("maintainer-select") {
                    for line in card_column_diagnostics(&*reader, &image) {
                        println!("{line}");
                    }
                }
                if select_expectation(name)
                    .is_some_and(|expected| expected.language == PrintLanguage::Portuguese)
                {
                    for line in select_marker_diagnostics(&*reader, &image) {
                        println!("{line}");
                    }
                    for line in level_line_diagnostics(&*reader, &image) {
                        println!("{line}");
                    }
                    for line in level_field_diagnostics(&*reader, &image) {
                        println!("{line}");
                    }
                    if select_expectation(name).is_some_and(|expected| expected.popup) {
                        for line in name_field_diagnostics(&*reader, &image, "plain") {
                            println!("{line}");
                        }
                        for line in lifted_diagnostics(&*reader, &shipped_screens, &image) {
                            println!("{line}");
                        }
                    }
                }
                if name.starts_with("maintainer-party") {
                    for line in party_line_diagnostics(&*reader, &image) {
                        println!("{line}");
                    }
                    for line in party_wide_diagnostics(&*reader, &image) {
                        println!("{line}");
                    }
                }
                if name.starts_with("maintainer-automap") {
                    let variants = read_automap(&*reader, &image);
                    for line in automap_diagnostics(&variants) {
                        println!("{line}");
                    }
                    if let Some(expected) = automap_expectation(name) {
                        for line in automap_edit_diagnostics(&variants, expected) {
                            println!("{line}");
                        }
                    }
                }
                if name.starts_with("maintainer-chat") {
                    for line in chat_diagnostics(&read_chat(&*reader, &image)) {
                        println!("{line}");
                    }
                }
                if let Some(print) = game_search_print(name) {
                    // Where the engine sees lines on the print, as shapes and boxes: the way the regions and the words are
                    // measured on the real prints, with no name in a public log (game-search-reading T16).
                    println!("  gs frame {}x{}", image.width, image.height);
                    let whole = Region {
                        x: 0,
                        y: 0,
                        width: image.width,
                        height: image.height,
                    };
                    let variants = reader.read_line_variants(&image, whole);
                    println!("  gs {} variants of the whole frame", variants.len());
                    for row in layout_lines(variants.first().map_or(&[][..], Vec::as_slice)) {
                        println!("{row}");
                    }
                    // What the reader's own bands read of the print: the header band and the dialog's band, as the agent reads them.
                    for (label, part) in [
                        ("header", GameSearchRegion::HeaderBand),
                        ("dialog", GameSearchRegion::AnswerDialog),
                        ("list", GameSearchRegion::ListColumn),
                        ("details", GameSearchRegion::DetailsPanel),
                    ] {
                        if let Some(area) = game_search_region(part, image.width, image.height) {
                            let seen = reader.read_line_variants(&image, area);
                            println!(
                                "  gs {label} band x={} y={} w={} h={}, {} variants",
                                area.x,
                                area.y,
                                area.width,
                                area.height,
                                seen.len()
                            );
                            for (number, lines) in seen.iter().enumerate() {
                                println!("  gs {label} variant {number}");
                                let rows = match part {
                                    GameSearchRegion::AnswerDialog
                                    | GameSearchRegion::DetailsPanel => dialog_lines(lines),
                                    _ => layout_lines(lines),
                                };
                                for row in rows {
                                    println!("{row}");
                                }
                                if part == GameSearchRegion::ListColumn {
                                    // What the rows rule makes of this variant alone: counts, never a name.
                                    let read = game_search::read_rows(
                                        lines,
                                        area,
                                        None,
                                        grid_tolerance(image.height),
                                        fragment_reach(image.height),
                                        None,
                                    );
                                    let named = read.rows.iter().filter(|row| row.result.is_ok()).count();
                                    println!(
                                        "  gs list variant {number}: {named} rows read, {} refused, covered {}",
                                        read.rows.len() - named,
                                        read.covered
                                    );
                                }
                            }
                        }
                    }
                    // The screen the agent's own screen reader says it is, and which check decides it (agent-reading-fixes ARF-01).
                    let (screen, screen_lines) = game_search_screen_lines(&reader, &image);
                    for line in screen_lines {
                        println!("{line}");
                    }
                    let screen_verdict = check_game_search_screen(screen);
                    // A fresh reader per print: its first look searches the band, as the agent's first look does.
                    let reading = GameSearchReader::new(Arc::clone(&reader)).read(&image);
                    let counts = check_game_search(
                        &print,
                        reading.as_ref(),
                        game_search_expected.get(name),
                    )?;
                    println!("  {name}: {counts}");
                    screen_verdict?;
                    return Ok(());
                }
                // The selection print read again at a 1080-high client, in memory (D1): informational, never a verdict.
                if matches!(
                    name,
                    "maintainer-select-screen.png" | "maintainer-select-pt-screen.png"
                ) {
                    for line in resampled_card_lines(&reader, &image) {
                        println!("{line}");
                    }
                    for line in stretched_card_lines(&reader, &image) {
                        println!("{line}");
                    }
                }
                // The same deciding checks for every other print (automap, chat, party, selection): the boxes the lobby's lines are
                // told apart from (agent-reading-fixes T3b). Boxes and counts only.
                for line in screen_check_lines(&reader, &image, "") {
                    println!("{line}");
                }
                let verdict_screens = screens_for_print(name, &english_screens, &shipped_screens);
                // A popup print follows the bright list of its session: that list is read first, as the agent reads it before the player
                // opens the popup (b2), so the cards the dimmed column does not give whole can take what the list showed.
                if let Some(list) = list_print_of(name)
                    && let Ok(list_image) = read_screenshot(&dir.join(list))
                {
                    let _ = verdict_screens.read(&list_image);
                }
                verdict(name, &*reader, verdict_screens, &image, show)
            })
        } else {
            Err(format!("is missing from {}", dir.display()))
        };
        match result {
            Ok(()) => println!("PASS {name}"),
            Err(error) => {
                println!("FAIL {name}: {error}");
                failed.push(name.to_string());
            }
        }
    }
    if failed.is_empty() {
        Ok(())
    } else {
        Err(failed)
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use d2rmm_agent_core::ports::{ReadError, Rgba, TextReader};
    use d2rmm_agent_domain::vision::{ReadText, Region};

    use d2rmm_agent_core::messages::FrameReading;
    use d2rmm_agent_domain::characters::{Card as Character, Class, Mode, Title};
    use d2rmm_agent_domain::presence::Screen;

    use super::{MAINTAINER_CARDS, Variants, check_screen_reads, diagnostics};

    #[test]
    fn a_popup_print_has_the_list_print_of_its_session_and_no_other_print_has_one() {
        use super::list_print_of;
        assert_eq!(
            list_print_of("maintainer-select-pt-difficulty.png"),
            Some("maintainer-select-pt-screen.png")
        );
        assert_eq!(
            list_print_of("maintainer-select-difficulty.png"),
            Some("maintainer-select-screen.png")
        );
        for other in [
            "maintainer-select-screen.png",
            "maintainer-select-pt-screen.png",
            "maintainer-party-revealed.png",
            "",
        ] {
            assert_eq!(list_print_of(other), None, "{other}");
        }
    }

    /// Returns its own tag and the region's x as the text, so a line shows which variant and region it came from.
    struct EchoReader(&'static str);

    impl TextReader for EchoReader {
        fn read(&self, _image: &Rgba, region: Region) -> Result<ReadText, ReadError> {
            Ok(ReadText {
                text: format!("{}{}", self.0, region.x),
                confidence: 1.0,
            })
        }
    }

    fn variants() -> Variants {
        vec![
            ("nearest 3x".to_string(), Arc::new(EchoReader("n"))),
            ("bilinear 3x".to_string(), Arc::new(EchoReader("b"))),
        ]
    }

    fn frame() -> Rgba {
        Rgba {
            width: 1920,
            height: 1033,
            pixels: Vec::new(),
        }
    }

    #[test]
    fn a_party_file_lists_its_size_and_each_region_with_a_line_per_variant() {
        let lines = diagnostics("maintainer-party-revealed.png", &variants(), &frame(), true);
        assert_eq!(
            lines.len(),
            1 + 3 * 3,
            "size, then region + 2 variants, three times: {lines:?}"
        );
        assert_eq!(lines[0], "  maintainer-party-revealed.png: image 1920x1033");
        assert!(lines[1].starts_with("  Party title: at "), "{}", lines[1]);
        assert!(lines[2].starts_with("    nearest 3x: \"n"), "{}", lines[2]);
        assert!(lines[3].starts_with("    bilinear 3x: \"b"), "{}", lines[3]);
        assert!(
            lines[4].starts_with("  Game Name label: at "),
            "{}",
            lines[4]
        );
        assert!(
            lines[7].starts_with("  Game Name field: at "),
            "{}",
            lines[7]
        );
        assert!(lines[1].contains(" size "));
    }

    #[test]
    fn the_selection_screen_lists_the_marker_and_each_card_line_and_the_popup_adds_its_labels() {
        let select = diagnostics("maintainer-select-screen.png", &variants(), &frame(), true);
        assert_eq!(
            select.len(),
            1 + (1 + 6) * 3,
            "size, marker and two cards of three lines"
        );
        let popup = diagnostics(
            "maintainer-select-difficulty.png",
            &variants(),
            &frame(),
            true,
        );
        assert_eq!(
            popup.len(),
            select.len() + 4 * 3,
            "the popup title and three labels"
        );
        assert!(
            popup
                .iter()
                .any(|line| line.starts_with("  popup Hell: at "))
        );
    }

    #[test]
    fn a_size_without_a_layout_says_so() {
        let tiny = Rgba {
            width: 100,
            height: 100,
            pixels: Vec::new(),
        };
        let lines = diagnostics("maintainer-party-masked.png", &variants(), &tiny, true);
        assert!(
            lines[1].ends_with("no region for this image size"),
            "{}",
            lines[1]
        );
    }

    /// Answers every region with a character name, so a line that prints a read shows it.
    struct NameReader;

    impl TextReader for NameReader {
        fn read(&self, _image: &Rgba, _region: Region) -> Result<ReadText, ReadError> {
            Ok(ReadText {
                text: "VUKVUKA".to_string(),
                confidence: 1.0,
            })
        }
    }

    fn name_variants() -> Variants {
        vec![("nearest 3x".to_string(), Arc::new(NameReader))]
    }

    #[test]
    fn without_show_reads_no_name_region_prints_its_text() {
        for file in [
            "maintainer-party-revealed.png",
            "maintainer-select-screen.png",
            "maintainer-select-difficulty.png",
        ] {
            let lines = diagnostics(file, &name_variants(), &frame(), false);
            let mut region = String::new();
            for line in &lines {
                if !line.starts_with("    ") {
                    region = line.clone();
                }
                let personal = region.contains(" name: at ") || region.contains("Game Name field");
                assert!(
                    !(personal && line.contains("VUKVUKA")),
                    "{file}: {region} printed its read: {line}"
                );
            }
        }
        let lines = diagnostics(
            "maintainer-select-screen.png",
            &name_variants(),
            &frame(),
            false,
        );
        let at = lines
            .iter()
            .position(|l| l.starts_with("  card 0 name: at "))
            .unwrap();
        assert!(lines[at + 1].contains("--show-reads"), "{}", lines[at + 1]);
        assert!(!lines[at + 1].contains("VUKVUKA"));
        let title = lines
            .iter()
            .position(|l| l.starts_with("  card 0 title line: at "))
            .unwrap();
        assert!(
            lines[title + 1].contains("VUKVUKA"),
            "vocabulary regions stay printed"
        );
    }

    #[test]
    fn with_show_reads_the_name_region_prints_its_text() {
        let lines = diagnostics(
            "maintainer-party-revealed.png",
            &name_variants(),
            &frame(),
            true,
        );
        let at = lines
            .iter()
            .position(|l| l.starts_with("  Game Name field: at "))
            .unwrap();
        assert!(lines[at + 1].contains("VUKVUKA"), "{}", lines[at + 1]);
    }

    fn reading(cards: Vec<Character>) -> FrameReading {
        FrameReading {
            screen: Screen::CharacterSelect,
            slots_read: 0,
            popup_options: 0,
            rejected: Vec::new(),
            cards,
        }
    }

    #[test]
    fn a_card_mismatch_names_no_character_without_show_reads() {
        let wrong_level = Character::new(
            "VUKVUKA",
            Class::Sorceress,
            87,
            Mode::Softcore,
            Some(Title::Matriarch),
        );
        let other = Character::new("Vukadan", Class::Sorceress, 11, Mode::Softcore, None);
        let shown = reading(vec![wrong_level.unwrap(), other.unwrap()]);
        let error = check_screen_reads(&shown, Screen::CharacterSelect, &MAINTAINER_CARDS, false)
            .unwrap_err();
        assert!(!error.to_lowercase().contains("vukvuka"), "{error}");
        assert!(!error.to_lowercase().contains("vukadan"), "{error}");
        assert_eq!(
            error,
            "2 card(s) read, 2 expected; card 0: name settled=yes class=yes level=no title=yes; card 1: name settled=no class=yes level=yes title=yes"
        );
        let error = check_screen_reads(
            &reading(vec![]),
            Screen::CharacterSelect,
            &MAINTAINER_CARDS,
            false,
        )
        .unwrap_err();
        assert_eq!(
            error,
            "0 card(s) read, 2 expected; card 0: not read; card 1: not read"
        );
        let error = check_screen_reads(&shown, Screen::CharacterSelect, &MAINTAINER_CARDS, true)
            .unwrap_err();
        assert!(
            error.contains("vukvuka"),
            "show_reads restores the full error: {error}"
        );
    }

    /// Answers the lines it was built with that sit in the area, and blank text for any region read again.
    struct LinesReader(Vec<d2rmm_agent_domain::vision::TextLine>);

    impl TextReader for LinesReader {
        fn read(&self, _image: &Rgba, _region: Region) -> Result<ReadText, ReadError> {
            Ok(ReadText {
                text: String::new(),
                confidence: 0.0,
            })
        }

        fn read_lines(
            &self,
            _image: &Rgba,
            area: Region,
        ) -> Vec<d2rmm_agent_domain::vision::TextLine> {
            self.0
                .iter()
                .filter(|line| {
                    area.y <= line.region.middle_y() && line.region.middle_y() < area.bottom()
                })
                .cloned()
                .collect()
        }
    }

    fn line(text: &str, middle: u32) -> d2rmm_agent_domain::vision::TextLine {
        d2rmm_agent_domain::vision::TextLine {
            text: text.to_string(),
            region: Region {
                x: 1560,
                y: middle - 8,
                width: 200,
                height: 16,
            },
        }
    }

    #[test]
    fn the_anchor_line_counts_what_it_found_and_names_no_text() {
        use d2rmm_agent_core::screen_reader::ScreenReader;
        use d2rmm_agent_domain::language::LanguagePack;

        let image = Rgba {
            width: 1920,
            height: 1080,
            pixels: Vec::new(),
        };
        let reader: Arc<dyn TextReader + Send + Sync> = Arc::new(LinesReader(vec![
            line("ONLINE OFFLINE", 53),
            line("MATRIARCH", 87),
            line("vukVuka", 118),
            line("Level 88 Sorceress", 141),
            line("vukaDao", 210),
            line("Level 11 Sorceress", 233),
            line("Normal", 455),
            line("Hell", 586),
        ]));
        let screens = ScreenReader::new(Arc::clone(&reader), Arc::new(LanguagePack::english()));
        let shown = super::anchor_line(
            "maintainer-select-difficulty.png",
            &*reader,
            &screens,
            &image,
        );
        assert_eq!(shown, "  anchors: cards found 2, popup options found 2");
        assert!(!shown.to_lowercase().contains("vuk"));
    }

    #[test]
    fn the_wide_diagnostics_print_only_anchor_and_game_name_lines_in_clear() {
        let image = Rgba {
            width: 1920,
            height: 1080,
            pixels: Vec::new(),
        };
        // "Vuk#1234" sits on the title's row (the old 9% to 18% band): it prints as its shape all the same.
        let reader = LinesReader(vec![
            line("PARTY", 153),
            line("Vuk#1234", 160),
            line("Vuk Bob 12", 300),
            line("GRUPO", 175),
            line("mmbaalm-99", 190),
        ]);
        let lines = super::party_wide_diagnostics(&reader, &image);
        assert_eq!(lines[0], "  wide pass, variant 0: 5 lines");
        assert!(lines[1].ends_with("title [PARTY]"), "{}", lines[1]);
        assert!(lines[2].ends_with("none [aaa#9999]"), "{}", lines[2]);
        assert!(lines[3].ends_with("none [aaa aaa 99]"), "{}", lines[3]);
        assert!(lines[4].ends_with("none [GRUPO]"), "{}", lines[4]);
        assert!(lines[5].ends_with("none [mmbaalm-99]"), "{}", lines[5]);
        assert!(!lines.join("\n").contains("Vuk"));
    }

    #[test]
    fn the_card_column_diagnostics_print_the_boxes_the_gaps_and_the_median_height_and_never_a_text()
    {
        let image = Rgba {
            width: 1920,
            height: 1033,
            pixels: Vec::new(),
        };
        let at = |text: &str, y: u32, height: u32| d2rmm_agent_domain::vision::TextLine {
            text: text.to_string(),
            region: Region {
                x: 1576,
                y,
                width: 236,
                height,
            },
        };
        // Given out of order: the diagnostics sort by y. The names are made up and must not reach the output.
        let reader = LinesReader(vec![
            at("Level 11 Sorceress", 194, 10),
            at("vukVuka", 82, 12),
            at("Matriarch", 52, 11),
            at("vukaDao", 172, 12),
            at("Level 88 Sorceress", 104, 10),
        ]);
        let lines = super::card_column_diagnostics(&reader, &image);
        assert_eq!(
            lines,
            [
                "  card column pass, variant 0: 5 lines",
                "    x 1576 y 52 width 236 height 11 gap 0",
                "    x 1576 y 82 width 236 height 12 gap 30",
                "    x 1576 y 104 width 236 height 10 gap 22",
                "    x 1576 y 172 width 236 height 12 gap 68",
                "    x 1576 y 194 width 236 height 10 gap 22",
                "  card column heights, variant 0: median 11 over 5 lines",
            ]
        );
        let text = lines.join("\n");
        for secret in ["vukVuka", "vukaDao", "Matriarch", "Sorceress"] {
            assert!(!text.contains(secret), "{secret}");
        }
    }

    #[test]
    fn the_card_column_diagnostics_of_a_blind_reader_say_no_lines_and_no_median() {
        let image = Rgba {
            width: 1920,
            height: 1033,
            pixels: Vec::new(),
        };
        let lines = super::card_column_diagnostics(&LinesReader(Vec::new()), &image);
        assert_eq!(lines, ["  card column pass, variant 0: 0 lines"]);
    }

    #[test]
    fn the_line_pass_diagnostics_name_the_anchor_of_each_line_and_never_its_text() {
        let image = Rgba {
            width: 1920,
            height: 1080,
            pixels: Vec::new(),
        };
        let reader = LinesReader(vec![
            line("PARTY", 153),
            line("GA me N AllTE", 170),
            line("PA SS W ORD", 230),
            line("mmbaalh-12", 190),
        ]);
        let lines = super::party_line_diagnostics(&reader, &image);
        assert_eq!(
            lines,
            [
                "  line pass, variant 0: 4 lines",
                "    y 145 height 16: title",
                "    y 162 height 16: label",
                "    y 222 height 16: password",
                "    y 182 height 16: none",
            ]
        );
        assert!(!lines.join("\n").contains("mmbaalh"));
    }

    #[test]
    fn the_anchor_line_of_a_party_frame_says_what_was_found_and_nothing_else() {
        use d2rmm_agent_core::screen_reader::ScreenReader;
        use d2rmm_agent_domain::language::LanguagePack;

        let image = Rgba {
            width: 1920,
            height: 1080,
            pixels: Vec::new(),
        };
        let party = |lines: Vec<d2rmm_agent_domain::vision::TextLine>| {
            let reader: Arc<dyn TextReader + Send + Sync> = Arc::new(LinesReader(lines));
            let screens = ScreenReader::new(Arc::clone(&reader), Arc::new(LanguagePack::english()));
            super::anchor_line("maintainer-party-revealed.png", &*reader, &screens, &image)
        };
        let mut open = vec![line("PARTY", 153), line("GAME NAME", 192)];
        for l in &mut open {
            l.region.x = 280;
        }
        assert_eq!(
            party(open),
            "  anchors: title found yes, game-name label found yes, game-name field read yes",
            "a label with nothing under it is still read in the box under it"
        );
        assert_eq!(
            party(vec![line("INVENTORY", 153)]),
            "  anchors: title found no, game-name label found no, game-name field read no"
        );
    }

    #[test]
    fn a_party_file_of_another_shape_never_names_an_expected_game_name() {
        use super::generated_name_of;
        for file in [
            "maintainer-party-someone.png",
            "maintainer-party-MMBAALH-19.png",
            "maintainer-party-mmbaalh-.png",
            "maintainer-party-mmbaalh-x.png",
        ] {
            assert_eq!(generated_name_of(file), None, "{file}");
        }
    }

    #[test]
    fn a_generated_party_file_names_its_expected_game_name() {
        use super::generated_name_of;
        assert_eq!(
            generated_name_of("maintainer-party-mmbaalh-19.png"),
            Some("mmbaalh-19")
        );
        assert_eq!(
            generated_name_of("maintainer-party-mmpvpn-10.png"),
            Some("mmpvpn-10")
        );
        // The known files, other files, an empty name and a path are not generated names.
        for file in [
            "maintainer-party-revealed.png",
            "maintainer-party-revealed-tooltip.png",
            "maintainer-party-masked.png",
            "maintainer-party-.png",
            "maintainer-party-a/b.png",
            "maintainer-party-a\\b.png",
            "maintainer-party-mmbaalh-19.jpg",
            "maintainer-party-mmbaalh-19",
            "maintainer-select-screen.png",
            "party-mmbaalh-19.png",
        ] {
            assert_eq!(generated_name_of(file), None, "{file}");
        }
    }

    #[test]
    fn a_party_file_expects_its_own_name() {
        use super::{PARTY_ROOM_NAME, party_expectation};
        use d2rmm_agent_domain::game_name_match::FieldRead;
        assert_eq!(
            party_expectation("maintainer-party-revealed.png"),
            Some((PARTY_ROOM_NAME, FieldRead::Matched))
        );
        assert_eq!(
            party_expectation("maintainer-party-revealed-tooltip.png"),
            Some((PARTY_ROOM_NAME, FieldRead::Matched))
        );
        assert_eq!(
            party_expectation("maintainer-party-masked.png"),
            Some((PARTY_ROOM_NAME, FieldRead::Masked))
        );
        assert_eq!(
            party_expectation("maintainer-party-mmtzh-47.png"),
            Some(("mmtzh-47", FieldRead::Matched))
        );
        assert_eq!(party_expectation("maintainer-select-screen.png"), None);
        assert_eq!(party_expectation("something-else.png"), None);
    }

    #[test]
    fn only_the_shape_of_a_generated_name_is_public() {
        use super::is_generated_game_name;
        for name in ["mmbaalh-19", "mmpvpn-10", "mmheraldsh-56", "mmbaalm-9999"] {
            assert!(is_generated_game_name(name), "{name}");
        }
        for name in [
            "",
            "mm",
            "mm-1",
            "mmbaalh-",
            "mmbaalh",
            "mmbaalh-1a",
            "MMBAALH-19",
            "DUEL NK LOCKS",
            "secret name",
            "xmmbaalh-19",
        ] {
            assert!(!is_generated_game_name(name), "{name}");
        }
    }

    #[test]
    fn the_folder_lists_the_five_files_then_the_generated_party_files_sorted() {
        use super::folder_screenshots;
        let dir = std::env::temp_dir().join(format!("d2rmm-ocr-names-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for file in [
            "maintainer-party-mmtzh-47.png",
            "maintainer-party-mmbaalh-19.png",
            "maintainer-party-revealed.png",
            "maintainer-party-.png",
            "maintainer-automap-pt-mmchaosh-20.png",
            "maintainer-automap-en-mmbaalh-19.png",
            "maintainer-automap-fr-mmbaalh-19.png",
            "maintainer-chat-pt-left-open-1.png",
            "maintainer-chat-en-mmbaalh-19.png",
            "maintainer-chat-en-Bob.png",
            "notes.txt",
        ] {
            std::fs::write(dir.join(file), b"").unwrap();
        }
        let listed = folder_screenshots(&dir);
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(listed[..5], super::SCREENSHOTS);
        assert_eq!(
            listed[5..],
            [
                "maintainer-automap-en-mmbaalh-19.png",
                "maintainer-automap-pt-mmchaosh-20.png",
                "maintainer-chat-en-mmbaalh-19.png",
                "maintainer-chat-pt-left-open-1.png",
                "maintainer-party-mmbaalh-19.png",
                "maintainer-party-mmtzh-47.png"
            ]
        );
        assert_eq!(
            folder_screenshots(std::path::Path::new("/does/not/exist")).len(),
            5,
            "an unreadable folder lists the five known files"
        );
    }

    #[test]
    fn an_automap_file_names_its_generated_game_name_and_a_chat_file_its_language_and_event() {
        use super::{
            ChatClass, ChatExpectation, PrintLanguage, automap_expectation, chat_expectation,
        };
        assert_eq!(
            automap_expectation("maintainer-automap-en-mmbaalh-19.png"),
            Some("mmbaalh-19")
        );
        assert_eq!(
            automap_expectation("maintainer-automap-pt-mmchaosh-20.png"),
            Some("mmchaosh-20")
        );
        for file in [
            "maintainer-automap-fr-mmbaalh-19.png",
            "maintainer-automap-en-someone.png",
            "maintainer-automap-en-.png",
            "maintainer-automap-en-mmbaalh-19.jpg",
            "maintainer-automap-mmbaalh-19.png",
            "maintainer-party-mmbaalh-19.png",
        ] {
            assert_eq!(automap_expectation(file), None, "{file}");
        }
        let chat = |file| chat_expectation(file);
        assert_eq!(
            chat("maintainer-chat-en-mmbaalh-19.png"),
            Some(ChatExpectation {
                language: PrintLanguage::English,
                class: None
            })
        );
        assert_eq!(
            chat("maintainer-chat-pt-joined-closed-1.png"),
            Some(ChatExpectation {
                language: PrintLanguage::Portuguese,
                class: Some(ChatClass::Joined)
            })
        );
        assert_eq!(
            chat("maintainer-chat-pt-left-open-1.png"),
            Some(ChatExpectation {
                language: PrintLanguage::Portuguese,
                class: Some(ChatClass::Left)
            })
        );
        for file in [
            "maintainer-chat-fr-joined-1.png",
            "maintainer-chat-en-.png",
            "maintainer-chat-en-Bob.png",
            "maintainer-chat-en-joined-1.jpg",
            "maintainer-chat-joined-1.png",
        ] {
            assert_eq!(chat(file), None, "{file}");
        }
    }

    #[test]
    fn the_automap_and_chat_files_list_their_band_and_hide_its_read_without_show_reads() {
        for (file, label) in [
            ("maintainer-automap-en-mmbaalh-19.png", "Automap name band"),
            ("maintainer-chat-pt-joined-open-1.png", "Chat area"),
        ] {
            let hidden = diagnostics(file, &name_variants(), &frame(), false);
            assert_eq!(hidden.len(), 3, "{file}: size, region, hidden: {hidden:?}");
            assert!(
                hidden[1].starts_with(&format!("  {label}: at ")),
                "{}",
                hidden[1]
            );
            assert!(hidden[2].contains("--show-reads"), "{}", hidden[2]);
            assert!(!hidden.join("\n").contains("VUKVUKA"), "{file}");
            let shown = diagnostics(file, &name_variants(), &frame(), true);
            assert_eq!(shown.len(), 3, "{file}");
            assert!(shown[2].contains("VUKVUKA"), "{file}: {}", shown[2]);
        }
    }

    #[test]
    fn the_bands_are_wide_areas_that_scale_with_the_client() {
        use super::{automap_band, chat_band};
        let top = automap_band(1920, 1080);
        assert_eq!((top.x, top.y, top.width, top.height), (0, 0, 1920, 270));
        let top = automap_band(1920, 1033);
        assert_eq!((top.x, top.y, top.width, top.height), (0, 0, 1920, 258));
        let chat = chat_band(1920, 1080);
        assert_eq!(
            (chat.x, chat.y, chat.width, chat.height),
            (0, 540, 1152, 486)
        );
        assert!(chat.bottom() <= 1080 && chat_band(1920, 1033).bottom() <= 1033);
    }

    fn text_line(text: &str, x: u32, y: u32) -> d2rmm_agent_domain::vision::TextLine {
        d2rmm_agent_domain::vision::TextLine {
            text: text.to_string(),
            region: Region {
                x,
                y,
                width: 300,
                height: 18,
            },
        }
    }

    #[test]
    fn a_chat_reading_finds_each_candidate_by_its_words_whatever_the_spacing_and_case() {
        use super::{ChatClass, PrintLanguage, chat_reading};
        let reading = chat_reading(&[
            vec![
                text_line("Bob JOINED  our world", 10, 700),
                text_line("nothing to see", 10, 730),
            ],
            vec![text_line("Alicesaiu do nosso mundo", 10, 760)],
        ]);
        assert_eq!(reading.lines_per_variant, [2, 1]);
        assert_eq!(reading.found, [true, false, false, false, true, false]);
        assert!(reading.name_read);
        assert_eq!(reading.boxes.len(), 2);
        assert_eq!(
            (reading.boxes[0].x, reading.boxes[0].y),
            (10, 700),
            "the line's box, not its text"
        );
        assert_eq!(
            reading.class_for(PrintLanguage::English),
            Ok(ChatClass::Joined)
        );
        assert_eq!(
            reading.class_for(PrintLanguage::Portuguese),
            Ok(ChatClass::Left)
        );
        let none = chat_reading(&[vec![text_line("Bob says hello", 10, 700)]]);
        assert_eq!(none.found, [false; 6]);
        assert_eq!(none.class_for(PrintLanguage::English), Err("none"));
        let both = chat_reading(&[vec![
            text_line("Bob joined our world", 10, 700),
            text_line("Bob left our world", 10, 730),
        ]]);
        assert_eq!(both.class_for(PrintLanguage::English), Err("both"));
    }

    #[test]
    fn the_chat_verdict_needs_one_class_of_its_language_the_expected_event_and_a_name() {
        use super::{ChatClass, ChatExpectation, PrintLanguage, chat_reading, check_chat_reading};
        let english = |class| ChatExpectation {
            language: PrintLanguage::English,
            class,
        };
        let joined = chat_reading(&[vec![text_line("Bob joined our world", 10, 700)]]);
        assert_eq!(
            check_chat_reading(&joined, english(Some(ChatClass::Joined))),
            Ok(ChatClass::Joined)
        );
        assert_eq!(
            check_chat_reading(&joined, english(None)),
            Ok(ChatClass::Joined),
            "a print whose file names no event reports the class it found"
        );
        assert_eq!(
            check_chat_reading(&joined, english(Some(ChatClass::Left))).unwrap_err(),
            "the event is joined, expected left"
        );
        let portuguese = ChatExpectation {
            language: PrintLanguage::Portuguese,
            class: Some(ChatClass::Joined),
        };
        let error = check_chat_reading(&joined, portuguese).unwrap_err();
        assert!(
            error.starts_with("joined or left phrase: none found"),
            "{error}"
        );
        assert!(error.contains("1 chat lines over 1 variants"), "{error}");
        let nameless = chat_reading(&[vec![text_line("joined our world", 10, 700)]]);
        assert!(
            check_chat_reading(&nameless, english(None))
                .unwrap_err()
                .contains("no name")
        );
    }

    #[test]
    fn a_chat_print_that_names_no_event_accepts_both_and_one_that_names_an_event_does_not() {
        use super::{ChatClass, ChatExpectation, PrintLanguage, chat_reading, check_chat_reading};
        let english = |class| ChatExpectation {
            language: PrintLanguage::English,
            class,
        };
        // The shape of `maintainer-chat-en-mmbaalh-19.png`: one joined line and one left line (made-up names).
        let both = chat_reading(&[vec![
            text_line("Bob joined our world", 24, 656),
            text_line("Eve left our world", 24, 770),
        ]]);
        assert_eq!(
            check_chat_reading(&both, english(None)),
            Ok(ChatClass::Both),
            "a file that names no event accepts both and records it as such"
        );
        for class in [ChatClass::Joined, ChatClass::Left] {
            let error = check_chat_reading(&both, english(Some(class))).unwrap_err();
            assert!(
                error.starts_with("joined or left phrase: both found"),
                "a file naming {class:?} does not accept both: {error}"
            );
        }
        // Both is still refused in the other language, and still needs a name before the phrase.
        let portuguese = ChatExpectation {
            language: PrintLanguage::Portuguese,
            class: None,
        };
        assert!(
            check_chat_reading(&both, portuguese)
                .unwrap_err()
                .starts_with("joined or left phrase: none found")
        );
        let nameless = chat_reading(&[vec![
            text_line("joined our world", 24, 656),
            text_line("left our world", 24, 770),
        ]]);
        assert!(
            check_chat_reading(&nameless, english(None))
                .unwrap_err()
                .contains("no name")
        );
    }

    #[test]
    fn the_chat_diagnostics_print_booleans_classes_and_boxes_and_never_a_line() {
        use super::{chat_diagnostics, chat_reading};
        let reading = chat_reading(&[vec![
            text_line("Secretname joined our world", 11, 701),
            text_line("Another secret line", 10, 730),
        ]]);
        let lines = chat_diagnostics(&reading);
        assert_eq!(lines[0], "  chat band, variant 0: 2 lines");
        assert_eq!(lines[1], "  phrase-candidate-1=found (en, joined)");
        assert_eq!(lines[2], "  phrase-candidate-2=not found (en, left)");
        assert_eq!(lines[6], "  phrase-candidate-6=not found (pt, left)");
        assert_eq!(lines[7], "  chat event class (en candidates): joined");
        assert_eq!(lines[8], "  chat event class (pt candidates): none");
        assert_eq!(lines[9], "  chat name read before the phrase: yes");
        assert_eq!(
            lines[10],
            "  chat line holding a phrase: x 11 y 701 width 300 height 18"
        );
        let all = lines.join("\n").to_lowercase();
        assert!(!all.contains("secret"), "{all}");
        assert!(!all.contains("another"), "{all}");
    }

    #[test]
    fn the_automap_verdict_matches_the_generated_name_by_the_production_rule() {
        use super::{automap_diagnostics, check_automap_reading};
        let spaced_glyph = vec![vec![
            text_line("Vuk#1234", 900, 20),
            text_line("MM8AALH-19", 1500, 40),
        ]];
        assert_eq!(check_automap_reading(&spaced_glyph, "mmbaalh-19"), Ok(()));
        let other = vec![
            vec![text_line("Vuk#1234", 900, 20)],
            vec![text_line("mmbaalh-18", 1500, 40)],
        ];
        let error = check_automap_reading(&other, "mmbaalh-19").unwrap_err();
        assert_eq!(
            error,
            "no line of the automap band reads as the expected name: 2 lines over 2 variants, 1 shaped like a generated name [\"mmbaalh-18\"]"
        );
        assert!(!error.contains("Vuk"), "{error}");
        assert!(check_automap_reading(&[], "mmbaalh-19").is_err());
        let lines = automap_diagnostics(&other);
        assert_eq!(lines[0], "  automap band, variant 0: 1 lines");
        assert_eq!(
            lines[1],
            "    x 900 y 20 width 300 height 18: name-shaped no [aaa#9999]"
        );
        assert_eq!(lines[2], "  automap band, variant 1: 1 lines");
        assert_eq!(
            lines[3],
            "    x 1500 y 40 width 300 height 18: name-shaped yes [mmbaalh-18]"
        );
        assert!(!lines.join("\n").contains("Vuk"));
    }

    #[test]
    fn the_automap_verdict_reads_what_follows_the_label_and_the_edits_name_the_glyph() {
        use super::{automap_edit_diagnostics, check_automap_reading};
        let labelled = vec![vec![text_line("Label: mmbaalh-19", 1700, 40)]];
        assert_eq!(check_automap_reading(&labelled, "mmbaalh-19"), Ok(()));
        let glued = vec![vec![text_line("Label;MMBAALH-19", 1700, 40)]];
        assert_eq!(check_automap_reading(&glued, "mmbaalh-19"), Ok(()));
        let misread = vec![
            vec![text_line("Label: mmbaalh-1Z", 1700, 40)],
            vec![text_line("Vuk#1234", 900, 20)],
        ];
        assert!(check_automap_reading(&misread, "mmbaalh-19").is_err());
        let lines = automap_edit_diagnostics(&misread, "mmbaalh-19");
        assert_eq!(
            lines,
            vec![
                "  automap name line, variant 0: closest read differs by [sub(z>9)@9]",
                "  automap name line, variant 1: closest read differs by [far]",
            ]
        );
        assert!(!lines.join("\n").contains("Vuk"));
    }

    #[test]
    fn the_anchor_line_of_an_automap_or_chat_print_counts_and_names_no_text() {
        use d2rmm_agent_core::screen_reader::ScreenReader;
        use d2rmm_agent_domain::language::LanguagePack;
        let image = Rgba {
            width: 1920,
            height: 1080,
            pixels: Vec::new(),
        };
        let reader: Arc<dyn TextReader + Send + Sync> = Arc::new(LinesReader(vec![
            line("mmbaalh-19", 40),
            line("Secretname joined our world", 700),
        ]));
        let screens = ScreenReader::new(Arc::clone(&reader), Arc::new(LanguagePack::english()));
        let automap = super::anchor_line(
            "maintainer-automap-en-mmbaalh-19.png",
            &*reader,
            &screens,
            &image,
        );
        assert_eq!(automap, "  anchors: name-shaped lines found 1");
        let chat = super::anchor_line(
            "maintainer-chat-en-mmbaalh-19.png",
            &*reader,
            &screens,
            &image,
        );
        assert_eq!(
            chat,
            "  anchors: phrase candidates found 1 of 6, name read yes"
        );
    }

    // pt-br-select-screen (PBS-05, PBS-07): the tooling reads a Brazilian selection print with the pack the agent ships.

    fn pt_select_lines() -> Vec<d2rmm_agent_domain::vision::TextLine> {
        vec![
            line("ONLINE OFFLINE", 53),
            line("Matriarca", 87),
            line("vukVuka", 118),
            line("Nv. 88 Maga", 141),
            line("vukaDao", 210),
            line("Nv. 11 Maga", 233),
            line("Criar novo", 940),
        ]
    }

    fn pt_frame() -> Rgba {
        Rgba {
            width: 1920,
            height: 1080,
            pixels: Vec::new(),
        }
    }

    #[test]
    fn the_file_names_of_the_two_clients_select_their_expectations() {
        use super::{MAINTAINER_CARDS, PT_CARDS, PrintLanguage, select_expectation};

        let english = select_expectation("maintainer-select-difficulty.png").expect("known");
        assert_eq!(english.language, PrintLanguage::English);
        assert!(english.popup);
        assert_eq!(english.cards, MAINTAINER_CARDS);
        let portuguese = select_expectation("maintainer-select-pt-screen.png").expect("known");
        assert_eq!(portuguese.language, PrintLanguage::Portuguese);
        assert!(!portuguese.popup);
        assert_eq!(portuguese.cards, PT_CARDS);
        let popup = select_expectation("maintainer-select-pt-difficulty.png").expect("known");
        assert!(popup.popup && popup.language == PrintLanguage::Portuguese);
        for other in [
            "maintainer-select-en-screen.png",
            "maintainer-select-pt-other.png",
            "select-pt-screen.png",
        ] {
            assert_eq!(select_expectation(other), None, "{other}");
        }
    }

    #[test]
    fn a_brazilian_print_in_the_folder_is_listed_and_one_that_is_absent_is_not() {
        let dir = std::env::temp_dir().join(format!("d2rmm-select-pt-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("a folder");
        let without = super::folder_screenshots(&dir);
        assert_eq!(without, super::SCREENSHOTS);
        for file in [
            "maintainer-select-pt-screen.png",
            "maintainer-select-pt-difficulty.png",
        ] {
            std::fs::write(dir.join(file), b"").expect("a file");
        }
        let with = super::folder_screenshots(&dir);
        std::fs::remove_dir_all(&dir).expect("the folder goes");
        assert_eq!(&with[..5], super::SCREENSHOTS);
        assert_eq!(
            &with[5..],
            [
                "maintainer-select-pt-difficulty.png",
                "maintainer-select-pt-screen.png"
            ]
        );
    }

    #[test]
    fn a_game_search_print_is_optional_listed_when_present_and_the_expected_file_is_not_a_print() {
        let dir = std::env::temp_dir().join(format!("d2rmm-gs-prints-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("a folder");
        assert_eq!(
            super::folder_screenshots(&dir),
            super::SCREENSHOTS,
            "absent prints are not required"
        );
        for file in [
            "maintainer-gamesearch-pt-full-answer-full.png",
            "maintainer-gamesearch-en-window-list-top.png",
            "maintainer-gamesearch-expected.json",
            "maintainer-gamesearch-fr-window-list-top.png",
        ] {
            std::fs::write(dir.join(file), b"").expect("a file");
        }
        let with = super::folder_screenshots(&dir);
        std::fs::remove_dir_all(&dir).expect("the folder goes");
        assert_eq!(&with[..5], super::SCREENSHOTS);
        assert_eq!(
            &with[5..],
            [
                "maintainer-gamesearch-en-window-list-top.png",
                "maintainer-gamesearch-pt-full-answer-full.png"
            ],
            "sorted, and neither the expected file nor a print of an unknown language"
        );
    }

    #[test]
    fn the_shipped_pack_reads_the_brazilian_list_and_the_english_pack_alone_does_not() {
        use d2rmm_agent_core::ports::FrameReader;
        use d2rmm_agent_core::screen_reader::ScreenReader;
        use d2rmm_agent_domain::language::LanguagePack;

        let reader: Arc<dyn TextReader + Send + Sync> = Arc::new(LinesReader(pt_select_lines()));
        let english = ScreenReader::new(Arc::clone(&reader), Arc::new(LanguagePack::english()));
        let shipped = ScreenReader::new(
            Arc::clone(&reader),
            Arc::new(crate::language_pack::shipped()),
        );
        assert_eq!(english.read(&pt_frame()).screen, Screen::Unknown);
        assert_eq!(shipped.read(&pt_frame()).screen, Screen::CharacterSelect);
        // `anchor_counts` asks the fallback too (T11b): the shipped reader counts the cards and the English reader finds none.
        let counts = super::anchor_line(
            "maintainer-select-pt-screen.png",
            &*reader,
            &shipped,
            &pt_frame(),
        );
        assert_eq!(counts, "  anchors: cards found 2, popup options found 0");
        let blind = super::anchor_line(
            "maintainer-select-pt-screen.png",
            &*reader,
            &english,
            &pt_frame(),
        );
        assert_eq!(blind, "  anchors: cards found 0, popup options found 0");
    }

    #[test]
    fn a_brazilian_print_that_is_not_there_fails_and_one_the_check_does_not_know_has_no_check() {
        use d2rmm_agent_core::screen_reader::ScreenReader;
        use d2rmm_agent_domain::language::LanguagePack;

        let reader: Arc<dyn TextReader + Send + Sync> = Arc::new(LinesReader(Vec::new()));
        let screens = ScreenReader::new(Arc::clone(&reader), Arc::new(LanguagePack::english()));
        let error = super::verdict(
            "maintainer-select-pt-screen.png",
            &*reader,
            &screens,
            &pt_frame(),
            false,
        )
        .unwrap_err();
        assert!(error.contains("the screen is Unknown"), "{error}");
        let error = super::verdict(
            "maintainer-select-xx.png",
            &*reader,
            &screens,
            &pt_frame(),
            false,
        )
        .unwrap_err();
        assert!(error.contains("has no check"), "{error}");
    }

    #[test]
    fn the_marker_diagnostics_of_a_brazilian_print_name_no_character() {
        let reader = LinesReader(pt_select_lines());
        let lines = super::select_marker_diagnostics(&reader, &pt_frame());
        let text = lines.join("\n");
        assert!(
            text.contains(
                "create-new area, variant 0: 1 lines, English word found 0, Brazilian word found 1"
            ),
            "{text}"
        );
        assert!(text.contains("card column tab, variant 0:"), "{text}");
        assert!(
            text.contains(": Criar novo"),
            "a fixed word of the UI prints: {text}"
        );
        assert!(text.contains(": ONLINE OFFLINE"), "{text}");
        for private in ["vukVuka", "vukaDao", "vukvuka", "Maga"] {
            assert!(!text.contains(private), "{private} is in the log: {text}");
        }
        assert!(
            text.contains(": aaaaaaa"),
            "a name prints as its shape: {text}"
        );
    }

    #[test]
    fn an_english_print_is_read_by_english_alone_even_when_the_brazilian_words_would_recognise_it()
    {
        use d2rmm_agent_core::screen_reader::ScreenReader;
        use d2rmm_agent_domain::language::LanguagePack;

        let reader: Arc<dyn TextReader + Send + Sync> = Arc::new(LinesReader(pt_select_lines()));
        let english = ScreenReader::new(Arc::clone(&reader), Arc::new(LanguagePack::english()));
        let shipped = ScreenReader::new(
            Arc::clone(&reader),
            Arc::new(crate::language_pack::shipped()),
        );
        // The frame is Brazilian text: the shipped reader would read it as the selection screen.
        for name in [
            "maintainer-select-screen.png",
            "maintainer-select-difficulty.png",
            "maintainer-party-revealed.png",
        ] {
            assert!(
                std::ptr::eq(super::screens_for_print(name, &english, &shipped), &english),
                "{name}"
            );
        }
        for name in [
            "maintainer-select-pt-screen.png",
            "maintainer-select-pt-difficulty.png",
        ] {
            assert!(
                std::ptr::eq(super::screens_for_print(name, &english, &shipped), &shipped),
                "{name}"
            );
        }
        // The English expectation on that frame is still reported as a failure, as before.
        let chosen = super::screens_for_print("maintainer-select-screen.png", &english, &shipped);
        let error = super::verdict(
            "maintainer-select-screen.png",
            &*reader,
            chosen,
            &pt_frame(),
            false,
        )
        .unwrap_err();
        assert!(error.contains("the screen is Unknown"), "{error}");
        // The shipped reader alone would have recognised it: the guard is the choice of reader, not the frame.
        use d2rmm_agent_core::ports::FrameReader;
        assert_eq!(shipped.read(&pt_frame()).screen, Screen::CharacterSelect);
    }

    #[test]
    fn a_line_prints_in_the_marker_diagnostics_only_when_it_is_exactly_a_fixed_word() {
        for private in [
            "OnlineBob",
            "Offliner",
            "ONLINE1",
            "OnlineOffline2",
            "Criar novo2",
            "Selecionar dificuldade 9",
            "Onlinena",
            "Offline Bob",
        ] {
            let mut lines = pt_select_lines();
            lines.push(line(private, 300));
            lines.push(line(private, 940));
            lines.push(line(private, 500));
            let text =
                super::select_marker_diagnostics(&LinesReader(lines), &pt_frame()).join("\n");
            assert!(!text.contains(private), "{private} printed: {text}");
        }
        // The genuine words still print.
        let genuine =
            super::select_marker_diagnostics(&LinesReader(pt_select_lines()), &pt_frame())
                .join("\n");
        assert!(genuine.contains(": ONLINE OFFLINE"), "{genuine}");
        assert!(genuine.contains(": Criar novo"), "{genuine}");
    }

    #[test]
    fn a_brazilian_failure_names_the_screen_the_counts_and_the_reject_codes_and_no_text() {
        use d2rmm_agent_domain::character_screen::{RejectReason, Rejection};

        let shown = FrameReading {
            screen: Screen::CharacterSelect,
            slots_read: 2,
            popup_options: 3,
            rejected: vec![
                Rejection {
                    slot: 0,
                    reason: RejectReason::LevelUnread,
                },
                Rejection {
                    slot: 1,
                    reason: RejectReason::TitleUnread,
                },
            ],
            cards: Vec::new(),
        };
        assert_eq!(
            super::reading_summary(&shown),
            "reached CharacterSelect, 2 slot(s) read, 3 popup option(s), rejected [slot 0: level-unread, slot 1: title-unread]"
        );
        let none = FrameReading {
            rejected: Vec::new(),
            ..shown
        };
        assert!(super::reading_summary(&none).ends_with("rejected []"));
    }

    #[test]
    fn the_level_line_diagnostics_describe_a_level_line_and_print_no_letter_of_it() {
        let mut lines = pt_select_lines();
        lines.push(line("Nv. 88 M aga vukaDao", 300));
        lines.push(line("Nv. 5 Mega", 320));
        lines.push(line("Nv. OnlineBob", 340));
        lines.push(line("Nv 88 Bob Smith", 360));
        let text = super::level_line_diagnostics(&LinesReader(lines), &pt_frame()).join("\n");
        assert!(
            text.contains("shape aa. 99 aaaa, level 88, settles Sorceress, class word 4 letters"),
            "{text}"
        );
        assert!(
            text.contains("shape aa. 9 aaaa, level 5, settles Sorceress"),
            "{text}"
        );
        assert!(text.contains("does not settle"), "{text}");
        assert!(
            text.contains("Sorceress 0"),
            "an exact class word is at distance 0: {text}"
        );
        for private in [
            "vukVuka",
            "vukaDao",
            "OnlineBob",
            "Bob",
            "Smith",
            "Maga",
            "Mega",
        ] {
            assert!(!text.contains(private), "{private}: {text}");
        }
    }

    #[test]
    fn the_level_field_diagnostics_describe_each_located_card_and_print_no_letter() {
        let reader = LinesReader(pt_select_lines());
        let text = super::level_field_diagnostics(&reader, &pt_frame()).join("\n");
        assert!(
            text.contains("card 0 level field: box 200x16 at 1560,"),
            "{text}"
        );
        assert!(text.contains("card 1 level field:"), "{text}");
        for private in ["vukVuka", "vukaDao", "Maga", "Nv."] {
            assert!(!text.contains(private), "{private}: {text}");
        }
    }

    #[test]
    fn the_lifted_diagnostics_say_when_the_column_cannot_be_lifted_and_print_no_name_when_it_can() {
        use d2rmm_agent_core::screen_reader::ScreenReader;

        let reader: Arc<dyn TextReader + Send + Sync> = Arc::new(LinesReader(pt_select_lines()));
        let screens = ScreenReader::new(
            Arc::clone(&reader),
            Arc::new(crate::language_pack::shipped()),
        );
        let none = super::lifted_diagnostics(&*reader, &screens, &pt_frame());
        assert_eq!(none.len(), 1);
        assert!(none[0].contains("not liftable"), "{none:?}");
        let dim = Rgba {
            width: 1920,
            height: 1080,
            pixels: vec![60; 1920 * 1080 * 4],
        };
        let text = super::lifted_diagnostics(&*reader, &screens, &dim).join("\n");
        assert!(
            text.contains("lifted column, read as a frame: reached"),
            "{text}"
        );
        assert!(text.contains("card 0 title field"), "{text}");
        for private in ["vukVuka", "vukaDao", "Maga"] {
            assert!(!text.contains(private), "{private}: {text}");
        }
    }

    #[test]
    fn the_name_field_diagnostics_are_numbers_and_never_a_letter_of_a_read() {
        let reader = LinesReader(pt_select_lines());
        let text = super::name_field_diagnostics(&reader, &pt_frame(), "plain").join("\n");
        assert!(text.contains("plain card 0 name field:"), "{text}");
        assert!(text.contains("distance"), "{text}");
        for private in ["vukVuka", "VUKVUKA", "vukaDao", "VUKADAO"] {
            assert!(!text.contains(private), "{private}: {text}");
        }
    }

    /// Answers the text of the lines that sit in the region, one per row, and the lines themselves.
    struct AreaReader(Vec<d2rmm_agent_domain::vision::TextLine>);

    impl TextReader for AreaReader {
        fn read(&self, _image: &Rgba, area: Region) -> Result<ReadText, ReadError> {
            let rows: Vec<String> = self
                .0
                .iter()
                .filter(|line| {
                    area.y <= line.region.middle_y() && line.region.middle_y() < area.bottom()
                })
                .map(|line| line.text.clone())
                .collect();
            Ok(ReadText {
                text: rows.join("\n"),
                confidence: 0.9,
            })
        }

        fn read_lines(
            &self,
            _image: &Rgba,
            area: Region,
        ) -> Vec<d2rmm_agent_domain::vision::TextLine> {
            self.0
                .iter()
                .filter(|line| {
                    area.y <= line.region.middle_y() && line.region.middle_y() < area.bottom()
                })
                .cloned()
                .collect()
        }
    }

    fn placed(text: &str, x: u32, y: u32) -> d2rmm_agent_domain::vision::TextLine {
        d2rmm_agent_domain::vision::TextLine {
            text: text.to_string(),
            region: Region {
                x,
                y,
                width: 200,
                height: 16,
            },
        }
    }

    fn lobby_with_a_difficulty_line(
        difficulty: d2rmm_agent_domain::vision::TextLine,
    ) -> Vec<d2rmm_agent_domain::vision::TextLine> {
        vec![
            placed("mmpvphell-12 Lobbyhost", 300, 400),
            placed("mmlvlnorm-7 Otherhost", 300, 430),
            difficulty,
        ]
    }

    #[test]
    fn a_game_search_print_fails_when_the_screen_reader_says_automap_or_in_game() {
        use super::check_game_search_screen;
        assert!(check_game_search_screen(Screen::AutomapOpen).is_err());
        assert!(check_game_search_screen(Screen::InGame).is_err());
        assert!(check_game_search_screen(Screen::Unknown).is_ok());
        assert!(check_game_search_screen(Screen::CharacterSelect).is_ok());
        let error = check_game_search_screen(Screen::AutomapOpen).unwrap_err();
        assert!(error.contains("AutomapOpen"), "{error}");
    }

    #[test]
    fn a_lobby_with_a_difficulty_line_in_the_top_right_is_read_as_the_automap_by_the_area_search_and_the_line_holds_no_row_text()
     {
        let reader: Arc<dyn TextReader + Send + Sync> = Arc::new(AreaReader(
            lobby_with_a_difficulty_line(placed("Difficulty: Hell", 1600, 100)),
        ));
        let (screen, lines) = super::game_search_screen_lines(&reader, &pt_frame());
        assert_eq!(screen, Screen::AutomapOpen);
        let text = lines.join("\n");
        assert!(
            text.contains(
                "(english words): area-search, automap label, box x=1600 y=100 w=200 h=16, found by 1 of 1 variants"
            ),
            "{text}"
        );
        assert!(text.contains("gs screen reader says AutomapOpen"), "{text}");
        for private in ["mmpvphell", "Lobbyhost", "mmlvlnorm", "Otherhost", "Hell"] {
            assert!(!text.contains(private), "{private}: {text}");
        }
    }

    #[test]
    fn the_fixed_box_and_the_hud_search_are_named_as_what_decided() {
        // The fixed "Difficulty:" box of a 1920x1080 client: right-anchored, 20 from the edge, 150 wide, at y 52.
        let fixed: Arc<dyn TextReader + Send + Sync> = Arc::new(AreaReader(
            lobby_with_a_difficulty_line(placed("Difficulty: Hell", 1750, 52)),
        ));
        let (screen, lines) = super::game_search_screen_lines(&fixed, &pt_frame());
        assert_eq!(screen, Screen::AutomapOpen);
        let text = lines.join("\n");
        assert!(text.contains("fixed-box, automap label, box x="), "{text}");
        assert!(text.contains("found by 1 of 1 variants"), "{text}");

        let hud: Arc<dyn TextReader + Send + Sync> =
            Arc::new(AreaReader(vec![placed("Life: 80 / 80", 400, 1000)]));
        let (screen, lines) = super::game_search_screen_lines(&hud, &pt_frame());
        assert_eq!(screen, Screen::InGame);
        let text = lines.join("\n");
        assert!(
            text.contains("area-search, HUD label, box x=400 y=1000"),
            "{text}"
        );
        assert!(!text.contains("80"), "{text}");
    }

    #[test]
    fn a_lobby_without_a_difficulty_line_has_no_deciding_check_and_is_not_automap() {
        let reader: Arc<dyn TextReader + Send + Sync> = Arc::new(AreaReader(
            lobby_with_a_difficulty_line(placed("Join Game", 1600, 100)),
        ));
        let (screen, lines) = super::game_search_screen_lines(&reader, &pt_frame());
        assert_eq!(screen, Screen::Unknown);
        let text = lines.join("\n");
        assert_eq!(text.matches("none decides").count(), 2, "{text}");
        assert!(super::check_game_search_screen(screen).is_ok());
    }

    #[test]
    fn a_print_that_is_not_a_game_search_print_gets_the_screen_check_lines_without_the_gs_prefix() {
        let reader: Arc<dyn TextReader + Send + Sync> = Arc::new(AreaReader(
            lobby_with_a_difficulty_line(placed("Difficulty: Hell", 1600, 100)),
        ));
        let lines = super::screen_check_lines(&reader, &pt_frame(), "");
        assert_eq!(lines.len(), 2, "{lines:?}");
        assert!(
            lines[0].starts_with(
                "  screen check (english words): area-search, automap label, box x=1600 y=100 w=200 h=16, found by 1 of 1 variants"
            ),
            "{lines:?}"
        );
        assert!(
            lines[1].starts_with("  screen check (brazilian words): "),
            "{lines:?}"
        );
        let prefixed = super::screen_check_lines(&reader, &pt_frame(), "gs ");
        assert!(
            prefixed[0].starts_with("  gs screen check (english words): "),
            "{prefixed:?}"
        );
        let text = lines.join("\n");
        for private in ["mmpvphell", "Lobbyhost", "mmlvlnorm", "Otherhost", "Hell"] {
            assert!(!text.contains(private), "{private}: {text}");
        }
    }

    #[test]
    fn the_resampled_size_keeps_the_aspect_ratio_at_a_1080_high_client() {
        use super::resampled_size;
        assert_eq!(resampled_size(1920, 1080), (1920, 1080));
        assert_eq!(resampled_size(1280, 720), (1920, 1080));
        assert_eq!(resampled_size(1920, 1033), (2007, 1080));
        assert_eq!(resampled_size(1600, 900), (1920, 1080));
        assert_eq!(resampled_size(2560, 1440), (1920, 1080));
        assert_eq!(resampled_size(5, 0), (5, 0));
    }

    #[test]
    fn the_resampled_print_has_the_new_size_and_the_original_is_untouched() {
        let small = Rgba {
            width: 16,
            height: 9,
            pixels: vec![200; 16 * 9 * 4],
        };
        let resampled = super::resampled_to_client(&small);
        assert_eq!((resampled.width, resampled.height), (1920, 1080));
        assert_eq!(resampled.pixels.len(), 1920 * 1080 * 4);
        assert_eq!(
            (small.width, small.height, small.pixels.len()),
            (16, 9, 576)
        );
    }

    fn names(reads: &[&str]) -> Vec<String> {
        reads.iter().map(|read| (*read).to_string()).collect()
    }

    #[test]
    fn a_name_split_counts_the_agreeing_the_round_glyph_rivals_and_the_rest_and_holds_no_name() {
        use super::{NameSplit, name_split, name_split_line};
        let split = name_split(&names(&[
            "vukaDao",
            "vukaDao",
            "i vukaDao",
            "vukaDag",
            "vuka Dag",
            "vukaDxo",
            "",
            "12",
        ]));
        assert_eq!(
            split,
            NameSplit {
                agree: 3,
                rival_positions: vec![7, 7],
                other: 1,
                unread: 2
            }
        );
        let line = name_split_line(
            1,
            &name_split(&names(&["vukaDao", "vukaDoo", "vukaDao", "vukaDag"])),
        );
        assert_eq!(
            line,
            "  resampled slot 1: 2 readings agree, 1 carry a round-glyph rival at position 7, 1 read otherwise, 0 read no name"
        );
        for private in ["vuka", "VUKA", "Dao", "DAO"] {
            assert!(!line.contains(private), "{private}: {line}");
        }
        assert_eq!(
            name_split(&[]),
            NameSplit {
                agree: 0,
                rival_positions: Vec::new(),
                other: 0,
                unread: 0
            }
        );
    }

    #[test]
    fn a_level_split_counts_the_level_lines_and_the_class_words() {
        let shipped = crate::language_pack::shipped();
        let brazilian = shipped.fallback().expect("the Brazilian fallback");
        let reads = names(&["Nv. 11 Maga", "Nv. 11", "Nv. 11 Xyzzy", "11", ""]);
        assert_eq!(super::level_split(brazilian, &reads), (3, 1));
    }

    /// A reader whose variants of the second card's name differ: four read `vukaDao`, two `vukaDag`; every other region reads its lines.
    struct SplitReader(Vec<d2rmm_agent_domain::vision::TextLine>);

    impl TextReader for SplitReader {
        fn read(&self, image: &Rgba, area: Region) -> Result<ReadText, ReadError> {
            AreaReader(self.0.clone()).read(image, area)
        }

        fn read_variants(&self, image: &Rgba, area: Region) -> Vec<ReadText> {
            let base = AreaReader(self.0.clone()).read(image, area).expect("reads");
            (0..6)
                .map(|variant| ReadText {
                    text: if variant >= 4 {
                        base.text.replace("vukaDao", "vukaDag")
                    } else {
                        base.text.clone()
                    },
                    confidence: 0.9,
                })
                .collect()
        }

        fn read_lines(
            &self,
            image: &Rgba,
            area: Region,
        ) -> Vec<d2rmm_agent_domain::vision::TextLine> {
            AreaReader(self.0.clone()).read_lines(image, area)
        }
    }

    #[test]
    fn the_resampled_card_lines_name_the_size_the_refusal_and_the_split_and_no_name() {
        let reader: Arc<dyn TextReader + Send + Sync> = Arc::new(SplitReader(pt_select_lines()));
        let print = Rgba {
            width: 1920,
            height: 1080,
            pixels: vec![0; 1920 * 1080 * 4],
        };
        let lines = super::resampled_card_lines(&reader, &print);
        let text = lines.join("\n");
        assert!(
            text.contains("resampled read: print 1920x1080, resampled to 1920x1080 in memory"),
            "{text}"
        );
        assert!(
            text.contains("resampled slot 1: refused name-disagree"),
            "{text}"
        );
        assert!(
            text.contains(
                "resampled slot 1: 4 readings agree, 2 carry a round-glyph rival at position 7,7, 0 read otherwise, 0 read no name"
            ),
            "{text}"
        );
        for private in [
            "vukVuka", "VUKVUKA", "vukaDao", "VUKADAO", "vukaDag", "Maga",
        ] {
            assert!(!text.contains(private), "{private}: {text}");
        }
    }

    #[test]
    fn a_name_reading_is_one_fixed_word_and_never_its_text() {
        use super::name_class;
        assert_eq!(name_class(""), "no line");
        assert_eq!(name_class("   "), "no line");
        assert_eq!(name_class("vukaDao"), "name");
        assert_eq!(name_class("i vukaDao"), "name");
        assert_eq!(name_class("vuka Dao"), "name");
        assert_eq!(name_class("v"), "not a name (short)");
        assert_eq!(name_class("abcdefghijklmnopq"), "not a name (long)");
        assert_eq!(name_class("vuka12"), "not a name (digits)");
        assert_eq!(name_class("vuka !"), "not a name (space)");
        assert_eq!(name_class("vuka!"), "not a name (other)");
        assert_eq!(name_class("-vuka"), "not a name (other)");
    }

    #[test]
    fn a_level_reading_is_one_fixed_word() {
        use super::level_class;
        let shipped = crate::language_pack::shipped();
        let brazilian = shipped.fallback().expect("the Brazilian fallback");
        assert_eq!(level_class(brazilian, "Nv. 88 Maga"), "level+class");
        assert_eq!(level_class(brazilian, "Nv. 88"), "level only");
        assert_eq!(level_class(brazilian, "Nv. 88 Xyzzy"), "level only");
        assert_eq!(level_class(brazilian, "Maga"), "class only");
        assert_eq!(level_class(brazilian, "Xyzzy"), "neither");
        assert_eq!(level_class(brazilian, ""), "neither");
    }

    /// A 30x12 dark frame with light glyphs drawn on it: a ring (an `o`), a ring with a bar through its middle (an `e`) and a
    /// ring with a stem under it (a `g`), each 5 wide and 7 high, 2 columns apart, the last one 3 rows lower.
    fn drawn_glyphs() -> Rgba {
        let mut pixels = vec![0u8; 30 * 12 * 4];
        let mut paint = |x: usize, y: usize| {
            let at = (y * 30 + x) * 4;
            pixels[at..at + 4].copy_from_slice(&[230, 230, 230, 255]);
        };
        for (origin, kind) in [(1usize, 'o'), (8, 'e'), (15, 'g')] {
            for y in 1..8 {
                for x in 0..5 {
                    let edge = y == 1 || y == 7 || x == 0 || x == 4;
                    let bar = kind == 'e' && y == 5;
                    if edge || bar {
                        paint(origin + x, y);
                    }
                }
            }
            if kind == 'g' {
                for y in 8..11 {
                    paint(origin + 4, y);
                }
            }
        }
        Rgba {
            width: 30,
            height: 12,
            pixels,
        }
    }

    #[test]
    fn the_glyph_inks_of_a_drawn_line_tell_a_ring_from_a_barred_ring_and_a_descender() {
        let area = Region {
            x: 0,
            y: 0,
            width: 30,
            height: 12,
        };
        let glyphs = super::glyph_inks(&drawn_glyphs(), area);
        assert_eq!(glyphs.len(), 3, "{glyphs:?}");
        assert_eq!(
            glyphs
                .iter()
                .map(|glyph| (glyph.x, glyph.width))
                .collect::<Vec<_>>(),
            [(1, 5), (8, 5), (15, 5)]
        );
        // The line's ink spans rows 1 to 10: the `o` and the `e` end three rows short of it, the `g` reaches it.
        assert_eq!((glyphs[0].top, glyphs[0].bottom), (0, 3));
        assert_eq!((glyphs[2].top, glyphs[2].bottom), (0, 0));
        // The barred ring has more ink in the middle third than the plain ring.
        assert!(glyphs[1].thirds[1] > glyphs[0].thirds[1], "{glyphs:?}");
        // The ring and the stem leave the lower third: the `g`'s lower third holds ink, the `o`'s none.
        assert_eq!(glyphs[0].thirds[2], 0, "{glyphs:?}");
        assert!(glyphs[2].thirds[2] > 0, "{glyphs:?}");
    }

    #[test]
    fn a_flat_area_has_no_glyphs_and_the_log_lines_hold_only_numbers() {
        let flat = Rgba {
            width: 30,
            height: 12,
            pixels: vec![40; 30 * 12 * 4],
        };
        let area = Region {
            x: 0,
            y: 0,
            width: 30,
            height: 12,
        };
        assert!(super::glyph_inks(&flat, area).is_empty());
        // An area outside the frame is empty too.
        let outside = Region {
            x: 40,
            y: 0,
            width: 10,
            height: 5,
        };
        assert!(super::glyph_inks(&drawn_glyphs(), outside).is_empty());
        let lines = super::glyph_ink_lines(&drawn_glyphs(), area, "stretched", 1);
        assert_eq!(lines[0], "  stretched slot 1 name glyphs: 3 runs of ink");
        assert!(
            lines[1].starts_with("  stretched slot 1 name glyph 1: x+1 w5 top+0 bottom-3 ink "),
            "{lines:?}"
        );
        assert_eq!(lines.len(), 4);
    }

    #[test]
    fn the_stretched_card_lines_class_each_variant_of_each_field_with_a_box_and_hold_no_name() {
        let reader: Arc<dyn TextReader + Send + Sync> = Arc::new(SplitReader(pt_select_lines()));
        let print = Rgba {
            width: 1920,
            height: 1033,
            pixels: vec![0; 1920 * 1033 * 4],
        };
        let lines = super::stretched_card_lines(&reader, &print);
        let text = lines.join("\n");
        assert!(
            text.contains("stretched read: print 1920x1033, stretched to 1920x1080 in memory"),
            "{text}"
        );
        assert!(
            text.contains("stretched slot 1: refused name-disagree"),
            "{text}"
        );
        assert!(
            text.contains(
                "stretched slot 1: 4 readings agree, 2 carry a round-glyph rival at position 7,7"
            ),
            "{text}"
        );
        assert!(
            text.contains("stretched slot 1 name variant 0: name, line dx=+0 dy=+0 dw=+0 dh=+0"),
            "{text}"
        );
        assert!(
            text.contains("stretched slot 0 level variant 0: level+class, line dx="),
            "{text}"
        );
        assert!(!text.contains("resampled"), "{text}");
        for private in [
            "vukVuka", "VUKVUKA", "vukaDao", "VUKADAO", "vukaDag", "Maga",
        ] {
            assert!(!text.contains(private), "{private}: {text}");
        }
    }

    #[test]
    fn a_variant_that_finds_no_line_near_the_anchor_says_no_line() {
        let reader: Arc<dyn TextReader + Send + Sync> = Arc::new(AreaReader(Vec::new()));
        let anchor = Region {
            x: 100,
            y: 200,
            width: 300,
            height: 20,
        };
        let lines = super::field_variant_lines(
            &*reader,
            &pt_frame(),
            ("resampled", 0, "name"),
            anchor,
            &super::name_class,
        );
        assert_eq!(lines, vec!["  resampled slot 0 name variant 0: no line"]);
    }
}
