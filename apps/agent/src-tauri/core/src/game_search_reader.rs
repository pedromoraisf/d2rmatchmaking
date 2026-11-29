//! Reads the game-search screen of a frame (game-search-reading GSR-01 to GSR-09, GSR-12). The agent asks it only about a frame
//! the screen reader left `Unknown`, so the screens it already reads cost no call more (GSR-09). It finds the screen by its two
//! header words, tracks where they were, reads the list column once, the details panel once when one game is selected, and the
//! dialog's message once while the dialog's button is on screen. What it reads stays in memory: nothing here sends, and
//! nothing prints a name. Rule 14: a reading module.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, PoisonError};

use d2rmm_agent_domain::anchors::padded;
use d2rmm_agent_domain::character_screen::is_gold;
use d2rmm_agent_domain::game_search::{
    self, ENGLISH, GameRow, GameSearchReading, GameSearchWords, JoinAnswer, PORTUGUESE, Refusal,
};
use d2rmm_agent_domain::game_search_layout::{
    GameSearchRegion, game_search_region, grid_tolerance, selection_band, track_pad,
};
use d2rmm_agent_domain::layout::supported_size;
use d2rmm_agent_domain::vision::{Region, TextLine};

use crate::ports::{Rgba, TextReader};

/// The words of each client language, the one that read last tried first.
const LANGUAGES: [&GameSearchWords; 2] = [&ENGLISH, &PORTUGUESE];

/// A frame no marker placed searches the header band at most once in this many looks (NFR-02): the search rests in between,
/// as the automap's and the list marker's do.
pub const SEARCH_EVERY: usize = 2;

/// Where the header marker was last found, in a client of what size, and in which language.
#[derive(Clone, Copy)]
struct Tracked {
    area: Region,
    size: (u32, u32),
    language: usize,
}

/// Reads the game-search screen.
pub struct GameSearchReader {
    reader: Arc<dyn TextReader + Send + Sync>,
    tracked: Mutex<Option<Tracked>>,
    looks: AtomicUsize,
}

impl GameSearchReader {
    pub fn new(reader: Arc<dyn TextReader + Send + Sync>) -> Self {
        Self {
            reader,
            tracked: Mutex::new(None),
            looks: AtomicUsize::new(0),
        }
    }

    /// What the frame shows when it is the game-search screen; `None` when it is not, or when it cannot be told (an unsupported
    /// size, a search that rests this look, no marker).
    pub fn read(&self, frame: &Rgba) -> Option<GameSearchReading> {
        if !supported_size(frame.width, frame.height) {
            return None;
        }
        let look = self.looks.fetch_add(1, Ordering::Relaxed);
        let (_, language) = self.find_marker(frame, look)?;
        let words = LANGUAGES[language];
        let list = game_search_region(GameSearchRegion::ListColumn, frame.width, frame.height)?;
        let list_lines = self.reader.read_line_variants(frame, list);
        let dialog = game_search_region(GameSearchRegion::AnswerDialog, frame.width, frame.height)
            .filter(|_| {
                list_lines
                    .iter()
                    .any(|lines| game_search::dialog_open(words, lines))
            });
        let tolerance = grid_tolerance(frame.height);
        let column = game_search::agree(
            list_lines
                .iter()
                .map(|lines| game_search::read_rows(lines, list, dialog, tolerance))
                .collect(),
        );
        let mut rows: Vec<(Region, GameRow)> = Vec::new();
        let mut refused: Vec<Refusal> = Vec::new();
        for row in column.rows {
            match row.result {
                Ok(game) => rows.push((row.region, game)),
                Err(reason) => refused.push(reason),
            }
        }
        let selected = selected_row(frame, &rows);
        let answer = dialog.and_then(|area| self.answer(frame, words, area));
        let details = match (selected, dialog) {
            (Some(index), None) => self.details(frame, &rows[index].1).then_some(index),
            _ => None,
        };
        Some(GameSearchReading {
            rows: rows.into_iter().map(|(_, game)| game).collect(),
            refused,
            selected,
            details,
            answer,
        })
    }

    /// The header marker's place and language: the tracked box first, the band when it moved, the band alone on a search look.
    fn find_marker(&self, frame: &Rgba, look: usize) -> Option<(Region, usize)> {
        let size = (frame.width, frame.height);
        let tracked = (*self.tracked.lock().unwrap_or_else(PoisonError::into_inner))
            .filter(|tracked| tracked.size == size);
        let mut found = None;
        if let Some(tracked) = tracked {
            let area = padded(
                tracked.area,
                track_pad(frame.height),
                frame.width,
                frame.height,
            );
            found = self.search(frame, area, tracked.language);
        }
        if found.is_none() && (tracked.is_some() || look.is_multiple_of(SEARCH_EVERY)) {
            let band = game_search_region(GameSearchRegion::HeaderBand, frame.width, frame.height)?;
            found = self.search(frame, band, tracked.map_or(0, |tracked| tracked.language));
        }
        let mut held = self.tracked.lock().unwrap_or_else(PoisonError::into_inner);
        *held = found.map(|(area, language)| Tracked {
            area,
            size,
            language,
        });
        found
    }

    /// One read of `area` and the marker in it, the language that read last first.
    fn search(&self, frame: &Rgba, area: Region, first: usize) -> Option<(Region, usize)> {
        let variants = self.reader.read_line_variants(frame, area);
        let order = [first, 1 - first];
        order.into_iter().find_map(|language| {
            game_search::find_marker(LANGUAGES[language], &variants)
                .map(|region| (region, language))
        })
    }

    /// The answer in the dialog's area: every variant that reads one must read the same.
    fn answer(&self, frame: &Rgba, words: &GameSearchWords, area: Region) -> Option<JoinAnswer> {
        let answers: Vec<JoinAnswer> = self
            .reader
            .read_line_variants(frame, area)
            .iter()
            .filter_map(|lines| {
                game_search::classify_answer(words, &game_search::message_lines(words, lines))
            })
            .collect();
        let first = *answers.first()?;
        answers
            .iter()
            .all(|answer| *answer == first)
            .then_some(first)
    }

    /// Whether the details panel repeats the selected game's name.
    fn details(&self, frame: &Rgba, selected: &GameRow) -> bool {
        let Some(area) =
            game_search_region(GameSearchRegion::DetailsPanel, frame.width, frame.height)
        else {
            return false;
        };
        self.reader
            .read_line_variants(frame, area)
            .iter()
            .any(|lines| game_search::tie_details(selected, &texts(lines)))
    }
}

fn texts(lines: &[TextLine]) -> Vec<String> {
    lines.iter().map(|line| line.text.clone()).collect()
}

/// The index of the one row whose selection band shows gold; `None` when none does or more than one does.
fn selected_row(frame: &Rgba, rows: &[(Region, GameRow)]) -> Option<usize> {
    let mut marked = rows
        .iter()
        .enumerate()
        .filter(|(_, (region, _))| has_gold(frame, selection_band(*region, frame.height)))
        .map(|(index, _)| index);
    let first = marked.next()?;
    marked.next().is_none().then_some(first)
}

fn has_gold(frame: &Rgba, band: Region) -> bool {
    let bottom = band.bottom().min(frame.height);
    let right = band.right().min(frame.width);
    (band.y..bottom).any(|y| {
        (band.x..right).any(|x| {
            let at = ((y * frame.width + x) * 4) as usize;
            frame
                .pixels
                .get(at..at + 3)
                .is_some_and(|pixel| is_gold(pixel[0], pixel[1], pixel[2]))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sidecar_reader::SidecarText;

    macro_rules! fixture {
        ($name:literal) => {
            include_str!(concat!(
                "../../../fixtures/game-search/",
                $name,
                ".png.json"
            ))
        };
    }

    const WINDOW: &str = fixture!("game-search-window");
    const FULLSCREEN: &str = fixture!("game-search-fullscreen");
    const PT_WINDOW: &str = fixture!("game-search-pt-br-window");
    const PT_FULLSCREEN: &str = fixture!("game-search-pt-br-fullscreen");
    const LIST: &str = fixture!("game-search-list");
    const SELECTED: &str = fixture!("game-search-selected");
    const AMBIGUOUS: &str = fixture!("game-search-details-ambiguous");
    const MISSING: &str = fixture!("game-search-answer-missing");
    const FULL: &str = fixture!("game-search-answer-full");
    const OTHER: &str = fixture!("game-search-answer-other");
    const PT_FULL: &str = fixture!("game-search-answer-pt-br-full");
    const BLURRED: &str = fixture!("game-search-answer-blurred");
    const LOW_CONTRAST: &str = fixture!("game-search-low-contrast");
    const COVERED: &str = fixture!("game-search-covered-by-popup");
    const UNSUPPORTED: &str = fixture!("game-search-unsupported-size");
    const ONLY_WORDS: &str = fixture!("game-search-only-words");
    const IMPOSSIBLE: &str = fixture!("game-search-impossible-count");

    /// What a fresh reader makes of the sidecar's frame on its first look.
    fn read(json: &str) -> Option<GameSearchReading> {
        let text = Arc::new(SidecarText::of(json));
        let frame = text.frame();
        GameSearchReader::new(text).read(&frame)
    }

    /// The drawn list: six games with these counts.
    const COUNTS: [u8; 6] = [1, 3, 8, 2, 5, 7];

    fn rows_of(reading: &GameSearchReading) -> Vec<(String, u8)> {
        reading
            .rows
            .iter()
            .map(|row| (row.name().to_string(), row.players()))
            .collect()
    }

    fn drawn() -> Vec<(String, u8)> {
        COUNTS
            .iter()
            .enumerate()
            .map(|(index, count)| (format!("Drawn {:02}", index + 1), *count))
            .collect()
    }

    #[test]
    fn the_screen_is_recognised_in_each_language_and_window_mode() {
        for json in [WINDOW, FULLSCREEN, PT_WINDOW, PT_FULLSCREEN] {
            let reading = read(json).expect("the screen is recognised");
            assert_eq!(rows_of(&reading), drawn());
            assert!(reading.refused.is_empty());
            assert_eq!(
                (reading.selected, reading.details, reading.answer),
                (None, None, None)
            );
        }
    }

    #[test]
    fn other_screens_and_a_frame_with_only_shared_words_are_not_the_screen() {
        for json in [
            include_str!("../../../fixtures/screens/in-game-window.png.json"),
            include_str!("../../../fixtures/screens/bottom-text-only.png.json"),
            include_str!("../../../fixtures/screens/select-pt-br-window.png.json"),
            ONLY_WORDS,
            UNSUPPORTED,
        ] {
            assert_eq!(read(json), None);
        }
    }

    #[test]
    fn every_row_of_the_list_is_read_with_its_name_and_count() {
        assert_eq!(rows_of(&read(LIST).expect("the screen")), drawn());
    }

    #[test]
    fn a_selected_row_has_its_details_tied_to_it() {
        let reading = read(SELECTED).expect("the screen");
        assert_eq!(reading.selected, Some(2));
        assert_eq!(reading.details, Some(2));
        assert_eq!(reading.rows[2].name(), "Drawn 03");
    }

    #[test]
    fn two_selected_rows_are_ambiguous_and_read_no_details() {
        let reading = read(AMBIGUOUS).expect("the screen");
        assert_eq!(reading.rows.len(), 6, "the rows are still read");
        assert_eq!((reading.selected, reading.details), (None, None));
    }

    #[test]
    fn details_that_do_not_repeat_the_selected_name_are_not_tied() {
        let mut sidecar = SidecarText::of(SELECTED);
        sidecar
            .lines
            .retain(|line| line.region.x < 1300 || line.region.y > 300);
        let text = Arc::new(sidecar);
        let reading = GameSearchReader::new(Arc::clone(&text) as Arc<_>)
            .read(&text.frame())
            .expect("the screen");
        assert_eq!(reading.selected, Some(2));
        assert_eq!(reading.details, None);
    }

    #[test]
    fn each_answer_is_read_as_its_outcome_and_the_rows_beside_it_are_still_read() {
        let cases = [
            (MISSING, JoinAnswer::DoesNotExist),
            (FULL, JoinAnswer::Full),
            (OTHER, JoinAnswer::Other),
            (PT_FULL, JoinAnswer::Full),
        ];
        for (json, outcome) in cases {
            let reading = read(json).expect("the screen");
            assert_eq!(reading.answer, Some(outcome));
            assert_eq!(rows_of(&reading), drawn());
            assert_eq!(
                reading.details, None,
                "no details while the dialog covers the screen"
            );
        }
    }

    #[test]
    fn an_answer_the_agent_cannot_place_is_no_answer() {
        let reading = read(BLURRED).expect("the screen");
        assert_eq!(reading.answer, None);
    }

    #[test]
    fn a_frame_read_badly_reads_as_no_rows() {
        let low = read(LOW_CONTRAST).expect("the screen");
        assert!(low.rows.is_empty());
        assert_eq!(low.refused.len(), 6);
        let covered = read(COVERED).expect("the screen");
        assert!(covered.rows.is_empty(), "a popup over the list");
    }

    #[test]
    fn a_count_above_the_limit_is_refused_and_the_other_rows_are_read() {
        let reading = read(IMPOSSIBLE).expect("the screen");
        assert_eq!(reading.refused, [Refusal::Count]);
        assert_eq!(reading.rows.len(), 5);
        assert!(reading.rows.iter().all(|row| row.name() != "Drawn 04"));
    }

    #[test]
    fn a_row_whose_count_is_missing_is_refused_and_the_others_are_read() {
        let mut sidecar = SidecarText::of(LIST);
        let target = sidecar
            .lines
            .iter()
            .position(|line| line.text == "Drawn 02")
            .expect("a row");
        let y = sidecar.lines[target].region.y;
        sidecar
            .lines
            .retain(|line| !(line.region.y == y && line.text.contains('/')));
        let text = Arc::new(sidecar);
        let reading = GameSearchReader::new(Arc::clone(&text) as Arc<_>)
            .read(&text.frame())
            .expect("the screen");
        assert_eq!(reading.refused, [Refusal::Shape]);
        assert_eq!(reading.rows.len(), 5);
    }

    #[test]
    fn the_reading_prints_counts_and_never_a_name() {
        let reading = read(SELECTED).expect("the screen");
        let text = format!("{reading:?}");
        assert!(!text.contains("Drawn"), "{text}");
        assert_eq!(
            text,
            "GameSearchReading { rows: 6, refused: 0, selected: true, details: true, answer: none }"
        );
    }

    #[test]
    fn the_language_that_read_last_is_tried_first_and_a_move_of_the_marker_is_found_again() {
        let text = Arc::new(SidecarText::of(PT_WINDOW));
        let frame = text.frame();
        let reader = GameSearchReader::new(Arc::clone(&text) as Arc<_>);
        assert!(reader.read(&frame).is_some());
        assert!(reader.read(&frame).is_some(), "tracked");
        let english = Arc::new(SidecarText::of(WINDOW));
        let other = GameSearchReader::new(Arc::clone(&english) as Arc<_>);
        assert!(other.read(&english.frame()).is_some());
    }
}
