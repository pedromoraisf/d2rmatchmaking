//! The maintainer's game-search prints in the OCR check (game-search-reading GSR-11, GSR-12). A print is named
//! `maintainer-gamesearch-<lang>-<mode>-<case>.png` (`lang` `en` or `pt`, `mode` `window` or `full`, `case` one of `list-top`,
//! `list-scrolled`, `selected`, `answer-missing`, `answer-full`, `answer-other`). The prints are **optional**: the archive
//! without them passes, and one present is held to its expectation. What a print must read cannot be committed (other players'
//! game names), so the optional file `maintainer-gamesearch-expected.json`, kept inside the encrypted archive with the prints,
//! lists it; without it the check is counts only. Nothing here prints a name: only counts and fixed words (the Actions log is
//! public).

use std::collections::BTreeMap;
use std::path::Path;

use d2rmm_agent_domain::game_search::{GameSearchReading, JoinAnswer};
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

/// How many rows read differ from the row expected at their place: a name or a count that is not the expected one.
pub fn wrong_rows(reading: &GameSearchReading, expected: &Expected) -> usize {
    reading
        .rows
        .iter()
        .filter(|row| {
            !expected
                .rows
                .iter()
                .any(|(name, players)| name == row.name() && *players == row.players())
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
}
