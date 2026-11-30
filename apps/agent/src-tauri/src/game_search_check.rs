//! The maintainer's game-search prints in the OCR check (game-search-reading GSR-11, GSR-12). A print is named
//! `maintainer-gamesearch-<lang>-<mode>-<case>.png` (`lang` `en` or `pt`, `mode` `window` or `full`, `case` one of `list-top`,
//! `list-scrolled`, `selected`, `answer-missing`, `answer-full`, `answer-other`). The prints are **optional**: the archive
//! without them passes, and one present is held to its expectation. What a print must read cannot be committed (other players'
//! game names), so the optional file `maintainer-gamesearch-expected.json`, kept inside the encrypted archive with the prints,
//! lists it; without it the check is counts only. Nothing here prints a name: only counts and fixed words (the Actions log is
//! public).

use std::collections::BTreeMap;
use std::path::Path;

use d2rmm_agent_domain::game_search::{
    ENGLISH, GameSearchReading, JoinAnswer, PORTUGUESE, phrase_distance,
};
use d2rmm_agent_domain::vision::{Region, TextLine};
use d2rmm_agent_domain::vocabulary::{edit_distance, squash};
use serde_json::Value;

/// The prefix of every game-search print, and the file that says what the prints show.
pub const PREFIX: &str = "maintainer-gamesearch-";
pub const EXPECTED_FILE: &str = "maintainer-gamesearch-expected.json";

/// The case a print shows, from its name.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Case {
    ListTop,
    ListScrolled,
    Selected,
    Answer(JoinAnswer),
}

/// What a print's file name says it is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PrintName {
    pub portuguese: bool,
    pub full_screen: bool,
    pub case: Case,
}

/// The name of a game-search print, or `None` for any other file (the expected file included).
pub fn game_search_print(file: &str) -> Option<PrintName> {
    let rest = file.strip_prefix(PREFIX)?.strip_suffix(".png")?;
    let mut parts = rest.splitn(3, '-');
    let portuguese = match parts.next()? {
        "en" => false,
        "pt" => true,
        _ => return None,
    };
    let full_screen = match parts.next()? {
        "window" => false,
        "full" => true,
        _ => return None,
    };
    let case = match parts.next()? {
        "list-top" => Case::ListTop,
        "list-scrolled" => Case::ListScrolled,
        "selected" => Case::Selected,
        "answer-missing" => Case::Answer(JoinAnswer::DoesNotExist),
        "answer-full" => Case::Answer(JoinAnswer::Full),
        "answer-other" => Case::Answer(JoinAnswer::Other),
        _ => return None,
    };
    Some(PrintName {
        portuguese,
        full_screen,
        case,
    })
}

/// What one print must read, from the expected file: the rows (name and count, top to bottom), which one is selected.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Expected {
    pub rows: Vec<(String, u8)>,
    pub selected: Option<usize>,
}

/// The expectations of the expected file, by print file name. A file that is missing or does not parse holds none (the check
/// then runs on counts only), and a print with no entry is checked on counts only.
pub fn expectations(dir: &Path) -> BTreeMap<String, Expected> {
    let Some(value) = std::fs::read_to_string(dir.join(EXPECTED_FILE))
        .ok()
        .and_then(|text| serde_json::from_str::<Value>(&text).ok())
    else {
        return BTreeMap::new();
    };
    parse_expectations(&value)
}

/// The expectations of a parsed expected file: `{ "<print file name>": { "rows": [{ "name", "players" }], "selected": <index> } }`.
pub fn parse_expectations(value: &Value) -> BTreeMap<String, Expected> {
    let Some(prints) = value.as_object() else {
        return BTreeMap::new();
    };
    prints
        .iter()
        .filter_map(|(file, entry)| {
            let rows = entry
                .get("rows")?
                .as_array()?
                .iter()
                .map(|row| {
                    let name = row.get("name")?.as_str()?.to_string();
                    let players = u8::try_from(row.get("players")?.as_u64()?).ok()?;
                    Some((name, players))
                })
                .collect::<Option<Vec<_>>>()?;
            let selected = entry
                .get("selected")
                .and_then(Value::as_u64)
                .and_then(|index| usize::try_from(index).ok());
            Some((file.clone(), Expected { rows, selected }))
        })
        .collect()
}

/// The counts a print's check reports. Only numbers: this is what the public log shows.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Counts {
    pub read: usize,
    pub expected: Option<usize>,
    pub refused: usize,
    pub wrong: usize,
}

impl Counts {
    /// `rows 6/6, refused 0, wrong 0`, or `rows 6, refused 0` when no expectation says how many there should be.
    pub fn line(self) -> String {
        match self.expected {
            Some(expected) => format!(
                "rows {}/{expected}, refused {}, wrong {}",
                self.read, self.refused, self.wrong
            ),
            None => format!("rows {}, refused {}", self.read, self.refused),
        }
    }
}

fn answer_word(answer: Option<JoinAnswer>) -> &'static str {
    answer.map_or("none", JoinAnswer::word)
}

/// The verdict on one print: `Ok` with the counts line, or `Err` with a reason that holds counts and fixed words only.
///
/// Without an expectation the print must be recognised as the game-search screen, and its case must hold: a list shows at least
/// one row, a selected print shows one selected row with its details tied, an answer print reads the outcome its name says.
/// With one, the rows read must be exactly the expected ones, in order, none refused or wrong; a row read as another is a
/// failure and is counted `wrong`.
pub fn check_game_search(
    name: &PrintName,
    reading: Option<&GameSearchReading>,
    expected: Option<&Expected>,
) -> Result<String, String> {
    let reading = reading.ok_or_else(|| "the game-search screen was not recognised".to_string())?;
    let wrong = expected.map_or(0, |expected| wrong_rows(reading, expected));
    let counts = Counts {
        read: reading.rows.len(),
        expected: expected.map(|expected| expected.rows.len()),
        refused: reading.refused.len(),
        wrong,
    };
    let fail = |reason: &str| Err(format!("{reason} ({})", counts.line()));
    match name.case {
        Case::ListTop | Case::ListScrolled => {
            if reading.rows.is_empty() {
                return fail("the list read no row");
            }
        }
        Case::Selected => {
            if reading.selected.is_none() {
                return fail("no selected game was read");
            }
            if reading.details.is_none() {
                return fail("the selected game's details were not tied to it");
            }
        }
        Case::Answer(outcome) => {
            if reading.answer != Some(outcome) {
                return Err(format!(
                    "the answer read was {}, not {} ({})",
                    answer_word(reading.answer),
                    outcome.word(),
                    counts.line()
                ));
            }
        }
    }
    if let Some(expected) = expected {
        if wrong > 0 {
            return fail("a row was read as another");
        }
        if reading.rows.len() != expected.rows.len() || !reading.refused.is_empty() {
            return fail("the rows read are not the rows expected");
        }
        if expected.selected.is_some() && reading.selected != expected.selected {
            return fail("another row than the expected one is selected");
        }
    }
    Ok(counts.line())
}

/// The most lines a print's layout diagnostics lists.
pub const LAYOUT_LINES_MAX: usize = 60;

/// The farthest a line may be from a known word and still be tagged: a number of edits, not a length.
const NEAR_EDITS: usize = 3;

/// The closest of the screen's known words to a line, as a fixed tag with its edit distance (`tab-en/0`), when it holds a stretch
/// within `NEAR_EDITS` of the word (`phrase_distance`: the glyphs of the small-caps font read alike, a few stray letters round the
/// word do not count). Words of three letters or fewer are tagged when exact only. Only the tag and the distance leave: never
/// the text.
pub fn nearest_word(text: &str) -> Option<String> {
    let mut best: Option<(usize, String)> = None;
    for (language, words) in [("en", &ENGLISH), ("pt", &PORTUGUESE)] {
        let mut known: Vec<(&str, &str)> = vec![
            ("tab", words.tab),
            ("players", words.players_heading),
            ("ok", words.dialog_ok),
        ];
        known.extend(words.alone_missing.iter().map(|word| ("missing", *word)));
        known.extend(words.alone_full.iter().map(|word| ("full", *word)));
        for (tag, word) in known {
            let Some(distance) = phrase_distance(text, word) else {
                continue;
            };
            let near = if squash(word).chars().count() <= 3 {
                0
            } else {
                NEAR_EDITS
            };
            if distance <= near && best.as_ref().is_none_or(|(d, _)| distance < *d) {
                best = Some((distance, format!("{tag}-{language}/{distance}")));
            }
        }
    }
    best.map(|(_, tag)| tag)
}

/// What the engine reads of a print, as lines a public log may hold (game-search-reading T16): where each sits in the client, its
/// size, its length and the closest known word. Top to bottom, at most `LAYOUT_LINES_MAX`, with the count of those left out.
/// This is how the regions and the words are measured on the real prints without a single name leaving the archive.
pub fn layout_lines(lines: &[TextLine]) -> Vec<String> {
    let mut sorted: Vec<&TextLine> = lines
        .iter()
        .filter(|line| !line.text.trim().is_empty())
        .collect();
    sorted.sort_by_key(|line| (line.region.y, line.region.x));
    let mut out: Vec<String> = sorted
        .iter()
        .take(LAYOUT_LINES_MAX)
        .map(|line| {
            let near = nearest_word(&line.text).map_or(String::new(), |tag| format!(" near={tag}"));
            format!(
                "  gs x={} y={} w={} h={} len={}{near}",
                line.region.x,
                line.region.y,
                line.region.width,
                line.region.height,
                line.text.chars().count()
            )
        })
        .collect();
    if sorted.len() > LAYOUT_LINES_MAX {
        out.push(format!(
            "  gs … {} more lines",
            sorted.len() - LAYOUT_LINES_MAX
        ));
    }
    out
}

/// The interface words of the game and the plain words of a message in English and Portuguese, the only ones a diagnostic line
/// may print from a dialog's text. Every other word is masked, so a game's or a player's name never reaches the public log.
const KNOWN_WORDS: &[&str] = &[
    "game",
    "join",
    "joining",
    "exist",
    "exists",
    "does",
    "not",
    "full",
    "unable",
    "failed",
    "to",
    "the",
    "is",
    "was",
    "a",
    "an",
    "this",
    "that",
    "could",
    "cannot",
    "can",
    "no",
    "longer",
    "found",
    "you",
    "are",
    "trying",
    "it",
    "has",
    "been",
    "closed",
    "ended",
    "error",
    "please",
    "try",
    "again",
    "later",
    "server",
    "connection",
    "lost",
    "of",
    "in",
    "on",
    "or",
    "and",
    "with",
    "jogo",
    "entrar",
    "existe",
    "nao",
    "não",
    "possivel",
    "possível",
    "cheio",
    "está",
    "esta",
    "o",
    "foi",
    "ao",
    "no",
    "na",
    "mais",
    "esse",
    "este",
    "partida",
    "sala",
    "falhou",
    "tentando",
    "voce",
    "você",
    "de",
    "do",
    "da",
    "em",
    "um",
    "uma",
    "erro",
    "tente",
    "novamente",
];

/// A message's words with every one outside `KNOWN_WORDS` masked as `*N` (N the word's letters): a known word prints as the
/// list's own spelling when the read is that word, or one edit from it when it has five letters or more, never as the read.
pub fn masked_words(text: &str) -> String {
    text.split_whitespace()
        .map(|token| {
            let letters: String = token.chars().filter(|c| c.is_alphabetic()).collect();
            if letters.is_empty() {
                return String::from("*0");
            }
            let folded = squash(&letters);
            let known = KNOWN_WORDS
                .iter()
                .filter_map(|word| {
                    let word_form = squash(word);
                    let allowed = usize::from(word_form.chars().count() >= 5);
                    let distance = edit_distance(&folded, &word_form);
                    (distance <= allowed).then_some((distance, word))
                })
                .min_by_key(|(distance, _)| *distance)
                .map(|(_, word)| word);
            known.map_or_else(
                || format!("*{}", letters.chars().count()),
                |word| (*word).to_string(),
            )
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// `layout_lines` for the text of a dialog: each line also says its words, masked by `masked_words`.
pub fn dialog_lines(lines: &[TextLine]) -> Vec<String> {
    let mut sorted: Vec<&TextLine> = lines
        .iter()
        .filter(|line| !line.text.trim().is_empty())
        .collect();
    sorted.sort_by_key(|line| (line.region.y, line.region.x));
    sorted
        .iter()
        .take(LAYOUT_LINES_MAX)
        .map(|line| {
            let near = nearest_word(&line.text).map_or(String::new(), |tag| format!(" near={tag}"));
            format!(
                "  gs x={} y={} w={} h={} len={}{near} words={}",
                line.region.x,
                line.region.y,
                line.region.width,
                line.region.height,
                line.text.chars().count(),
                masked_words(&line.text)
            )
        })
        .collect()
}

/// The characters of a count band's line that are a digit, a slash or a space, anything else as `_`: a count is a digit, and nothing
/// else of the band leaves the archive.
pub fn digits_only(text: &str) -> String {
    text.chars()
        .take(12)
        .map(|c| {
            if c.is_ascii_digit() || c == '/' || c == ' ' {
                c
            } else {
                '_'
            }
        })
        .collect()
}

/// `layout_lines` for the count column: each line also says its digits (`digits_only`).
pub fn count_lines(lines: &[TextLine]) -> Vec<String> {
    let mut sorted: Vec<&TextLine> = lines
        .iter()
        .filter(|line| !line.text.trim().is_empty())
        .collect();
    sorted.sort_by_key(|line| (line.region.y, line.region.x));
    sorted
        .iter()
        .take(LAYOUT_LINES_MAX)
        .map(|line| {
            format!(
                "  gs x={} y={} w={} h={} len={} digits={}",
                line.region.x,
                line.region.y,
                line.region.width,
                line.region.height,
                line.text.chars().count(),
                digits_only(&line.text)
            )
        })
        .collect()
}

/// The mean luminance (0 to 255) of the pixels of `area` in `pixels` of a frame `width` wide; `None` when the area is empty or
/// leaves the frame.
fn mean_luma(pixels: &[u8], width: u32, height: u32, area: Region) -> Option<u32> {
    if area.width == 0 || area.height == 0 || area.right() > width || area.bottom() > height {
        return None;
    }
    let mut sum = 0_u64;
    let mut count = 0_u64;
    for y in area.y..area.bottom() {
        for x in area.x..area.right() {
            let at = ((u64::from(y) * u64::from(width) + u64::from(x)) * 4) as usize;
            let pixel = pixels.get(at..at + 3)?;
            sum +=
                (u64::from(pixel[0]) * 299 + u64::from(pixel[1]) * 587 + u64::from(pixel[2]) * 114)
                    / 1000;
            count += 1;
        }
    }
    u32::try_from(sum / count).ok()
}

/// How light each row of the list is, as numbers: for every line of the list, the mean luminance of the row's band across the
/// list (`row`), of the two pixel rows just above it (`above`) and just below it (`below`), where a selected row's frame is. Numbers
/// only: this is how the selection's mark is measured on the real prints without a name leaving the archive.
pub fn row_lights(
    pixels: &[u8],
    width: u32,
    height: u32,
    list: Region,
    lines: &[TextLine],
) -> Vec<String> {
    let mut sorted: Vec<&TextLine> = lines
        .iter()
        .filter(|line| line.text.chars().filter(|c| c.is_alphanumeric()).count() > 2)
        .collect();
    sorted.sort_by_key(|line| line.region.y);
    sorted
        .iter()
        .take(LAYOUT_LINES_MAX)
        .filter_map(|line| {
            let row = Region {
                x: list.x,
                y: line.region.y.saturating_sub(2),
                width: list.width,
                height: line.region.height + 4,
            };
            let above = Region {
                x: list.x,
                y: line.region.y.saturating_sub(6),
                width: list.width,
                height: 2,
            };
            let below = Region {
                x: list.x,
                y: line.region.bottom() + 4,
                width: list.width,
                height: 2,
            };
            Some(format!(
                "  gs row y={} row={} above={} below={}",
                line.region.y,
                mean_luma(pixels, width, height, row)?,
                mean_luma(pixels, width, height, above)?,
                mean_luma(pixels, width, height, below)?
            ))
        })
        .collect()
}

/// The pixel rows of the list that are much lighter than the rest, as runs: `gs bright y=.. h=.. luma=..` for each run of rows whose
/// mean luminance across the list is above `BRIGHT_FACTOR` times the median and above 60, and a line with the median. A selected
/// row's frame is a pair of such runs (its top and its bottom); numbers only.
pub fn bright_rows(pixels: &[u8], width: u32, height: u32, list: Region) -> Vec<String> {
    let rows: Vec<(u32, u32)> = (list.y..list.bottom().min(height))
        .filter_map(|y| {
            mean_luma(
                pixels,
                width,
                height,
                Region {
                    x: list.x,
                    y,
                    width: list.width,
                    height: 1,
                },
            )
            .map(|luma| (y, luma))
        })
        .collect();
    if rows.is_empty() {
        return Vec::new();
    }
    let mut sorted: Vec<u32> = rows.iter().map(|(_, luma)| *luma).collect();
    sorted.sort_unstable();
    let median = sorted[sorted.len() / 2];
    let mut out = vec![format!("  gs profile median={median} rows={}", rows.len())];
    // Two levels: `bright` (far above the median) and `lift` (a mild rise, where a thin frame of low contrast would show).
    for (tag, floor, factor_tenths) in [
        ("bright", 60_u32, BRIGHT_FACTOR * 10),
        ("lift", 48_u32, 14_u32),
    ] {
        let above = |luma: u32| luma > floor && luma * 10 > median * factor_tenths;
        let mut at = 0;
        while at < rows.len() {
            if above(rows[at].1) {
                let start = at;
                let mut peak = rows[at].1;
                while at < rows.len() && above(rows[at].1) {
                    peak = peak.max(rows[at].1);
                    at += 1;
                }
                out.push(format!(
                    "  gs {tag} y={} h={} luma={peak}",
                    rows[start].0,
                    at - start
                ));
            } else {
                at += 1;
            }
        }
    }
    out
}

/// How many times the median luminance a pixel row of the list must reach to be a frame.
const BRIGHT_FACTOR: u32 = 2;

/// The characters of `digit_art`, from the darkest to the lightest pixel of the crop.
const ART: &[u8] = b" .:-=+*#%@";

/// A crop of the frame as characters, one per pixel, scaled between its darkest and its lightest pixel: the shape of a lone digit
/// the engine cannot read as text. Meant for the count cell of a row only (a player count is public, a name is not), so a template
/// of each digit can be measured from the prints without a screenshot leaving the archive.
pub fn digit_art(pixels: &[u8], width: u32, height: u32, area: Region) -> Vec<String> {
    if area.width == 0 || area.height == 0 || area.right() > width || area.bottom() > height {
        return Vec::new();
    }
    let luma = |x: u32, y: u32| -> Option<u32> {
        let at = ((u64::from(y) * u64::from(width) + u64::from(x)) * 4) as usize;
        let pixel = pixels.get(at..at + 3)?;
        Some(
            (u32::from(pixel[0]) * 299 + u32::from(pixel[1]) * 587 + u32::from(pixel[2]) * 114)
                / 1000,
        )
    };
    let mut grid: Vec<Vec<u32>> = Vec::new();
    for y in area.y..area.bottom() {
        let mut row = Vec::new();
        for x in area.x..area.right() {
            let Some(value) = luma(x, y) else {
                return Vec::new();
            };
            row.push(value);
        }
        grid.push(row);
    }
    let low = grid.iter().flatten().copied().min().unwrap_or(0);
    let high = grid.iter().flatten().copied().max().unwrap_or(0);
    let span = (high - low).max(1);
    grid.iter()
        .map(|row| {
            let line: String = row
                .iter()
                .map(|value| {
                    let level = (value - low) * (ART.len() as u32 - 1) / span;
                    char::from(ART[level as usize])
                })
                .collect();
            format!("  gs |{line}|")
        })
        .collect()
}

/// How many rows read differ from the row expected at their place: a name or a count that is not the expected one.
pub fn wrong_rows(reading: &GameSearchReading, expected: &Expected) -> usize {
    reading
        .rows
        .iter()
        .filter(|row| {
            !expected.rows.iter().any(|(name, players)| {
                name == row.name() && row.players().is_none_or(|read| read == *players)
            })
        })
        .count()
}

#[cfg(test)]
mod tests {
    use d2rmm_agent_domain::game_search::{GameRow, Refusal};

    use super::*;

    fn name(file: &str) -> PrintName {
        game_search_print(file).expect("a game-search print")
    }

    fn rows(rows: &[(&str, u8)]) -> Vec<GameRow> {
        rows.iter()
            .map(|(name, players)| GameRow::new((*name).to_string(), *players))
            .collect()
    }

    fn reading(rows_read: &[(&str, u8)]) -> GameSearchReading {
        GameSearchReading {
            rows: rows(rows_read),
            ..GameSearchReading::default()
        }
    }

    #[test]
    fn a_print_is_named_by_language_mode_and_case() {
        assert_eq!(
            game_search_print("maintainer-gamesearch-en-window-list-top.png"),
            Some(PrintName {
                portuguese: false,
                full_screen: false,
                case: Case::ListTop
            })
        );
        assert_eq!(
            game_search_print("maintainer-gamesearch-pt-full-answer-full.png"),
            Some(PrintName {
                portuguese: true,
                full_screen: true,
                case: Case::Answer(JoinAnswer::Full)
            })
        );
        for (file, case) in [
            ("list-scrolled", Case::ListScrolled),
            ("selected", Case::Selected),
            ("answer-missing", Case::Answer(JoinAnswer::DoesNotExist)),
            ("answer-other", Case::Answer(JoinAnswer::Other)),
        ] {
            let print = game_search_print(&format!("maintainer-gamesearch-en-window-{file}.png"));
            assert_eq!(print.map(|print| print.case), Some(case), "{file}");
        }
    }

    #[test]
    fn any_other_file_is_not_a_game_search_print() {
        for file in [
            "maintainer-gamesearch-expected.json",
            "maintainer-gamesearch-en-window-list-top.jpg",
            "maintainer-gamesearch-fr-window-list-top.png",
            "maintainer-gamesearch-en-borderless-list-top.png",
            "maintainer-gamesearch-en-window-unknown.png",
            "maintainer-gamesearch-en-window.png",
            "maintainer-select-screen.png",
            "gamesearch-en-window-list-top.png",
        ] {
            assert_eq!(game_search_print(file), None, "{file}");
        }
    }

    #[test]
    fn the_expected_file_lists_rows_and_the_selected_one_by_print() {
        let value: Value = serde_json::from_str(
            r#"{ "maintainer-gamesearch-en-window-list-top.png": {
                   "rows": [ { "name": "A", "players": 2 }, { "name": "B", "players": 8 } ], "selected": 1 },
                 "maintainer-gamesearch-en-window-selected.png": { "rows": [] },
                 "broken": { "rows": [ { "name": "A" } ] } }"#,
        )
        .expect("JSON");
        let found = parse_expectations(&value);
        assert_eq!(
            found.len(),
            2,
            "the entry with a row lacking a count is dropped"
        );
        let top = &found["maintainer-gamesearch-en-window-list-top.png"];
        assert_eq!(top.rows, [("A".to_string(), 2), ("B".to_string(), 8)]);
        assert_eq!(top.selected, Some(1));
        assert_eq!(
            found["maintainer-gamesearch-en-window-selected.png"].selected,
            None
        );
        assert!(parse_expectations(&Value::Null).is_empty());
    }

    #[test]
    fn a_missing_or_unreadable_expected_file_holds_nothing() {
        let dir = std::env::temp_dir().join(format!("d2rmm-gs-expected-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("a directory");
        assert!(expectations(&dir).is_empty());
        std::fs::write(dir.join(EXPECTED_FILE), "not json").expect("a file");
        assert!(expectations(&dir).is_empty());
        std::fs::write(
            dir.join(EXPECTED_FILE),
            r#"{"p.png":{"rows":[{"name":"A","players":1}]}}"#,
        )
        .expect("a file");
        assert_eq!(expectations(&dir).len(), 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn without_an_expectation_a_list_needs_a_recognised_screen_and_a_row() {
        let list = name("maintainer-gamesearch-en-window-list-top.png");
        assert_eq!(
            check_game_search(&list, None, None),
            Err("the game-search screen was not recognised".to_string())
        );
        assert_eq!(
            check_game_search(&list, Some(&reading(&[])), None),
            Err("the list read no row (rows 0, refused 0)".to_string())
        );
        assert_eq!(
            check_game_search(&list, Some(&reading(&[("A", 3), ("B", 5)])), None),
            Ok("rows 2, refused 0".to_string())
        );
    }

    #[test]
    fn a_selected_print_needs_a_selected_row_and_its_details() {
        let print = name("maintainer-gamesearch-pt-window-selected.png");
        let mut read = reading(&[("A", 3)]);
        assert!(check_game_search(&print, Some(&read), None).is_err());
        read.selected = Some(0);
        assert_eq!(
            check_game_search(&print, Some(&read), None),
            Err("the selected game's details were not tied to it (rows 1, refused 0)".to_string())
        );
        read.details = Some(0);
        assert!(check_game_search(&print, Some(&read), None).is_ok());
    }

    #[test]
    fn an_answer_print_reads_the_outcome_its_name_says() {
        let print = name("maintainer-gamesearch-en-full-answer-full.png");
        let mut read = reading(&[("A", 3)]);
        assert_eq!(
            check_game_search(&print, Some(&read), None),
            Err("the answer read was none, not full (rows 1, refused 0)".to_string())
        );
        read.answer = Some(JoinAnswer::DoesNotExist);
        assert_eq!(
            check_game_search(&print, Some(&read), None),
            Err("the answer read was missing, not full (rows 1, refused 0)".to_string())
        );
        read.answer = Some(JoinAnswer::Full);
        assert!(check_game_search(&print, Some(&read), None).is_ok());
    }

    #[test]
    fn with_an_expectation_the_rows_must_be_the_expected_ones() {
        let print = name("maintainer-gamesearch-en-window-list-top.png");
        let expected = Expected {
            rows: vec![("A".to_string(), 3), ("B".to_string(), 5)],
            selected: None,
        };
        assert_eq!(
            check_game_search(
                &print,
                Some(&reading(&[("A", 3), ("B", 5)])),
                Some(&expected)
            ),
            Ok("rows 2/2, refused 0, wrong 0".to_string())
        );
        // A row read with another count is wrong, and only counts are printed.
        let error = check_game_search(
            &print,
            Some(&reading(&[("A", 3), ("B", 6)])),
            Some(&expected),
        )
        .expect_err("a wrong row");
        assert_eq!(
            error,
            "a row was read as another (rows 2/2, refused 0, wrong 1)"
        );
        // A missing row is not wrong but is not the rows expected.
        let error = check_game_search(&print, Some(&reading(&[("A", 3)])), Some(&expected))
            .expect_err("a missing row");
        assert_eq!(
            error,
            "the rows read are not the rows expected (rows 1/2, refused 0, wrong 0)"
        );
        // A refused row on an ocr-real print fails it.
        let mut refused = reading(&[("A", 3), ("B", 5)]);
        refused.refused = vec![Refusal::Shape];
        assert!(check_game_search(&print, Some(&refused), Some(&expected)).is_err());
    }

    #[test]
    fn the_selected_row_must_be_the_expected_one() {
        let print = name("maintainer-gamesearch-en-window-selected.png");
        let expected = Expected {
            rows: vec![("A".to_string(), 3), ("B".to_string(), 5)],
            selected: Some(1),
        };
        let mut read = reading(&[("A", 3), ("B", 5)]);
        read.selected = Some(0);
        read.details = Some(0);
        assert_eq!(
            check_game_search(&print, Some(&read), Some(&expected)),
            Err(
                "another row than the expected one is selected (rows 2/2, refused 0, wrong 0)"
                    .to_string()
            )
        );
        read.selected = Some(1);
        read.details = Some(1);
        assert!(check_game_search(&print, Some(&read), Some(&expected)).is_ok());
    }

    #[test]
    fn no_failure_message_holds_a_game_name() {
        let print = name("maintainer-gamesearch-en-window-list-top.png");
        let expected = Expected {
            rows: vec![("SecretExpected".to_string(), 3)],
            selected: None,
        };
        let error = check_game_search(
            &print,
            Some(&reading(&[("SecretRead", 4)])),
            Some(&expected),
        )
        .expect_err("a wrong row");
        assert!(!error.contains("Secret"), "{error}");
    }

    #[test]
    fn the_counts_line_says_how_many_were_expected_only_when_it_is_known() {
        let counts = Counts {
            read: 6,
            expected: Some(6),
            refused: 0,
            wrong: 0,
        };
        assert_eq!(counts.line(), "rows 6/6, refused 0, wrong 0");
        assert_eq!(
            Counts {
                expected: None,
                ..counts
            }
            .line(),
            "rows 6, refused 0"
        );
    }

    // --- The layout diagnostics (T16): boxes and lengths, never a name or its shape ---

    fn line(text: &str, x: u32, y: u32) -> TextLine {
        TextLine {
            text: text.to_string(),
            region: d2rmm_agent_domain::vision::Region {
                x,
                y,
                width: 100,
                height: 20,
            },
        }
    }

    #[test]
    fn a_count_line_prints_digits_and_slashes_and_nothing_else() {
        assert_eq!(digits_only("3"), "3");
        assert_eq!(digits_only("3/8"), "3/8");
        assert_eq!(digits_only("Zorblax 7"), "_______ 7");
        assert_eq!(digits_only("ab"), "__");
        assert_eq!(digits_only(&"9".repeat(40)).chars().count(), 12);
        let line = TextLine {
            text: "Ø 5 ⊕".to_string(),
            region: d2rmm_agent_domain::vision::Region {
                x: 1,
                y: 2,
                width: 3,
                height: 4,
            },
        };
        let out = count_lines(&[line]);
        assert_eq!(out, ["  gs x=1 y=2 w=3 h=4 len=5 digits=_ 5 _"]);
    }

    #[test]
    fn a_digit_is_drawn_as_characters_between_its_darkest_and_lightest_pixel() {
        let (width, height) = (4_u32, 2_u32);
        let mut pixels = vec![0_u8; (width * height * 4) as usize];
        pixels[0..3].copy_from_slice(&[255, 255, 255]);
        pixels[4 * 5..4 * 5 + 3].copy_from_slice(&[128, 128, 128]);
        let area = Region {
            x: 0,
            y: 0,
            width,
            height,
        };
        let art = digit_art(&pixels, width, height, area);
        assert_eq!(art, ["  gs |@   |", "  gs | =  |"]);
        let outside = Region {
            x: 3,
            y: 0,
            width: 3,
            height: 1,
        };
        assert!(digit_art(&pixels, width, height, outside).is_empty());
    }

    #[test]
    fn the_bright_rows_of_a_list_are_the_runs_far_above_its_median() {
        let (width, height) = (30_u32, 40_u32);
        let mut pixels = vec![40_u8; (width * height * 4) as usize];
        let mut paint = |y: u32, value: u8| {
            for x in 0..width {
                let at = ((y * width + x) * 4) as usize;
                pixels[at..at + 3].copy_from_slice(&[value, value, value]);
            }
        };
        paint(10, 160);
        paint(11, 150);
        paint(25, 200);
        let list = Region {
            x: 0,
            y: 0,
            width,
            height,
        };
        let out = bright_rows(&pixels, width, height, list);
        assert_eq!(
            out,
            [
                "  gs profile median=40 rows=40",
                "  gs bright y=10 h=2 luma=160",
                "  gs bright y=25 h=1 luma=200",
                "  gs lift y=10 h=2 luma=160",
                "  gs lift y=25 h=1 luma=200",
            ]
        );
        let flat = vec![40_u8; (width * height * 4) as usize];
        assert_eq!(
            bright_rows(&flat, width, height, list).len(),
            1,
            "no bright run"
        );
    }

    #[test]
    fn the_light_of_a_row_is_a_number_of_its_band_and_of_the_two_lines_above_and_below() {
        // A 40 x 40 frame, dark but for a light frame above the line at y 12: the row above it is the lightest.
        let (width, height) = (40_u32, 40_u32);
        let mut pixels = vec![0_u8; (width * height * 4) as usize];
        for x in 0..width {
            for y in 8..10 {
                let at = ((y * width + x) * 4) as usize;
                pixels[at..at + 3].copy_from_slice(&[200, 200, 200]);
            }
        }
        let list = Region {
            x: 0,
            y: 0,
            width,
            height,
        };
        let line = TextLine {
            text: "Zorblax".to_string(),
            region: Region {
                x: 5,
                y: 14,
                width: 20,
                height: 8,
            },
        };
        let out = row_lights(&pixels, width, height, list, std::slice::from_ref(&line));
        assert_eq!(out, ["  gs row y=14 row=0 above=200 below=0"]);
        assert!(!out[0].contains("Zorblax"));
        let tiny = TextLine {
            text: "ab".to_string(),
            ..line
        };
        assert!(row_lights(&pixels, width, height, list, &[tiny]).is_empty());
    }

    #[test]
    fn a_dialog_line_prints_its_known_words_and_masks_every_other() {
        assert_eq!(
            masked_words("Unable to join Zorblax's game"),
            "unable to join *8 game"
        );
        assert_eq!(masked_words("O jogo não existe"), "o jogo nao existe");
        assert_eq!(masked_words("Game 7 SecretName"), "game *0 *10");
        assert_eq!(
            masked_words("exlst"),
            "exist",
            "one edit from a five-letter word"
        );
        assert_eq!(
            masked_words("hot"),
            "*3",
            "three letters or fewer are exact"
        );
        assert_eq!(masked_words(""), "");
        let line = TextLine {
            text: "Join PlayerOne's room".to_string(),
            region: d2rmm_agent_domain::vision::Region {
                x: 1,
                y: 2,
                width: 3,
                height: 4,
            },
        };
        let out = dialog_lines(&[line]);
        assert_eq!(out.len(), 1);
        assert!(out[0].ends_with("words=join *10 *4"), "{}", out[0]);
        assert!(!out[0].contains("Player"));
    }

    #[test]
    fn the_nearest_word_is_a_fixed_tag_with_a_distance_and_only_when_near() {
        assert_eq!(nearest_word("Join Game").as_deref(), Some("tab-en/0"));
        assert_eq!(nearest_word("JOIN GAME").as_deref(), Some("tab-en/0"));
        assert_eq!(nearest_word("Jogadores").as_deref(), Some("players-pt/0"));
        assert_eq!(nearest_word("Playerz").as_deref(), Some("players-en/1"));
        assert_eq!(nearest_word("Game is full").as_deref(), Some("full-en/0"));
        assert_eq!(
            nearest_word("O jogo está cheio").as_deref(),
            Some("full-pt/0")
        );
        assert_eq!(nearest_word("OK").as_deref(), Some("ok-en/0"));
        assert_eq!(nearest_word("Drawn 01"), None);
        assert_eq!(nearest_word("SomeoneElsesGameName"), None);
        assert_eq!(nearest_word(""), None);
    }

    #[test]
    fn the_layout_lists_each_line_top_to_bottom_with_its_box_and_no_text() {
        let lines = [
            line("Players", 980, 164),
            line("Qxzvkrtmbp 7", 489, 235),
            line("Join Game", 716, 72),
            line("3/8", 980, 235),
            line("  ", 5, 5),
        ];
        let out = layout_lines(&lines);
        assert_eq!(
            out,
            [
                "  gs x=716 y=72 w=100 h=20 len=9 near=tab-en/0",
                "  gs x=980 y=164 w=100 h=20 len=7 near=players-en/0",
                "  gs x=489 y=235 w=100 h=20 len=12",
                "  gs x=980 y=235 w=100 h=20 len=3",
            ]
        );
        assert!(
            out.iter()
                .all(|row| !row.contains("Secret") && !row.contains("Join"))
        );
    }

    #[test]
    fn the_layout_stops_at_the_cap_and_says_how_many_it_left_out() {
        let lines: Vec<TextLine> = (0..LAYOUT_LINES_MAX + 5)
            .map(|n| line("x", 0, u32::try_from(n).expect("fits")))
            .collect();
        let out = layout_lines(&lines);
        assert_eq!(out.len(), LAYOUT_LINES_MAX + 1);
        assert_eq!(out.last().map(String::as_str), Some("  gs … 5 more lines"));
        assert!(layout_lines(&[]).is_empty());
    }
}
