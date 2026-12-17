//! The game-search screen's reading rules (game-search-reading GSR-01 to GSR-05, GSR-10, GSR-12): what a row of the game list
//! is, what a join answer is, and when a reading is refused. Pure over text and boxes: no I/O, no clock, no OCR call (the
//! reader in core asks the engine; this module judges what came back). Rule 14: a reading module.
//!
//! **Zero wrong readings.** Every function here answers a value or a refusal. A row is a name and a count that both read
//! completely and agree across the engine's variants; an answer is one of three fixed outcomes or none. A text that is only
//! near a known phrase is never read as another: it is refused. **Nothing here keeps a game name in a message**: the types print
//! counts and fixed words only (GSR-12).

use std::fmt;

use crate::language::same_label;
use crate::remote_config::Words;
use crate::vision::{Region, TextLine};
use crate::vocabulary::{edit_distance, squash, threshold};

/// The most players a D2R game holds. A count above it, or zero, is impossible and refused (GSR-02).
pub const PLAYER_LIMIT: u8 = 8;

/// The longest game name a row may hold, in characters; a longer read is two cells run together, not a name (draft: the real
/// limit is measured on the prints).
pub const MAX_NAME_CHARS: usize = 24;

/// One game of the list: its name and how many players it holds. The name is another player's data: it prints nowhere, and the
/// value lives in memory for the look it was read in (ADR 040).
#[derive(Clone, PartialEq, Eq)]
pub struct GameRow {
    name: String,
    players: Option<u8>,
}

impl GameRow {
    /// A row whose name and count both read.
    pub fn new(name: String, players: u8) -> Self {
        Self {
            name,
            players: Some(players),
        }
    }

    /// A row whose name read and whose count did not: the prints show the count as a lone digit the engine does not always
    /// read as a line of its own, so a row may be a name alone (game-search-reading T16).
    pub fn named(name: String) -> Self {
        Self {
            name,
            players: None,
        }
    }

    pub fn name(&self) -> &str {
        &self.name
    }

    /// The count, when it was read.
    pub fn players(&self) -> Option<u8> {
        self.players
    }
}

impl fmt::Debug for GameRow {
    /// The count only: a name never reaches a log or a failure message (GSR-12).
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self.players {
            Some(players) => write!(f, "GameRow({players}/{PLAYER_LIMIT})"),
            None => write!(f, "GameRow(?/{PLAYER_LIMIT})"),
        }
    }
}

/// Why a row was refused. Each has a fixed word: the only thing a span or a diagnostic carries about a refusal.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refusal {
    /// The name cell is empty.
    Name,
    /// The count is a number the game cannot show (zero, or above the limit).
    Count,
    /// A cell is missing or has a shape the screen never draws (a count that is not `n/8`, a name too long).
    Shape,
    /// A third mark on the row beyond the name and the count: a password mark, until the prints say what one looks like
    /// (GSR-10: refused whole).
    Extra,
    /// The row touches the edge of the list: it is cut, so it is not read.
    Edge,
    /// Two readings of the same row disagree.
    Disagree,
}

impl Refusal {
    pub fn word(self) -> &'static str {
        match self {
            Refusal::Name => "name",
            Refusal::Count => "count",
            Refusal::Shape => "shape",
            Refusal::Extra => "extra",
            Refusal::Edge => "edge",
            Refusal::Disagree => "disagree",
        }
    }
}

/// The game's answer to a join attempt, as an outcome. Never text (GSR-04).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum JoinAnswer {
    DoesNotExist,
    Full,
    Other,
}

impl JoinAnswer {
    pub fn word(self) -> &'static str {
        match self {
            JoinAnswer::DoesNotExist => "missing",
            JoinAnswer::Full => "full",
            JoinAnswer::Other => "other",
        }
    }
}

/// The words of the screen in one client language (GSR-07). Draft until the prints settle them (design.md: the pack files
/// cannot carry them without editing the language pack module, which needs the real-print proof, so they are data here).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct GameSearchWords<'a> {
    /// The tab of the screen in the lobby's tab strip.
    pub tab: &'a str,
    /// The heading of the player-count column.
    pub players_heading: &'a str,
    /// The dialog's button: the dialog is there while this word is.
    pub dialog_ok: &'a str,
    /// The dialog's message when the game does not exist.
    pub answer_missing: &'a str,
    /// The dialog's message when the game is full.
    pub answer_full: &'a str,
    /// The part of the "does not exist" message that is its own, looked for inside a longer sentence when no screen stands behind
    /// the dialog. Not configurable: it is what the prints show, and a remote word cannot widen it.
    pub alone_missing: &'a [&'a str],
    /// The same for the full message.
    pub alone_full: &'a [&'a str],
    /// The labels of the fields the details panel shows for a selected game, one per field (the prints: Elapsed Time, Level
    /// Restrictions, Item Spacing, Description). The panel is empty when no game is selected, so a panel that shows two of them is
    /// filled. Not configurable remotely.
    pub detail_labels: &'a [&'a str],
}

impl GameSearchWords<'static> {
    /// These built-in words with the configured ones where the configuration has some (T15, GSR-07). A configured word that
    /// would make a wrong reading possible is ignored, so the built-in one stands (zero wrong readings). "Reads alike" is the
    /// reading's own distance rule (`reads_alike`: the edit distance of the compared forms is at most the larger threshold), so
    /// a misread of one word can never be the other:
    /// - the two answers, when they read alike or either has too few letters, come back to the built-in pair together;
    /// - the tab and the heading, when they read alike, come back to the built-in pair together, so one line cannot be both;
    /// - the dialog's button, when it reads alike either answer, comes back to the built-in button.
    #[must_use]
    pub fn configured<'a>(&self, words: &'a Words) -> GameSearchWords<'a> {
        let pick = |own: &'static str, set: &'a Option<String>| -> &'a str {
            set.as_deref().unwrap_or(own)
        };
        let mut chosen = GameSearchWords {
            tab: pick(self.tab, &words.game_search_tab),
            players_heading: pick(self.players_heading, &words.game_search_players),
            dialog_ok: pick(self.dialog_ok, &words.game_search_ok),
            answer_missing: pick(self.answer_missing, &words.game_search_missing),
            answer_full: pick(self.answer_full, &words.game_search_full),
            alone_missing: self.alone_missing,
            alone_full: self.alone_full,
            detail_labels: self.detail_labels,
        };
        if !apart(chosen.answer_missing, chosen.answer_full) {
            chosen.answer_missing = self.answer_missing;
            chosen.answer_full = self.answer_full;
        }
        if reads_alike(chosen.tab, chosen.players_heading) {
            chosen.tab = self.tab;
            chosen.players_heading = self.players_heading;
        }
        if reads_alike(chosen.dialog_ok, chosen.answer_missing)
            || reads_alike(chosen.dialog_ok, chosen.answer_full)
        {
            chosen.dialog_ok = self.dialog_ok;
        }
        chosen
    }
}

/// Whether a misread of one phrase could be the other: the edit distance of their compared forms is at most the larger of the
/// two thresholds (the reading's own, `vocabulary::threshold`). A distance equal to the threshold is alike.
fn reads_alike(a: &str, b: &str) -> bool {
    let (a, b) = (squash(a), squash(b));
    let distance = edit_distance(&a, &b);
    distance <= threshold(a.chars().count()).max(threshold(b.chars().count()))
}

/// Whether two answer phrases are far enough apart: each has letters to compare (`MIN_MESSAGE_LETTERS`) and they do not read
/// alike.
fn apart(a: &str, b: &str) -> bool {
    squash(a).chars().count() >= MIN_MESSAGE_LETTERS
        && squash(b).chars().count() >= MIN_MESSAGE_LETTERS
        && !reads_alike(a, b)
}

pub const ENGLISH: GameSearchWords<'static> = GameSearchWords {
    tab: "Join Game",
    players_heading: "Players",
    dialog_ok: "OK",
    answer_missing: "Game does not exist",
    answer_full: "Game is full",
    alone_missing: &["no longer available", "please try joining"],
    alone_full: &["is full"],
    detail_labels: &[
        "elapsed time",
        "level restrictions",
        "item spacing",
        "description",
    ],
};

pub const PORTUGUESE: GameSearchWords<'static> = GameSearchWords {
    tab: "Entrar",
    players_heading: "Jogadores",
    dialog_ok: "OK",
    answer_missing: "O jogo não existe",
    answer_full: "O jogo está cheio",
    alone_missing: &["mais disponível", "tente entrar"],
    alone_full: &["está cheio"],
    detail_labels: &[
        "tempo decorrido",
        "restrições de nível",
        "espaçamento de itens",
        "descrição",
    ],
};

/// The count a cell shows: `n/8`, with `n` from 1 to the limit. A zero or an `n` above the limit is `Count` (impossible); any
/// other shape is `Shape`.
pub fn parse_count(text: &str) -> Result<u8, Refusal> {
    let compact: String = text.chars().filter(|c| !c.is_whitespace()).collect();
    // The prints draw the count as a lone digit; `n/8` is accepted as the screen's other form.
    let players = match compact.split_once('/') {
        Some((players, limit)) if limit == PLAYER_LIMIT.to_string() => players,
        Some(_) => return Err(Refusal::Shape),
        None => compact.as_str(),
    };
    if players.is_empty() || players.len() > 2 || !players.bytes().all(|b| b.is_ascii_digit()) {
        return Err(Refusal::Shape);
    }
    match players.parse::<u8>() {
        Ok(count) if (1..=PLAYER_LIMIT).contains(&count) => Ok(count),
        _ => Err(Refusal::Count),
    }
}

/// A row from its name cell alone, when the count was not read as a line: the name must read completely and be a name, not a
/// lone number.
pub fn parse_name(name: &str) -> Result<GameRow, Refusal> {
    let name = collapse(name);
    if name.is_empty() {
        return Err(Refusal::Name);
    }
    if name.chars().count() > MAX_NAME_CHARS || name.chars().all(|c| c.is_ascii_digit() || c == '/')
    {
        return Err(Refusal::Shape);
    }
    Ok(GameRow::named(name))
}

/// The whitespace of a read name collapsed to single spaces.
fn collapse(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

// --- The count read by its pixels (game-search-reading T16, stage 4, ADR 010: the agent reads pixels) ---
//
// The count of a row is a lone digit of 5 to 7 by 9 pixels that the engine reads as text on none of the prints. It is read by its
// shape: the nine rows of each digit below were measured on the maintainer's prints (the crop of the count cell printed as
// characters by `ocr-check`, 2026-11-30, one character per pixel from dark to light in " .:-=+*#%@"); the digit has the same size
// at 1920x1045 and 1920x1080. No print is committed: these are the shapes of seven digits. The digit 8 was on no print: it has no
// template, so a row that shows one is refused, never read as another digit.

const DIGIT_LEVELS: &[u8] = b" .:-=+*#%@";

/// The rows of each digit's template, from the prints.
const DIGIT_TEMPLATES: [(u8, [&str; 9]); 7] = [
    (
        1,
        [
            ":#:", ".# ", ".# ", ".# ", ".# ", ".# ", ".# ", ".# ", ":#.",
        ],
    ),
    (
        2,
        [
            "..=#=.", ".*-.=*", ".#  .#", ".. ..#", "....*-", "...++ ", "..++  ", ".=#...",
            ":#####",
        ],
    ),
    (
        3,
        [
            "#####", "-..+-", ". .* ", "..*- ", ".:=#-", "....#", "....#", "#:.-#", ":###.",
        ],
    ),
    (
        4,
        [
            "....-..", "....% .", "...#% .", "..++% .", ".-+.% .", ".%..% :", "#%%%%%-", ".   %  ",
            "...-% .",
        ],
    ),
    (
        5,
        [
            ".###=", ":+ ..", "-- ..", "=##=.", ".. =+", "....#", ":...#", "#:.-*", ":###.",
        ],
    ),
    (
        6,
        [
            "..-#.", "..%: ", ".-# .", ".%- .", "=%%#:", "%: :%", "%  .%", "%:.-%", ":%%%.",
        ],
    ),
    (
        7,
        [
            ":#####-", "..  :# ", "....-* ", "....#: ", "....#  ", "...== .", "...#. .", "..:* ..",
            "..#: ..",
        ],
    ),
];

/// The least correlation a template must reach to be the digit, and the least it must lead the second digit by.
const DIGIT_MIN_SCORE: f64 = 0.80;
const DIGIT_MARGIN: f64 = 0.08;

fn template_grid(rows: &[&str; 9]) -> Vec<Vec<f64>> {
    rows.iter()
        .map(|row| {
            row.bytes()
                .map(|c| {
                    f64::from(
                        u8::try_from(
                            DIGIT_LEVELS
                                .iter()
                                .position(|level| *level == c)
                                .unwrap_or(0),
                        )
                        .unwrap_or(0),
                    )
                })
                .collect()
        })
        .collect()
}

/// The best normalised cross-correlation of `template` with any window of `cell` (rows of luminance 0 to 255): 1 for a copy up to
/// brightness and contrast, near 0 for an unrelated shape.
fn best_correlation(cell: &[Vec<f64>], template: &[Vec<f64>]) -> f64 {
    let (t_height, t_width) = (template.len(), template[0].len());
    let (height, width) = (cell.len(), cell.first().map_or(0, Vec::len));
    if height < t_height || width < t_width {
        return 0.0;
    }
    let count = (t_height * t_width) as f64;
    let t_mean = template.iter().flatten().sum::<f64>() / count;
    let t_var: f64 = template
        .iter()
        .flatten()
        .map(|v| (v - t_mean).powi(2))
        .sum();
    let mut best = 0.0_f64;
    for oy in 0..=height - t_height {
        for ox in 0..=width - t_width {
            let mut sum = 0.0;
            for row in &cell[oy..oy + t_height] {
                sum += row[ox..ox + t_width].iter().sum::<f64>();
            }
            let mean = sum / count;
            let (mut dot, mut var) = (0.0, 0.0);
            for (r, t_row) in template.iter().enumerate() {
                for (c, t) in t_row.iter().enumerate() {
                    let v = cell[oy + r][ox + c] - mean;
                    dot += v * (t - t_mean);
                    var += v * v;
                }
            }
            if var > 0.0 && t_var > 0.0 {
                best = best.max(dot / (var * t_var).sqrt());
            }
        }
    }
    best
}

/// The digit a crop of the count cell shows (rows of luminance 0 to 255, the cell's whole width): the template that fits best,
/// when it fits well (`DIGIT_MIN_SCORE`) and clearly better than the next one (`DIGIT_MARGIN`); otherwise `Count`, a refusal.
pub fn read_digit(cell: &[Vec<u8>]) -> Result<u8, Refusal> {
    let grid: Vec<Vec<f64>> = cell
        .iter()
        .map(|row| row.iter().map(|v| f64::from(*v)).collect())
        .collect();
    let mut scores: Vec<(u8, f64)> = DIGIT_TEMPLATES
        .iter()
        .map(|(digit, rows)| (*digit, best_correlation(&grid, &template_grid(rows))))
        .collect();
    scores.sort_by(|a, b| b.1.total_cmp(&a.1));
    match scores.as_slice() {
        [(digit, best), (_, second), ..]
            if *best >= DIGIT_MIN_SCORE && best - second >= DIGIT_MARGIN =>
        {
            Ok(*digit)
        }
        _ => Err(Refusal::Count),
    }
}

/// Luminance of an `Rgba` pixel (0 to 255).
pub fn luma_of(red: u8, green: u8, blue: u8) -> u8 {
    u8::try_from((u32::from(red) * 299 + u32::from(green) * 587 + u32::from(blue) * 114) / 1000)
        .unwrap_or(u8::MAX)
}

// --- The selected row's frame (game-search-reading T16, stage 5) ---
//
// On the prints the selected row is drawn with a frame of two pixel rows far lighter than anything else of the list: one above the
// row and one below it, 25 px apart at 1920x1045 and 26 at 1920x1080, mean luminance 164 to 171 across the list against a median of
// 21 to 35 (the `gs bright` lines of `ocr-check`, 2026-11-30). The list's own bottom border is lighter than the median too, but only
// to 56 to 86, and no unselected print has a row above 66.

/// The least mean luminance of a pixel row of the list to be part of a frame, and how many times the median it must be.
const FRAME_LUMA: u32 = 100;
const FRAME_FACTOR: u32 = 3;
/// The distance between a frame's two pixel rows, in pixels of the reference client (scaled by the client's height): 25 and 26
/// measured, with room for the engine's cut.
const FRAME_SPAN: (u32, u32) = (18, 34);

/// The frames of the list: the pairs `(top, bottom)` of rows of `profile` (the mean luminance of each pixel row of the list, from
/// row `first`) that are far lighter than the median and a frame's span apart, for a client `height` high. A bright row beside
/// another (a thick line) counts as one, at its first row.
pub fn selection_frames(profile: &[u32], first: u32, height: u32) -> Vec<(u32, u32)> {
    if profile.is_empty() {
        return Vec::new();
    }
    let mut sorted = profile.to_vec();
    sorted.sort_unstable();
    let median = sorted[sorted.len() / 2];
    let bright = |luma: u32| luma > FRAME_LUMA && luma > median * FRAME_FACTOR;
    let mut lines: Vec<u32> = Vec::new();
    let mut previous_bright = false;
    for (at, luma) in profile.iter().enumerate() {
        let is_bright = bright(*luma);
        if is_bright && !previous_bright {
            lines.push(first + u32::try_from(at).unwrap_or(u32::MAX));
        }
        previous_bright = is_bright;
    }
    let scale = f64::from(height) / 1033.0;
    let near = (f64::from(FRAME_SPAN.0) * scale).floor() as u32;
    let far = (f64::from(FRAME_SPAN.1) * scale).ceil() as u32;
    let mut frames = Vec::new();
    for (index, top) in lines.iter().enumerate() {
        for bottom in &lines[index + 1..] {
            if (near..=far).contains(&(bottom - top)) {
                frames.push((*top, *bottom));
            }
        }
    }
    frames
}

/// A row from its two cells. Both must read completely.
pub fn parse_row(name: &str, count: &str) -> Result<GameRow, Refusal> {
    let name = collapse(name);
    if name.is_empty() {
        return Err(Refusal::Name);
    }
    if name.chars().count() > MAX_NAME_CHARS {
        return Err(Refusal::Shape);
    }
    let players = parse_count(count)?;
    Ok(GameRow::new(name, players))
}

/// One row of the list as the lines showed it: where it sits and what it came to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReadRow {
    pub region: Region,
    pub result: Result<GameRow, Refusal>,
}

/// What the list column's lines came to in one reading.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct ColumnRead {
    pub rows: Vec<ReadRow>,
    /// A line sits off the list's grid (a popup over the list): nothing of this reading is a row (GSR-05).
    pub covered: bool,
}

/// A line with this many letters or digits, or fewer, is a mark and not a name.
const TINY_LINE: usize = 2;

fn centre_in(area: Region, region: Region) -> bool {
    let x = region.middle_x();
    let y = region.middle_y();
    area.x <= x && x < area.right() && area.y <= y && y < area.bottom()
}

/// How much of the shorter of two vertical extents they share, in pixels (zero when apart).
fn overlap(a: Region, b: Region) -> u32 {
    a.bottom().min(b.bottom()).saturating_sub(a.y.max(b.y))
}

fn on_one_row(group: Region, line: Region) -> bool {
    overlap(group, line) * 2 > group.height.min(line.height)
}

fn union(a: Region, b: Region) -> Region {
    let x = a.x.min(b.x);
    let y = a.y.min(b.y);
    Region {
        x,
        y,
        width: a.right().max(b.right()) - x,
        height: a.bottom().max(b.bottom()) - y,
    }
}

fn touches_edge(line: Region, column: Region) -> bool {
    line.x <= column.x
        || line.right() >= column.right()
        || line.y <= column.y
        || line.bottom() >= column.bottom()
}

/// The rows the lines of one reading of the list column make. `exclude` is the dialog's area while the dialog is on screen: its
/// lines are not rows. Lines on one baseline are one row: the left cell is the name, the right one the count; a row with one
/// cell is `Shape`, with a third mark `Extra`, one cut by the column's edge `Edge`. The name cells of a list share a left edge
/// (`tolerance` pixels apart at most): a line that does not means something is drawn over the list, and the whole reading is
/// `covered` (GSR-05).
pub fn read_rows(
    lines: &[TextLine],
    column: Region,
    exclude: Option<Region>,
    tolerance: u32,
    fragment: u32,
    framed: Option<(u32, u32)>,
) -> ColumnRead {
    let mut kept: Vec<&TextLine> = lines
        .iter()
        .filter(|line| !line.text.trim().is_empty())
        .filter(|line| exclude.is_none_or(|area| !centre_in(area, line.region)))
        .collect();
    kept.sort_by_key(|line| (line.region.y, line.region.x));
    let mut groups: Vec<(Region, Vec<&TextLine>)> = Vec::new();
    for line in kept {
        match groups.last_mut() {
            Some((band, members)) if on_one_row(*band, line.region) => {
                *band = union(*band, line.region);
                members.push(line);
            }
            _ => groups.push((line.region, vec![line])),
        }
    }
    for (_, members) in &mut groups {
        members.sort_by_key(|line| line.region.x);
    }
    // A row of marks only (one or two letters or digits: the rest of a name the engine cut, a count read without its name) is no
    // row and covers nothing.
    groups.retain(|(_, members)| {
        members
            .iter()
            .any(|line| line.text.chars().filter(|c| c.is_alphanumeric()).count() > TINY_LINE)
    });
    // The selected row's name sits about 14 px to the right of the grid on the prints (its frame is drawn round it): a row between
    // the two bright pixel rows of the one frame of the list is exempt from the grid, never a cover and never a cut name.
    let is_framed = |region: Region| {
        framed.is_some_and(|(top, bottom)| top < region.middle_y() && region.middle_y() < bottom)
    };
    let lefts: Vec<u32> = groups
        .iter()
        .filter(|(region, _)| !is_framed(*region))
        .filter_map(|(_, members)| members.first().map(|line| line.region.x))
        .collect();
    let grid = grid_x(&lefts);
    // A line that starts a little to the right of the grid is the rest of a name the engine cut (`fragment` px at most): its row is
    // refused, the list is not covered. A line farther right, or to the left, is something drawn over the list.
    let cut = |left: u32, grid: u32| left > grid + tolerance && left <= grid + fragment;
    let covered = grid.is_some_and(|grid| {
        lefts
            .iter()
            .any(|left| left.abs_diff(grid) > tolerance && !cut(*left, grid))
    });
    if covered {
        return ColumnRead {
            rows: Vec::new(),
            covered: true,
        };
    }
    let rows = groups
        .into_iter()
        .map(|(region, members)| {
            let result = if members.iter().any(|line| touches_edge(line.region, column)) {
                Err(Refusal::Edge)
            } else if !is_framed(region)
                && grid.is_some_and(|grid| {
                    members
                        .first()
                        .is_some_and(|first| cut(first.region.x, grid))
                })
            {
                Err(Refusal::Shape)
            } else {
                match members.as_slice() {
                    [name] => parse_name(&name.text),
                    [name, count] => parse_row(&name.text, &count.text),
                    _ => Err(Refusal::Extra),
                }
            };
            ReadRow { region, result }
        })
        .collect();
    ColumnRead {
        rows,
        covered: false,
    }
}

/// The left edge most name cells share: the most common one, the smallest on a tie.
fn grid_x(lefts: &[u32]) -> Option<u32> {
    lefts.iter().copied().max_by_key(|left| {
        let count = lefts.iter().filter(|other| *other == left).count();
        (count, std::cmp::Reverse(*left))
    })
}

/// The rows the variants of the engine's reading agree on. The engine reads a small-caps name a little differently in each
/// variant, so a row's name is the one **most** variants read: a name read by one variant alone is read when no other variant
/// read a different one; of several different names, one read by two variants or more and by strictly more than any other is
/// the name, and otherwise the row is `Disagree`. A count is kept only when every variant that read one agrees with it. A row no
/// variant read is refused with the first reason. The list is covered when every variant of it is: one variant that sees an
/// off-grid line is a noisy reading, not a popup over the list.
pub fn agree(reads: Vec<ColumnRead>) -> ColumnRead {
    if !reads.is_empty() && reads.iter().all(|read| read.covered) {
        return ColumnRead {
            rows: Vec::new(),
            covered: true,
        };
    }
    let mut merged: Vec<(Region, Vec<Result<GameRow, Refusal>>)> = Vec::new();
    for read in reads.into_iter().filter(|read| !read.covered) {
        for row in read.rows {
            match merged
                .iter_mut()
                .find(|(region, _)| on_one_row(*region, row.region))
            {
                Some((_, results)) => results.push(row.result),
                None => merged.push((row.region, vec![row.result])),
            }
        }
    }
    merged.sort_by_key(|(region, _)| region.y);
    let rows = merged
        .into_iter()
        .map(|(region, results)| {
            let read: Vec<&GameRow> = results
                .iter()
                .filter_map(|result| result.as_ref().ok())
                .collect();
            let result = match most_read_name(&read) {
                Err(Refusal::Shape) if read.is_empty() => Err(results
                    .first()
                    .and_then(|result| result.as_ref().err().copied())
                    .unwrap_or(Refusal::Shape)),
                Err(reason) => Err(reason),
                Ok(name) => {
                    let counts: Vec<u8> = read
                        .iter()
                        .filter(|row| row.name() == name)
                        .filter_map(|row| row.players())
                        .collect();
                    Ok(match counts.split_first() {
                        Some((first, rest)) if rest.iter().all(|other| other == first) => {
                            GameRow::new(name.to_string(), *first)
                        }
                        _ => GameRow::named(name.to_string()),
                    })
                }
            };
            ReadRow { region, result }
        })
        .collect();
    ColumnRead {
        rows,
        covered: false,
    }
}

/// The name most of the variants read: the only one, or one read at least twice and strictly more often than any other.
/// `Shape` with nothing read, `Disagree` when no name wins.
fn most_read_name<'a>(read: &[&'a GameRow]) -> Result<&'a str, Refusal> {
    let mut votes: Vec<(&str, usize)> = Vec::new();
    for row in read {
        match votes.iter_mut().find(|(name, _)| *name == row.name()) {
            Some((_, count)) => *count += 1,
            None => votes.push((row.name(), 1)),
        }
    }
    votes.sort_by_key(|(_, count)| std::cmp::Reverse(*count));
    match votes.as_slice() {
        [] => Err(Refusal::Shape),
        [(name, _)] => Ok(name),
        [(name, top), (_, second), ..] if *top >= 2 && top > second => Ok(name),
        _ => Err(Refusal::Disagree),
    }
}

/// The letters a header line may hold beyond the word it carries: the engine reads the frame around a tab or a heading as
/// stray marks (the real prints give 13 characters for the 8 letters of "Join Game"), and a line this much longer is another text.
const HEADER_JUNK: usize = 6;

/// The comparison form of a header word: the glyphs the game draws for the letter O (`ɵ`, `⊖`, `Θ`, zero) read as `O`, and the
/// ones it draws for `J` and `I` (`|`, `J`, `j`) as `I`, since the engine cannot tell them apart in the small-caps font. Only the
/// game-search matcher folds this way; the other screens' words are compared as they were.
fn header_form(text: &str) -> String {
    let folded: String = text
        .chars()
        .map(|c| match c {
            'ɵ' | 'Ɵ' | '⊖' | 'Θ' | 'θ' => 'O',
            '|' | 'J' | 'j' => 'I',
            other => other,
        })
        .collect();
    squash(&folded)
}

/// Whether a header line carries the word: the line is the word, or the word with at most `HEADER_JUNK` stray letters around
/// it, within the word's own threshold (`vocabulary::threshold`) in some stretch of the line of the word's length, one less or
/// one more.
fn carries(read: &str, word: &str) -> bool {
    carries_within(
        read,
        word,
        threshold(header_form(word).chars().count()),
        HEADER_JUNK,
    )
}

/// The fewest edits between the word and any stretch of the read of the word's length, one less or one more: how near the read
/// is to carrying the word. `None` when the word or the read has no letter, or the read is shorter than every stretch.
pub fn phrase_distance(read: &str, word: &str) -> Option<usize> {
    let read: Vec<char> = header_form(read).chars().collect();
    let word = header_form(word);
    let length = word.chars().count();
    if length == 0 || read.is_empty() {
        return None;
    }
    (length.saturating_sub(1).max(1)..=length + 1)
        .filter(|size| *size <= read.len())
        .flat_map(|size| {
            read.windows(size)
                .map(|stretch| stretch.iter().collect::<String>())
                .collect::<Vec<_>>()
        })
        .map(|stretch| edit_distance(&stretch, &word))
        .min()
}

/// `carries` with the edits and the stray letters allowed given: an answer's phrase allows one edit at most, whatever the
/// vocabulary's threshold is, and sits inside a sentence of up to `ALONE_SENTENCE` letters.
fn carries_within(read: &str, word: &str, allowed: usize, junk: usize) -> bool {
    let length = header_form(word).chars().count();
    let letters = header_form(read).chars().count();
    if length == 0 || letters > length + junk || letters + 1 < length {
        return false;
    }
    phrase_distance(read, word).is_some_and(|distance| distance <= allowed)
}

/// Where the screen's header marker sits in a variant's lines: the tab's word and the count column's heading, each on its own
/// line (a line that carries both words is neither), in any of the variants. One without the other is not the screen (GSR-01).
/// The heading nearest the top is the one used: the right-hand panel repeats the word as a tab below the list's heading.
pub fn find_marker(words: &GameSearchWords, variants: &[Vec<TextLine>]) -> Option<Region> {
    let heading_edits = threshold(header_form(words.players_heading).chars().count());
    let is_tab = |line: &TextLine| {
        carries(&line.text, words.tab) && !carries(&line.text, words.players_heading)
    };
    let is_near = |line: &TextLine| {
        !carries(&line.text, words.tab)
            && carries_within(
                &line.text,
                words.players_heading,
                heading_edits + 1,
                HEADER_JUNK,
            )
    };
    let is_wide = |line: &TextLine| {
        !carries(&line.text, words.tab)
            && carries_within(
                &line.text,
                words.players_heading,
                heading_edits + 2,
                HEADER_JUNK,
            )
    };
    let per_variant = variants.iter().find_map(|lines| {
        let tab = lines.iter().find(|line| is_tab(line))?;
        let near: Vec<&TextLine> = lines.iter().filter(|line| is_near(line)).collect();
        // One line within the word's threshold is the heading; a line one edit further is only one of two that agree: the list's
        // heading and the right-hand panel's tab both read the word, and on a print the small-caps font garbles them alike.
        let sure = near
            .iter()
            .any(|line| carries(&line.text, words.players_heading));
        if !sure && distinct_places(&near) < 2 {
            return None;
        }
        let heading = near.iter().min_by_key(|line| line.region.y)?;
        Some(union(tab.region, heading.region))
    });
    per_variant.or_else(|| {
        // The garbled heading is not always read on both places in one variant: two places that agree across the variants do.
        let tab = variants.iter().flatten().find(|line| is_tab(line))?;
        let near: Vec<&TextLine> = variants
            .iter()
            .flatten()
            .filter(|line| is_near(line))
            .collect();
        if distinct_places(&near) >= 2 {
            let heading = near.iter().min_by_key(|line| line.region.y)?;
            return Some(union(tab.region, heading.region));
        }
        // One place the engine reads in two variants or more, within two edits beyond the threshold, is the heading too: the
        // same garbled stretch twice at one place is not chance.
        let wide: Vec<(usize, &TextLine)> = variants
            .iter()
            .enumerate()
            .flat_map(|(index, lines)| {
                lines
                    .iter()
                    .filter(|line| is_wide(line))
                    .map(move |line| (index, line))
            })
            .collect();
        let agreed = wide.iter().find(|(index, line)| {
            wide.iter().any(|(other, candidate)| {
                other != index && same_place(line.region, candidate.region)
            })
        })?;
        Some(union(tab.region, agreed.1.region))
    })
}

/// Whether two boxes are one place: their centres are less than `PLACE_APART` away in both directions.
fn same_place(a: Region, b: Region) -> bool {
    a.middle_x().abs_diff(b.middle_x()) < PLACE_APART
        && a.middle_y().abs_diff(b.middle_y()) < PLACE_APART
}

/// How many separate places the lines sit at: centres at least `PLACE_APART` pixels away from every earlier one in x or y.
fn distinct_places(lines: &[&TextLine]) -> usize {
    let mut places: Vec<(u32, u32)> = Vec::new();
    for line in lines {
        let centre = (
            line.region.x + line.region.width / 2,
            line.region.y + line.region.height / 2,
        );
        if places.iter().all(|place| {
            place.0.abs_diff(centre.0) >= PLACE_APART || place.1.abs_diff(centre.1) >= PLACE_APART
        }) {
            places.push(centre);
        }
    }
    places.len()
}

/// How far apart two centres are to be two places and not one line read twice.
const PLACE_APART: u32 = 40;

/// Whether the dialog's button is among the lines.
pub fn dialog_open(words: &GameSearchWords, lines: &[TextLine]) -> bool {
    lines
        .iter()
        .any(|line| same_label(&line.text, words.dialog_ok))
}

/// The dialog's message lines: every line that is not its button.
pub fn message_lines(words: &GameSearchWords, lines: &[TextLine]) -> Vec<String> {
    lines
        .iter()
        .filter(|line| !same_label(&line.text, words.dialog_ok))
        .map(|line| collapse(&line.text))
        .filter(|text| !text.is_empty())
        .collect()
}

/// The fewest letters a line must hold to count as a message.
const MIN_MESSAGE_LETTERS: usize = 3;

fn near(read: &str, known: &str) -> bool {
    edit_distance(read, known) <= threshold(known.chars().count())
}

/// The outcome a dialog's message lines show. A line that is a whole known phrase is that outcome; a message that is neither
/// but is **near** one of them is no answer (a misread "full" is not "other"); a message that is neither and near neither is
/// `Other`; no message is no answer. Two known phrases at once, or any known phrase beside a near-miss, is no answer.
pub fn classify_answer(words: &GameSearchWords, lines: &[String]) -> Option<JoinAnswer> {
    let missing = squash(words.answer_missing);
    let full = squash(words.answer_full);
    let squashed: Vec<String> = lines
        .iter()
        .map(|line| squash(line))
        .filter(|line| line.chars().count() >= MIN_MESSAGE_LETTERS)
        .collect();
    if squashed.is_empty() {
        return None;
    }
    let is_missing = squashed.contains(&missing);
    let is_full = squashed.contains(&full);
    let near_miss = squashed.iter().any(|line| {
        *line != missing && *line != full && (near(line, &missing) || near(line, &full))
    });
    match (is_missing, is_full, near_miss) {
        (true, false, false) => Some(JoinAnswer::DoesNotExist),
        (false, true, false) => Some(JoinAnswer::Full),
        (false, false, false) => Some(JoinAnswer::Other),
        _ => None,
    }
}

/// The edits a phrase may be read with when no screen stands behind it: one, fewer than the vocabulary allows, since nothing but
/// the phrase tells the dialog is the game search's.
const ALONE_EDITS: usize = 1;

/// The letters a sentence may hold around the phrase of an answer read without the screen: the real message lines are 33 and 16
/// characters long (the engine's reading of the "does not exist" dialog), so the phrase sits inside a longer sentence.
const ALONE_SENTENCE: usize = 40;

/// The answer a dialog's lines show when the screen behind it is **not** known: only the two named outcomes, each a phrase one
/// line carries (`carries`: the phrase with a few stray letters, the small-caps glyphs read alike). `Other` is never an answer
/// here, because any dialog would be one, and a line that carries both phrases, or neither, is no answer (GSR-04).
pub fn classify_alone(words: &GameSearchWords, lines: &[String]) -> Option<JoinAnswer> {
    let carried = |phrases: &[&str]| {
        lines.iter().any(|line| {
            phrases
                .iter()
                .any(|phrase| carries_within(line, phrase, ALONE_EDITS, ALONE_SENTENCE))
        })
    };
    match (carried(words.alone_missing), carried(words.alone_full)) {
        (true, false) => Some(JoinAnswer::DoesNotExist),
        (false, true) => Some(JoinAnswer::Full),
        _ => None,
    }
}

/// The fewest labels of the details' fields a panel shows to be filled: one label could be any line, two are the panel.
const MIN_DETAIL_LABELS: usize = 2;

/// Whether the details panel's lines show the fields of a game: at least `MIN_DETAIL_LABELS` of the language's labels, each carried
/// by a line (`carries`). The panel names no game and is empty when none is selected, so a filled panel and exactly one selected row
/// of the list in the same frame are the tie (GSR-03).
pub fn details_filled(words: &GameSearchWords, panel: &[String]) -> bool {
    words
        .detail_labels
        .iter()
        .filter(|label| panel.iter().any(|line| carries(line, label)))
        .count()
        >= MIN_DETAIL_LABELS
}

/// What one look at the game-search screen read: the rows, why others were refused, which row is selected, whether its details
/// were tied to it, and the answer. Counts and fixed words print; no name does (GSR-12).
#[derive(Clone, PartialEq, Eq, Default)]
pub struct GameSearchReading {
    pub rows: Vec<GameRow>,
    pub refused: Vec<Refusal>,
    /// The index in `rows` of the one selected row; `None` when none is selected, or more than one (ambiguous).
    pub selected: Option<usize>,
    /// The index in `rows` the details panel was tied to: always the selected row, and only while the dialog is not open.
    pub details: Option<usize>,
    pub answer: Option<JoinAnswer>,
}

impl fmt::Debug for GameSearchReading {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "GameSearchReading {{ rows: {}, refused: {}, selected: {}, details: {}, answer: {} }}",
            self.rows.len(),
            self.refused.len(),
            self.selected.is_some(),
            self.details.is_some(),
            self.answer.map_or("none", JoinAnswer::word),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(text: &str, x: u32, y: u32, width: u32) -> TextLine {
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

    const COLUMN: Region = Region {
        x: 469,
        y: 215,
        width: 859,
        height: 613,
    };

    /// A row's two cells on baseline `y`.
    fn cells(name: &str, count: &str, y: u32) -> [TextLine; 2] {
        [line(name, 489, y, 300), line(count, 980, y, 70)]
    }

    fn rows_of(lines: &[TextLine]) -> ColumnRead {
        read_rows(lines, COLUMN, None, 4, 56, None)
    }

    #[test]
    fn a_count_is_n_over_the_limit_with_n_from_one_to_eight() {
        for n in 1..=8_u8 {
            assert_eq!(parse_count(&format!("{n}/8")), Ok(n));
        }
        assert_eq!(parse_count(" 3 / 8 "), Ok(3), "spaces are ignored");
    }

    #[test]
    fn an_impossible_count_is_refused_as_a_count_and_a_stray_shape_as_a_shape() {
        assert_eq!(parse_count("0/8"), Err(Refusal::Count));
        assert_eq!(parse_count("9/8"), Err(Refusal::Count));
        assert_eq!(parse_count("99/8"), Err(Refusal::Count));
        for shape in [
            "3/", "/8", "3/B", "3/9", "x/8", "100/8", "", "3/8/8", "-1/8", "ab",
        ] {
            assert_eq!(parse_count(shape), Err(Refusal::Shape), "{shape:?}");
        }
        // The prints draw the count as a lone digit: it is a count (formerly a shape).
        assert_eq!(parse_count("3"), Ok(3));
        assert_eq!(parse_count(" 8 "), Ok(8));
        assert_eq!(parse_count("0"), Err(Refusal::Count));
        assert_eq!(parse_count("9"), Err(Refusal::Count));
    }

    /// A count cell: a dark background with the digit's template painted at (x, y), the template's levels as the luminance.
    fn painted(digit: u8, x: usize, y: usize) -> Vec<Vec<u8>> {
        let mut cell = vec![vec![30_u8; 40]; 16];
        let rows = DIGIT_TEMPLATES
            .iter()
            .find(|(d, _)| *d == digit)
            .map(|(_, rows)| rows)
            .expect("a template");
        for (r, row) in template_grid(rows).iter().enumerate() {
            for (c, level) in row.iter().enumerate() {
                cell[y + r][x + c] = (30.0 + level * 22.0) as u8;
            }
        }
        cell
    }

    #[test]
    fn each_measured_digit_is_read_wherever_it_sits_in_the_cell() {
        for (digit, _) in DIGIT_TEMPLATES {
            for (x, y) in [(2, 1), (20, 5), (30, 7)] {
                assert_eq!(
                    read_digit(&painted(digit, x, y)),
                    Ok(digit),
                    "{digit} at {x},{y}"
                );
            }
        }
    }

    #[test]
    fn a_digit_survives_a_change_of_brightness_and_a_little_noise() {
        for digit in [1_u8, 3, 5, 7] {
            let mut cell = painted(digit, 10, 3);
            for (r, row) in cell.iter_mut().enumerate() {
                for (c, value) in row.iter_mut().enumerate() {
                    let noise = ((r * 7 + c * 13) % 9) as i32 - 4;
                    *value = (i32::from(*value) / 2 + 20 + noise).clamp(0, 255) as u8;
                }
            }
            assert_eq!(read_digit(&cell), Ok(digit), "{digit}");
        }
    }

    #[test]
    fn an_empty_cell_an_unknown_shape_and_a_blob_are_refused() {
        assert_eq!(read_digit(&vec![vec![30_u8; 40]; 16]), Err(Refusal::Count));
        assert_eq!(read_digit(&[]), Err(Refusal::Count));
        assert_eq!(
            read_digit(&vec![vec![30_u8; 3]; 3]),
            Err(Refusal::Count),
            "smaller than a digit"
        );
        // A filled block (the status dot, the gold mark) is no digit.
        let mut blob = vec![vec![30_u8; 40]; 16];
        for row in &mut blob[3..12] {
            for value in &mut row[10..19] {
                *value = 220;
            }
        }
        assert_eq!(read_digit(&blob), Err(Refusal::Count));
        // An eight, which has no template: the two loops of the 3's right side and the 6's left side together.
        let eight: [&str; 9] = [
            ".#%%%#.", "#%. .%#", "#% ..%#", ".#%%%#.", "#%. .%#", "%% . %%", "%% . %%", "#%. .%#",
            ".#%%%#.",
        ];
        let mut cell = vec![vec![30_u8; 40]; 16];
        for (r, row) in eight.iter().enumerate() {
            for (c, ch) in row.bytes().enumerate() {
                let level = DIGIT_LEVELS.iter().position(|l| *l == ch).unwrap_or(0);
                cell[3 + r][12 + c] = (30 + level * 22) as u8;
            }
        }
        assert_eq!(
            read_digit(&cell),
            Err(Refusal::Count),
            "a digit with no template is refused"
        );
    }

    /// A profile of `rows` pixel rows at `background`, with the given rows set to `value`.
    fn profile(rows: usize, background: u32, lit: &[(usize, u32)]) -> Vec<u32> {
        let mut profile = vec![background; rows];
        for (at, value) in lit {
            profile[*at] = *value;
        }
        profile
    }

    #[test]
    fn a_selected_rows_frame_is_two_bright_pixel_rows_a_row_apart() {
        // The real en-window print: frame rows at y 365 and 390 (luma 171) in a list that starts at y 235, median 35.
        let frame = profile(393, 35, &[(130, 171), (155, 171), (385, 86), (392, 75)]);
        assert_eq!(selection_frames(&frame, 235, 1045), [(365, 390)]);
        // The full-screen print: 276 and 302, 26 apart.
        let full = profile(406, 21, &[(33, 165), (59, 164), (387, 66), (403, 71)]);
        assert_eq!(selection_frames(&full, 243, 1080), [(276, 302)]);
        // No frame: the bottom border alone, a lighter row that is not bright enough, a lone bright row.
        assert!(selection_frames(&profile(393, 35, &[(385, 86), (392, 75)]), 235, 1045).is_empty());
        assert!(selection_frames(&profile(393, 35, &[(130, 90), (155, 90)]), 235, 1045).is_empty());
        assert!(selection_frames(&profile(393, 35, &[(130, 171)]), 235, 1045).is_empty());
        // Two bright rows too near or too far apart are not a frame; a thick line counts once.
        assert!(
            selection_frames(&profile(393, 35, &[(130, 171), (140, 171)]), 235, 1045).is_empty()
        );
        assert!(
            selection_frames(&profile(393, 35, &[(100, 171), (155, 171)]), 235, 1045).is_empty()
        );
        let thick = profile(393, 35, &[(130, 171), (131, 171), (155, 171), (156, 171)]);
        assert_eq!(selection_frames(&thick, 235, 1045), [(365, 390)]);
        // Two frames are two pairs (the caller refuses the reading), and an empty list has none.
        let two = profile(393, 35, &[(60, 171), (85, 171), (200, 171), (225, 171)]);
        assert_eq!(selection_frames(&two, 235, 1045).len(), 2);
        assert!(selection_frames(&[], 235, 1045).is_empty());
    }

    #[test]
    fn a_name_alone_is_a_row_without_a_count_and_a_lone_number_is_not_a_name() {
        let row = parse_name("  Drawn   01 ").expect("a name");
        assert_eq!((row.name(), row.players()), ("Drawn 01", None));
        assert_eq!(format!("{row:?}"), "GameRow(?/8)");
        assert_eq!(parse_name("  "), Err(Refusal::Name));
        assert_eq!(parse_name("7"), Err(Refusal::Shape));
        assert_eq!(parse_name("3/8"), Err(Refusal::Shape));
        assert_eq!(parse_name(&"a".repeat(25)), Err(Refusal::Shape));
        assert!(parse_name(&"a".repeat(24)).is_ok());
    }

    #[test]
    fn a_row_needs_a_whole_name_and_a_count() {
        assert_eq!(
            parse_row("  Drawn   01 ", "3/8").map(|row| (row.name().to_string(), row.players())),
            Ok(("Drawn 01".to_string(), Some(3)))
        );
        assert_eq!(parse_row("  ", "3/8"), Err(Refusal::Name));
        assert_eq!(parse_row("Drawn 01", "3/"), Err(Refusal::Shape));
        assert_eq!(parse_row("Drawn 01", "9/8"), Err(Refusal::Count));
        let long = "x".repeat(MAX_NAME_CHARS + 1);
        assert_eq!(parse_row(&long, "3/8"), Err(Refusal::Shape));
        let longest = "x".repeat(MAX_NAME_CHARS);
        assert!(parse_row(&longest, "3/8").is_ok());
    }

    #[test]
    fn debug_prints_counts_and_fixed_words_never_a_name() {
        let row = GameRow::new("SecretName".to_string(), 5);
        assert!(!format!("{row:?}").contains("Secret"));
        let reading = GameSearchReading {
            rows: vec![row],
            refused: vec![Refusal::Shape],
            selected: Some(0),
            details: Some(0),
            answer: Some(JoinAnswer::Full),
        };
        let text = format!("{reading:?}");
        assert!(!text.contains("Secret"), "{text}");
        assert_eq!(
            text,
            "GameSearchReading { rows: 1, refused: 1, selected: true, details: true, answer: full }"
        );
    }

    #[test]
    fn every_refusal_and_answer_has_its_own_fixed_word() {
        let refusals = [
            (Refusal::Name, "name"),
            (Refusal::Count, "count"),
            (Refusal::Shape, "shape"),
            (Refusal::Extra, "extra"),
            (Refusal::Edge, "edge"),
            (Refusal::Disagree, "disagree"),
        ];
        for (refusal, word) in refusals {
            assert_eq!(refusal.word(), word);
        }
        assert_eq!(JoinAnswer::DoesNotExist.word(), "missing");
        assert_eq!(JoinAnswer::Full.word(), "full");
        assert_eq!(JoinAnswer::Other.word(), "other");
    }

    #[test]
    fn each_complete_row_of_the_list_is_read_with_its_own_count() {
        let mut lines = Vec::new();
        lines.extend(cells("Drawn 01", "1/8", 235));
        lines.extend(cells("Drawn 02", "3/8", 276));
        lines.extend(cells("Drawn 03", "8/8", 317));
        let read = rows_of(&lines);
        assert!(!read.covered);
        let counts: Vec<Option<u8>> = read
            .rows
            .iter()
            .map(|row| row.result.as_ref().expect("a row").players())
            .collect();
        assert_eq!(counts, [Some(1), Some(3), Some(8)]);
        let names: Vec<&str> = read
            .rows
            .iter()
            .map(|row| row.result.as_ref().expect("a row").name())
            .collect();
        assert_eq!(names, ["Drawn 01", "Drawn 02", "Drawn 03"]);
    }

    #[test]
    fn the_selected_rows_name_sits_to_the_right_and_is_read_inside_its_frame() {
        // The real en-window print: the selected row's name starts at x 1213 against a grid of 1199, its frame at y 365 and 390.
        let column = Region {
            x: 1180,
            y: 235,
            width: 320,
            height: 393,
        };
        let lines = vec![
            line("Alpha one", 1199, 340, 100),
            line("Echo two", 1213, 373, 83),
            line("Gamma", 1199, 400, 100),
            line("Delta", 1200, 428, 100),
        ];
        let framed = read_rows(&lines, column, None, 8, 56, Some((365, 390)));
        assert!(!framed.covered);
        assert_eq!(framed.rows.len(), 4);
        assert_eq!(
            framed.rows[1].result.as_ref().map(GameRow::name),
            Ok("Echo two")
        );
        // Without the frame the same indented name is a cut one: refused as a shape, the others read.
        let plain = read_rows(&lines, column, None, 8, 56, None);
        assert_eq!(plain.rows[1].result, Err(Refusal::Shape));
        assert_eq!(
            plain.rows[0].result.as_ref().map(GameRow::name),
            Ok("Alpha one")
        );
        // The frame exempts only the rows it holds: an indented name outside it is still cut.
        let elsewhere = read_rows(&lines, column, None, 8, 56, Some((395, 440)));
        assert_eq!(elsewhere.rows[1].result, Err(Refusal::Shape));
    }

    #[test]
    fn marks_without_a_name_are_no_row_and_cover_nothing() {
        let column = Region {
            x: 1180,
            y: 235,
            width: 320,
            height: 393,
        };
        // The real pt-window print: a two-letter remnant 89 px right of the grid, a lone digit on its own baseline.
        let lines = vec![
            line("Alpha one", 1199, 266, 114),
            line("ab", 1288, 451, 15),
            line("3", 1454, 400, 5),
            line("Echo two", 1200, 373, 100),
        ];
        let read = read_rows(&lines, column, None, 8, 56, None);
        assert!(!read.covered);
        assert_eq!(read.rows.len(), 2);
        // A three-letter line far off the grid is still something drawn over the list.
        let mut over = lines.clone();
        over.push(line("abc", 1288, 451, 15));
        assert!(read_rows(&over, column, None, 8, 56, None).covered);
        // A name on the same baseline as its count keeps the row.
        let mut with_count = lines;
        with_count.push(line("4", 1454, 373, 5));
        let read = read_rows(&with_count, column, None, 8, 56, None);
        assert_eq!(read.rows.len(), 2);
        assert_eq!(
            read.rows[1].result.as_ref().map(GameRow::players),
            Ok(Some(4))
        );
    }

    #[test]
    fn a_name_the_engine_cut_to_the_right_is_a_refused_row_and_does_not_cover_the_list() {
        // The real prints: names start at x 1199, and some rows come back starting 18 to 47 px to the right (the first word or an
        // icon was dropped); the column here is the list's box of the 1920x1045 print.
        let column = Region {
            x: 1180,
            y: 235,
            width: 320,
            height: 393,
        };
        let lines = vec![
            line("Alpha one", 1199, 266, 114),
            line("Bravo", 1231, 292, 62),
            line("Charlie", 1217, 319, 22),
            line("Delta", 1246, 345, 60),
            line("Echo two", 1200, 373, 100),
        ];
        let read = read_rows(&lines, column, None, 4, 56, None);
        assert!(!read.covered);
        let results: Vec<Result<(), Refusal>> = read
            .rows
            .iter()
            .map(|row| row.result.as_ref().map(|_| ()).map_err(|e| *e))
            .collect();
        assert_eq!(
            results,
            [
                Ok(()),
                Err(Refusal::Shape),
                Err(Refusal::Shape),
                Err(Refusal::Shape),
                Ok(())
            ]
        );
        // A line far to the right, or to the left, of the grid is something drawn over the list.
        for x in [1199 + 120, 1185] {
            let mut over = lines.clone();
            over.push(line("Popup", x, 400, 80));
            assert!(read_rows(&over, column, None, 4, 56, None).covered, "{x}");
        }
        // Just inside and just beyond the reach.
        let mut edge = lines.clone();
        edge.push(line("Reach", 1199 + 56, 400, 40));
        assert!(!read_rows(&edge, column, None, 4, 56, None).covered);
        let mut beyond = lines;
        beyond.push(line("Beyond", 1199 + 57, 400, 40));
        assert!(read_rows(&beyond, column, None, 4, 56, None).covered);
    }

    #[test]
    fn a_row_with_one_cell_is_a_name_alone_and_the_others_are_still_read() {
        let mut lines = Vec::new();
        lines.extend(cells("Drawn 01", "1/8", 235));
        lines.push(line("Drawn 02", 489, 276, 300));
        lines.extend(cells("Drawn 03", "8/8", 317));
        let read = rows_of(&lines);
        let results: Vec<Result<Option<u8>, Refusal>> = read
            .rows
            .iter()
            .map(|row| row.result.as_ref().map(GameRow::players).map_err(|e| *e))
            .collect();
        assert_eq!(results, [Ok(Some(1)), Ok(None), Ok(Some(8))]);
    }

    #[test]
    fn a_third_mark_on_a_row_refuses_the_whole_row() {
        let mut lines = Vec::new();
        lines.extend(cells("Drawn 01", "1/8", 235));
        lines.push(line("lock", 1100, 235, 40));
        lines.extend(cells("Drawn 02", "3/8", 276));
        let read = rows_of(&lines);
        assert_eq!(read.rows[0].result, Err(Refusal::Extra));
        assert!(read.rows[1].result.is_ok());
    }

    #[test]
    fn a_row_cut_by_the_edge_of_the_list_is_refused() {
        let mut lines = Vec::new();
        lines.extend(cells("Drawn 01", "1/8", COLUMN.y));
        lines.extend(cells("Drawn 02", "3/8", 276));
        lines.extend(cells("Drawn 03", "4/8", COLUMN.bottom() - 22));
        let read = rows_of(&lines);
        assert_eq!(read.rows[0].result, Err(Refusal::Edge), "the top row");
        assert!(read.rows[1].result.is_ok());
        assert_eq!(read.rows[2].result, Err(Refusal::Edge), "the bottom row");
    }

    #[test]
    fn a_line_off_the_grid_means_something_covers_the_list() {
        let mut lines = Vec::new();
        lines.extend(cells("Drawn 01", "1/8", 235));
        lines.extend(cells("Drawn 02", "3/8", 276));
        lines.extend(cells("Drawn 03", "4/8", 317));
        lines.push(line("Select Difficulty", 649, 358, 300));
        let read = rows_of(&lines);
        assert!(read.covered);
        assert!(read.rows.is_empty(), "nothing is read from a covered list");
    }

    #[test]
    fn the_grid_tolerance_is_inclusive() {
        let mut lines = Vec::new();
        lines.extend(cells("Drawn 01", "1/8", 235));
        lines.extend(cells("Drawn 02", "3/8", 276));
        // The third name starts 4 px to the right: still on the grid at a tolerance of 4.
        lines.push(line("Drawn 03", 493, 317, 300));
        lines.push(line("4/8", 980, 317, 70));
        assert!(!rows_of(&lines).covered);
        // 5 px: off the grid.
        let mut lines = Vec::new();
        lines.extend(cells("Drawn 01", "1/8", 235));
        lines.extend(cells("Drawn 02", "3/8", 276));
        lines.push(line("Drawn 03", 494, 317, 300));
        lines.push(line("4/8", 980, 317, 70));
        // Superseded by the real prints: a line a little to the right is a name the engine cut, a refused row, not a cover.
        let read = rows_of(&lines);
        assert!(!read.covered);
        assert_eq!(read.rows[2].result, Err(Refusal::Shape));
        // 57 px right and 5 px left of the grid are off it: something drawn over the list.
        for x in [489 + 57, 484] {
            let mut over = Vec::new();
            over.extend(cells("Drawn 01", "1/8", 235));
            over.extend(cells("Drawn 02", "3/8", 276));
            over.push(line("Drawn 03", x, 317, 300));
            over.push(line("4/8", 980, 317, 70));
            assert!(rows_of(&over).covered, "{x}");
        }
    }

    #[test]
    fn the_dialogs_lines_are_not_rows() {
        let dialog = Region {
            x: 665,
            y: 590,
            width: 614,
            height: 266,
        };
        let mut lines = Vec::new();
        lines.extend(cells("Drawn 01", "1/8", 235));
        lines.push(line("Game is full", 705, 650, 500));
        lines.push(line("OK", 925, 760, 60));
        let read = read_rows(&lines, COLUMN, Some(dialog), 4, 56, None);
        assert_eq!(read.rows.len(), 1);
        assert!(!read.covered);
    }

    #[test]
    fn a_list_with_no_lines_is_no_rows_and_not_covered() {
        let read = rows_of(&[]);
        assert!(read.rows.is_empty());
        assert!(!read.covered);
    }

    #[test]
    fn variants_agree_when_one_reads_a_row_the_other_refuses() {
        let good = rows_of(&{
            let mut v = Vec::new();
            v.extend(cells("Drawn 01", "1/8", 235));
            v
        });
        let bad = rows_of(&[line("Drawn 01", 489, 235, 300), line("1/", 980, 235, 70)]);
        let merged = agree(vec![bad, good]);
        assert_eq!(merged.rows.len(), 1);
        assert_eq!(
            merged.rows[0].result.as_ref().map(GameRow::players),
            Ok(Some(1))
        );
    }

    #[test]
    fn variants_that_read_different_counts_for_a_row_keep_the_name_and_drop_the_count() {
        // Superseded by the real prints: the name is what the variants vote on; a count they do not agree on is not kept.
        let one = rows_of(&cells("Drawn 01", "3/8", 235));
        let other = rows_of(&cells("Drawn 01", "5/8", 235));
        let merged = agree(vec![one, other]);
        let row = merged.rows[0].result.as_ref().expect("the name agrees");
        assert_eq!((row.name(), row.players()), ("Drawn 01", None));
    }

    #[test]
    fn the_name_most_variants_read_wins_when_read_twice_and_more_than_any_other() {
        let read = |name: &str| rows_of(&cells(name, "3/8", 235));
        let winner = agree(vec![read("Drawn 01"), read("Drawn 0l"), read("Drawn 01")]);
        assert_eq!(
            winner.rows[0].result.as_ref().map(GameRow::name),
            Ok("Drawn 01")
        );
        // Two against two, or all different, or one against one: no name wins.
        for votes in [
            vec!["Aaa", "Bbb", "Aaa", "Bbb"],
            vec!["Aaa", "Bbb", "Ccc"],
            vec!["Aaa", "Bbb"],
        ] {
            let reads = votes.iter().map(|name| read(name)).collect();
            assert_eq!(
                agree(reads).rows[0].result,
                Err(Refusal::Disagree),
                "{votes:?}"
            );
        }
        // A name alone, read by one variant while the others read nothing of the row, is the name.
        let alone = agree(vec![read("Drawn 01"), ColumnRead::default()]);
        assert_eq!(
            alone.rows[0].result.as_ref().map(GameRow::name),
            Ok("Drawn 01")
        );
    }

    #[test]
    fn variants_that_read_different_names_for_a_row_refuse_it() {
        let one = rows_of(&cells("Drawn 01", "3/8", 235));
        let other = rows_of(&cells("Drawn 07", "3/8", 235));
        assert_eq!(
            agree(vec![one, other]).rows[0].result,
            Err(Refusal::Disagree)
        );
    }

    #[test]
    fn a_row_every_variant_refuses_keeps_the_first_reason() {
        let one = rows_of(&[line("777", 489, 235, 300)]);
        let other = rows_of(&cells("Drawn 01", "9/8", 235));
        assert_eq!(agree(vec![one, other]).rows[0].result, Err(Refusal::Shape));
    }

    #[test]
    fn a_cover_seen_by_every_variant_covers_the_reading_and_one_noisy_variant_does_not() {
        let fine = rows_of(&cells("Drawn 01", "3/8", 235));
        let mut covered_lines = Vec::new();
        covered_lines.extend(cells("Drawn 01", "3/8", 235));
        covered_lines.extend(cells("Drawn 02", "3/8", 276));
        covered_lines.push(line("Popup", 700, 317, 100));
        let covered = rows_of(&covered_lines);
        assert!(covered.covered);
        // Superseded by the real prints: one variant that sees an off-grid line is noise, the others still read the rows.
        let one_noisy = agree(vec![fine.clone(), covered.clone()]);
        assert!(!one_noisy.covered);
        assert_eq!(one_noisy.rows.len(), 1);
        let merged = agree(vec![covered.clone(), covered]);
        assert!(merged.covered && merged.rows.is_empty());
    }

    #[test]
    fn rows_come_out_top_to_bottom() {
        let mut upper = rows_of(&cells("Drawn 01", "3/8", 235));
        let lower = rows_of(&cells("Drawn 02", "4/8", 276));
        upper.rows.extend(lower.rows);
        let merged = agree(vec![ColumnRead {
            rows: upper.rows.into_iter().rev().collect(),
            covered: false,
        }]);
        let ys: Vec<u32> = merged.rows.iter().map(|row| row.region.y).collect();
        assert!(ys.windows(2).all(|pair| pair[0] < pair[1]), "{ys:?}");
    }

    #[test]
    fn the_marker_needs_the_tab_and_the_heading_each_on_a_line() {
        let both = vec![vec![
            line("Join Game", 716, 72, 174),
            line("Players", 980, 164, 112),
        ]];
        assert!(find_marker(&ENGLISH, &both).is_some());
        let only_tab = vec![vec![line("Join Game", 716, 72, 174)]];
        assert!(find_marker(&ENGLISH, &only_tab).is_none());
        let only_heading = vec![vec![line("Players", 980, 164, 112)]];
        assert!(find_marker(&ENGLISH, &only_heading).is_none());
        let one_line = vec![vec![line("Join Game Players", 716, 72, 400)]];
        assert!(
            find_marker(&ENGLISH, &one_line).is_none(),
            "each on its own line"
        );
    }

    #[test]
    fn the_marker_is_found_in_any_variant_and_in_each_language() {
        let split = vec![
            vec![line("Join Game", 716, 72, 174)],
            vec![line("Players", 980, 164, 112)],
        ];
        assert!(
            find_marker(&ENGLISH, &split).is_none(),
            "the two words come from one variant"
        );
        let second = vec![
            vec![line("Join Game", 716, 72, 174)],
            vec![
                line("JOIN GAME", 716, 72, 174),
                line("PLAYERS", 980, 164, 112),
            ],
        ];
        let found = find_marker(&ENGLISH, &second).expect("the second variant has both");
        assert_eq!((found.x, found.y), (716, 72));
        assert_eq!((found.right(), found.bottom()), (1092, 186));
        let portuguese = vec![vec![
            line("Entrar", 716, 72, 174),
            line("Jogadores", 980, 164, 112),
        ]];
        assert!(find_marker(&PORTUGUESE, &portuguese).is_some());
        assert!(find_marker(&ENGLISH, &portuguese).is_none());
    }

    #[test]
    fn the_marker_reads_the_small_caps_glyphs_and_a_few_stray_letters_round_a_word() {
        // The real prints give 13 characters for the 8 letters of "Join Game" and draw O as a crossed circle and J as a bar:
        // these lines are drawn with those traits (the maintainer's prints never leave the archive).
        for tab in [
            "Join Game",
            "|ɵin Game",
            "Ioin Game ⊕",
            "JOIN GAME |I",
            "Jo1n Game",
            "xx Join Game xx",
        ] {
            let lines = vec![vec![
                line(tab, 1413, 58, 90),
                line("Players", 1426, 215, 55),
            ]];
            assert!(find_marker(&ENGLISH, &lines).is_some(), "{tab}");
        }
        for heading in ["Players", "Playerz", "PIayers", "Players 8", "~ Players"] {
            let lines = vec![vec![
                line("Join Game", 1413, 58, 90),
                line(heading, 1426, 215, 55),
            ]];
            assert!(find_marker(&ENGLISH, &lines).is_some(), "{heading}");
        }
        let portuguese = vec![vec![
            line("Entrar ·", 1427, 58, 62),
            line("Jogadores", 1437, 233, 55),
        ]];
        assert!(find_marker(&PORTUGUESE, &portuguese).is_some());
    }

    #[test]
    fn a_heading_read_one_edit_beyond_its_threshold_needs_a_second_line_that_agrees() {
        // "Jogadores" is read 3 edits away on the real print, on the list's heading and on the right-hand panel's tab.
        let tab = line("Entrar", 1427, 58, 62);
        let two = vec![vec![
            tab.clone(),
            line("Joaadoxee", 1426, 214, 75),
            line("Joaadoxee", 1634, 240, 75),
        ]];
        assert!(find_marker(&PORTUGUESE, &two).is_some());
        let one = vec![vec![tab.clone(), line("Joaadoxee", 1426, 214, 75)]];
        assert!(
            find_marker(&PORTUGUESE, &one).is_none(),
            "one line at 3 edits"
        );
        let within = vec![vec![tab.clone(), line("Joaadoxes", 1426, 214, 75)]];
        assert!(
            find_marker(&PORTUGUESE, &within).is_some(),
            "one line at 2 edits"
        );
        let far = vec![vec![
            tab,
            line("Zzzzzzzzz", 1426, 214, 75),
            line("Zzzzzzzzz", 1634, 240, 75),
        ]];
        assert!(find_marker(&PORTUGUESE, &far).is_none());
        let found = find_marker(&PORTUGUESE, &two).expect("marker");
        assert_eq!(found.bottom(), 214 + 22, "to the list's heading");
    }

    #[test]
    fn two_places_that_read_the_heading_one_edit_off_agree_across_variants() {
        let tab = line("Entrar", 1427, 58, 62);
        let across = vec![
            vec![tab.clone(), line("Joaadoxee", 1426, 214, 75)],
            vec![tab.clone(), line("Joaadoxee", 1634, 240, 75)],
        ];
        assert!(find_marker(&PORTUGUESE, &across).is_some());
        let same_place = vec![
            vec![tab.clone(), line("Joaadoxee", 1426, 214, 75)],
            vec![tab.clone(), line("Joaadoxee", 1430, 216, 75)],
        ];
        // Superseded by the print of the selected game, where the heading is read at one place only: the same garbled stretch
        // read in two variants at one place now is the heading (`one_place_read_in_two_variants_...`).
        assert!(find_marker(&PORTUGUESE, &same_place).is_some());
        let no_tab = vec![
            vec![line("Joaadoxee", 1426, 214, 75)],
            vec![line("Joaadoxee", 1634, 240, 75)],
        ];
        assert!(find_marker(&PORTUGUESE, &no_tab).is_none());
        let split = vec![vec![tab.clone()], vec![line("Jogadores", 1426, 214, 75)]];
        assert!(
            find_marker(&PORTUGUESE, &split).is_none(),
            "a sure heading still comes from the tab's variant"
        );
    }

    #[test]
    fn one_place_read_in_two_variants_two_edits_beyond_the_threshold_is_the_heading() {
        // The selected print's right-hand panel is full, so the heading is read at one place only, garbled to 3 or 4 edits.
        let tab = line("Entrar", 1427, 58, 62);
        let two = vec![
            vec![tab.clone(), line("Joaadoxee", 1426, 214, 75)],
            vec![tab.clone(), line("Joaadzxee", 1427, 214, 75)],
        ];
        assert!(find_marker(&PORTUGUESE, &two).is_some());
        let one = vec![
            vec![tab.clone(), line("Joaadzxee", 1426, 214, 75)],
            vec![tab.clone()],
        ];
        assert!(
            find_marker(&PORTUGUESE, &one).is_none(),
            "one variant is one reading"
        );
        let apart = vec![
            vec![tab.clone(), line("Joaadzxee", 1426, 214, 75)],
            vec![tab, line("Joaadzxee", 1634, 240, 75)],
        ];
        assert!(
            find_marker(&PORTUGUESE, &apart).is_none(),
            "two places each read once, beyond one edit past the threshold"
        );
    }

    #[test]
    fn the_marker_refuses_lines_that_are_other_texts_or_both_words_at_once() {
        let heading = line("Players", 1426, 215, 55);
        for tab in [
            "Create Game",
            "Ladder",
            "Game Name",
            "Join",
            "Joint Games Played Today",
            "Jon Gam",
        ] {
            let lines = vec![vec![line(tab, 1413, 58, 90), heading.clone()]];
            assert!(find_marker(&ENGLISH, &lines).is_none(), "{tab}");
        }
        let both = vec![vec![line("Join Game  Players", 1413, 58, 90)]];
        assert!(find_marker(&ENGLISH, &both).is_none());
        let twice = vec![vec![
            line("Players", 1643, 241, 55),
            line("Players", 1426, 215, 55),
        ]];
        assert!(
            find_marker(&ENGLISH, &twice).is_none(),
            "two headings and no tab"
        );
        let english_tab_pt = vec![vec![
            line("Entrar", 1427, 58, 62),
            line("Players", 1426, 215, 55),
        ]];
        assert!(find_marker(&ENGLISH, &english_tab_pt).is_none());
        assert!(find_marker(&PORTUGUESE, &english_tab_pt).is_none());
    }

    #[test]
    fn the_heading_nearest_the_top_is_the_one_the_marker_spans() {
        let lines = vec![vec![
            line("Join Game", 1413, 58, 90),
            line("Players", 1643, 241, 55),
            line("Players", 1426, 215, 55),
        ]];
        let found = find_marker(&ENGLISH, &lines).expect("the marker");
        assert_eq!(
            found.bottom(),
            215 + 22,
            "down to the list's heading, not the panel's tab"
        );
    }

    fn alone(lines: &[&str]) -> Option<JoinAnswer> {
        let lines: Vec<String> = lines.iter().map(ToString::to_string).collect();
        classify_alone(&ENGLISH, &lines)
    }

    #[test]
    fn a_named_answer_is_read_without_the_screen_behind_it_and_other_is_never() {
        // The real line is "Game is full" with 3 stray characters (15 for 12): these are drawn with such traits.
        for full in [
            "Game is full",
            "GAME IS FULL",
            "Game is fuIl",
            "Game is full ⊕·",
            "Unable to join: the game is full.",
            "Game is full of players",
            "·Game is full",
        ] {
            assert_eq!(alone(&[full]), Some(JoinAnswer::Full), "{full}");
        }
        for missing in [
            "This game is no longer available to join.",
            "This game is no longer avaiIable to join. Please try joining",
            "no longer available",
            "no Ionger available",
        ] {
            assert_eq!(
                alone(&[missing]),
                Some(JoinAnswer::DoesNotExist),
                "{missing}"
            );
        }
        assert_eq!(
            classify_alone(
                &PORTUGUESE,
                &["A partida não está mais disponível".to_string()]
            ),
            Some(JoinAnswer::DoesNotExist)
        );
        assert_eq!(
            classify_alone(&PORTUGUESE, &["O |ɵgo está cheio ".to_string()]),
            Some(JoinAnswer::Full)
        );
        for none in [
            &["Server unavailable"][..],
            &["Game is"],
            &["Game is fuII"],
            &["Create Game"],
            &["Game is full", "This game is no longer available"],
            &["The game you asked about is full of players and it keeps growing every day"],
            &[],
        ] {
            assert_eq!(alone(none), None, "{none:?}");
        }
        assert_eq!(
            classify_alone(&ENGLISH, &["O jogo está cheio".to_string()]),
            None,
            "the other language's phrase is no answer"
        );
    }

    #[test]
    fn the_dialog_is_open_while_its_button_is_on_a_line() {
        assert!(dialog_open(&ENGLISH, &[line("OK", 925, 760, 60)]));
        assert!(
            dialog_open(&ENGLISH, &[line("0K", 925, 760, 60)]),
            "a zero read for the O"
        );
        assert!(!dialog_open(
            &ENGLISH,
            &[line("Game is full", 705, 650, 500)]
        ));
        assert!(!dialog_open(&ENGLISH, &[]));
    }

    fn answer(lines: &[&str]) -> Option<JoinAnswer> {
        let lines: Vec<String> = lines.iter().map(|line| (*line).to_string()).collect();
        classify_answer(&ENGLISH, &lines)
    }

    #[test]
    fn the_two_known_phrases_are_read_whole_and_in_both_languages() {
        assert_eq!(
            answer(&["Game does not exist"]),
            Some(JoinAnswer::DoesNotExist)
        );
        assert_eq!(answer(&["Game is full"]), Some(JoinAnswer::Full));
        assert_eq!(answer(&["  GAME   IS FULL. "]), Some(JoinAnswer::Full));
        let pt = |text: &str| classify_answer(&PORTUGUESE, &[text.to_string()]);
        assert_eq!(pt("O jogo não existe"), Some(JoinAnswer::DoesNotExist));
        assert_eq!(
            pt("O jogo esta cheio"),
            Some(JoinAnswer::Full),
            "accents fold"
        );
    }

    #[test]
    fn a_message_that_is_neither_phrase_nor_near_one_is_another_answer() {
        assert_eq!(answer(&["Unable to join game"]), Some(JoinAnswer::Other));
        assert_eq!(
            answer(&["Your connection was lost"]),
            Some(JoinAnswer::Other)
        );
    }

    #[test]
    fn a_message_near_a_known_phrase_is_no_answer_never_another() {
        assert_eq!(answer(&["Game is fuii"]), None, "a misread full");
        assert_eq!(answer(&["Game does not exlst"]), None, "a misread missing");
        assert_eq!(answer(&["Gme is full"]), None);
    }

    #[test]
    fn no_message_or_a_stub_is_no_answer() {
        assert_eq!(answer(&[]), None);
        assert_eq!(answer(&["", "  "]), None);
        assert_eq!(answer(&["a"]), None);
        assert_eq!(answer(&["ab"]), None);
    }

    #[test]
    fn two_known_phrases_or_a_known_phrase_beside_a_near_miss_is_no_answer() {
        assert_eq!(answer(&["Game is full", "Game does not exist"]), None);
        assert_eq!(answer(&["Game is full", "Game is fuii"]), None);
        assert_eq!(
            answer(&["Game is full", "Unable to join game"]),
            Some(JoinAnswer::Full),
            "a second line that is plainly something else does not undo a whole phrase"
        );
    }

    #[test]
    fn the_message_lines_leave_out_the_button_and_blanks() {
        let lines = [
            line("Game is full", 705, 650, 500),
            line("OK", 925, 760, 60),
            line("  ", 700, 700, 10),
        ];
        assert_eq!(message_lines(&ENGLISH, &lines), ["Game is full"]);
    }

    #[test]
    fn the_details_panel_is_filled_when_it_shows_two_of_its_labels() {
        let panel =
            |lines: &[&str]| -> Vec<String> { lines.iter().map(ToString::to_string).collect() };
        // The prints: the labels in small caps (the glyph O is a crossed circle) beside their values; none of them is a name.
        assert!(details_filled(
            &ENGLISH,
            &panel(&["Elapsed Time", "0:03:23", "Level Restrictions", "Any"])
        ));
        assert!(details_filled(
            &ENGLISH,
            &panel(&["EIapsed Time", "Item Spacing", "Resurrected"])
        ));
        assert!(details_filled(
            &PORTUGUESE,
            &panel(&["Tempo decorrido", "0:03:23", "Descrição", "Qualquer coisa"])
        ));
        // One label is not the panel; an empty panel, the tabs and a name are not either; the other language's labels are not.
        assert!(!details_filled(
            &ENGLISH,
            &panel(&["Elapsed Time", "0:03:23"])
        ));
        assert!(!details_filled(&ENGLISH, &panel(&[])));
        assert!(!details_filled(
            &ENGLISH,
            &panel(&["Settings", "Players", "Drawn 03"])
        ));
        assert!(!details_filled(
            &ENGLISH,
            &panel(&["Tempo decorrido", "Descrição"])
        ));
        // The same label twice is one label.
        assert!(!details_filled(
            &ENGLISH,
            &panel(&["Elapsed Time", "Elapsed Time"])
        ));
    }

    // --- The words of the screen (GSR-07): data, English and pt-BR, pinned until the prints settle them. ---

    fn words_of<'a>(words: &GameSearchWords<'a>) -> [&'a str; 5] {
        [
            words.tab,
            words.players_heading,
            words.dialog_ok,
            words.answer_missing,
            words.answer_full,
        ]
    }

    #[test]
    fn the_phrases_read_inside_a_sentence_are_pinned_and_a_remote_word_does_not_move_them() {
        assert_eq!(
            (ENGLISH.alone_missing, ENGLISH.alone_full),
            (
                &["no longer available", "please try joining"][..],
                &["is full"][..]
            )
        );
        assert_eq!(
            (PORTUGUESE.alone_missing, PORTUGUESE.alone_full),
            (
                &["mais disponível", "tente entrar"][..],
                &["está cheio"][..]
            )
        );
        let words = Words {
            game_search_missing: Some("Nothing there".to_string()),
            game_search_full: Some("No room left".to_string()),
            ..Words::default()
        };
        let configured = ENGLISH.configured(&words);
        assert_eq!(configured.answer_full, "No room left");
        assert_eq!(
            (configured.alone_missing, configured.alone_full),
            (
                &["no longer available", "please try joining"][..],
                &["is full"][..]
            )
        );
    }

    #[test]
    fn the_english_words_are_pinned() {
        assert_eq!(
            words_of(&ENGLISH),
            [
                "Join Game",
                "Players",
                "OK",
                "Game does not exist",
                "Game is full"
            ]
        );
    }

    #[test]
    fn the_portuguese_words_are_pinned() {
        assert_eq!(
            words_of(&PORTUGUESE),
            [
                "Entrar",
                "Jogadores",
                "OK",
                "O jogo não existe",
                "O jogo está cheio"
            ]
        );
    }

    #[test]
    fn every_word_holds_letters_and_no_two_words_of_a_language_read_alike() {
        for words in [ENGLISH, PORTUGUESE] {
            let all = words_of(&words);
            for word in all {
                assert!(
                    word.trim() == word && squash(word).chars().count() >= 2,
                    "{word:?}"
                );
            }
            for (i, a) in all.iter().enumerate() {
                for b in &all[i + 1..] {
                    assert_ne!(squash(a), squash(b), "{a:?} and {b:?}");
                }
            }
        }
    }

    #[test]
    fn the_two_answers_are_far_enough_apart_that_a_misread_of_one_is_never_the_other() {
        for words in [ENGLISH, PORTUGUESE] {
            let missing = squash(words.answer_missing);
            let full = squash(words.answer_full);
            let apart = edit_distance(&missing, &full);
            assert!(
                apart > threshold(missing.chars().count()),
                "{missing} {full}: {apart}"
            );
            assert!(
                apart > threshold(full.chars().count()),
                "{missing} {full}: {apart}"
            );
        }
    }

    #[test]
    fn the_tab_and_the_heading_of_one_language_are_not_the_other_languages() {
        assert!(!same_label(PORTUGUESE.tab, ENGLISH.tab));
        assert!(!same_label(
            PORTUGUESE.players_heading,
            ENGLISH.players_heading
        ));
        assert!(!same_label(PORTUGUESE.answer_full, ENGLISH.answer_full));
        assert!(
            same_label(PORTUGUESE.dialog_ok, ENGLISH.dialog_ok),
            "OK is OK in both"
        );
    }

    // --- Configured words (T15): the built-in ones stand wherever a configured one could make a wrong reading ---

    fn configured(set: impl FnOnce(&mut Words)) -> Words {
        let mut words = Words::default();
        set(&mut words);
        words
    }

    #[test]
    fn nothing_configured_is_the_built_in_words() {
        let none = Words::default();
        assert_eq!(ENGLISH.configured(&none), ENGLISH);
        assert_eq!(PORTUGUESE.configured(&none), PORTUGUESE);
    }

    #[test]
    fn each_configured_word_replaces_its_own_and_only_its_own() {
        let words = configured(|w| {
            w.game_search_tab = Some("Entrar".into());
            w.game_search_players = Some("Gente".into());
            w.game_search_ok = Some("Certo".into());
        });
        let chosen = ENGLISH.configured(&words);
        assert_eq!(
            [chosen.tab, chosen.players_heading, chosen.dialog_ok],
            ["Entrar", "Gente", "Certo"]
        );
        assert_eq!(
            [chosen.answer_missing, chosen.answer_full],
            [ENGLISH.answer_missing, ENGLISH.answer_full]
        );
    }

    #[test]
    fn two_configured_answers_that_could_be_mistaken_for_each_other_are_both_ignored() {
        let words = configured(|w| {
            w.game_search_missing = Some("Game is gone".into());
            w.game_search_full = Some("Game is gone!".into());
        });
        let chosen = ENGLISH.configured(&words);
        assert_eq!(chosen.answer_missing, ENGLISH.answer_missing);
        assert_eq!(chosen.answer_full, ENGLISH.answer_full);
        // One configured answer too close to the other built-in one is ignored with it.
        let near = configured(|w| w.game_search_missing = Some("Game is ful".into()));
        let chosen = ENGLISH.configured(&near);
        assert_eq!(chosen.answer_missing, ENGLISH.answer_missing);
        // Two far-apart answers are taken.
        let apart = configured(|w| {
            w.game_search_missing = Some("No such game".into());
            w.game_search_full = Some("Room is crowded".into());
        });
        let chosen = ENGLISH.configured(&apart);
        assert_eq!(
            [chosen.answer_missing, chosen.answer_full],
            ["No such game", "Room is crowded"]
        );
    }

    #[test]
    fn an_answer_with_too_few_letters_is_ignored() {
        let words = configured(|w| w.game_search_full = Some("No".into()));
        assert_eq!(ENGLISH.configured(&words).answer_full, ENGLISH.answer_full);
    }

    #[test]
    fn a_tab_and_a_heading_that_read_alike_are_both_ignored() {
        let words = configured(|w| {
            w.game_search_tab = Some("Players".into());
            w.game_search_players = Some("PLAYERS".into());
        });
        let chosen = ENGLISH.configured(&words);
        assert_eq!(chosen.tab, ENGLISH.tab);
        assert_eq!(chosen.players_heading, ENGLISH.players_heading);
        // The tab alone set to the built-in heading is the same clash.
        let clash = configured(|w| w.game_search_tab = Some("Players".into()));
        assert_eq!(ENGLISH.configured(&clash).tab, ENGLISH.tab);
    }

    #[test]
    fn a_configured_answer_is_read_by_the_classifier() {
        let words = configured(|w| {
            w.game_search_missing = Some("No such game".into());
            w.game_search_full = Some("Room is crowded".into());
        });
        let chosen = ENGLISH.configured(&words);
        let say = |text: &str| classify_answer(&chosen, &[text.to_string()]);
        assert_eq!(say("No such game"), Some(JoinAnswer::DoesNotExist));
        assert_eq!(say("Room is crowded"), Some(JoinAnswer::Full));
        assert_eq!(
            say("Game is full"),
            Some(JoinAnswer::Other),
            "the built-in phrase is another answer now"
        );
        assert_eq!(
            say("Room is crowdd"),
            None,
            "a misread of a configured phrase is no answer"
        );
    }

    #[test]
    fn a_distance_equal_to_the_threshold_is_alike_and_one_over_it_is_apart() {
        // Six letters: the threshold is two edits.
        assert_eq!(threshold(6), 2);
        assert_eq!(edit_distance("ABCDEF", "ABCDGH"), 2);
        assert!(
            reads_alike("abcdef", "abcdgh"),
            "distance 2 equals the threshold: alike"
        );
        assert!(!apart("abcdef", "abcdgh"));
        assert_eq!(edit_distance("ABCDEF", "ABCXYZ"), 3);
        assert!(!reads_alike("abcdef", "abcxyz"), "distance 3 is over it");
        assert!(apart("abcdef", "abcxyz"));
        // Five letters: the threshold is one edit; the larger threshold of the pair decides.
        assert_eq!(threshold(5), 1);
        assert!(reads_alike("abcde", "abcdx"));
        assert!(!reads_alike("abcde", "abcxy"));
        assert!(
            reads_alike("abcdef", "abcxyf"),
            "the longer word's threshold (2) is the one that counts"
        );
        // Equal forms are alike, and so is the empty form of two phrases with no letters.
        assert!(reads_alike("Game", "GAME"));
        assert!(reads_alike("123", "456"));
        // Fewer than three letters is never apart, even for different words.
        assert!(!apart("no", "yes"));
        assert!(apart("abc", "xyz"));
    }

    #[test]
    fn the_boundary_decides_configured_answers_too() {
        let at = |missing: &str, full: &str| {
            let words = configured(|w| {
                w.game_search_missing = Some(missing.into());
                w.game_search_full = Some(full.into());
            });
            let chosen = ENGLISH.configured(&words);
            (chosen.answer_missing == missing, chosen.answer_full == full)
        };
        assert_eq!(
            at("abcdef", "abcdgh"),
            (false, false),
            "distance 2 at threshold 2: both ignored"
        );
        assert_eq!(
            at("abcdef", "abcxyz"),
            (true, true),
            "distance 3: both taken"
        );
    }

    #[test]
    fn a_tab_and_a_heading_that_could_be_misread_as_each_other_are_both_ignored() {
        let at = |tab: &str, heading: &str| {
            let words = configured(|w| {
                w.game_search_tab = Some(tab.into());
                w.game_search_players = Some(heading.into());
            });
            let chosen = ENGLISH.configured(&words);
            (chosen.tab == tab, chosen.players_heading == heading)
        };
        assert_eq!(at("Players", "Playerz"), (false, false), "one edit apart");
        assert_eq!(
            at("abcdef", "abcdgh"),
            (false, false),
            "distance equal to the threshold"
        );
        assert_eq!(
            at("abcdef", "abcxyz"),
            (true, true),
            "one over the threshold"
        );
        // One configured word that reads like the other built-in one is the same clash.
        let words = configured(|w| w.game_search_tab = Some("Playerz".into()));
        let chosen = ENGLISH.configured(&words);
        assert_eq!(
            (chosen.tab, chosen.players_heading),
            (ENGLISH.tab, ENGLISH.players_heading)
        );
    }

    #[test]
    fn a_dialog_button_that_reads_like_an_answer_is_ignored() {
        let ok = |text: &str| {
            let words = configured(|w| w.game_search_ok = Some(text.into()));
            ENGLISH.configured(&words).dialog_ok.to_string()
        };
        assert_eq!(
            ok("Game is ful"),
            ENGLISH.dialog_ok,
            "a misread of the full answer"
        );
        assert_eq!(
            ok("Game does not exis"),
            ENGLISH.dialog_ok,
            "a misread of the missing answer"
        );
        assert_eq!(ok("Game is full"), ENGLISH.dialog_ok, "the answer itself");
        assert_eq!(
            ok("Continue"),
            "Continue",
            "a button that reads like neither is taken"
        );
        // Against the answers the configuration chose, not only the built-in ones.
        let words = configured(|w| {
            w.game_search_missing = Some("No such game".into());
            w.game_search_full = Some("Room is crowded".into());
            w.game_search_ok = Some("Room is crowdd".into());
        });
        let chosen = ENGLISH.configured(&words);
        assert_eq!(chosen.dialog_ok, ENGLISH.dialog_ok);
        assert_eq!(chosen.answer_full, "Room is crowded", "the answers stay");
        // The button is kept back to the built-in one in the other language too.
        let words = configured(|w| w.game_search_ok = Some("O jogo esta cheio".into()));
        assert_eq!(
            PORTUGUESE.configured(&words).dialog_ok,
            PORTUGUESE.dialog_ok
        );
    }

    // --- Pinning tests for the survivors of the nightly mutation run 46737694385 (rule 14). Each one fixes the behaviour that
    // --- stands today at the mutated point, with values worked out by hand or measured on the drawn fixtures.

    fn at(x: u32, y: u32, width: u32, height: u32) -> Region {
        Region {
            x,
            y,
            width,
            height,
        }
    }

    #[test]
    fn luminance_weighs_red_green_and_blue_by_fixed_weights() {
        assert_eq!(luma_of(0, 0, 0), 0);
        assert_eq!(luma_of(255, 255, 255), 255);
        assert_eq!(luma_of(255, 0, 0), 76, "255 * 299 / 1000");
        assert_eq!(luma_of(0, 255, 0), 149, "255 * 587 / 1000");
        assert_eq!(luma_of(0, 0, 255), 29, "255 * 114 / 1000");
        assert_eq!(luma_of(100, 100, 100), 100);
        assert_eq!(luma_of(10, 20, 30), 18, "(2990 + 11740 + 3420) / 1000");
    }

    #[test]
    fn a_copy_of_a_template_correlates_at_one_and_a_cell_smaller_than_it_at_zero() {
        let template = template_grid(&DIGIT_TEMPLATES[2].1);
        let copy = best_correlation(&template, &template);
        assert!(copy > 0.999, "a cell the size of the template: {copy}");
        let narrower: Vec<Vec<f64>> = template.iter().map(|r| r[1..].to_vec()).collect();
        assert_eq!(best_correlation(&narrower, &template), 0.0);
        assert_eq!(best_correlation(&template[1..], &template), 0.0);
        // Shifted by brightness and contrast, it is still the same shape.
        let lit: Vec<Vec<f64>> = template
            .iter()
            .map(|r| r.iter().map(|v| v * 10.0 + 40.0).collect())
            .collect();
        assert!(best_correlation(&lit, &template) > 0.999);
    }

    #[test]
    fn a_cell_that_two_digits_fit_alike_is_refused_as_a_count() {
        // Half a 3 and half a 5 (measured: best 0.919 for the 3, 0.911 for the 5, a lead of 0.009 against 0.08 asked).
        let three = template_grid(&DIGIT_TEMPLATES[2].1);
        let five = template_grid(&DIGIT_TEMPLATES[4].1);
        let cell: Vec<Vec<u8>> = (0..9)
            .map(|r| {
                (0..10)
                    .map(|c| {
                        let a = three[r].get(c).copied().unwrap_or(0.0);
                        let b = five[r].get(c).copied().unwrap_or(0.0);
                        ((a + b) / 2.0 * 25.0 + 20.0) as u8
                    })
                    .collect()
            })
            .collect();
        assert_eq!(read_digit(&cell), Err(Refusal::Count));
    }

    /// A profile of `rows` rows at luminance `background`, with the `lit` rows (row, luminance) set.
    fn frames_of(
        rows: usize,
        background: u32,
        lit: &[(usize, u32)],
        height: u32,
    ) -> Vec<(u32, u32)> {
        selection_frames(&profile(rows, background, lit), 0, height)
    }

    #[test]
    fn the_median_of_the_list_is_its_middle_row_and_not_its_darkest() {
        // Median 40 (so 3 x 40 = 120): the row at 110 is no frame row although it is lighter than 3 x the darkest (20).
        let frames = frames_of(60, 40, &[(0, 20), (5, 170), (30, 170), (50, 110)], 1033);
        assert_eq!(frames, [(5, 30)]);
    }

    #[test]
    fn a_frame_row_is_lighter_than_100_and_than_three_times_the_median() {
        let lit =
            |luma: u32, background: u32| frames_of(60, background, &[(5, luma), (30, luma)], 1033);
        assert!(lit(100, 20).is_empty(), "100 is not above 100");
        assert_eq!(lit(101, 20), [(5, 30)]);
        assert!(
            lit(50, 10).is_empty(),
            "above 3 x median (30) but not above 100"
        );
        assert!(lit(120, 40).is_empty(), "120 is not above 3 x 40");
        assert_eq!(lit(121, 40), [(5, 30)]);
        assert!(lit(110, 40).is_empty(), "110 is below 3 x 40");
    }

    #[test]
    fn a_frames_span_is_scaled_by_the_clients_height_and_its_ends_count() {
        let gap = |height: u32, gap: usize| {
            frames_of(200, 30, &[(10, 170), (10 + gap, 170)], height).len()
        };
        for (height, near, far) in [(1033, 18, 34), (2066, 36, 68)] {
            assert_eq!(gap(height, near), 1, "{height}: {near}");
            assert_eq!(gap(height, far), 1, "{height}: {far}");
            assert_eq!(gap(height, near - 1), 0, "{height}: {}", near - 1);
            assert_eq!(gap(height, far + 1), 0, "{height}: {}", far + 1);
        }
    }

    #[test]
    fn a_bright_row_is_never_a_frame_with_itself() {
        // At a height of 0 the span is 0 to 0: only a row paired with itself would be a frame.
        assert!(frames_of(20, 30, &[(3, 170), (10, 170)], 0).is_empty());
    }

    #[test]
    fn an_area_holds_the_centre_of_a_region_from_its_first_pixel_up_to_its_last() {
        let area = at(10, 10, 20, 20);
        // Regions whose centre is (x, y): the centre of `at(x - 1, y - 1, 2, 2)`.
        let centred = |x: u32, y: u32| at(x - 1, y - 1, 2, 2);
        assert!(centre_in(area, centred(10, 10)));
        assert!(centre_in(area, centred(29, 29)));
        assert!(centre_in(area, centred(20, 20)));
        assert!(!centre_in(area, centred(9, 20)), "left of the area");
        assert!(!centre_in(area, centred(30, 20)), "at its right edge");
        assert!(!centre_in(area, centred(20, 9)), "above the area");
        assert!(!centre_in(area, centred(20, 30)), "at its bottom edge");
        assert!(!centre_in(area, centred(9, 9)));
        assert!(!centre_in(area, centred(30, 30)));
    }

    #[test]
    fn two_lines_are_on_one_row_when_they_share_more_than_half_the_shorter() {
        let tall = at(0, 0, 10, 2);
        assert!(
            !on_one_row(tall, at(0, 1, 10, 2)),
            "1 shared of 2: half is not more"
        );
        assert!(
            on_one_row(at(0, 0, 10, 10), at(0, 4, 10, 10)),
            "6 shared of 10"
        );
        assert!(
            !on_one_row(at(0, 0, 10, 10), at(0, 5, 10, 10)),
            "5 shared of 10"
        );
        assert!(!on_one_row(at(0, 0, 10, 10), at(0, 20, 10, 10)), "apart");
    }

    #[test]
    fn a_line_touching_one_side_of_the_column_is_cut_by_it() {
        let column = at(100, 100, 200, 200);
        assert!(!touches_edge(at(150, 150, 20, 20), column));
        assert!(touches_edge(at(100, 150, 20, 20), column), "left side only");
        assert!(
            touches_edge(at(280, 150, 20, 20), column),
            "right side only"
        );
        assert!(touches_edge(at(150, 100, 20, 20), column), "top side only");
        assert!(
            touches_edge(at(150, 280, 20, 20), column),
            "bottom side only"
        );
    }

    /// Three rows on the grid at x 489 and a fourth whose name starts 20 px to the right (a cut name, inside the fragment's reach).
    fn lines_with_a_cut_row() -> Vec<TextLine> {
        let mut lines = Vec::new();
        lines.extend(cells("Drawn 01", "1/8", 300));
        lines.extend(cells("Drawn 02", "2/8", 340));
        lines.extend(cells("Drawn 03", "3/8", 380));
        lines.push(line("Cut name", 509, 420, 200));
        lines.push(line("4/8", 980, 420, 70));
        lines
    }

    #[test]
    fn the_dialogs_area_removes_the_lines_in_it_and_keeps_the_others() {
        let mut lines = Vec::new();
        lines.extend(cells("Drawn 01", "1/8", 300));
        lines.extend(cells("Drawn 02", "2/8", 340));
        lines.extend(cells("Inside", "9/8", 600));
        let area = at(400, 580, 800, 100);
        let read = read_rows(&lines, COLUMN, Some(area), 4, 56, None);
        let names: Vec<&str> = read
            .rows
            .iter()
            .map(|row| row.result.as_ref().expect("a row").name())
            .collect();
        assert_eq!(names, ["Drawn 01", "Drawn 02"]);
    }

    #[test]
    fn a_row_is_framed_only_between_the_two_bright_rows_of_the_frame() {
        let lines = lines_with_a_cut_row();
        let result = |frame: (u32, u32)| {
            let read = read_rows(&lines, COLUMN, None, 4, 56, Some(frame));
            read.rows.last().expect("the cut row").result.clone()
        };
        // The cut row's middle is y 431.
        assert_eq!(
            result((431, 500)),
            Err(Refusal::Shape),
            "at the top bright row"
        );
        assert_eq!(
            result((360, 431)),
            Err(Refusal::Shape),
            "at the bottom bright row"
        );
        assert_eq!(result((430, 432)).map(|row| row.players()), Ok(Some(4)));
        assert_eq!(
            read_rows(&lines, COLUMN, None, 4, 56, None).rows[3].result,
            Err(Refusal::Shape)
        );
    }

    #[test]
    fn a_name_exactly_a_tolerance_right_of_the_grid_is_on_the_grid() {
        let mut lines = Vec::new();
        lines.extend(cells("Drawn 01", "1/8", 300));
        lines.extend(cells("Drawn 02", "2/8", 340));
        lines.push(line("Drawn 03", 493, 380, 300));
        lines.push(line("3/8", 980, 380, 70));
        let read = read_rows(&lines, COLUMN, None, 4, 56, None);
        assert!(!read.covered);
        assert_eq!(
            read.rows[2].result.as_ref().map(GameRow::name),
            Ok("Drawn 03")
        );
        // One pixel more is the rest of a cut name.
        lines[4] = line("Drawn 03", 494, 380, 300);
        let read = read_rows(&lines, COLUMN, None, 4, 56, None);
        assert_eq!(read.rows[2].result, Err(Refusal::Shape));
    }

    #[test]
    fn a_row_every_variant_refuses_for_a_count_keeps_that_reason_and_not_a_shape() {
        let count = rows_of(&cells("Drawn 01", "9/8", 235));
        let shape = rows_of(&[line("777", 489, 235, 300)]);
        assert_eq!(
            agree(vec![count, shape]).rows[0].result,
            Err(Refusal::Count)
        );
    }

    #[test]
    fn the_distance_to_a_phrase_skips_an_empty_word_and_reaches_a_stretch_one_longer() {
        assert_eq!(phrase_distance("abc", ""), None, "an empty word");
        assert_eq!(phrase_distance("", "abc"), None, "an empty read");
        assert_eq!(
            phrase_distance("abxcd", "abcd"),
            Some(1),
            "one letter too many in the read"
        );
        assert_eq!(phrase_distance("abcd", "abcd"), Some(0));
    }

    #[test]
    fn a_read_may_hold_exactly_the_stray_letters_allowed_round_the_word() {
        assert!(carries_within("abcxx", "abc", 0, 2));
        assert!(!carries_within("abcxxx", "abc", 0, 2));
        assert!(carries_within("ab", "abc", 1, 2), "one letter short");
        assert!(!carries_within("a", "abc", 2, 2), "two letters short");
    }

    #[test]
    fn a_line_that_is_not_the_tab_is_not_a_heading_for_that_alone() {
        let variants = vec![vec![
            line("Join Game", 1427, 58, 62),
            line("Something else", 10, 300, 100),
            line("Another text", 700, 600, 100),
        ]];
        assert!(find_marker(&ENGLISH, &variants).is_none());
    }

    #[test]
    fn two_places_that_agree_in_the_variant_that_holds_them_span_that_variants_tab() {
        let first = line("Entrar", 100, 50, 62);
        let second = line("Entrar", 1427, 58, 62);
        let variants = vec![
            vec![first],
            vec![
                second,
                line("Joaadoxee", 1426, 214, 75),
                line("Joaadoxee", 1634, 240, 75),
            ],
        ];
        let found = find_marker(&PORTUGUESE, &variants).expect("marker");
        assert_eq!(
            found,
            at(1426, 58, 75, 178),
            "the tab of the variant that has the heading"
        );
    }

    #[test]
    fn a_heading_two_edits_beyond_the_threshold_is_allowed_by_adding_two_edits_to_it() {
        // A configured five-letter heading (one edit allowed): "Sxxxl" is three edits from it, which is one allowed plus two.
        let words = GameSearchWords {
            players_heading: "Spiel",
            ..ENGLISH
        };
        let tab = line("Join Game", 1427, 58, 62);
        let twice = vec![
            vec![tab.clone(), line("Sxxxl", 1426, 214, 75)],
            vec![tab.clone(), line("Sxxxl", 1428, 214, 75)],
        ];
        assert!(
            find_marker(&words, &twice).is_some(),
            "three edits at one place in two variants"
        );
        let four = vec![
            vec![tab.clone(), line("Sxxxx", 1426, 214, 75)],
            vec![tab, line("Sxxxx", 1428, 214, 75)],
        ];
        assert!(find_marker(&words, &four).is_none(), "four edits");
    }

    #[test]
    fn two_boxes_are_one_place_when_their_centres_are_less_than_forty_away_in_both_directions() {
        let base = at(100, 100, 20, 20);
        assert!(same_place(base, at(139, 139, 20, 20)));
        assert!(!same_place(base, at(140, 100, 20, 20)), "40 across");
        assert!(!same_place(base, at(100, 140, 20, 20)), "40 down");
    }

    #[test]
    fn places_are_told_apart_by_their_centres_in_either_direction() {
        let lines = |boxes: &[(u32, u32, u32, u32)]| -> Vec<TextLine> {
            boxes
                .iter()
                .map(|(x, y, width, height)| TextLine {
                    text: "x".to_string(),
                    region: at(*x, *y, *width, *height),
                })
                .collect()
        };
        let count = |boxes: &[(u32, u32, u32, u32)]| {
            let owned = lines(boxes);
            let refs: Vec<&TextLine> = owned.iter().collect();
            distinct_places(&refs)
        };
        // Centres 11 apart across (50 and 61) and down: one place.
        assert_eq!(count(&[(0, 0, 100, 100), (60, 0, 2, 100)]), 1);
        assert_eq!(count(&[(0, 0, 100, 100), (0, 60, 100, 2)]), 1);
        // 40 apart down only, and 40 apart across only: two places.
        assert_eq!(count(&[(0, 0, 10, 10), (0, 40, 10, 10)]), 2);
        assert_eq!(count(&[(0, 0, 10, 10), (40, 0, 10, 10)]), 2);
        assert_eq!(count(&[(0, 0, 10, 10), (0, 39, 10, 10)]), 1);
    }
}
