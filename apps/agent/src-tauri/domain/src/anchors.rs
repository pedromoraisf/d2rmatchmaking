//! Reading anchored on content (the full-screen incident, 0.1.3). The game's panels sit at other offsets in a full-screen
//! 1920×1080 client than in the maximized 1920×1033 one the fixed boxes of `layout` were measured on, and the offset is not
//! one scale: it shrinks from the top of the screen to the bottom. So the screen readers read the lines of a search area and
//! find what they need by the text of a line: a card by its "Level N Class" line, a popup option by its word, the Party
//! panel's game name by the "Game Name" label above it. This module is the pure part: the lines in, the regions to read out.
//! No I/O, no clock, no randomness.

use crate::characters::Difficulty;
use crate::game_name_match::normalise;
use crate::language::{
    CREATE_NEW, DIFFICULTY_LABEL, GAME_NAME, LIFE, LanguagePack, MANA, PASSWORD, SELECT_DIFFICULTY,
    TAB_OFFLINE, TAB_ONLINE,
};
use crate::layout::REFERENCE_HEIGHT;
use crate::vision::{Region, TextLine};

/// A value measured on the reference client (1033 px high) in pixels of a client `height` px high.
fn scaled(reference: u32, height: u32) -> u32 {
    let scaled = (u64::from(reference) * u64::from(height) + u64::from(REFERENCE_HEIGHT) / 2)
        / u64::from(REFERENCE_HEIGHT);
    u32::try_from(scaled).unwrap_or(u32::MAX)
}

/// The most two lines of one card may be apart, from the middle of one to the middle of the other: 4% of the client height
/// (43 px at 1080). Measured on the real full-screen prints, the level line sits 23 px under the name and the name 31 px
/// under the title; the next card's name is 69 px under this card's level line.
fn card_line_gap(height: u32) -> u32 {
    height * 4 / 100
}

/// The most the field of the Party panel may sit under its label: 5% of the client height (54 px at 1080; the measured
/// distance is 28 px).
fn field_gap(height: u32) -> u32 {
    height * 5 / 100
}

/// The lines top to bottom (by the middle of the line).
fn top_down(lines: &[TextLine]) -> Vec<&TextLine> {
    let mut sorted: Vec<&TextLine> = lines.iter().collect();
    sorted.sort_by_key(|line| (line.region.middle_y(), line.region.x));
    sorted
}

/// Whether a line is the ONLINE / OFFLINE tab strip over the character list, by the pack's words.
pub fn is_tab_line(pack: &LanguagePack, text: &str) -> bool {
    [TAB_ONLINE, TAB_OFFLINE]
        .into_iter()
        .any(|key| pack.begins_with(text, key) || pack.is_squashed_word(text, key))
}

/// Where the lines of one character card sit.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CardAnchor {
    pub title: TitleLine,
    /// The title is `None` only because no line was read above the name (not because that line is the tab strip or a
    /// level line): the title may be there unread, so the screen reader checks the pixels of `title_band`.
    pub title_unseen: bool,
    pub name: Region,
    pub level: Region,
}

/// How far a card's title line sits above its name line, from the middle of one to the middle of the other, measured on a
/// 1080 px high full-screen client (see `card_line_gap`).
const TITLE_OFFSET_AT_1080: u32 = 31;

/// The widest title of the pack (`Baroness`, `Matriarch`, `Patriarch`, `Conqueror`...) has nine letters, each about as wide
/// as the line is high.
const WIDEST_TITLE_LETTERS: u32 = 9;

/// Where a card's title would be drawn: the name's line moved up by the title offset scaled with the client height, as
/// wide as the name twice, or as the widest title of the pack when that is wider. `None` when it would leave the frame.
pub fn title_band(name: Region, frame_height: u32) -> Option<Region> {
    let offset = (TITLE_OFFSET_AT_1080 * frame_height + 540) / 1080;
    Some(Region {
        x: name.x,
        y: name.y.checked_sub(offset)?,
        width: (name.width * 2).max(name.height * WIDEST_TITLE_LETTERS),
        height: name.height,
    })
}

/// What sits directly above a card's name line.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TitleLine {
    /// No line within a card's height, or the ONLINE / OFFLINE tab, or another card's level line: the card has no title.
    None,
    /// A line that reads as a title of the pack.
    Known(Region),
    /// A line that is there but is none of the above: a title the engine garbled. The card is refused (a hardcore card
    /// would otherwise read as softcore and land on the wrong ladder).
    Unknown,
}

impl TitleLine {
    /// The region of a known title line.
    pub fn known(self) -> Option<Region> {
        match self {
            Self::Known(region) => Some(region),
            Self::None | Self::Unknown => None,
        }
    }

    /// How much a variant's view of the title line is trusted when variants disagree: a known title over an unknown line
    /// over none (a refusal is safer than a card without its title).
    fn rank(self) -> u8 {
        match self {
            Self::Known(_) => 2,
            Self::Unknown => 1,
            Self::None => 0,
        }
    }
}

/// The cards in the lines read from the character list, top to bottom. A card is found by its "Level N <Class>" line (the
/// level word of the pack and a level); its name is the line just above that one, its title the line above the name only
/// when that line is a known title of the pack. The ONLINE / OFFLINE tab is never a name or a title. A level line with no
/// line above it within a card's height yields no card, and so does a name line that is itself a level line.
pub fn find_cards(pack: &LanguagePack, lines: &[TextLine], frame_height: u32) -> Vec<CardAnchor> {
    let sorted = top_down(lines);
    let gap = card_line_gap(frame_height);
    let is_level = |line: &TextLine| crate::character_screen::level_of(&line.text, pack).is_some();
    let near = |lower: &TextLine, upper: &TextLine| {
        let apart = lower
            .region
            .middle_y()
            .saturating_sub(upper.region.middle_y());
        apart > 0 && apart <= gap
    };
    let mut cards = Vec::new();
    for (index, level) in sorted.iter().enumerate() {
        if !is_level(level) {
            continue;
        }
        let Some(name) = index.checked_sub(1).map(|above| sorted[above]) else {
            continue;
        };
        if !near(level, name) || is_level(name) || is_tab_line(pack, &name.text) {
            continue;
        }
        let above = index
            .checked_sub(2)
            .map(|above| sorted[above])
            .filter(|line| near(name, line));
        // Under the tab strip the title may be there unread too: the band is checked for ink.
        let title_unseen = above.is_none_or(|line| is_tab_line(pack, &line.text));
        let title = match above {
            None => TitleLine::None,
            Some(line) if is_tab_line(pack, &line.text) || is_level(line) => TitleLine::None,
            Some(line) if pack.read_title_word(&line.text).is_some() => {
                TitleLine::Known(line.region)
            }
            Some(_) => TitleLine::Unknown,
        };
        cards.push(CardAnchor {
            title,
            title_unseen,
            name: name.region,
            level: level.region,
        });
    }
    cards
}

/// The cards found in any variant's lines. A card is the same card in two variants when their level lines overlap
/// vertically; the first variant that found it gives its regions, except that the title line of the most trusted view wins
/// (`TitleLine::rank`) and the level line of the widest view wins (the first on a tie). Top to bottom.
pub fn find_cards_in_variants(
    pack: &LanguagePack,
    variants: &[Vec<TextLine>],
    frame_height: u32,
) -> Vec<CardAnchor> {
    let mut cards: Vec<CardAnchor> = Vec::new();
    for lines in variants {
        for found in find_cards(pack, lines, frame_height) {
            let mut same = cards
                .iter_mut()
                .find(|card| overlap_vertically(card.level, found.level));
            // The level box of the widest view: a view that read only part of the line must not decide the box the class
            // is read again from (card-level-box CLB-01); the first view stays on a tie.
            if let Some(card) = same.as_deref_mut()
                && found.level.width > card.level.width
            {
                card.level = found.level;
            }
            match same {
                Some(card) if found.title.rank() > card.title.rank() => {
                    card.title = found.title;
                    card.title_unseen = found.title_unseen;
                }
                // Two views with no title: unseen only when no variant saw the tab strip or a level line there.
                Some(card) if found.title.rank() == card.title.rank() => {
                    card.title_unseen = card.title_unseen && found.title_unseen;
                }
                Some(_) => {}
                None => cards.push(found),
            }
        }
    }
    cards.sort_by_key(|card| card.level.middle_y());
    cards
}

/// Whether two boxes share rows.
fn overlap_vertically(a: Region, b: Region) -> bool {
    a.y < b.bottom() && b.y < a.bottom()
}

/// The popup's options found in any variant's lines: the first variant that found a difficulty gives its line.
pub fn popup_options_in_variants(
    pack: &LanguagePack,
    variants: &[Vec<TextLine>],
) -> Vec<(Difficulty, Region)> {
    DIFFICULTIES
        .into_iter()
        .filter_map(|difficulty| {
            variants
                .iter()
                .flat_map(|lines| popup_options(pack, lines))
                .find(|(found, _)| *found == difficulty)
        })
        .collect()
}

/// Whether any variant's lines show the popup's title.
pub fn popup_title_in_variants(pack: &LanguagePack, variants: &[Vec<TextLine>]) -> bool {
    variants
        .iter()
        .flatten()
        .any(|line| is_popup_title(pack, &line.text))
}

/// The Party panel in any variant's lines: open when any variant shows the title; the label and field of the first variant
/// that found the label with a field under it (the one whose field box is the tallest, the first on a tie: a variant that
/// clips the line's strokes gives a thin box that reads partly, screen-recognition T6), else of the first that found the
/// label.
pub fn find_party_in_variants(
    pack: &LanguagePack,
    variants: &[Vec<TextLine>],
    frame_height: u32,
) -> PartyAnchors {
    let found: Vec<PartyAnchors> = variants
        .iter()
        .map(|lines| find_party(pack, lines, frame_height))
        .collect();
    let field_height = |party: &&PartyAnchors| party.field.map_or(0, |field| field.height);
    let chosen = found
        .iter()
        .filter(|party| party.label.is_some() && party.field.is_some())
        .fold(None, |best: Option<&PartyAnchors>, party| match best {
            Some(held) if field_height(&held) >= field_height(&party) => Some(held),
            _ => Some(party),
        })
        .or_else(|| found.iter().find(|party| party.label.is_some()));
    PartyAnchors {
        open: found.iter().any(|party| party.open),
        label: chosen.and_then(|party| party.label),
        field: chosen.and_then(|party| party.field),
    }
}

/// Whether any word of `text` starts the pack's Life or Mana label: the in-game HUD's two labels. The line may begin with
/// other text the engine joined to it, so every word is tried as the start of the label.
fn is_hud_line(pack: &LanguagePack, text: &str) -> bool {
    let words: Vec<&str> = text.split_whitespace().collect();
    (0..words.len()).any(|start| {
        let rest = words[start..].join(" ");
        pack.begins_with(&rest, LIFE) || pack.begins_with(&rest, MANA)
    })
}

/// The first line of `lines` (top to bottom) that shows the HUD's Life or Mana label: the in-game marker, found anywhere in
/// the bottom band (`ScreenRegion::HudBand`), not at one fixed place. Its box is what the tracker remembers.
pub fn find_hud(pack: &LanguagePack, lines: &[TextLine]) -> Option<Region> {
    top_down(lines)
        .into_iter()
        .find(|line| is_hud_line(pack, &line.text))
        .map(|line| line.region)
}

/// The HUD's label line in any variant's lines: the first variant that found one gives its box.
pub fn find_hud_in_variants(pack: &LanguagePack, variants: &[Vec<TextLine>]) -> Option<Region> {
    variants.iter().find_map(|lines| find_hud(pack, lines))
}

/// The least height of a HUD label line, in thousandths of the client height (1.4 %). Measured on the real prints (`ocr-real`,
/// 2026-12): the HUD's "Life:" label is 21 to 22 px high on the 1033 to 1045 high clients (about 2.0 % of the client), and
/// the false line the game-search lobby shows in the HUD band ("maintainer-gamesearch-pt-full-answer-full", English words) is
/// 9 px high (about 0.85 % of the client).
pub const HUD_LABEL_MIN_HEIGHT_PERMILLE: u32 = 14;

/// The least right end of an automap label line, in thousandths of the client width (90 %): the line must end in the right
/// part of the client. Measured on the real prints (`ocr-real`, 2026-12): the automap's "Difficulty:" line ends at x 1900
/// (fixed box, 1920 wide client) and 1893 (area search), a ratio of 0.986 or more; the false line of the lobby's game-search
/// screen ends at x 1613 to 1648, a ratio of 0.859 or less, on all 20 game-search prints. The line sits between the two with
/// room on both sides; the drawn boxes of the unit tests (right end 0.911) are above it.
pub const AUTOMAP_LABEL_MIN_RIGHT_END_PERMILLE: u32 = 900;

/// Whether a line of the bottom band can be the HUD label by its size: at least `HUD_LABEL_MIN_HEIGHT_PERMILLE` of the client
/// height high.
fn is_hud_sized(region: Region, frame_height: u32) -> bool {
    u64::from(region.height) * 1000
        >= u64::from(HUD_LABEL_MIN_HEIGHT_PERMILLE) * u64::from(frame_height)
}

/// Whether a line of the top-right area can be the automap label by its place: its right end is at least
/// `AUTOMAP_LABEL_MIN_RIGHT_END_PERMILLE` of the client width from the left.
fn is_automap_placed(region: Region, frame_width: u32) -> bool {
    (u64::from(region.x) + u64::from(region.width)) * 1000
        >= u64::from(AUTOMAP_LABEL_MIN_RIGHT_END_PERMILLE) * u64::from(frame_width)
}

/// `find_hud` for a frame of a known size: a line shorter than `HUD_LABEL_MIN_HEIGHT_PERMILLE` of the client height is not the
/// label (the game-search lobby shows a small line there), so the box the tracker remembers is never that line's.
pub fn find_hud_in_frame(
    pack: &LanguagePack,
    lines: &[TextLine],
    frame_height: u32,
) -> Option<Region> {
    top_down(lines)
        .into_iter()
        .find(|line| is_hud_line(pack, &line.text) && is_hud_sized(line.region, frame_height))
        .map(|line| line.region)
}

/// `find_hud_in_variants` for a frame of a known size.
pub fn find_hud_in_variants_in_frame(
    pack: &LanguagePack,
    variants: &[Vec<TextLine>],
    frame_height: u32,
) -> Option<Region> {
    variants
        .iter()
        .find_map(|lines| find_hud_in_frame(pack, lines, frame_height))
}

/// The first line of `lines` (top to bottom) that is the pack's "Create New" button, found anywhere in the bottom-right area
/// (`ScreenRegion::CreateNewArea`), not at one fixed place: the character list's marker. The line must be the word itself
/// (the rule of the fixed box), so another line of the area is never taken for it. Its box is what the tracker remembers.
pub fn find_create_new(pack: &LanguagePack, lines: &[TextLine]) -> Option<Region> {
    top_down(lines)
        .into_iter()
        .find(|line| {
            pack.is_word(&line.text, CREATE_NEW) || pack.is_near_word(&line.text, CREATE_NEW)
        })
        .map(|line| line.region)
}

/// The "Create New" line in any variant's lines: the first variant that found one gives its box.
pub fn find_create_new_in_variants(
    pack: &LanguagePack,
    variants: &[Vec<TextLine>],
) -> Option<Region> {
    variants
        .iter()
        .find_map(|lines| find_create_new(pack, lines))
}

/// Whether any word of `text` starts the pack's automap difficulty label ("Difficulty: Hell"): the line may begin with other
/// text the engine joined to it, so every word is tried as the start of the label.
fn is_automap_line(pack: &LanguagePack, text: &str) -> bool {
    let words: Vec<&str> = text.split_whitespace().collect();
    (0..words.len()).any(|start| pack.begins_with(&words[start..].join(" "), DIFFICULTY_LABEL))
}

/// The first line of `lines` (top to bottom) that shows the automap's "Difficulty:" label, found anywhere in the top-right
/// area (`ScreenRegion::AutomapArea`), not at one fixed place. Its box is what the tracker remembers.
pub fn find_automap(pack: &LanguagePack, lines: &[TextLine]) -> Option<Region> {
    top_down(lines)
        .into_iter()
        .find(|line| is_automap_line(pack, &line.text))
        .map(|line| line.region)
}

/// The automap's label line in any variant's lines: the first variant that found one gives its box.
pub fn find_automap_in_variants(pack: &LanguagePack, variants: &[Vec<TextLine>]) -> Option<Region> {
    variants.iter().find_map(|lines| find_automap(pack, lines))
}

/// `find_automap` for a frame of a known size: a line that does not end in the right part of the client
/// (`AUTOMAP_LABEL_MIN_RIGHT_END_PERMILLE`) is not the label (the game-search lobby shows one further left), so the box the
/// tracker remembers is never that line's.
pub fn find_automap_in_frame(
    pack: &LanguagePack,
    lines: &[TextLine],
    frame_width: u32,
) -> Option<Region> {
    top_down(lines)
        .into_iter()
        .find(|line| {
            is_automap_line(pack, &line.text) && is_automap_placed(line.region, frame_width)
        })
        .map(|line| line.region)
}

/// `find_automap_in_variants` for a frame of a known size.
pub fn find_automap_in_variants_in_frame(
    pack: &LanguagePack,
    variants: &[Vec<TextLine>],
    frame_width: u32,
) -> Option<Region> {
    variants
        .iter()
        .find_map(|lines| find_automap_in_frame(pack, lines, frame_width))
}

/// A line of the automap's text column that shows a game name (GNR-06): where the line sits and the text that has the shape of
/// a generated name, which is the whole line or only its end.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NameLine {
    /// The box of the whole line in the frame.
    pub region: Region,
    /// The text that parsed as a name: the line, the text after its last `:` or `;`, or its last word, in that order of
    /// preference. Matched against the room's name by `game_name_match`, and never logged or sent.
    pub text: String,
}

/// Whether `text` has the shape of a generated game name once normalised: `mm`, letters, `-`, digits (ADR 017). Only the
/// shape; whether it is the room's name is `game_name_match`'s rule.
fn has_name_shape(text: &str) -> bool {
    // The engine may space a name it reads (`mm baalh-19`); a generated name holds no space, so they go before the shape test,
    // as `game_name_match::read_field` drops them before the comparison.
    let normal = normalise(&text.split_whitespace().collect::<String>());
    let Some((letters, digits)) = normal.rsplit_once('-') else {
        return false;
    };
    let kind = letters.strip_prefix("mm");
    kind.is_some_and(|kind| !kind.is_empty() && kind.chars().all(|c| c.is_ascii_lowercase()))
        && !digits.is_empty()
        && digits.chars().all(|c| c.is_ascii_digit())
}

/// The text of a line that has the shape of a name: the whole line first, then what follows its last `:` or `;` (the automap
/// writes `<label>: <name>` on one line and the engine may keep the label glued to the name), then its last word.
fn name_in_line(text: &str) -> Option<String> {
    let after_label = text.rsplit([':', ';']).next().unwrap_or(text);
    let last_word = text.split_whitespace().next_back().unwrap_or("");
    [text, after_label, last_word]
        .into_iter()
        .map(str::trim)
        .find(|candidate| has_name_shape(candidate))
        .map(str::to_string)
}

/// The first line of `lines` (top to bottom) that shows a game name, found anywhere in the top-right band
/// (`ScreenRegion::AutomapName`): the automap shows the name on one line with its label, so there is no word to anchor on and
/// the line is found by the shape of its text.
pub fn find_name_line(lines: &[TextLine]) -> Option<NameLine> {
    top_down(lines).into_iter().find_map(|line| {
        Some(NameLine {
            region: line.region,
            text: name_in_line(&line.text)?,
        })
    })
}

/// The name line of each variant that has one, in the variants' order.
pub fn find_name_line_in_variants(variants: &[Vec<TextLine>]) -> Vec<NameLine> {
    variants
        .iter()
        .filter_map(|lines| find_name_line(lines))
        .collect()
}

/// Whether a line of the popup area is the popup's title.
pub fn is_popup_title(pack: &LanguagePack, text: &str) -> bool {
    pack.is_word(text, SELECT_DIFFICULTY) || pack.is_squashed_word(text, SELECT_DIFFICULTY)
}

/// The popup's options in the order the popup lists them.
pub const DIFFICULTIES: [Difficulty; 3] =
    [Difficulty::Normal, Difficulty::Nightmare, Difficulty::Hell];

fn position(difficulty: Difficulty) -> i64 {
    DIFFICULTIES
        .iter()
        .position(|listed| *listed == difficulty)
        .map_or(0, |index| index as i64)
}

/// The popup's options found by their word in the lines of its area: the first line that reads as each difficulty.
pub fn popup_options(pack: &LanguagePack, lines: &[TextLine]) -> Vec<(Difficulty, Region)> {
    let sorted = top_down(lines);
    DIFFICULTIES
        .into_iter()
        .filter_map(|difficulty| {
            sorted
                .iter()
                .find(|line| pack.read_difficulty(&line.text) == Some(difficulty))
                .map(|line| (difficulty, line.region))
        })
        .collect()
}

/// Where the options the lines did not show sit, when two options were found: the popup's options are evenly spaced, so a
/// missing one is at the pitch of the two found. Fewer than two found fix no pitch, and three leave nothing missing.
pub fn missing_options(found: &[(Difficulty, Region)]) -> Vec<(Difficulty, Region)> {
    let [(first, first_region), (second, second_region)] = found else {
        return Vec::new();
    };
    let steps = position(*second) - position(*first);
    let pitch = (i64::from(second_region.y) - i64::from(first_region.y)) / steps;
    DIFFICULTIES
        .into_iter()
        .filter(|difficulty| difficulty != first && difficulty != second)
        .filter_map(|difficulty| {
            let y = i64::from(first_region.y) + pitch * (position(difficulty) - position(*first));
            Some((
                difficulty,
                Region {
                    y: u32::try_from(y).ok()?,
                    ..*first_region
                },
            ))
        })
        .collect()
}

/// What the lines of the Party panel's area show.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PartyAnchors {
    /// Whether a line reads as the panel's title (the whole word or a prefix of it, as `party_panel_open` decides).
    pub open: bool,
    /// The "Game Name" label.
    pub label: Option<Region>,
    /// The line just under the label, which holds the game name when the eye icon revealed it.
    pub field: Option<Region>,
}

/// The Party panel in the lines of its area: the title line, the "Game Name" label line, and the line just below the label
/// that horizontally overlaps it (the field's box), within the field's distance. The "Password" label and a second label
/// are never the field.
pub fn find_party(pack: &LanguagePack, lines: &[TextLine], frame_height: u32) -> PartyAnchors {
    let sorted = top_down(lines);
    let open = sorted.iter().any(|line| pack.party_panel_open(&line.text));
    let label = sorted
        .iter()
        .find(|line| pack.is_label(&line.text, GAME_NAME, &[PASSWORD]))
        .copied();
    let field = label.and_then(|label| {
        sorted
            .iter()
            .find(|line| {
                let apart = line
                    .region
                    .middle_y()
                    .saturating_sub(label.region.middle_y());
                apart > 0
                    && apart <= field_gap(frame_height)
                    && line.region.x < label.region.right() + scaled(30, frame_height)
                    && line.region.right() + scaled(30, frame_height) > label.region.x
                    && !pack.is_word(&line.text, PASSWORD)
                    && !pack.is_near_word(&line.text, PASSWORD)
            })
            .map(|line| line.region)
    });
    PartyAnchors {
        open,
        label: label.map(|label| label.region),
        field,
    }
}

/// Which anchor of the Party panel a line of its area matches, for the diagnostics (no text is ever printed): `title`,
/// `label` (the same rule as `find_party`), `password` or `none`.
pub fn party_line_anchor(pack: &LanguagePack, text: &str) -> &'static str {
    if pack.party_panel_open(text) {
        "title"
    } else if pack.is_label(text, GAME_NAME, &[PASSWORD]) {
        "label"
    } else if pack.is_near_word(text, PASSWORD) {
        "password"
    } else {
        "none"
    }
}

/// Where the field's box sits when no line was found under the label (a masked field has no text the engine reads): the
/// box under the label, as wide as the reference field. Reading it gives the blank that means masked.
pub fn field_below(label: Region, frame_height: u32) -> Region {
    Region {
        x: label.x.saturating_sub(scaled(30, frame_height)),
        y: label.bottom(),
        width: scaled(156, frame_height),
        height: scaled(38, frame_height),
    }
}

/// `region` grown by `pad` pixels on every side, kept inside a frame of `width` × `height`. A tight line box clips the
/// strokes of the glyphs; the rows of the game's lists are far enough apart for a few pixels.
pub fn padded(region: Region, pad: u32, width: u32, height: u32) -> Region {
    let x = region.x.saturating_sub(pad);
    let y = region.y.saturating_sub(pad);
    let right = region.right().saturating_add(pad).min(width);
    let bottom = region.bottom().saturating_add(pad).min(height);
    Region {
        x,
        y,
        width: right.saturating_sub(x),
        height: bottom.saturating_sub(y),
    }
}

/// The box to read the Party panel in on the next frames, once its label was found (screen-recognition T6, as the HUD's
/// tracked box): from above the title to under the field, and from left of the label to right of the title, clamped to the
/// frame. Measured on the prints: the title sits 42 px above the label and 100 px to its right (1033 reference).
pub fn party_track_box(label: Region, frame_width: u32, frame_height: u32) -> Region {
    let x = label.x.saturating_sub(scaled(60, frame_height));
    let y = label.y.saturating_sub(scaled(75, frame_height));
    let right = label
        .x
        .saturating_add(scaled(280, frame_height))
        .min(frame_width);
    let bottom = label
        .bottom()
        .saturating_add(scaled(75, frame_height))
        .min(frame_height);
    Region {
        x,
        y,
        width: right.saturating_sub(x),
        height: bottom.saturating_sub(y),
    }
}

/// The padding of a line's box, in pixels of a client `height` px high: 3 px on the reference client, never less than 2.
pub fn line_pad(frame_height: u32) -> u32 {
    scaled(3, frame_height).max(2)
}

#[cfg(test)]
mod tests {
    use super::{
        CardAnchor, field_below, find_cards, find_party, line_pad, missing_options, padded,
        party_line_anchor, popup_options,
    };
    use crate::characters::Difficulty;
    use crate::language::LanguagePack;
    use crate::vision::{Region, TextLine};

    /// A line of text centred on `y`, 16 px high, from `x` to `x + width`.
    fn line(text: &str, x: u32, y: u32, width: u32) -> TextLine {
        TextLine {
            text: text.to_string(),
            region: Region {
                x,
                y: y - 8,
                width,
                height: 16,
            },
        }
    }

    fn column(text: &str, y: u32) -> TextLine {
        line(text, 1560, y, 220)
    }

    fn pack() -> LanguagePack {
        LanguagePack::english()
    }

    fn centre(region: Region) -> u32 {
        region.middle_y()
    }

    /// The right column of the maintainer's full-screen 1920×1080 print: the tabs, a titled card, an untitled card.
    fn full_screen_column() -> Vec<TextLine> {
        vec![
            column("ONLINE OFFLINE", 53),
            column("MATRIARCH", 87),
            column("vukVuka", 118),
            column("Level 88 Sorceress", 141),
            column("vukaDao", 210),
            column("Level 11 Sorceress", 233),
        ]
    }

    /// The same list on the 1920×1033 reference client (a title region at 61, names at 91 and 181).
    fn reference_column() -> Vec<TextLine> {
        vec![
            column("MATRIARCH", 61),
            column("vukVuka", 91),
            column("Level 88 Sorceress", 113),
            column("vukaDao", 181),
            column("Level 11 Sorceress", 203),
        ]
    }

    fn rows(cards: &[CardAnchor]) -> Vec<(Option<u32>, u32, u32)> {
        cards
            .iter()
            .map(|card| {
                (
                    card.title.known().map(centre),
                    centre(card.name),
                    centre(card.level),
                )
            })
            .collect()
    }

    #[test]
    fn the_cards_of_a_full_screen_client_are_found_by_their_level_lines() {
        let cards = find_cards(&pack(), &full_screen_column(), 1080);
        assert_eq!(
            rows(&cards),
            [(Some(87), 118, 141), (None, 210, 233)],
            "the title is the line above the name, the second card has none"
        );
    }

    #[test]
    fn the_cards_of_the_reference_client_are_found_the_same_way() {
        let cards = find_cards(&pack(), &reference_column(), 1033);
        assert_eq!(rows(&cards), [(Some(61), 91, 113), (None, 181, 203)]);
    }

    #[test]
    fn the_tab_line_over_an_untitled_first_card_is_not_a_title() {
        let lines = vec![
            column("ONLINE OFFLINE", 53),
            column("vukVuka", 118),
            column("Level 88 Sorceress", 141),
        ];
        let cards = find_cards(&pack(), &lines, 1080);
        assert_eq!(rows(&cards), [(None, 118, 141)]);
        // Even a tab that sits within a card's height of the name is not a title.
        let close = vec![
            column("ONLINE OFFLINE", 96),
            column("vukVuka", 118),
            column("Level 88 Sorceress", 141),
        ];
        assert_eq!(rows(&find_cards(&pack(), &close, 1080)), [(None, 118, 141)]);
    }

    #[test]
    fn a_line_above_the_name_that_is_no_known_title_is_an_unknown_title() {
        let lines = vec![
            column("Marshal", 87),
            column("vukVuka", 118),
            column("Level 88 Sorceress", 141),
        ];
        let cards = find_cards(&pack(), &lines, 1080);
        assert_eq!(cards.len(), 1);
        assert_eq!(cards[0].title, super::TitleLine::Unknown);
        // A line farther than a card's height above the name is no title line at all.
        let far = vec![
            column("Marshal", 40),
            column("vukVuka", 118),
            column("Level 88 Sorceress", 141),
        ];
        assert_eq!(
            find_cards(&pack(), &far, 1080)[0].title,
            super::TitleLine::None
        );
    }

    #[test]
    fn a_title_is_unseen_only_when_no_line_was_read_above_the_name() {
        let unseen = |lines: &[TextLine]| find_cards(&pack(), lines, 1080)[0].title_unseen;
        let card = [column("vukVuka", 118), column("Level 88 Sorceress", 141)];
        // Nothing within a card's height above the name: the title may be there unread.
        assert!(unseen(&card));
        // The tab strip, a level line or a garbled line right above the name explain what is above it.
        for above in ["Level 88 Sorceress", "Marshal", "MATRIARCH"] {
            let mut lines = vec![column(above, 96)];
            lines.extend(card.clone());
            assert!(!unseen(&lines), "{above}");
        }
        // The tab strip right above the name hides a title that was not read: the band is checked.
        let mut under_tab = vec![column("ONLINE OFFLINE", 96)];
        under_tab.extend(card.clone());
        assert!(unseen(&under_tab));
    }

    #[test]
    fn a_card_is_unseen_in_the_merge_only_when_every_view_of_it_is() {
        use super::find_cards_in_variants;
        let card = [column("vukVuka", 118), column("Level 88 Sorceress", 141)];
        let mut with_tab = vec![column("ONLINE OFFLINE", 96)];
        with_tab.extend(card.clone());
        let bare = card.to_vec();
        let merged = |variants: &[Vec<TextLine>]| find_cards_in_variants(&pack(), variants, 1080);
        assert!(merged(&[bare.clone(), bare.clone()])[0].title_unseen);
        assert!(merged(&[bare.clone(), with_tab.clone()])[0].title_unseen);
        assert!(merged(&[with_tab.clone(), bare.clone()])[0].title_unseen);
        let mut with_level = vec![column("Level 88 Sorceress", 96)];
        with_level.extend(card.clone());
        assert!(!merged(&[with_tab.clone(), with_level.clone()])[0].title_unseen);
        assert!(!merged(&[with_level, with_tab])[0].title_unseen);
        // A title line found in one view wins over the bare one.
        let mut titled = vec![column("MATRIARCH", 87)];
        titled.extend(card);
        let cards = merged(&[bare, titled]);
        assert!(!cards[0].title_unseen);
        assert!(matches!(cards[0].title, super::TitleLine::Known(_)));
    }

    #[test]
    fn two_views_of_one_card_take_the_widest_level_box_and_the_first_name_box() {
        // card-level-box T1 (rule 14), flipped by T3 (CLB-01): the first view that found the card gives its name box; the
        // level box is the widest one any view saw (the first on a tie) (field test 2026-12-01: a first
        // view of "Level 11" without the class word, 70 px wide, over a second one with the whole 220 px line).
        use super::find_cards_in_variants;
        let short = vec![
            line("vukaDao", 1560, 118, 100),
            line("Level 11", 1560, 141, 70),
        ];
        let whole = vec![
            line("vukaDao", 1562, 118, 100),
            line("Level 11 Sorceress", 1560, 141, 220),
        ];
        let merged = |variants: &[Vec<TextLine>]| find_cards_in_variants(&pack(), variants, 1080);
        let cards = merged(&[short.clone(), whole.clone()]);
        assert_eq!(cards.len(), 1);
        assert_eq!(cards[0].level.width, 220, "the widest view's box");
        assert_eq!(cards[0].name.x, 1560, "the first view's name box");
        let cards = merged(&[whole, short]);
        assert_eq!(cards.len(), 1);
        assert_eq!(cards[0].level.width, 220, "the widest view's box");
        assert_eq!(cards[0].name.x, 1562);
    }

    #[test]
    fn two_views_of_one_card_with_level_boxes_as_wide_keep_the_first_views_box() {
        // card-level-box CLB-01: on a tie of widths the first view stays (the box the class is read from does not move for
        // a view that saw no more).
        use super::find_cards_in_variants;
        let first = vec![
            line("vukaDao", 1560, 118, 100),
            line("Level 11 Sorceress", 1560, 141, 220),
        ];
        let second = vec![
            line("vukaDao", 1560, 118, 100),
            line("Level 11 Sorceress", 1566, 141, 220),
        ];
        let cards = find_cards_in_variants(&pack(), &[first, second], 1080);
        assert_eq!(cards.len(), 1);
        assert_eq!((cards[0].level.x, cards[0].level.width), (1560, 220));
    }

    #[test]
    fn two_views_of_two_cards_keep_the_cards_in_order_from_top_to_bottom() {
        use super::find_cards_in_variants;
        let first = vec![
            line("vukVuka", 1560, 118, 100),
            line("Level 88 Sorceress", 1560, 141, 220),
            line("vukaDao", 1560, 210, 100),
            line("Level 11", 1560, 233, 70),
        ];
        let second = vec![
            line("vukaDao", 1560, 210, 100),
            line("Level 11 Sorceress", 1560, 233, 220),
        ];
        let cards = find_cards_in_variants(&pack(), &[second, first], 1080);
        let widths: Vec<u32> = cards.iter().map(|card| card.level.width).collect();
        assert_eq!(
            widths,
            vec![220, 220],
            "top to bottom, the first view's boxes"
        );
        assert!(cards[0].level.y < cards[1].level.y);
    }

    #[test]
    fn the_title_band_is_the_name_line_moved_up_by_the_title_offset() {
        use super::title_band;
        let name = Region {
            x: 1560,
            y: 110,
            width: 100,
            height: 16,
        };
        // 31 px at 1080, 30 px at 1033 (scaled with the height), 16 px high.
        let at_1080 = title_band(name, 1080).unwrap();
        assert_eq!((at_1080.x, at_1080.y, at_1080.height), (1560, 79, 16));
        assert_eq!(title_band(name, 1033).unwrap().y, 80);
        // Twice the name's width, or nine letters when that is wider.
        assert_eq!(at_1080.width, 200);
        let short = Region { width: 40, ..name };
        assert_eq!(title_band(short, 1080).unwrap().width, 144);
        // A band that would leave the top of the frame is none.
        assert_eq!(title_band(Region { y: 20, ..name }, 1080), None);
    }

    #[test]
    fn the_previous_cards_level_line_right_above_a_name_is_no_title() {
        let lines = vec![
            column("Level 88 Sorceress", 100),
            column("vukaDao", 130),
            column("Level 11 Sorceress", 153),
        ];
        let cards = find_cards(&pack(), &lines, 1080);
        assert_eq!(cards.len(), 1);
        assert_eq!(cards[0].title, super::TitleLine::None);
    }

    #[test]
    fn a_missing_level_line_yields_no_card() {
        let lines = vec![
            column("MATRIARCH", 87),
            column("vukVuka", 118),
            column("vukaDao", 210),
            column("Level 11 Sorceress", 233),
        ];
        let cards = find_cards(&pack(), &lines, 1080);
        assert_eq!(
            rows(&cards),
            [(None, 210, 233)],
            "only the card with its level line"
        );
        assert!(find_cards(&pack(), &lines[..2], 1080).is_empty());
    }

    #[test]
    fn a_level_line_far_from_any_line_above_has_no_name_and_yields_no_card() {
        let lines = vec![column("vukVuka", 100), column("Level 88 Sorceress", 160)];
        assert!(
            find_cards(&pack(), &lines, 1080).is_empty(),
            "60 px is another card"
        );
        let alone = vec![column("Level 88 Sorceress", 160)];
        assert!(find_cards(&pack(), &alone, 1080).is_empty());
    }

    #[test]
    fn the_previous_cards_level_line_is_not_the_next_cards_name() {
        // The second card's name was not read: the line above its level line is the first card's level line, 92 px up.
        let lines = vec![
            column("vukVuka", 118),
            column("Level 88 Sorceress", 141),
            column("Level 11 Sorceress", 233),
        ];
        assert_eq!(rows(&find_cards(&pack(), &lines, 1080)), [(None, 118, 141)]);
        // Close enough to be within the gap, still a level line and not a name.
        let adjacent = vec![
            column("Level 88 Sorceress", 141),
            column("Level 11 Sorceress", 170),
        ];
        assert!(find_cards(&pack(), &adjacent, 1080).is_empty());
    }

    #[test]
    fn the_lines_are_taken_top_down_whatever_their_order() {
        let mut lines = full_screen_column();
        lines.reverse();
        assert_eq!(
            rows(&find_cards(&pack(), &lines, 1080)),
            [(Some(87), 118, 141), (None, 210, 233)]
        );
    }

    /// The Select Difficulty popup of the full-screen print: the title and the three options.
    fn popup(title: u32, normal: u32, nightmare: u32, hell: u32) -> Vec<TextLine> {
        let centred = |text: &str, y| line(text, 860, y, 200);
        vec![
            centred("SELECT DIFFICULTY", title),
            centred("NORMAL", normal),
            centred("NIGHTMARE", nightmare),
            centred("HELL", hell),
        ]
    }

    #[test]
    fn the_popup_options_are_found_by_their_word_in_both_geometries() {
        for lines in [popup(385, 455, 521, 586), popup(353, 422, 486, 550)] {
            let found = popup_options(&pack(), &lines);
            let difficulties: Vec<Difficulty> = found.iter().map(|(d, _)| *d).collect();
            assert_eq!(
                difficulties,
                [Difficulty::Normal, Difficulty::Nightmare, Difficulty::Hell]
            );
            assert!(missing_options(&found).is_empty());
        }
        let found = popup_options(&pack(), &popup(385, 455, 521, 586));
        assert_eq!(centre(found[2].1), 586);
    }

    #[test]
    fn an_option_the_lines_missed_is_placed_at_the_pitch_of_the_other_two() {
        let mut lines = popup(385, 455, 521, 586);
        lines.remove(1);
        let missing = missing_options(&popup_options(&pack(), &lines));
        assert_eq!(missing.len(), 1);
        assert_eq!(missing[0].0, Difficulty::Normal);
        assert_eq!(centre(missing[0].1), 456, "the pitch is 65 px: 521 - 65");
        let mut lines = popup(385, 455, 521, 586);
        lines.remove(2);
        let missing = missing_options(&popup_options(&pack(), &lines));
        assert_eq!(missing[0].0, Difficulty::Nightmare);
        assert_eq!(missing[0].1.y, (455 - 8 + 586 - 8) / 2);
        let mut lines = popup(385, 455, 521, 586);
        lines.remove(3);
        let missing = missing_options(&popup_options(&pack(), &lines));
        assert_eq!(missing[0].0, Difficulty::Hell);
        assert_eq!(centre(missing[0].1), 587, "the pitch is 66 px: 521 + 66");
    }

    #[test]
    fn one_option_found_fixes_no_pitch() {
        let lines = popup(385, 455, 521, 586);
        let found = popup_options(&pack(), &lines[1..2]);
        assert_eq!(found.len(), 1);
        assert!(missing_options(&found).is_empty());
        assert!(missing_options(&[]).is_empty());
    }

    /// The Party panel of the full-screen print: the title, the label, the revealed game name and the password label.
    fn party(title: u32, label: u32, field: Option<u32>, password: u32) -> Vec<TextLine> {
        let mut lines = vec![
            line("PARTY", 350, title, 70),
            line("GAME NAME", 280, label, 90),
            line("PASSWORD", 285, password, 80),
        ];
        if let Some(y) = field {
            lines.push(line("MF-FAST-RUN-O1", 255, y, 140));
        }
        lines
    }

    #[test]
    fn the_label_read_with_the_windows_ocr_noise_still_anchors_the_field() {
        for noisy in ["GA m E N A me", "GA me' N Arne", "GA me N AllTE"] {
            let mut lines = party(146, 183, Some(210), 250);
            lines[1].text = noisy.to_string();
            let found = find_party(&pack(), &lines, 1033);
            assert_eq!(found.label.map(centre), Some(183), "{noisy}");
            assert_eq!(found.field.map(centre), Some(210), "{noisy}");
        }
        assert_eq!(
            party_line_anchor(&pack(), "PA SS W ORD"),
            "password",
            "spaces do not hide the Password label"
        );
    }

    #[test]
    fn the_game_name_is_the_line_just_under_its_label_in_both_geometries() {
        for (lines, height, field) in [
            (party(153, 192, Some(220), 262), 1080, 220),
            (party(146, 183, Some(210), 250), 1033, 210),
        ] {
            let found = find_party(&pack(), &lines, height);
            assert!(found.open);
            assert_eq!(
                found.label.map(centre),
                lines.get(1).map(|l| centre(l.region))
            );
            assert_eq!(found.field.map(centre), Some(field));
        }
    }

    #[test]
    fn a_masked_field_has_no_line_and_the_password_label_is_never_the_field() {
        let lines = party(153, 192, None, 240);
        let found = find_party(&pack(), &lines, 1080);
        assert!(found.open);
        assert!(found.label.is_some());
        assert_eq!(
            found.field, None,
            "the password label 48 px under is not the game name"
        );
        let label = found.label.expect("the label");
        let below = field_below(label, 1080);
        assert_eq!(below.y, label.bottom());
        assert_eq!(below.width, 163);
        assert_eq!(below.height, 40);
        assert_eq!(below.x, label.x - 31);
    }

    #[test]
    fn a_closed_panel_or_a_missing_label_finds_what_it_finds() {
        let lines = vec![line("MF-FAST-RUN-O1", 255, 220, 140)];
        let found = find_party(&pack(), &lines, 1080);
        assert!(!found.open);
        assert_eq!(found.label, None);
        assert_eq!(
            found.field, None,
            "a line with no label above it is not a field"
        );
        let tooltip = vec![line("PAR", 350, 153, 40)];
        assert!(
            find_party(&pack(), &tooltip, 1080).open,
            "a prefix of the title"
        );
    }

    #[test]
    fn a_line_under_the_label_but_far_to_the_side_or_too_low_is_not_the_field() {
        let side = vec![
            line("GAME NAME", 280, 192, 90),
            line("MF-FAST-RUN-O1", 900, 220, 140),
        ];
        assert_eq!(find_party(&pack(), &side, 1080).field, None);
        let low = vec![
            line("GAME NAME", 280, 192, 90),
            line("MF-FAST-RUN-O1", 255, 260, 140),
        ];
        assert_eq!(find_party(&pack(), &low, 1080).field, None, "68 px under");
    }

    #[test]
    fn a_card_found_in_any_variant_is_merged_by_its_level_line_and_a_known_title_wins() {
        use super::{TitleLine, find_cards_in_variants};
        let garbled = vec![
            column("QZXWVKJ", 87),
            column("vukVuka", 118),
            column("Level 88 Sorceress", 141),
        ];
        let nothing = vec![column("vukVuka", 119)];
        let clean = vec![
            column("MATRIARCH", 87),
            column("vukVuka", 120),
            column("Level 88 Sorceress", 143),
        ];
        let cards = find_cards_in_variants(&pack(), &[garbled.clone(), nothing, clean], 1080);
        assert_eq!(cards.len(), 1, "one card, its level lines overlap");
        assert!(matches!(cards[0].title, TitleLine::Known(_)));
        // The card is found from a later variant alone, and a garbled title alone refuses.
        let only_later = find_cards_in_variants(&pack(), &[vec![], garbled], 1080);
        assert_eq!(only_later.len(), 1);
        assert_eq!(only_later[0].title, TitleLine::Unknown);
        // Two cards of two variants stay two, top to bottom.
        let two = find_cards_in_variants(
            &pack(),
            &[full_screen_column()[3..].to_vec(), full_screen_column()],
            1080,
        );
        assert_eq!(two.len(), 2);
        assert!(centre(two[0].level) < centre(two[1].level));
    }

    fn level_card(name: u32, level: u32) -> Vec<TextLine> {
        vec![column("vukVuka", name), column("Level 88 Sorceress", level)]
    }

    #[test]
    fn two_card_lines_are_one_card_up_to_four_percent_of_the_height_apart() {
        // At 1080 the gap is 43 px, measured from the middle of one line to the middle of the other.
        assert_eq!(find_cards(&pack(), &level_card(98, 141), 1080).len(), 1);
        assert!(
            find_cards(&pack(), &level_card(97, 141), 1080).is_empty(),
            "44 px apart is another card"
        );
        // The same edge for the title above the name.
        let title = |y| {
            let mut lines = vec![column("MATRIARCH", y)];
            lines.extend(level_card(118, 141));
            find_cards(&pack(), &lines, 1080)
        };
        assert!(title(75).first().is_some_and(|c| c.title.known().is_some()));
        assert_eq!(title(74)[0].title, super::TitleLine::None);
        // A line on the very same row is not above.
        assert!(find_cards(&pack(), &level_card(141, 141), 1080).is_empty());
        assert_eq!(find_cards(&pack(), &level_card(140, 141), 1080).len(), 1);
    }

    #[test]
    fn an_unreadable_title_in_any_variant_outranks_no_title_line() {
        use super::{TitleLine, find_cards_in_variants};
        let untitled = level_card(118, 141);
        let mut unknown = vec![column("QZXWVKJ", 87)];
        unknown.extend(level_card(118, 141));
        for variants in [
            [untitled.clone(), unknown.clone()],
            [unknown.clone(), untitled.clone()],
        ] {
            let cards = find_cards_in_variants(&pack(), &variants, 1080);
            assert_eq!(cards.len(), 1);
            assert_eq!(cards[0].title, TitleLine::Unknown, "the card is refused");
        }
        let cards = find_cards_in_variants(&pack(), &[untitled.clone(), untitled], 1080);
        assert_eq!(cards[0].title, TitleLine::None);
        // A known title still outranks an unknown one, in either order.
        let mut known = vec![column("MATRIARCH", 87)];
        known.extend(level_card(118, 141));
        for variants in [[known.clone(), unknown.clone()], [unknown, known]] {
            let cards = find_cards_in_variants(&pack(), &variants, 1080);
            assert!(matches!(cards[0].title, TitleLine::Known(_)));
        }
    }

    #[test]
    fn boxes_that_only_touch_do_not_share_rows() {
        use super::overlap_vertically;
        let at = |y, height| Region {
            x: 0,
            y,
            width: 10,
            height,
        };
        // Rows 10..20 and 20..30: the first box ends where the second begins, so they are two lines (two cards), not one.
        assert!(!overlap_vertically(at(10, 10), at(20, 10)));
        assert!(!overlap_vertically(at(20, 10), at(10, 10)));
        assert!(overlap_vertically(at(10, 11), at(20, 10)), "one row shared");
        assert!(overlap_vertically(at(20, 10), at(10, 11)));
        assert!(overlap_vertically(at(10, 30), at(15, 5)), "one inside");
    }

    #[test]
    fn the_field_is_within_five_percent_of_the_height_under_the_label() {
        // At 1080 the gap is 54 px, from the middle of the label to the middle of the line.
        let panel = |y| {
            vec![
                line("GAME NAME", 280, 192, 90),
                line("MF-FAST-RUN-O1", 255, y, 140),
            ]
        };
        assert_eq!(
            find_party(&pack(), &panel(246), 1080).field.map(centre),
            Some(246)
        );
        assert_eq!(find_party(&pack(), &panel(247), 1080).field, None);
        // A line on the label's own row is beside it, not under it.
        assert_eq!(find_party(&pack(), &panel(192), 1080).field, None);
        assert_eq!(
            find_party(&pack(), &panel(193), 1080).field.map(centre),
            Some(193)
        );
    }

    #[test]
    fn the_field_may_start_up_to_the_margin_beyond_the_label_on_either_side() {
        // The label spans x 280..370; the margin at 1080 is 31 px (the same as `field_below`).
        let at = |x, width| {
            vec![
                line("GAME NAME", 280, 192, 90),
                line("MF-FAST-RUN-O1", x, 220, width),
            ]
        };
        let field = |lines: Vec<TextLine>| find_party(&pack(), &lines, 1080).field;
        assert!(field(at(400, 140)).is_some(), "starts 30 px past the end");
        assert!(field(at(401, 140)).is_none(), "starts 31 px past the end");
        assert!(
            field(at(110, 140)).is_some(),
            "ends at 250, 30 px before the label"
        );
        assert!(field(at(109, 140)).is_none(), "ends at 249, 31 px before");
    }

    #[test]
    fn a_garbled_password_label_under_the_game_name_is_never_the_field() {
        // The game name is masked, so there is no field line; the Password label sits 48 px under the Game Name label.
        for garbled in ["PASSW0RD", "PA55WORD", "PASSVVORD", "PASSWORD"] {
            let lines = vec![
                line("PARTY", 350, 153, 70),
                line("GAME NAME", 280, 192, 90),
                line(garbled, 285, 240, 80),
            ];
            let found = find_party(&pack(), &lines, 1080);
            assert_eq!(found.field, None, "{garbled} is the Password label");
        }
        // A real game name under the label is still the field.
        let lines = vec![
            line("GAME NAME", 280, 192, 90),
            line("MF-FAST-RUN-O1", 255, 220, 140),
            line("PA55WORD", 285, 262, 80),
        ];
        assert_eq!(
            find_party(&pack(), &lines, 1080).field.map(centre),
            Some(220)
        );
    }

    #[test]
    fn a_popup_option_or_label_found_in_one_variant_counts() {
        use super::{find_party_in_variants, popup_options_in_variants, popup_title_in_variants};
        let full = popup(385, 455, 521, 586);
        let found =
            popup_options_in_variants(&pack(), &[full[2..3].to_vec(), vec![], full[1..2].to_vec()]);
        let words: Vec<Difficulty> = found.iter().map(|(d, _)| *d).collect();
        assert_eq!(words, [Difficulty::Normal, Difficulty::Nightmare]);
        assert!(popup_title_in_variants(
            &pack(),
            &[vec![], full[..1].to_vec()]
        ));
        let panel = party(153, 192, Some(220), 262);
        let label_only: Vec<TextLine> = panel[1..2].to_vec();
        let found = find_party_in_variants(
            &pack(),
            &[panel[..1].to_vec(), label_only, panel.clone()],
            1080,
        );
        assert!(found.open && found.label.is_some());
        assert_eq!(
            found.field.map(centre),
            Some(220),
            "the label and field of the first variant that has both"
        );
    }

    #[test]
    fn a_label_without_a_field_does_not_outrank_a_later_variant_with_both() {
        // Pins today (rule 14, `find_party_in_variants`): only a variant with a label AND a field competes on the field's
        // height. A drawn field line of height 0 ties a label-only variant's 0, so the first-wins tie would keep the
        // label-only variant (no field) if it competed.
        use super::find_party_in_variants;
        let label_only = party(153, 192, None, 262);
        let mut both = party(153, 190, Some(220), 262);
        both[3].region.height = 0;
        let found = find_party_in_variants(&pack(), &[label_only, both], 1080);
        assert_eq!(found.label.map(centre), Some(190));
        assert!(found.field.is_some(), "the variant with the field");
    }

    #[test]
    fn of_two_variants_with_label_and_field_of_the_same_size_the_first_is_chosen() {
        // Pins today (screen-recognition T6): the first variant with a label and a field gives the field's box.
        use super::find_party_in_variants;
        let first = party(153, 192, Some(220), 262);
        let second = party(153, 192, Some(224), 262);
        let found = find_party_in_variants(&pack(), &[first, second], 1080);
        assert_eq!(found.field.map(centre), Some(220));
    }

    #[test]
    fn of_two_variants_with_label_and_field_the_taller_field_box_is_chosen() {
        // The six pt-BR 1045 prints: one variant clips the field line to 7 px, another reads it at 11 px (ocr-real
        // diagnostics); the clipped box read the name partly.
        use super::find_party_in_variants;
        let thin = {
            let mut lines = party(153, 192, Some(220), 262);
            lines[3].region.height = 7;
            lines
        };
        let tall = party(153, 192, Some(224), 262);
        let found = find_party_in_variants(&pack(), &[thin.clone(), tall.clone()], 1080);
        assert_eq!(
            found.field.map(centre),
            Some(224),
            "the 16 px box, not the 7 px one"
        );
        let found = find_party_in_variants(&pack(), &[tall, thin], 1080);
        assert_eq!(found.field.map(centre), Some(224));
    }

    #[test]
    fn the_tab_strip_is_told_from_a_card_line() {
        use super::is_tab_line;
        for tab in ["ONLINE OFFLINE", "Online", "OFFLINE", "O NLINE OFFLINE"] {
            assert!(is_tab_line(&pack(), tab), "{tab}");
        }
        for other in ["vukVuka", "Level 88 Sorceress", "MATRIARCH", ""] {
            assert!(!is_tab_line(&pack(), other), "{other}");
        }
    }

    #[test]
    fn the_tracked_party_box_holds_the_title_and_the_field_of_the_measured_prints() {
        use super::party_track_box;
        let r = |x, y, width, height| Region {
            x,
            y,
            width,
            height,
        };
        // (height, label, title, field) in the boxes the `ocr-real` diagnostics measured: 1033 English, 1045 pt-BR.
        for (height, label, title, field) in [
            (
                1033,
                r(275, 159, 86, 10),
                r(367, 117, 67, 15),
                r(267, 189, 103, 8),
            ),
            (
                1045,
                r(264, 171, 40, 9),
                r(364, 129, 71, 15),
                r(269, 199, 95, 10),
            ),
        ] {
            let tracked = party_track_box(label, 1920, height);
            for inner in [label, title, field] {
                assert!(
                    tracked.x <= inner.x
                        && tracked.y <= inner.y
                        && inner.right() <= tracked.right()
                        && inner.bottom() <= tracked.bottom(),
                    "{inner:?} in {tracked:?} at {height}"
                );
            }
            assert!(tracked.width < 400 && tracked.height < 240, "a small box");
        }
        // Clamped to the frame.
        let edge = party_track_box(r(1800, 1000, 90, 12), 1920, 1033);
        assert!(edge.right() <= 1920 && edge.bottom() <= 1033);
    }

    #[test]
    fn the_party_area_holds_the_title_label_and_field_of_both_clients() {
        use crate::layout::{PanelRegion, panel_region};
        for (height, title, label, field) in [(1080, 153, 192, 220), (1033, 146, 183, 210)] {
            let area = panel_region(PanelRegion::PartyPanel, 1920, height).expect("resolves");
            for (x, y) in [(400, title), (320, label), (255, field), (395, field)] {
                assert!(
                    area.x <= x && x < area.right() && area.y <= y && y < area.bottom(),
                    "({x}, {y}) is in the party area at {height}"
                );
            }
        }
    }

    #[test]
    fn the_party_area_is_the_wide_top_left_of_every_client_height() {
        // Changed expectation (screen-recognition T6, SCR-04; orchestrator's decision): the area T2 pinned (6% to 28% of the
        // height, from x 230) did not give the line pass the "Nome" label of the six pt-BR 1045 prints (the same lines read
        // in the client's top-left 30% x 40% did), so the Party lines are searched there, a word search over a wide area.
        use crate::layout::{PanelRegion, panel_region};
        for height in [1033u32, 1045, 1056, 1080] {
            let area = panel_region(PanelRegion::PartyPanel, 1920, height).expect("resolves");
            assert_eq!((area.x, area.y), (0, 0), "at {height}");
            assert!(area.width.abs_diff(576 * height / 1033) <= 1, "at {height}");
            assert!(
                area.height.abs_diff(413 * height / 1033) <= 1,
                "at {height}"
            );
            // The title, label and field of the measured prints (1033 English, 1045 pt-BR) are inside it.
            let (title, label, field) = if height == 1045 {
                (136, 176, 204)
            } else {
                (
                    153 * height / 1080,
                    192 * height / 1080,
                    220 * height / 1080,
                )
            };
            for (x, y) in [(400, title), (280, label), (300, field)] {
                assert!(
                    area.right() > x && area.bottom() > y,
                    "({x}, {y}) at {height}"
                );
            }
        }
    }

    #[test]
    fn padding_stays_inside_the_frame() {
        let region = Region {
            x: 1,
            y: 1,
            width: 10,
            height: 10,
        };
        assert_eq!(
            padded(region, 3, 20, 20),
            Region {
                x: 0,
                y: 0,
                width: 14,
                height: 14
            }
        );
        assert_eq!(padded(region, 3, 8, 8).width, 8);
        assert_eq!(line_pad(1033), 3);
        assert_eq!(line_pad(1080), 3);
        assert_eq!(line_pad(300), 2, "never under 2 px");
    }

    #[test]
    fn the_popup_title_is_the_word_or_the_word_with_stray_spaces_and_nothing_else() {
        use super::is_popup_title;
        for title in [
            "Select Difficulty",
            "SELECT DIFFICULTY",
            "select  difficulty",
        ] {
            assert!(is_popup_title(&pack(), title), "{title} is the word");
        }
        // Small caps read with stray spaces: only the squashed reading tells it from other text.
        for title in [
            "SELECT DIFFI CULTY",
            "Sel ect Diff iculty",
            "SelectDifficulty",
        ] {
            assert!(
                is_popup_title(&pack(), title),
                "{title} is the squashed word"
            );
        }
        for other in ["NORMAL", "NIGHTMARE", "HELL", "", "SELECT"] {
            assert!(!is_popup_title(&pack(), other), "{other} is not the title");
        }
    }
}

#[cfg(test)]
mod hud_tests {
    use super::{find_hud, find_hud_in_variants};
    use crate::language::LanguagePack;
    use crate::vision::{Region, TextLine};

    fn line(text: &str, x: u32, y: u32) -> TextLine {
        TextLine {
            text: text.to_string(),
            region: Region {
                x,
                y,
                width: 150,
                height: 20,
            },
        }
    }

    #[test]
    fn the_life_line_is_found_wherever_the_band_puts_it() {
        let english = LanguagePack::english();
        for (x, y) in [(400, 826), (432, 865), (900, 900)] {
            let lines = [line("Life: 925 / 925", x, y)];
            assert_eq!(find_hud(&english, &lines), Some(lines[0].region));
        }
    }

    #[test]
    fn the_mana_line_alone_is_the_marker_too() {
        let lines = [line("Mana: 400 / 400", 1500, 870)];
        assert!(find_hud(&LanguagePack::english(), &lines).is_some());
    }

    #[test]
    fn a_label_the_engine_joined_to_other_text_or_misread_is_found() {
        let english = LanguagePack::english();
        assert!(find_hud(&english, &[line("1 2 Life: 925 / 925", 400, 826)]).is_some());
        assert!(find_hud(&english, &[line("Lite: 925 / 925", 400, 826)]).is_some());
    }

    #[test]
    fn other_text_of_the_band_is_not_the_marker() {
        let english = LanguagePack::english();
        let lines = [line("Town Portal", 700, 880), line("Level 88", 900, 880)];
        assert_eq!(find_hud(&english, &lines), None);
        assert_eq!(find_hud(&english, &[]), None);
    }

    #[test]
    fn the_automap_difficulty_line_is_found_wherever_the_area_puts_it() {
        use super::{find_automap, find_automap_in_variants};
        let english = LanguagePack::english();
        for (x, y) in [(1750, 52), (1700, 90), (1500, 140)] {
            let lines = [line("Difficulty: Hell", x, y)];
            assert_eq!(find_automap(&english, &lines), Some(lines[0].region));
        }
        let joined = [line("Act 1 Difficulty: Normal", 1600, 60)];
        assert!(find_automap(&english, &joined).is_some());
        let variants = [vec![], vec![line("Difficulty: Hell", 1750, 52)]];
        assert!(find_automap_in_variants(&english, &variants).is_some());
    }

    fn boxed(text: &str, x: u32, y: u32, width: u32, height: u32) -> TextLine {
        TextLine {
            text: text.to_string(),
            region: Region {
                x,
                y,
                width,
                height,
            },
        }
    }

    #[test]
    fn the_real_automap_label_boxes_are_found_on_a_1920_wide_frame() {
        // Pinned on the real prints (`ocr-real` 2026-12): the fixed box (x 1750, y 52, 150 x 16) and the area search
        // (x 1701, y 85, 192 x 11); both end within 27 px of the client's right edge.
        use super::find_automap;
        let english = LanguagePack::english();
        for (x, y, width, height) in [(1750, 52, 150, 16), (1701, 85, 192, 11)] {
            let lines = [boxed("Difficulty: Hell", x, y, width, height)];
            assert_eq!(find_automap(&english, &lines), Some(lines[0].region));
        }
    }

    #[test]
    fn the_real_hud_label_box_is_found_on_a_1033_high_frame() {
        // Pinned on the real prints: the label is x 400-405, y 826-838, 160-162 x 21-22 on 1033 to 1045 high clients.
        let english = LanguagePack::english();
        for (x, y, width, height) in [(400, 826, 160, 21), (405, 838, 162, 22)] {
            let lines = [boxed("Life: 925 / 925", x, y, width, height)];
            assert_eq!(find_hud(&english, &lines), Some(lines[0].region));
        }
    }

    #[test]
    fn the_real_labels_pass_the_frame_rules_and_the_lobby_lines_do_not() {
        use super::{
            find_automap_in_frame, find_automap_in_variants_in_frame, find_hud_in_frame,
            find_hud_in_variants_in_frame,
        };
        let english = LanguagePack::english();
        // The real automap boxes end at 1900 and 1893 of 1920 (0.986 or more).
        for (x, y, width, height) in [(1750, 52, 150, 16), (1701, 85, 192, 11)] {
            let lines = [boxed("Difficulty: Hell", x, y, width, height)];
            assert_eq!(
                find_automap_in_frame(&english, &lines, 1920),
                Some(lines[0].region)
            );
        }
        // The lobby's false line: x 1464, w 183 ends at 1647 (0.858); x 1521, w 92 at 1613.
        for (x, width) in [(1464, 183), (1521, 92), (1465, 183)] {
            let lines = [boxed("Difficulty: Hell", x, 156, width, 14)];
            assert_eq!(find_automap_in_frame(&english, &lines, 1920), None);
        }
        // A true line after a false one is the one found, and any variant may give it.
        let false_line = boxed("Difficulty: Hell", 1464, 156, 183, 14);
        let real = boxed("Difficulty: Hell", 1701, 85, 192, 11);
        assert_eq!(
            find_automap_in_frame(&english, &[false_line.clone(), real.clone()], 1920),
            Some(real.region)
        );
        assert_eq!(
            find_automap_in_variants_in_frame(
                &english,
                &[vec![false_line], vec![real.clone()]],
                1920
            ),
            Some(real.region)
        );
        // The real HUD label: 21 px high on a 1033 high client (2.0 %).
        let label = [boxed("Life: 925 / 925", 400, 826, 161, 21)];
        assert_eq!(
            find_hud_in_frame(&english, &label, 1033),
            Some(label[0].region)
        );
        // The lobby's false line: 9 px high on a 1080 high client (0.83 %).
        let small = [boxed("Life: 925 / 925", 405, 1052, 162, 9)];
        assert_eq!(find_hud_in_frame(&english, &small, 1080), None);
        assert_eq!(
            find_hud_in_variants_in_frame(&english, &[small.to_vec(), label.to_vec()], 1033),
            Some(label[0].region)
        );
    }

    #[test]
    fn the_frame_rules_stop_at_their_thresholds() {
        use super::{find_automap_in_frame, find_hud_in_frame};
        let english = LanguagePack::english();
        // 90 % of 1920 is 1728: a right end of 1727 is out, 1728 is in.
        let at = |end: u32| [boxed("Difficulty: Hell", end - 100, 60, 100, 14)];
        assert_eq!(find_automap_in_frame(&english, &at(1727), 1920), None);
        assert!(find_automap_in_frame(&english, &at(1728), 1920).is_some());
        // 1.4 % of 1080 is 15.12: 15 px is out, 16 is in; of 1033 it is 14.46: 14 is out, 15 is in.
        let high = |height: u32| [boxed("Life: 925 / 925", 400, 826, 160, height)];
        assert_eq!(find_hud_in_frame(&english, &high(15), 1080), None);
        assert!(find_hud_in_frame(&english, &high(16), 1080).is_some());
        assert_eq!(find_hud_in_frame(&english, &high(14), 1033), None);
        assert!(find_hud_in_frame(&english, &high(15), 1033).is_some());
    }

    #[test]
    fn other_text_of_the_area_is_not_the_automap_marker() {
        use super::{find_automap, find_automap_in_variants};
        let english = LanguagePack::english();
        let lines = [
            line("Rogue Encampment", 1700, 40),
            line("Level 88", 1700, 70),
        ];
        assert_eq!(find_automap(&english, &lines), None);
        assert_eq!(find_automap(&english, &[]), None);
        assert_eq!(find_automap_in_variants(&english, &[vec![], vec![]]), None);
    }

    #[test]
    fn any_variant_finds_it() {
        let english = LanguagePack::english();
        let variants = [vec![], vec![line("Life: 9 / 9", 400, 826)]];
        assert!(find_hud_in_variants(&english, &variants).is_some());
        assert_eq!(find_hud_in_variants(&english, &[vec![], vec![]]), None);
    }
}

/// ocr-protection (game-name-reading T4): the automap's difficulty marker and the lines of the top-right column as they read
/// before `find_name_line` joins them. A line that is only a game name is not the marker, and a name beside the label does
/// not change the marker's box. These pass on the code as it was.
#[cfg(test)]
mod pin_before_name_line {
    use super::find_automap;
    use crate::language::LanguagePack;
    use crate::vision::{Region, TextLine};

    fn line(text: &str, x: u32, y: u32) -> TextLine {
        TextLine {
            text: text.to_string(),
            region: Region {
                x,
                y,
                width: 160,
                height: 14,
            },
        }
    }

    #[test]
    fn a_game_name_alone_is_not_the_automap_marker() {
        let english = LanguagePack::english();
        for text in ["mmbaalh-19", "Game: mmbaalh-19", "mmchaosh-20"] {
            assert_eq!(
                find_automap(&english, &[line(text, 1735, 34)]),
                None,
                "{text}"
            );
        }
    }

    #[test]
    fn the_marker_is_found_beside_a_name_line_and_keeps_its_own_box() {
        let english = LanguagePack::english();
        let lines = [
            line("Game: mmbaalh-19", 1735, 34),
            line("Difficulty: Hell", 1750, 52),
        ];
        assert_eq!(find_automap(&english, &lines), Some(lines[1].region));
    }
}

/// game-name-reading T4: the name line of the automap, by the shape of its text, at the sizes the maintainer plays at.
#[cfg(test)]
mod name_line_tests {
    use super::{find_name_line, find_name_line_in_variants};
    use crate::layout::{ScreenRegion, screen_region};
    use crate::vision::{Region, TextLine};

    fn line(text: &str, x: u32, y: u32, width: u32, height: u32) -> TextLine {
        TextLine {
            text: text.to_string(),
            region: Region {
                x,
                y,
                width,
                height,
            },
        }
    }

    fn found(lines: &[TextLine]) -> Option<String> {
        find_name_line(lines).map(|found| found.text)
    }

    /// A line drawn at the measured position of the English print (1920x1033: x 1735, y 34, 155x13) scaled to `height`.
    fn drawn(text: &str, height: u32) -> TextLine {
        let at = |reference: u32| reference * height / 1033;
        line(text, 1735, at(34), 155, at(13).max(1))
    }

    #[test]
    fn the_name_is_found_at_each_height_inside_the_band() {
        for height in [1033, 1045, 1056, 1080] {
            let band =
                screen_region(ScreenRegion::AutomapName, 1920, height).expect("the band resolves");
            for text in ["mmbaalh-19", "Game: mmbaalh-19", "Nome do Jogo: mmbaalh-19"] {
                let lines = [drawn(text, height)];
                let named = find_name_line(&lines).expect("the name line is found");
                assert_eq!(named.region, lines[0].region);
                assert_eq!(named.text, "mmbaalh-19");
                let region = named.region;
                assert!(
                    band.x <= region.x && region.bottom() <= band.bottom(),
                    "{height}"
                );
            }
        }
    }

    #[test]
    fn the_whole_line_is_tried_before_its_end() {
        assert_eq!(
            found(&[drawn("mmchaosh-20", 1045)]).as_deref(),
            Some("mmchaosh-20")
        );
        assert_eq!(
            found(&[drawn(" mmpvpn-3 ", 1033)]).as_deref(),
            Some("mmpvpn-3")
        );
    }

    #[test]
    fn a_label_glued_to_the_name_is_cut_at_the_last_colon_semicolon_or_word() {
        for text in [
            "Game Name: mmbaalh-19",
            "Game Name; mmbaalh-19",
            "Game Name:mmbaalh-19",
            "Nome do Jogo: mmbaalh-19",
            "label label mmbaalh-19",
            "a: b: mmbaalh-19",
        ] {
            assert_eq!(
                found(&[drawn(text, 1045)]).as_deref(),
                Some("mmbaalh-19"),
                "{text}"
            );
        }
    }

    #[test]
    fn the_name_reads_through_the_glyph_table_not_through_an_edit_distance() {
        // `B` read as 8 and the O as @: the shape test uses `normalise`, as the match does.
        assert!(found(&[drawn("Game: mm8aalh-19", 1033)]).is_some());
        assert!(found(&[drawn("Game: mmch@osh-20", 1033)]).is_some());
        // The last digit of the Portuguese print read as `9a`: a letter in the run number is not a name (glyphs: T10).
        assert_eq!(found(&[drawn("aaaa: mmchaosh-9a", 1045)]), None);
    }

    #[test]
    fn other_lines_of_the_column_are_not_names() {
        for text in [
            "Difficulty: Hell",
            "Dificuldade: Inferno",
            "Rogue Encampment",
            "Level 88",
            "mm-19",
            "mmbaalh-",
            "mmbaalh",
            "xxbaalh-19",
            "mmbaalh-1x9",
            "",
        ] {
            assert_eq!(found(&[drawn(text, 1033)]), None, "{text:?}");
        }
    }

    /// T11 pin (rule 14): before the shape test learns to read through the spaces the engine puts inside a name, the lines
    /// that are not a name stay refused with spaces in them, and the whole line is still tried before its end.
    #[test]
    fn pin_before_the_spacing_rule_spaced_lines_that_are_no_name_stay_refused() {
        for text in [
            "mm baalh",
            "Game: mm baalh-",
            "mm  -19",
            "xx baalh-19",
            "Game: mm baalh-1 x9",
            "Dificuldade: Inferno 19",
            "Level 88",
        ] {
            assert_eq!(found(&[drawn(text, 1033)]), None, "{text:?}");
        }
        assert_eq!(
            found(&[drawn("Game: mmbaalh-19", 1033)]).as_deref(),
            Some("mmbaalh-19")
        );
    }

    /// T11 (GNR-06): the engine spaced the name on the automap (`automap-other-spacing`: 29 of 500 variations of the English
    /// print, 10 of the Portuguese). The line is still the name line, and the room's match decides whether it is the room's.
    #[test]
    fn a_name_the_engine_spaced_is_still_a_name_line() {
        for text in [
            "mm baalh-19",
            "mmbaalh - 19",
            "Game: mm baalh-19",
            "Nome do Jogo: mmbaalh - 19",
            "mm baalh -19",
        ] {
            let named = find_name_line(&[drawn(text, 1033)]).unwrap_or_else(|| panic!("{text}"));
            assert_eq!(
                crate::game_name_match::read_field(&named.text, "mmbaalh-19"),
                crate::game_name_match::FieldRead::Matched,
                "{text}"
            );
            assert_eq!(
                crate::game_name_match::read_field(&named.text, "mmbaalh-18"),
                crate::game_name_match::FieldRead::Other,
                "{text}"
            );
        }
    }

    #[test]
    fn the_first_line_from_the_top_is_the_one() {
        let lines = [
            line("Game: mmcowsh-5", 1735, 60, 155, 13),
            line("Game: mmbaalh-19", 1735, 34, 155, 13),
            line("Difficulty: Hell", 1750, 52, 150, 16),
        ];
        assert_eq!(found(&lines).as_deref(), Some("mmbaalh-19"));
        assert_eq!(found(&[]), None);
    }

    #[test]
    fn each_variant_that_has_a_name_gives_one() {
        let variants = [
            vec![line("aaaa: aaaaaaaa-9a", 1728, 46, 166, 15)],
            vec![line("mmbaalh-19", 1728, 46, 166, 15)],
            vec![],
            vec![line("Game: mmbaalh-18", 1728, 46, 166, 15)],
        ];
        let names: Vec<String> = find_name_line_in_variants(&variants)
            .into_iter()
            .map(|named| named.text)
            .collect();
        assert_eq!(names, ["mmbaalh-19", "mmbaalh-18"]);
        assert!(find_name_line_in_variants(&[vec![], vec![]]).is_empty());
    }
}

/// pt-br-select-screen T10 (rule 14): the list marker's match as it is before the change, with the reads measured on the
/// maintainer's pt-BR print (`ocr-real`, 2026-11-30): the engine returns "CRIAR Neve" for the button "Criar Novo".
#[cfg(test)]
mod create_new_tests {
    use super::{find_create_new, find_create_new_in_variants};
    use crate::language::LanguagePack;
    use crate::vision::{Region, TextLine};

    fn line(text: &str) -> TextLine {
        TextLine {
            text: text.to_string(),
            region: Region {
                x: 1646,
                y: 897,
                width: 142,
                height: 13,
            },
        }
    }

    fn brazilian() -> LanguagePack {
        LanguagePack::from_words(
            "pt-BR",
            [
                ("party", "Grupo"),
                ("gameName", "Nome"),
                ("password", "Senha"),
                ("createNew", "Criar novo"),
            ]
            .map(|(key, word)| (key.to_string(), word.to_string())),
        )
        .expect("the pack builds")
    }

    #[test]
    fn the_marker_is_found_by_the_word_itself_in_any_case_and_spacing() {
        for text in [
            "Criar novo",
            "CRIAR NOVO",
            "CRIAR  NOVO",
            "criarnovo",
            "Criar Novo",
        ] {
            assert!(
                find_create_new(&brazilian(), &[line(text)]).is_some(),
                "{text}"
            );
        }
        assert!(find_create_new(&LanguagePack::english(), &[line("CREATE NEW")]).is_some());
    }

    #[test]
    fn the_real_misread_of_the_button_is_found_and_one_word_of_it_is_not() {
        // T10 pinned "CRIAR Neve" as not found; T11 (rule 14): the whole label within the vocabulary distance is the marker.
        for text in ["CRIAR Neve", "CRIAR NEVE", "Criar Neve"] {
            assert!(
                find_create_new(&brazilian(), &[line(text)]).is_some(),
                "{text}"
            );
        }
        for text in ["CRIAR", "Neve", "Criar", "Novo", ""] {
            assert!(
                find_create_new(&brazilian(), &[line(text)]).is_none(),
                "{text:?}"
            );
        }
        let variants = vec![vec![line("CRIAR")], vec![line("CRIAR Neve")]];
        assert!(find_create_new_in_variants(&brazilian(), &variants).is_some());
        let only_one_word = vec![vec![line("CRIAR")], vec![line("Neve")]];
        assert!(find_create_new_in_variants(&brazilian(), &only_one_word).is_none());
    }

    #[test]
    fn other_texts_of_the_screen_are_not_the_marker() {
        for text in [
            "ONLINE",
            "Vida: 925",
            "Jogar",
            "Lobby",
            "Opcoes",
            "Sair de Diablo II",
            "Nv. 88 Maga",
        ] {
            assert!(
                find_create_new(&brazilian(), &[line(text)]).is_none(),
                "{text}"
            );
        }
    }
}

/// any-resolution-reading T18 (AGENTS.md rule 14, "pinning tests first"): today's label-relative positions, exactly, at the
/// client heights of the real prints (1033, 1045, 1056 and 1080), before the measured scale of step 3 changes how they are
/// computed. The inputs are the boxes the real 1033 prints give (`ocr-real`, run 46368383257: the first card's name line at
/// (1576, 82) 236 x 18 and the Party label at (275, 159) 86 x 10); the pins are of what each function does with them at
/// each height, so a change of any of them, at any of these heights, fails here and not in a reading of a real print.
#[cfg(test)]
mod pin_label_relative {
    use super::{field_below, line_pad, party_track_box, title_band};
    use crate::layout::selection_band;
    use crate::vision::Region;

    const fn r(x: u32, y: u32, width: u32, height: u32) -> Region {
        Region {
            x,
            y,
            width,
            height,
        }
    }

    const NAME: Region = r(1576, 82, 236, 18);
    const LABEL: Region = r(275, 159, 86, 10);
    const HEIGHTS: [u32; 4] = [1033, 1045, 1056, 1080];

    #[test]
    fn the_title_band_above_a_name_is_pinned_at_the_heights_of_the_real_prints() {
        let want = [
            r(1576, 52, 472, 18),
            r(1576, 52, 472, 18),
            r(1576, 52, 472, 18),
            r(1576, 51, 472, 18),
        ];
        for (height, want) in HEIGHTS.into_iter().zip(want) {
            assert_eq!(title_band(NAME, height), Some(want), "{height}");
        }
    }

    #[test]
    fn the_gold_band_above_a_name_is_pinned_at_the_heights_of_the_real_prints() {
        let want = [
            r(1690, 39, 20, 14),
            r(1688, 38, 20, 14),
            r(1685, 38, 20, 14),
            r(1679, 37, 21, 15),
        ];
        for (height, want) in HEIGHTS.into_iter().zip(want) {
            assert_eq!(selection_band(NAME, 1920, height), Some(want), "{height}");
        }
    }

    #[test]
    fn the_field_under_a_label_is_pinned_at_the_heights_of_the_real_prints() {
        let want = [
            r(245, 169, 156, 38),
            r(245, 169, 158, 38),
            r(244, 169, 159, 39),
            r(244, 169, 163, 40),
        ];
        for (height, want) in HEIGHTS.into_iter().zip(want) {
            assert_eq!(field_below(LABEL, height), want, "{height}");
        }
    }

    #[test]
    fn the_tracked_party_box_is_pinned_at_the_heights_of_the_real_prints() {
        let want = [
            r(215, 84, 340, 160),
            r(214, 83, 344, 162),
            r(214, 82, 347, 164),
            r(212, 81, 356, 166),
        ];
        for (height, want) in HEIGHTS.into_iter().zip(want) {
            assert_eq!(party_track_box(LABEL, 1920, height), want, "{height}");
        }
    }

    #[test]
    fn the_line_pad_is_three_pixels_at_every_height_of_the_real_prints() {
        for height in HEIGHTS {
            assert_eq!(line_pad(height), 3, "{height}");
        }
    }
}
