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
    GameSearchRegion, fragment_reach, game_search_region, game_search_region_with, grid_tolerance,
    selection_band, track_pad,
};
use d2rmm_agent_domain::layout::supported_size;
use d2rmm_agent_domain::remote_config::Effective;
use d2rmm_agent_domain::vision::{Region, TextLine};

use crate::ports::{Rgba, TextReader};

/// The words of each client language with the configuration's phrases over them (T15), the one that read last tried first.
fn languages(config: &Effective) -> [GameSearchWords<'_>; 2] {
    [
        ENGLISH.configured(&config.phrases.en),
        PORTUGUESE.configured(&config.phrases.pt_br),
    ]
}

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
    /// The reads of the engine so far: a look records how many it asked for (ADR 037, NFR-02).
    reads: AtomicUsize,
}

impl GameSearchReader {
    pub fn new(reader: Arc<dyn TextReader + Send + Sync>) -> Self {
        Self {
            reader,
            tracked: Mutex::new(None),
            looks: AtomicUsize::new(0),
            reads: AtomicUsize::new(0),
        }
    }

    /// One read of `area` by the engine, counted for the look's span.
    fn variants(&self, frame: &Rgba, area: Region) -> Vec<Vec<TextLine>> {
        self.reads.fetch_add(1, Ordering::Relaxed);
        self.reader.read_line_variants(frame, area)
    }

    /// What the frame shows when it is the game-search screen; `None` when it is not, or when it cannot be told (an unsupported
    /// size, a search that rests this look, no marker).
    pub fn read(&self, frame: &Rgba) -> Option<GameSearchReading> {
        self.read_with(frame, &Effective::built_in())
    }

    /// `read` under the configuration the agent runs now (T15): its game-search words over the built-in ones, and its list
    /// region where it reads no more pixels than the built-in column.
    pub fn read_with(&self, frame: &Rgba, config: &Effective) -> Option<GameSearchReading> {
        if !supported_size(frame.width, frame.height) {
            return None;
        }
        let look = self.looks.fetch_add(1, Ordering::Relaxed);
        let reads_before = self.reads.load(Ordering::Relaxed);
        let words_of = languages(config);
        let (marker, searched) = self.find_marker(frame, look, &words_of);
        let Some((_, language)) = marker else {
            // No marker: a modal answer hides the header, so on a look that searched, the dialog's band is read once (T16).
            return searched
                .then(|| self.answer_alone(frame, &words_of, reads_before))
                .flatten();
        };
        // The look's span carries counts and fixed words only: never a row, a name or a coordinate (GSR-12, ADR 037).
        let span = tracing::info_span!(
            "agent.vision.game_search",
            "vision.screen" = tracing::field::Empty,
            "game_search.rows_read" = tracing::field::Empty,
            "game_search.rows_refused" = tracing::field::Empty,
            "game_search.answer" = tracing::field::Empty,
            "game_search.reads" = tracing::field::Empty,
        );
        let _entered = span.enter();
        let words = &words_of[language];
        let list = game_search_region_with(
            GameSearchRegion::ListColumn,
            frame.width,
            frame.height,
            &config.regions,
        )?;
        let list_lines = self.variants(frame, list);
        // The dialog's band is read on every look at the screen: the real prints never read the dialog's button, so a button in
        // the list read cannot tell the dialog is there (T16).
        let dialog_area =
            game_search_region(GameSearchRegion::AnswerDialog, frame.width, frame.height)?;
        let band = self.variants(frame, dialog_area);
        let (open, answer) = answer_of(words, &band);
        let dialog = (open || answer.is_some()).then_some(dialog_area);
        let tolerance = grid_tolerance(frame.height);
        let fragment = fragment_reach(frame.height);
        // The selected row's frame (two far lighter pixel rows of the list): the one frame the list shows, if it shows only one.
        let frames =
            game_search::selection_frames(&light_profile(frame, list), list.y, frame.height);
        let framed = match frames.as_slice() {
            [one] => Some(*one),
            _ => None,
        };
        let column = game_search::agree(
            list_lines
                .iter()
                .map(|lines| {
                    game_search::read_rows(lines, list, dialog, tolerance, fragment, framed)
                })
                .collect(),
        );
        let mut rows: Vec<(Region, GameRow)> = Vec::new();
        let mut refused: Vec<Refusal> = Vec::new();
        for row in column.rows {
            match row.result {
                // A row is read only when its name and its count both read (GSR-02): the count is the text of a cell, or, as the
                // prints show it (the engine does not read the digit as text), the digit read by its pixels; a name whose count
                // reads neither way is refused.
                Ok(game) if game.players().is_some() => rows.push((row.region, game)),
                Ok(game) => match count_by_pixels(frame, row.region) {
                    Some(players) => {
                        rows.push((row.region, GameRow::new(game.name().to_string(), players)))
                    }
                    None => refused.push(Refusal::Count),
                },
                Err(reason) => refused.push(reason),
            }
        }
        let selected = selected_row(frame, &frames, &rows);
        let details = match (selected, dialog) {
            (Some(index), None) => self.details(frame, words).then_some(index),
            _ => None,
        };
        let screen_word = "game_search";
        let rows_read = u64::try_from(rows.len()).unwrap_or(u64::MAX);
        let rows_refused = u64::try_from(refused.len()).unwrap_or(u64::MAX);
        let answer_word = answer.map_or("none", JoinAnswer::word);
        span.record("vision.screen", screen_word);
        span.record("game_search.rows_read", rows_read);
        span.record("game_search.rows_refused", rows_refused);
        span.record("game_search.answer", answer_word);
        let reads =
            u64::try_from(self.reads.load(Ordering::Relaxed) - reads_before).unwrap_or(u64::MAX);
        span.record("game_search.reads", reads);
        Some(GameSearchReading {
            rows: rows.into_iter().map(|(_, game)| game).collect(),
            refused,
            selected,
            details,
            answer,
        })
    }

    /// The header marker's place and language: the tracked box first, the band when it moved, the band alone on a search look;
    /// with whether the band was searched.
    fn find_marker(
        &self,
        frame: &Rgba,
        look: usize,
        words: &[GameSearchWords<'_>; 2],
    ) -> (Option<(Region, usize)>, bool) {
        let size = (frame.width, frame.height);
        let remembered = *self.tracked.lock().unwrap_or_else(PoisonError::into_inner);
        let tracked = remembered.filter(|tracked| tracked.size == size);
        let mut found = None;
        if let Some(tracked) = tracked {
            let area = padded(
                tracked.area,
                track_pad(frame.height),
                frame.width,
                frame.height,
            );
            found = self.search(frame, area, tracked.language, words);
        }
        // A marker that was held (in any client size) is looked for in the band at once when the tracked box misses; one that
        // was never found is searched on every second look only (NFR-02).
        let mut searched = false;
        if found.is_none() && (remembered.is_some() || look.is_multiple_of(SEARCH_EVERY)) {
            let Some(band) =
                game_search_region(GameSearchRegion::HeaderBand, frame.width, frame.height)
            else {
                return (None, false);
            };
            let language = remembered.map_or(0, |tracked| tracked.language);
            found = self.search(frame, band, language, words);
            searched = true;
        }
        let mut held = self.tracked.lock().unwrap_or_else(PoisonError::into_inner);
        *held = found.map(|(area, language)| Tracked {
            area,
            size,
            language,
        });
        (found, searched)
    }

    /// The answer of a dialog on a frame whose header was not found: the dialog's band is read once, and only a named outcome
    /// (full, does not exist) in one language, the same in every variant, is an answer (GSR-04). There are no rows, no selection and no
    /// details in such a reading; the span records the screen as it does for any look.
    fn answer_alone(
        &self,
        frame: &Rgba,
        words: &[GameSearchWords<'_>; 2],
        reads_before: usize,
    ) -> Option<GameSearchReading> {
        let area = game_search_region(GameSearchRegion::AnswerDialog, frame.width, frame.height)?;
        let variants = self.variants(frame, area);
        let answers: Vec<JoinAnswer> = variants
            .iter()
            .filter_map(|lines| {
                let texts: Vec<String> = texts(lines);
                let by_language: Vec<JoinAnswer> = words
                    .iter()
                    .filter_map(|language| game_search::classify_alone(language, &texts))
                    .collect();
                match by_language.as_slice() {
                    [one] => Some(*one),
                    _ => None,
                }
            })
            .collect();
        let first = *answers.first()?;
        if !answers.iter().all(|answer| *answer == first) {
            return None;
        }
        let span = tracing::info_span!(
            "agent.vision.game_search",
            "vision.screen" = tracing::field::Empty,
            "game_search.rows_read" = tracing::field::Empty,
            "game_search.rows_refused" = tracing::field::Empty,
            "game_search.answer" = tracing::field::Empty,
            "game_search.reads" = tracing::field::Empty,
        );
        let _entered = span.enter();
        let screen_word = "game_search";
        let rows_read = 0_u64;
        let rows_refused = 0_u64;
        let answer_word = first.word();
        span.record("vision.screen", screen_word);
        span.record("game_search.rows_read", rows_read);
        span.record("game_search.rows_refused", rows_refused);
        span.record("game_search.answer", answer_word);
        let reads =
            u64::try_from(self.reads.load(Ordering::Relaxed) - reads_before).unwrap_or(u64::MAX);
        span.record("game_search.reads", reads);
        Some(GameSearchReading {
            answer: Some(first),
            ..GameSearchReading::default()
        })
    }

    /// One read of `area` and the marker in it, the language that read last first.
    fn search(
        &self,
        frame: &Rgba,
        area: Region,
        first: usize,
        words: &[GameSearchWords<'_>; 2],
    ) -> Option<(Region, usize)> {
        let variants = self.variants(frame, area);
        let order = [first, 1 - first];
        order.into_iter().find_map(|language| {
            game_search::find_marker(&words[language], &variants).map(|region| (region, language))
        })
    }

    /// Whether the details panel shows the fields of a game (it is empty when no game is selected).
    fn details(&self, frame: &Rgba, words: &GameSearchWords<'_>) -> bool {
        let Some(area) =
            game_search_region(GameSearchRegion::DetailsPanel, frame.width, frame.height)
        else {
            return false;
        };
        self.variants(frame, area)
            .iter()
            .any(|lines| game_search::details_filled(words, &texts(lines)))
    }
}

/// Whether the dialog's button is among the band's lines in some variant, and the answer the band's variants agree on: a named
/// outcome carried by a variant's lines, or, with the button on screen, the outcome the whole message shows. Every variant that
/// reads one must read the same.
fn answer_of(
    words: &GameSearchWords<'_>,
    variants: &[Vec<TextLine>],
) -> (bool, Option<JoinAnswer>) {
    let open = variants
        .iter()
        .any(|lines| game_search::dialog_open(words, lines));
    let answers: Vec<JoinAnswer> = variants
        .iter()
        .filter_map(|lines| {
            game_search::classify_alone(words, &texts(lines)).or_else(|| {
                open.then(|| {
                    game_search::classify_answer(words, &game_search::message_lines(words, lines))
                })
                .flatten()
            })
        })
        .collect();
    let answer = answers
        .first()
        .copied()
        .filter(|first| answers.iter().all(|other| other == first));
    (open, answer)
}

fn texts(lines: &[TextLine]) -> Vec<String> {
    lines.iter().map(|line| line.text.clone()).collect()
}

/// The count of the row at `row` read from the frame's pixels: the count column's crop at the row's height, as luminance, read as a
/// digit by its shape (`game_search::read_digit`). `None` when the size has no column or the digit is not one the shapes tell.
fn count_by_pixels(frame: &Rgba, row: Region) -> Option<u8> {
    let column = game_search_region(GameSearchRegion::CountColumn, frame.width, frame.height)?;
    let top = row.y.saturating_sub(3);
    let bottom = (row.bottom() + 3).min(frame.height);
    let right = column.right().min(frame.width);
    let cell: Vec<Vec<u8>> = (top..bottom)
        .map(|y| {
            (column.x..right)
                .map(|x| {
                    let at = ((y * frame.width + x) * 4) as usize;
                    frame.pixels.get(at..at + 3).map_or(0, |pixel| {
                        game_search::luma_of(pixel[0], pixel[1], pixel[2])
                    })
                })
                .collect()
        })
        .collect();
    game_search::read_digit(&cell).ok()
}

/// The index of the one selected row. On the prints the selected row has a frame of two far lighter pixel rows around it (see
/// `game_search::selection_frames`): exactly one frame and exactly one row between its rows is the selection, two frames or two
/// rows are none. Without any frame, the one row whose selection band shows gold (the drawn fixtures' mark) is selected; none
/// when none does or more than one does.
fn selected_row(frame: &Rgba, frames: &[(u32, u32)], rows: &[(Region, GameRow)]) -> Option<usize> {
    match frames {
        [] => selected_by_gold(frame, rows),
        [(top, bottom)] => {
            let mut inside = rows
                .iter()
                .enumerate()
                .filter(|(_, (region, _))| *top < region.middle_y() && region.middle_y() < *bottom)
                .map(|(index, _)| index);
            let first = inside.next()?;
            inside.next().is_none().then_some(first)
        }
        _ => None,
    }
}

/// The mean luminance of each pixel row of `list`, top to bottom.
fn light_profile(frame: &Rgba, list: Region) -> Vec<u32> {
    let bottom = list.bottom().min(frame.height);
    let right = list.right().min(frame.width);
    let width = u64::from(right.saturating_sub(list.x)).max(1);
    (list.y..bottom)
        .map(|y| {
            let sum: u64 = (list.x..right)
                .map(|x| {
                    let at = ((y * frame.width + x) * 4) as usize;
                    frame.pixels.get(at..at + 3).map_or(0, |pixel| {
                        u64::from(game_search::luma_of(pixel[0], pixel[1], pixel[2]))
                    })
                })
                .sum();
            u32::try_from(sum / width).unwrap_or(u32::MAX)
        })
        .collect()
}

fn selected_by_gold(frame: &Rgba, rows: &[(Region, GameRow)]) -> Option<usize> {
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
    use crate::ports::ReadError;
    use crate::sidecar_reader::SidecarText;
    use d2rmm_agent_domain::vision::ReadText;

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

    fn rows_of(reading: &GameSearchReading) -> Vec<(String, Option<u8>)> {
        reading
            .rows
            .iter()
            .map(|row| (row.name().to_string(), row.players()))
            .collect()
    }

    fn drawn() -> Vec<(String, Option<u8>)> {
        COUNTS
            .iter()
            .enumerate()
            .map(|(index, count)| (format!("Drawn {:02}", index + 1), Some(*count)))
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
    fn a_selected_row_has_its_details_read_when_the_panel_is_filled() {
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
    fn a_selected_row_with_an_empty_panel_has_no_details() {
        // The panel is empty when the details are not there to read: the panel's lines (x >= 1500) are removed from the fixture.
        let mut sidecar = SidecarText::of(SELECTED);
        sidecar.lines.retain(|line| line.region.x < 1500);
        let text = Arc::new(sidecar);
        let reading = GameSearchReader::new(Arc::clone(&text) as Arc<_>)
            .read(&text.frame())
            .expect("the screen");
        assert_eq!(reading.selected, Some(2));
        assert_eq!(reading.details, None);
    }

    #[test]
    fn a_panel_that_names_a_game_but_shows_no_field_is_no_details() {
        let mut sidecar = SidecarText::of(SELECTED);
        sidecar.lines.retain(|line| line.region.x < 1500);
        let mut name = sidecar.lines[0].clone();
        name.text = "Drawn 03".to_string();
        name.region.x = 1560;
        sidecar.lines.push(name);
        let text = Arc::new(sidecar);
        let reading = GameSearchReader::new(Arc::clone(&text) as Arc<_>)
            .read(&text.frame())
            .expect("the screen");
        assert_eq!(
            reading.details, None,
            "the name is not what the panel shows"
        );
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

    /// The sidecar's frame with the header's tab and heading gone: the modal answer hides them on the real prints.
    fn without_header(json: &str) -> SidecarText {
        let mut sidecar = SidecarText::of(json);
        sidecar.lines.retain(|line| {
            !matches!(
                line.text.as_str(),
                "Join Game" | "Players" | "Entrar" | "Jogadores"
            )
        });
        sidecar
    }

    fn alone(json: &str) -> Option<GameSearchReading> {
        let mut sidecar = without_header(json);
        // The real "no longer available" sentence, as the print shows it, in place of the drawn placed-screen phrase.
        for line in &mut sidecar.lines {
            if line.text == "Game does not exist" {
                line.text = "This game is no longer available to join.".to_string();
            }
        }
        let text = Arc::new(sidecar);
        let frame = text.frame();
        GameSearchReader::new(Arc::clone(&text) as Arc<_>).read(&frame)
    }

    #[test]
    fn a_named_answer_is_read_with_no_header_behind_it_and_it_has_no_rows() {
        for (json, outcome) in [
            (MISSING, JoinAnswer::DoesNotExist),
            (FULL, JoinAnswer::Full),
            (PT_FULL, JoinAnswer::Full),
        ] {
            let reading = alone(json).expect("the answer");
            assert_eq!(reading.answer, Some(outcome));
            assert!(reading.rows.is_empty() && reading.refused.is_empty());
            assert_eq!((reading.selected, reading.details), (None, None));
        }
    }

    #[test]
    fn another_message_or_a_misread_one_is_no_answer_without_the_header() {
        assert_eq!(alone(OTHER), None, "other needs the screen");
        assert_eq!(alone(BLURRED), None);
        assert_eq!(alone(ONLY_WORDS), None);
        assert_eq!(alone(LIST), None, "a list with no dialog");
    }

    #[test]
    fn a_dialog_with_no_header_is_looked_for_on_a_search_look_only_and_costs_one_read_more() {
        let text = Arc::new(without_header(FULL));
        let frame = text.frame();
        let reader = GameSearchReader::new(Arc::clone(&text) as Arc<_>);
        let per_look: Vec<(bool, usize)> = (0..4)
            .map(|_| (reader.read(&frame).is_some(), text.take()))
            .collect();
        assert_eq!(per_look, [(true, 2), (false, 0), (true, 2), (false, 0)]);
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

    /// The digit templates' rows as measured on the prints, for a test frame (the levels " .:-=+*#%@" as luminance).
    const DIGITS: [(u8, [&str; 9]); 3] = [
        (
            1,
            [
                ":#:", ".# ", ".# ", ".# ", ".# ", ".# ", ".# ", ".# ", ":#.",
            ],
        ),
        (
            3,
            [
                "#####", "-..+-", ". .* ", "..*- ", ".:=#-", "....#", "....#", "#:.-#", ":###.",
            ],
        ),
        (
            5,
            [
                ".###=", ":+ ..", "-- ..", "=##=.", ".. =+", "....#", ":...#", "#:.-*", ":###.",
            ],
        ),
    ];

    #[test]
    fn a_name_whose_count_is_a_digit_the_engine_does_not_read_gets_it_from_the_pixels() {
        // The list's rows without their count cells (as the real prints show them) and a digit painted at each row's count.
        let mut sidecar = SidecarText::of(LIST);
        sidecar.lines.retain(|line| {
            !(line.text.len() == 1 && line.text.bytes().all(|b| b.is_ascii_digit()))
        });
        let text = Arc::new(sidecar);
        let mut frame = text.frame();
        let column = game_search_region(GameSearchRegion::CountColumn, frame.width, frame.height)
            .expect("the count column");
        let names: Vec<Region> = text
            .lines
            .iter()
            .filter(|line| line.text.starts_with("Drawn"))
            .map(|line| line.region)
            .collect();
        assert_eq!(names.len(), 6);
        let order = [1_u8, 3, 5, 3, 1, 5];
        for (name, digit) in names.iter().zip(order) {
            let rows = DIGITS
                .iter()
                .find(|(d, _)| *d == digit)
                .map(|(_, r)| r)
                .expect("a digit");
            for (r, row) in rows.iter().enumerate() {
                for (c, ch) in row.bytes().enumerate() {
                    let level = b" .:-=+*#%@".iter().position(|l| *l == ch).unwrap_or(0);
                    let at = (((name.y + 1 + r as u32) * frame.width + column.x + 20 + c as u32)
                        * 4) as usize;
                    let value = u8::try_from(60 + level * 20).unwrap_or(255);
                    frame.pixels[at..at + 3].copy_from_slice(&[value, value, value]);
                }
            }
        }
        let reading = GameSearchReader::new(Arc::clone(&text) as Arc<_>)
            .read(&frame)
            .expect("the screen");
        let counts: Vec<Option<u8>> = reading.rows.iter().map(GameRow::players).collect();
        assert_eq!(counts, order.map(Some));
        assert!(reading.refused.is_empty());
        // A frame with no digit painted refuses every name (the count did not read).
        let blank = GameSearchReader::new(Arc::clone(&text) as Arc<_>)
            .read(&text.frame())
            .expect("the screen");
        assert!(blank.rows.is_empty());
        assert_eq!(blank.refused, [Refusal::Count; 6]);
    }

    #[test]
    fn the_row_between_the_two_bright_pixel_rows_of_a_frame_is_the_selected_one() {
        let text = Arc::new(SidecarText::of(LIST));
        let mut frame = text.frame();
        let column = game_search_region(GameSearchRegion::ListColumn, frame.width, frame.height)
            .expect("the list");
        let names: Vec<Region> = text
            .lines
            .iter()
            .filter(|line| line.text.starts_with("Drawn"))
            .map(|line| line.region)
            .collect();
        let paint = |y: u32, value: u8, frame: &mut Rgba| {
            for x in column.x..column.right() {
                let at = ((y * frame.width + x) * 4) as usize;
                frame.pixels[at..at + 3].copy_from_slice(&[value, value, value]);
            }
        };
        // A frame round the 4th name: a pixel row above it and one below it, as the prints draw it.
        let fourth = names[3];
        paint(fourth.y - 2, 250, &mut frame);
        paint(fourth.bottom() + 1, 250, &mut frame);
        let reading = GameSearchReader::new(Arc::clone(&text) as Arc<_>)
            .read(&frame)
            .expect("the screen");
        assert_eq!(reading.selected, Some(3));
        // A second frame round another name: two frames are ambiguous.
        let first = names[0];
        paint(first.y - 2, 250, &mut frame);
        paint(first.bottom() + 1, 250, &mut frame);
        let reading = GameSearchReader::new(Arc::clone(&text) as Arc<_>)
            .read(&frame)
            .expect("the screen");
        assert_eq!(reading.selected, None);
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
            .retain(|line| !(line.region.y == y && line.region.x > 1300));
        let text = Arc::new(sidecar);
        let reading = GameSearchReader::new(Arc::clone(&text) as Arc<_>)
            .read(&text.frame())
            .expect("the screen");
        // GSR-02 (the orchestrator, 2026-11-30): a row is read only when its name and its count both read; a name alone is refused.
        assert_eq!(reading.refused, [Refusal::Count]);
        assert_eq!(reading.rows.len(), 5);
        assert!(reading.rows.iter().all(|row| row.players().is_some()));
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

    // --- The OCR budget (GSR-09, NFR-02): the calls a look makes, pinned. A rise in any of them fails; raising a ceiling is a
    // decision in the phase's decisions.md, never an edit of these numbers. ---

    use crate::ports::FrameReader;
    use crate::screen_reader::ScreenReader;
    use d2rmm_agent_domain::language::LanguagePack;
    use d2rmm_agent_domain::presence::Screen;

    const BOTTOM_TEXT_ONLY: &str =
        include_str!("../../../fixtures/screens/bottom-text-only.png.json");

    /// The calls each of `looks` looks asked of the reader.
    fn calls_per_look(json: &str, looks: usize) -> Vec<usize> {
        let text = Arc::new(SidecarText::of(json));
        let frame = text.frame();
        let reader = GameSearchReader::new(Arc::clone(&text) as Arc<_>);
        (0..looks)
            .map(|_| {
                reader.read(&frame);
                text.take()
            })
            .collect()
    }

    #[test]
    fn a_frame_no_marker_places_costs_two_reads_on_a_search_look_and_none_on_a_resting_one() {
        // The header band, then the dialog's band: a modal answer hides the header, so it is looked for without the marker.
        assert_eq!(calls_per_look(BOTTOM_TEXT_ONLY, 6), [2, 0, 2, 0, 2, 0]);
        assert_eq!(calls_per_look(ONLY_WORDS, 4), [2, 0, 2, 0]);
    }

    #[test]
    fn on_top_of_the_existing_reader_an_unplaced_frame_costs_two_more_calls_every_second_look() {
        // The existing reader's own counts (reading_pins.rs): 7 on a search look, 5 on a resting one.
        let text = Arc::new(SidecarText::of(BOTTOM_TEXT_ONLY));
        let frame = text.frame();
        let screens = ScreenReader::new(
            Arc::clone(&text) as Arc<_>,
            Arc::new(LanguagePack::english()),
        );
        let game_search = GameSearchReader::new(Arc::clone(&text) as Arc<_>);
        let totals: Vec<usize> = (0..6)
            .map(|_| {
                assert_eq!(screens.read(&frame).screen, Screen::Unknown);
                game_search.read(&frame);
                text.take()
            })
            .collect();
        assert_eq!(totals, [9, 5, 9, 5, 9, 5]);
    }

    #[test]
    fn a_steady_look_at_the_list_costs_the_tracked_marker_the_list_and_the_dialogs_band() {
        // The first look searches the band; every later one reads the tracked box.
        assert_eq!(calls_per_look(LIST, 5), [3, 3, 3, 3, 3]);
    }

    #[test]
    fn a_steady_look_with_a_selected_game_adds_the_details_panel() {
        assert_eq!(calls_per_look(SELECTED, 5), [4, 4, 4, 4, 4]);
    }

    #[test]
    fn an_ambiguous_selection_does_not_pay_for_details() {
        assert_eq!(calls_per_look(AMBIGUOUS, 3), [3, 3, 3]);
    }

    #[test]
    fn a_look_with_the_dialog_adds_the_dialog_and_not_the_details() {
        for json in [MISSING, FULL, OTHER, PT_FULL, BLURRED] {
            assert_eq!(calls_per_look(json, 4), [3, 3, 3, 3]);
        }
    }

    #[test]
    fn an_unsupported_size_costs_no_call() {
        assert_eq!(calls_per_look(UNSUPPORTED, 4), [0, 0, 0, 0]);
    }

    /// A reader whose screen can be switched between looks.
    struct Switch(Mutex<Arc<SidecarText>>);

    impl Switch {
        fn show(&self, screen: &Arc<SidecarText>) {
            *self.0.lock().expect("the screen") = Arc::clone(screen);
        }

        fn now(&self) -> Arc<SidecarText> {
            Arc::clone(&self.0.lock().expect("the screen"))
        }
    }

    impl TextReader for Switch {
        fn read(
            &self,
            image: &Rgba,
            region: Region,
        ) -> Result<d2rmm_agent_domain::vision::ReadText, crate::ports::ReadError> {
            self.now().read(image, region)
        }

        fn read_lines(&self, image: &Rgba, region: Region) -> Vec<TextLine> {
            self.now().read_lines(image, region)
        }
    }

    #[test]
    fn a_marker_that_vanishes_is_looked_for_once_in_the_band_and_then_the_search_rests() {
        let list = Arc::new(SidecarText::of(LIST));
        let elsewhere = Arc::new(SidecarText::of(BOTTOM_TEXT_ONLY));
        let switch = Arc::new(Switch(Mutex::new(Arc::clone(&list))));
        let reader = GameSearchReader::new(Arc::clone(&switch) as Arc<_>);
        let frame = list.frame();
        let mut per_look = Vec::new();
        for look in 0..6 {
            if look == 2 {
                switch.show(&elsewhere);
            }
            let read = reader.read(&frame);
            per_look.push((read.is_some(), list.take() + elsewhere.take()));
        }
        // Found (band + list), tracked (box + list), then the box, the band and the dialog's band all miss, then rest, search
        // (band + dialog's band), rest.
        assert_eq!(
            per_look,
            [
                (true, 3),
                (true, 3),
                (false, 3),
                (false, 0),
                (false, 2),
                (false, 0)
            ]
        );
    }

    #[test]
    fn a_marker_in_a_client_of_another_size_is_searched_in_the_band_at_once() {
        let window = Arc::new(SidecarText::of(WINDOW));
        let fullscreen = Arc::new(SidecarText::of(FULLSCREEN));
        let switch = Arc::new(Switch(Mutex::new(Arc::clone(&window))));
        let reader = GameSearchReader::new(Arc::clone(&switch) as Arc<_>);
        assert!(reader.read(&window.frame()).is_some());
        window.take();
        switch.show(&fullscreen);
        assert!(reader.read(&fullscreen.frame()).is_some());
        assert_eq!(
            fullscreen.take(),
            3,
            "the band, the list and the dialog's band: the tracked box is for the old size"
        );
    }

    // --- The span (GSR-12): counts and fixed words, never a name ---

    type Fields = std::collections::BTreeMap<String, String>;

    #[derive(Default)]
    struct Spans {
        recorded: Mutex<Vec<(String, Fields)>>,
    }

    struct FieldWriter<'a>(&'a mut Fields);

    impl tracing::field::Visit for FieldWriter<'_> {
        fn record_u64(&mut self, field: &tracing::field::Field, value: u64) {
            self.0.insert(field.name().to_string(), value.to_string());
        }

        fn record_str(&mut self, field: &tracing::field::Field, value: &str) {
            self.0.insert(field.name().to_string(), value.to_string());
        }

        fn record_debug(&mut self, field: &tracing::field::Field, value: &dyn std::fmt::Debug) {
            self.0
                .insert(field.name().to_string(), format!("{value:?}"));
        }
    }

    impl tracing::Subscriber for Spans {
        fn enabled(&self, _metadata: &tracing::Metadata<'_>) -> bool {
            true
        }

        fn new_span(&self, attrs: &tracing::span::Attributes<'_>) -> tracing::Id {
            let mut fields = Fields::new();
            attrs.record(&mut FieldWriter(&mut fields));
            let mut recorded = self.recorded.lock().expect("the span lock");
            recorded.push((attrs.metadata().name().to_string(), fields));
            tracing::Id::from_u64(recorded.len() as u64)
        }

        fn record(&self, span: &tracing::Id, values: &tracing::span::Record<'_>) {
            let mut recorded = self.recorded.lock().expect("the span lock");
            let index = span.into_u64() as usize - 1;
            if let Some((_, fields)) = recorded.get_mut(index) {
                values.record(&mut FieldWriter(fields));
            }
        }

        fn record_follows_from(&self, _span: &tracing::Id, _follows: &tracing::Id) {}

        fn event(&self, _event: &tracing::Event<'_>) {}

        fn enter(&self, _span: &tracing::Id) {}

        fn exit(&self, _span: &tracing::Id) {}
    }

    fn spans_of(json: &str) -> Vec<Fields> {
        let spans = Arc::new(Spans::default());
        crate::test_interest::always();
        let _guard = tracing::subscriber::set_default(Arc::clone(&spans));
        tracing::callsite::rebuild_interest_cache();
        read(json);
        let recorded = spans.recorded.lock().expect("the span lock");
        recorded
            .iter()
            .filter(|(name, _)| name == "agent.vision.game_search")
            .map(|(_, fields)| fields.clone())
            .collect()
    }

    fn only(fields: &[(&str, &str)]) -> Vec<Fields> {
        vec![
            fields
                .iter()
                .map(|(key, value)| ((*key).to_string(), (*value).to_string()))
                .collect(),
        ]
    }

    #[test]
    fn the_span_of_a_look_says_the_screen_and_the_counts_and_no_name() {
        assert_eq!(
            spans_of(SELECTED),
            only(&[
                ("vision.screen", "game_search"),
                ("game_search.rows_read", "6"),
                ("game_search.rows_refused", "0"),
                ("game_search.reads", "4"),
                ("game_search.answer", "none"),
            ])
        );
        assert_eq!(
            spans_of(IMPOSSIBLE),
            only(&[
                ("vision.screen", "game_search"),
                ("game_search.rows_read", "5"),
                ("game_search.rows_refused", "1"),
                ("game_search.reads", "3"),
                ("game_search.answer", "none"),
            ])
        );
        assert_eq!(
            spans_of(FULL),
            only(&[
                ("vision.screen", "game_search"),
                ("game_search.rows_read", "6"),
                ("game_search.rows_refused", "0"),
                ("game_search.reads", "3"),
                ("game_search.answer", "full"),
            ])
        );
    }

    #[test]
    fn a_frame_that_is_not_the_screen_records_no_game_search_span_and_no_span_holds_a_name() {
        assert_eq!(spans_of(ONLY_WORDS), Vec::<Fields>::new());
        for json in [SELECTED, MISSING, COVERED, LOW_CONTRAST] {
            for fields in spans_of(json) {
                for (key, value) in fields {
                    assert!(!value.contains("Drawn"), "{key} holds a name: {value}");
                }
            }
        }
    }

    // --- The configuration (T15): configured words and list region over the built-in ones ---

    use d2rmm_agent_domain::remote_config::{Area, Phrases, Regions, Words};

    fn read_with_config(sidecar: SidecarText, config: &Effective) -> Option<GameSearchReading> {
        let text = Arc::new(sidecar);
        let frame = text.frame();
        GameSearchReader::new(text).read_with(&frame, config)
    }

    fn effective(regions: Regions, phrases: Phrases) -> Effective {
        Effective {
            regions,
            phrases,
            ..Effective::built_in()
        }
    }

    /// The window fixture with its header words changed, as a client whose words are not the built-in ones would draw them.
    fn with_header_words(tab: &str, heading: &str) -> SidecarText {
        let mut sidecar = SidecarText::of(WINDOW);
        for line in &mut sidecar.lines {
            match line.text.as_str() {
                "Join Game" => line.text = tab.to_string(),
                "Players" => line.text = heading.to_string(),
                _ => {}
            }
        }
        sidecar
    }

    #[test]
    fn configured_header_words_find_a_screen_the_built_in_words_miss() {
        assert_eq!(
            read_with_config(
                with_header_words("Find Games", "Headcount"),
                &Effective::built_in()
            ),
            None,
            "the built-in words do not match"
        );
        let configured = effective(
            Regions::default(),
            Phrases {
                en: Words {
                    game_search_tab: Some("Find Games".into()),
                    game_search_players: Some("Headcount".into()),
                    ..Words::default()
                },
                ..Phrases::default()
            },
        );
        let reading = read_with_config(with_header_words("Find Games", "Headcount"), &configured)
            .expect("the configured words match");
        assert_eq!(rows_of(&reading), drawn());
        // The built-in screen is still found under that configuration only through the configured words: it no longer says them.
        assert_eq!(read_with_config(SidecarText::of(WINDOW), &configured), None);
    }

    #[test]
    fn configured_answer_words_are_read_and_the_built_in_ones_then_are_another_answer() {
        let mut sidecar = SidecarText::of(FULL);
        for line in &mut sidecar.lines {
            if line.text == "Game is full" {
                line.text = "Room is crowded".to_string();
            }
        }
        let configured = effective(
            Regions::default(),
            Phrases {
                en: Words {
                    game_search_missing: Some("No such game".into()),
                    game_search_full: Some("Room is crowded".into()),
                    ..Words::default()
                },
                ..Phrases::default()
            },
        );
        let reading = read_with_config(sidecar, &configured).expect("the screen");
        assert_eq!(reading.answer, Some(JoinAnswer::Full));
    }

    #[test]
    fn configured_answers_too_close_to_tell_apart_are_ignored_and_the_built_in_ones_stand() {
        let configured = effective(
            Regions::default(),
            Phrases {
                en: Words {
                    game_search_missing: Some("Game is ful".into()),
                    ..Words::default()
                },
                ..Phrases::default()
            },
        );
        let reading = read_with_config(SidecarText::of(FULL), &configured).expect("the screen");
        assert_eq!(
            reading.answer,
            Some(JoinAnswer::Full),
            "a misconfigured pair cannot make full read as missing"
        );
        let missing = read_with_config(SidecarText::of(MISSING), &configured).expect("the screen");
        assert_eq!(missing.answer, Some(JoinAnswer::DoesNotExist));
    }

    fn list_region(x: f64, y: f64, width: f64, height: f64) -> Regions {
        Regions {
            game_search_list: Some(Area {
                x,
                y,
                width,
                height,
            }),
            ..Regions::default()
        }
    }

    #[test]
    fn a_smaller_configured_list_region_reads_only_the_rows_it_holds() {
        // The first three rows of the 1056 high drawn list sit at y 248, 275 and 302 (22 px high); the fourth at 329.
        let config = effective(list_region(0.6146, 0.228, 0.16, 0.088), Phrases::default());
        let reading = read_with_config(SidecarText::of(WINDOW), &config).expect("the screen");
        assert_eq!(rows_of(&reading), drawn()[..3].to_vec());
    }

    #[test]
    fn a_configured_list_region_that_reads_more_than_the_built_in_column_is_not_used() {
        let config = effective(list_region(0.0, 0.2, 1.0, 0.7), Phrases::default());
        let reading = read_with_config(SidecarText::of(WINDOW), &config).expect("the screen");
        assert_eq!(rows_of(&reading), drawn(), "the built-in column stands");
    }

    #[test]
    fn the_configured_list_region_does_not_change_the_calls_of_a_look() {
        let text = Arc::new(SidecarText::of(LIST));
        let frame = text.frame();
        let reader = GameSearchReader::new(Arc::clone(&text) as Arc<_>);
        let config = effective(list_region(0.6146, 0.228, 0.16, 0.088), Phrases::default());
        let counts: Vec<usize> = (0..3)
            .map(|_| {
                reader.read_with(&frame, &config);
                text.take()
            })
            .collect();
        assert_eq!(counts, [3, 3, 3]);
    }

    // --- Pinning tests for the survivors of the nightly mutation run 46737694385 (rule 14).

    fn read_sidecar(sidecar: SidecarText) -> Option<GameSearchReading> {
        let text = Arc::new(sidecar);
        let frame = text.frame();
        GameSearchReader::new(Arc::clone(&text) as Arc<_>).read(&frame)
    }

    fn drawn_line(text: &str, x: u32, y: u32, width: u32) -> TextLine {
        TextLine {
            text: text.to_string(),
            region: Region {
                x,
                y,
                width,
                height: 22,
            },
        }
    }

    #[test]
    fn a_selected_game_is_read_without_details_while_a_dialog_is_on_screen_by_its_button_or_by_its_message()
     {
        // The real "no longer available" sentence with no button: the answer alone shows the dialog.
        let mut sidecar = SidecarText::of(SELECTED);
        sidecar.lines.push(drawn_line(
            "This game is no longer available to join.",
            885,
            474,
            150,
        ));
        let reading = read_sidecar(sidecar).expect("the screen");
        assert_eq!(reading.answer, Some(JoinAnswer::DoesNotExist));
        assert_eq!(reading.selected, Some(2));
        assert_eq!(
            reading.details, None,
            "the message alone covers the details"
        );
        // The button with no message: the dialog is open and says nothing named.
        let mut sidecar = SidecarText::of(SELECTED);
        sidecar.lines.push(drawn_line("OK", 930, 549, 60));
        let reading = read_sidecar(sidecar).expect("the screen");
        assert_eq!(reading.selected, Some(2));
        assert_eq!(reading.details, None, "the button alone covers the details");
    }

    #[test]
    fn the_selected_rows_indented_name_is_read_inside_its_painted_frame() {
        let mut sidecar = SidecarText::of(LIST);
        let fourth = sidecar
            .lines
            .iter_mut()
            .find(|line| line.text == "Drawn 04")
            .expect("the 4th row");
        fourth.region.x += 14;
        let region = fourth.region;
        let text = Arc::new(sidecar);
        let mut frame = text.frame();
        let column = game_search_region(GameSearchRegion::ListColumn, frame.width, frame.height)
            .expect("the list");
        for y in [region.y - 2, region.bottom() + 1] {
            for x in column.x..column.right() {
                let at = ((y * frame.width + x) * 4) as usize;
                frame.pixels[at..at + 3].copy_from_slice(&[250, 250, 250]);
            }
        }
        let reading = GameSearchReader::new(Arc::clone(&text) as Arc<_>)
            .read(&frame)
            .expect("the screen");
        assert_eq!(reading.rows.len(), 6, "{:?}", reading.refused);
        assert_eq!(reading.selected, Some(3));
        assert!(reading.refused.is_empty());
    }

    #[test]
    fn a_row_is_selected_only_strictly_between_the_two_rows_of_its_frame() {
        let text = Arc::new(SidecarText::of(LIST));
        let names: Vec<Region> = text
            .lines
            .iter()
            .filter(|line| line.text.starts_with("Drawn"))
            .map(|line| line.region)
            .collect();
        let selected_with_frame = |top: u32, bottom: u32| {
            let mut frame = text.frame();
            let column =
                game_search_region(GameSearchRegion::ListColumn, frame.width, frame.height)
                    .expect("the list");
            for y in [top, bottom] {
                for x in column.x..column.right() {
                    let at = ((y * frame.width + x) * 4) as usize;
                    frame.pixels[at..at + 3].copy_from_slice(&[250, 250, 250]);
                }
            }
            GameSearchReader::new(Arc::clone(&text) as Arc<_>)
                .read(&frame)
                .expect("the screen")
                .selected
        };
        let third = names[2];
        let middle = third.middle_y();
        assert_eq!(selected_with_frame(middle - 12, middle + 12), Some(2));
        assert_eq!(
            selected_with_frame(middle, middle + 25),
            None,
            "the top is the middle"
        );
        assert_eq!(
            selected_with_frame(middle - 25, middle),
            None,
            "the bottom is the middle"
        );
    }

    #[test]
    fn a_pixel_row_lighter_than_three_medians_but_not_than_a_hundred_is_no_frame() {
        let text = Arc::new(SidecarText::of(LIST));
        let third = text
            .lines
            .iter()
            .find(|line| line.text == "Drawn 03")
            .expect("a row")
            .region;
        let selected_with = |value: u8| {
            let mut frame = text.frame();
            let column =
                game_search_region(GameSearchRegion::ListColumn, frame.width, frame.height)
                    .expect("the list");
            // A dark list (median 20), then the two pixel rows round the third name.
            for y in column.y..column.bottom().min(frame.height) {
                for x in column.x..column.right() {
                    let at = ((y * frame.width + x) * 4) as usize;
                    frame.pixels[at..at + 3].copy_from_slice(&[20, 20, 20]);
                }
            }
            for y in [third.y - 2, third.bottom() + 1] {
                for x in column.x..column.right() {
                    let at = ((y * frame.width + x) * 4) as usize;
                    frame.pixels[at..at + 3].copy_from_slice(&[value, value, value]);
                }
            }
            GameSearchReader::new(Arc::clone(&text) as Arc<_>)
                .read(&frame)
                .map(|reading| reading.selected)
        };
        assert_eq!(
            selected_with(130),
            Some(Some(2)),
            "130 is a frame's brightness"
        );
        assert_eq!(
            selected_with(90),
            Some(None),
            "90 is above 3 x 20 but not above 100"
        );
    }

    #[test]
    fn a_digit_that_reaches_three_pixels_below_the_row_is_still_read() {
        let mut sidecar = SidecarText::of(LIST);
        sidecar.lines.retain(|line| {
            !(line.text.len() == 1 && line.text.bytes().all(|b| b.is_ascii_digit()))
        });
        let text = Arc::new(sidecar);
        let mut frame = text.frame();
        let column = game_search_region(GameSearchRegion::CountColumn, frame.width, frame.height)
            .expect("the count column");
        let names: Vec<Region> = text
            .lines
            .iter()
            .filter(|line| line.text.starts_with("Drawn"))
            .map(|line| line.region)
            .collect();
        let rows = DIGITS
            .iter()
            .find(|(d, _)| *d == 3)
            .map(|(_, r)| r)
            .expect("a digit");
        // The digit's nine pixel rows end two pixels below the row's last one: the crop reaches three below it.
        let top = names[0].bottom() - 7;
        for (r, row) in rows.iter().enumerate() {
            for (c, ch) in row.bytes().enumerate() {
                let level = b" .:-=+*#%@".iter().position(|l| *l == ch).unwrap_or(0);
                let at = (((top + r as u32) * frame.width + column.x + 20 + c as u32) * 4) as usize;
                let value = u8::try_from(60 + level * 20).unwrap_or(255);
                frame.pixels[at..at + 3].copy_from_slice(&[value, value, value]);
            }
        }
        let reading = GameSearchReader::new(Arc::clone(&text) as Arc<_>)
            .read(&frame)
            .expect("the screen");
        assert_eq!(reading.rows.first().and_then(GameRow::players), Some(3));
    }

    /// A text source that answers from the sidecar of the screen the test last switched to (the same client size).
    struct Switching {
        screens: [Arc<SidecarText>; 2],
        current: std::sync::atomic::AtomicUsize,
    }

    impl TextReader for Switching {
        fn read(&self, image: &Rgba, region: Region) -> Result<ReadText, ReadError> {
            self.screens[self.current.load(Ordering::Relaxed)].read(image, region)
        }

        fn read_lines(&self, image: &Rgba, region: Region) -> Vec<TextLine> {
            self.screens[self.current.load(Ordering::Relaxed)].read_lines(image, region)
        }
    }

    #[test]
    fn a_reader_that_read_a_pt_br_screen_still_finds_an_english_one_and_the_other_way_round() {
        let screens = [
            Arc::new(SidecarText::of(PT_WINDOW)),
            Arc::new(SidecarText::of(WINDOW)),
        ];
        let frame = screens[0].frame();
        let source = Arc::new(Switching {
            screens,
            current: std::sync::atomic::AtomicUsize::new(0),
        });
        let reader = GameSearchReader::new(Arc::clone(&source) as Arc<_>);
        for screen in [0, 1, 0, 1] {
            source.current.store(screen, Ordering::Relaxed);
            let reading = reader.read(&frame).expect("the screen");
            assert_eq!(reading.rows.len(), 6, "screen {screen}");
        }
    }

    /// The `game_search.reads` of each span the reader opens over `looks` looks at one frame.
    fn reads_per_look(sidecar: SidecarText, looks: usize) -> Vec<String> {
        let spans = Arc::new(Spans::default());
        crate::test_interest::always();
        let _guard = tracing::subscriber::set_default(Arc::clone(&spans));
        tracing::callsite::rebuild_interest_cache();
        let text = Arc::new(sidecar);
        let frame = text.frame();
        let reader = GameSearchReader::new(Arc::clone(&text) as Arc<_>);
        for _ in 0..looks {
            reader.read(&frame);
        }
        let recorded = spans.recorded.lock().expect("the span lock");
        recorded
            .iter()
            .filter(|(name, _)| name == "agent.vision.game_search")
            .filter_map(|(_, fields)| fields.get("game_search.reads").cloned())
            .collect()
    }

    #[test]
    fn the_reads_a_span_records_are_those_of_its_own_look_and_not_the_readers_running_total() {
        assert_eq!(reads_per_look(SidecarText::of(LIST), 3), ["3", "3", "3"]);
        // A named answer with no header behind it: two reads on each search look (every second look), none on the others.
        let mut sidecar = without_header(MISSING);
        for line in &mut sidecar.lines {
            if line.text == "Game does not exist" {
                line.text = "This game is no longer available to join.".to_string();
            }
        }
        assert_eq!(reads_per_look(sidecar, 4), ["2", "2"]);
    }
}
