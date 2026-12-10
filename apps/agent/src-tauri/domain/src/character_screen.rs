//! The character selection screen, read from the text its regions show (CHR-04, CHR-06, CHR-08, CHR-18). The OCR engine (core
//! and the app crate) reads a region; this module decides what the text means. It asks for a region only when a rule needs
//! it and keeps no state between frames. No I/O, no clock, no randomness.
//!
//! A region is read several times (the engine's variants, characters-reading T21) and the readings are combined here: a
//! marker or a popup label counts when any reading shows it; a card's title, name and class/level line need the majority of
//! the readings that agree, and a field the readings do not settle is unknown, so the card is not sent (CHR-06). A reader
//! that gives one reading per region is the case of one variant.

use crate::anchors;
use crate::characters::{Card, Class, Difficulty, Mode, Title, is_character_name};
use crate::language::{CREATE_NEW, DIFFICULTY_LABEL, LIFE, LanguagePack, title_key};
use crate::layout::{CARD_SLOTS, ScreenRegion};
use crate::presence::Screen;
use crate::ui_scale;
use crate::vision::{Region, TextLine};

/// What one frame shows: its screen, and the complete cards when it is the character selection screen (CHR-04, CHR-06).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Reading {
    pub screen: Screen,
    pub cards: Vec<Card>,
    /// How many card slots held any text (the regions the reader tried to settle into a card).
    pub slots_read: u8,
    /// How many popup options the popup's lines showed by their word (0 to 3). Local diagnostics only: with `slots_read`,
    /// the anchor counts that tell "nothing was found" from "found but refused".
    pub popup_options: u8,
    /// The slots that held text but settled no card, each with the field that refused it. Local diagnostics only.
    pub rejected: Vec<Rejection>,
    /// The scale of the interface the cards found measure, in thousandths of the 1033 client's (`ui_scale::measure`), when
    /// they could be measured; `None` otherwise. A number only: it goes on the look's span (`ui.scale.measured`).
    pub ui_scale_permille: Option<u32>,
    /// The refused slots of a frame with the popup open whose name settles alone (pt-br-select-screen b2): the name the dimmed
    /// card still shows, for `Reading::inherit_known`. Empty when the popup is closed.
    pub popup_names: Vec<PopupName>,
    /// What each refused slot's name line and level line read, variant by variant: the field diagnostic of a refusal. It
    /// decides nothing: the refusal above is settled before it is built.
    pub refused: Vec<RefusedCard>,
}

/// A card slot refused under the open popup whose name line settles, and what the popup says of it. The name is a character's: it
/// is never logged, never put on a span and never shown in a diagnostic.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PopupName {
    pub slot: u8,
    pub name: String,
    /// The difficulties the popup shows enabled, when this is the selected card and the popup's labels read.
    pub difficulties: Option<Vec<Difficulty>>,
}

impl Reading {
    /// b2 (pt-br-select-screen): the popup dims the card column, so its class, level and title may not read while its name
    /// does. A slot refused under the popup whose name is the name of exactly one card in `known` (cards read from a bright list
    /// frame earlier, in this session) takes that card's class, level and title, and the popup's difficulties when it is the selected
    /// one and when the popup lights all three difficulties. A name no bright list showed stays refused.
    #[must_use]
    pub fn inherit_known(mut self, known: &[Card]) -> Self {
        // The slots of the cards read on their own, in slot order: an inherited card goes to its slot's place.
        let mut slots: Vec<u8> = (0..self.slots_read)
            .filter(|slot| {
                !self
                    .rejected
                    .iter()
                    .any(|rejection| rejection.slot == *slot)
            })
            .collect();
        for named in std::mem::take(&mut self.popup_names) {
            let mut same = known
                .iter()
                .filter(|card| card.name().to_uppercase() == named.name.to_uppercase());
            let (Some(card), None) = (same.next(), same.next()) else {
                continue;
            };
            let card = match &named.difficulties {
                // A popup that lights fewer than the three difficulties may only be a darker image: the card stays refused.
                Some(difficulties) if difficulties.len() < 3 => continue,
                Some(difficulties) => card
                    .clone()
                    .with_popup_difficulties(difficulties)
                    .unwrap_or_else(|_| card.clone()),
                None => card.clone(),
            };
            self.rejected
                .retain(|rejection| rejection.slot != named.slot);
            let place = slots.partition_point(|slot| *slot < named.slot);
            slots.insert(place, named.slot);
            self.cards.insert(place.min(self.cards.len()), card);
        }
        self
    }
}

/// Why a card slot with text settled no card (CHR-06). A short code, never any text the screen showed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RejectReason {
    /// The title line was not read, or its readings neither agree nor read blank.
    TitleUnread,
    /// The name line was not read at all, or no reading is a name.
    NameUnread,
    /// Names were read but the readings do not agree on one.
    NameDisagree,
    /// The level word or the level of the level line is not settled.
    LevelUnread,
    /// The level is settled but the class is not.
    ClassUnread,
    /// The fields settled but together are not a card.
    CardInvalid,
}

impl RejectReason {
    /// The code the window shows.
    pub const fn code(self) -> &'static str {
        match self {
            Self::TitleUnread => "title-unread",
            Self::NameUnread => "name-unread",
            Self::NameDisagree => "name-disagree",
            Self::LevelUnread => "level-unread",
            Self::ClassUnread => "class-unread",
            Self::CardInvalid => "card-invalid",
        }
    }
}

/// A refused card slot and the reason.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rejection {
    pub slot: u8,
    pub reason: RejectReason,
}

impl Reading {
    /// A reading of a screen that shows no card slot.
    fn without_cards(screen: Screen) -> Self {
        Self {
            screen,
            cards: Vec::new(),
            slots_read: 0,
            popup_options: 0,
            rejected: Vec::new(),
            ui_scale_permille: None,
            popup_names: Vec::new(),
            refused: Vec::new(),
        }
    }
}

/// Whether a sampled pixel is the gold of a selected card's top border (CHR-06). The popup dims the list, so the gold of
/// the dimmed border is still well above the grey of an unselected one.
pub fn is_gold(red: u8, green: u8, blue: u8) -> bool {
    let (red, green, blue) = (u16::from(red), u16::from(green), u16::from(blue));
    red >= 70 && red >= blue + 40 && green >= blue + 30
}

/// The luma an enabled popup label reaches. The brightest 1% of the pixels of the Normal, Nightmare and Hell labels read 246
/// on the maintainer's popup screenshot of 2026-11-10, where all three are enabled. A label below 60% of that is dimmed,
/// the look of a difficulty the character does not have (CHR-18).
pub const ENABLED_LABEL_LUMA: u8 = 148;

/// The luma of a pixel: the BT.709 weights in integers.
pub fn luma(red: u8, green: u8, blue: u8) -> u8 {
    let weighted =
        (2126 * u32::from(red) + 7152 * u32::from(green) + 722 * u32::from(blue)) / 10_000;
    u8::try_from(weighted).unwrap_or(u8::MAX)
}

/// The brightness of a label: the luma of its brightest 1% of pixels, which are the strokes of its text rather than its
/// frame. `None` for a label with no pixels.
pub fn label_brightness(mut lumas: Vec<u8>) -> Option<u8> {
    lumas.sort_unstable();
    let last = lumas.len().checked_sub(1)?;
    lumas.get(last * 99 / 100).copied()
}

/// Whether a label is as bright as an enabled one (CHR-18).
pub fn is_enabled_label(brightness: u8) -> bool {
    brightness >= ENABLED_LABEL_LUMA
}

/// The readings of one region: one text per OCR variant, or `None` when the region could not be read at all.
pub type Readings = Option<Vec<String>>;

/// What the pixels of the band where a card's title would be drawn show (T13), when no line was read there.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BandRead {
    /// No text-like pixels: the card has no title.
    NoInk,
    /// The name line has too little contrast to tell ink from noise: the card is refused, never taken as untitled.
    Unclear,
    /// Text-like pixels: the band, read again once per OCR variant, each variant's lines apart (`None` when it could not
    /// be read at all).
    Ink(Option<Vec<Vec<String>>>),
}

/// What an unread title line amounts to once its band was checked (T13).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum UnseenTitle {
    /// The card has no title.
    NoTitle,
    /// The band reads as a title of the pack: these are the readings of the title line.
    Title(Vec<String>),
    /// There is ink the readings do not explain: the card is refused (an unread title must never be dropped).
    Unread,
}

/// The rule for a title line no variant read, settled line by line over every line of every variant: no ink is no title;
/// any line that reads as a known title of the pack gives that title (the tab strip beside it does not hide it); else the
/// lines that are the ONLINE / OFFLINE tab or a level line are dropped, and when none is left the card has no title; any
/// other line is unread.
pub fn settle_unseen_title(pack: &LanguagePack, band: BandRead) -> UnseenTitle {
    let variants = match band {
        BandRead::NoInk => return UnseenTitle::NoTitle,
        BandRead::Unclear => return UnseenTitle::Unread,
        BandRead::Ink(variants) => variants,
    };
    let Some(variants) = variants else {
        return UnseenTitle::Unread;
    };
    let is_title = |line: &String| pack.read_title_word(line).is_some();
    if variants.iter().flatten().any(is_title) {
        // One reading per variant: its title line, or blank when that variant saw none.
        let readings = variants
            .iter()
            .map(|lines| {
                lines
                    .iter()
                    .filter(|line| is_title(line))
                    .cloned()
                    .collect::<Vec<_>>()
                    .join(" ")
            })
            .collect();
        return UnseenTitle::Title(readings);
    }
    // A blank reading explains nothing: the ink is accounted for only by a tab or level line actually read in the band, and
    // no other line of text left over.
    let explained =
        |line: &String| anchors::is_tab_line(pack, line) || level_of(line, pack).is_some();
    let mut read = variants
        .iter()
        .flatten()
        .filter(|line| !line.trim().is_empty());
    let (mut seen_explained, mut seen_other) = (false, false);
    for line in read.by_ref() {
        if explained(line) {
            seen_explained = true;
        } else {
            seen_other = true;
        }
    }
    if seen_explained && !seen_other {
        return UnseenTitle::NoTitle;
    }
    UnseenTitle::Unread
}

/// Whether any reading of a region satisfies `test`.
fn any_reading(readings: &Readings, test: impl Fn(&str) -> bool) -> bool {
    readings
        .as_deref()
        .is_some_and(|all| all.iter().any(|read| test(read)))
}

/// What `read_screen` asks of the pixels of the frame (the text it asks of the OCR): `selected` says whether the card whose
/// name line is that region shows the gold frame; `lit` says whether a popup option (the region of its line) is as bright as
/// an enabled one (`is_enabled_label`); `title_ink` checks the pixels of the band (its first argument) where a title would
/// be drawn above a name line (its second argument) and reads the band again when there is ink, for a card whose title line
/// no variant read (`BandRead`, `settle_unseen_title`).
pub struct Probes<S, L, I> {
    pub selected: S,
    pub lit: L,
    pub title_ink: I,
}

/// Reads a character selection frame, anchored on what the screen shows (the full-screen incident, 0.1.3): the panels sit at
/// other offsets in a full-screen client than in a maximized one, so the cards and the popup's options are found by the text
/// of the lines read in their search areas (`anchors`), not at fixed offsets.
///
/// `text` returns the readings of a marker region (or `None` when it could not be read); `lines` returns the lines of a
/// search area (`ScreenRegion::PopupArea`, `ScreenRegion::CardColumn`) with where each sits; `field` returns the readings of
/// a region found that way, one per OCR variant, and settles under the same agreement rules as before;
/// the pixels it asks about are `probes`. `frame_height` scales the distances between lines.
pub fn read_screen<T, A, F, S, L, I>(
    pack: &LanguagePack,
    frame_height: u32,
    text: T,
    lines: A,
    field: F,
    probes: Probes<S, L, I>,
) -> Reading
where
    T: FnMut(ScreenRegion) -> Readings,
    A: FnMut(ScreenRegion) -> Vec<Vec<TextLine>>,
    F: FnMut(Region) -> Readings,
    S: FnMut(Region) -> bool,
    L: FnMut(Region) -> bool,
    I: FnMut(Region, Region) -> BandRead,
{
    read_screen_sized(pack, None, frame_height, text, lines, field, probes)
}

/// `read_screen` for a frame whose width is known: the automap's label must end in the right part of the client and the HUD's
/// label must be as high as the real one (`anchors::AUTOMAP_LABEL_MIN_RIGHT_END_PERMILLE`, `HUD_LABEL_MIN_HEIGHT_PERMILLE`),
/// so the game-search lobby's own lines are not taken for them (ARF-01, ARF-02).
pub fn read_screen_in_frame<T, A, F, S, L, I>(
    pack: &LanguagePack,
    frame_width: u32,
    frame_height: u32,
    text: T,
    lines: A,
    field: F,
    probes: Probes<S, L, I>,
) -> Reading
where
    T: FnMut(ScreenRegion) -> Readings,
    A: FnMut(ScreenRegion) -> Vec<Vec<TextLine>>,
    F: FnMut(Region) -> Readings,
    S: FnMut(Region) -> bool,
    L: FnMut(Region) -> bool,
    I: FnMut(Region, Region) -> BandRead,
{
    read_screen_sized(
        pack,
        Some(frame_width),
        frame_height,
        text,
        lines,
        field,
        probes,
    )
}

fn read_screen_sized<T, A, F, S, L, I>(
    pack: &LanguagePack,
    frame_width: Option<u32>,
    frame_height: u32,
    mut text: T,
    mut lines: A,
    mut field: F,
    mut probes: Probes<S, L, I>,
) -> Reading
where
    T: FnMut(ScreenRegion) -> Readings,
    A: FnMut(ScreenRegion) -> Vec<Vec<TextLine>>,
    F: FnMut(Region) -> Readings,
    S: FnMut(Region) -> bool,
    L: FnMut(Region) -> bool,
    I: FnMut(Region, Region) -> BandRead,
{
    let automap = any_reading(&text(ScreenRegion::AreaDifficulty), |read| {
        pack.begins_with(read, DIFFICULTY_LABEL)
    });
    if automap {
        return Reading::without_cards(Screen::AutomapOpen);
    }
    let in_game = any_reading(&text(ScreenRegion::Life), |read| {
        pack.begins_with(read, LIFE)
    });
    if in_game {
        return Reading::without_cards(Screen::InGame);
    }
    // The marker is the whole two-word label, found as the word itself or within the vocabulary distance of it: the en-US engine reads
    // the pt-BR button "Criar Novo" as "CRIAR Neve" (pt-br-select-screen, `ocr-real` 2026-11-30). One of its two words alone is not it.
    let list = any_reading(&text(ScreenRegion::CreateNew), |read| {
        pack.is_word(read, CREATE_NEW) || pack.is_near_word(read, CREATE_NEW)
    });
    // The automap's "Difficulty:" line, searched for by its word in the top-right area when the fixed box above missed (the
    // same window and full-screen drift as the HUD); before the HUD, because an open automap shows the HUD too. The
    // character list never shows it.
    if !list {
        let area = lines(ScreenRegion::AutomapArea);
        let found = match frame_width {
            Some(width) => anchors::find_automap_in_variants_in_frame(pack, &area, width),
            None => anchors::find_automap_in_variants(pack, &area),
        };
        if found.is_some() {
            return Reading::without_cards(Screen::AutomapOpen);
        }
    }
    // The HUD's Life or Mana label, searched for by its word in the bottom band: D2R does not scale its HUD linearly
    // between a window and full screen, so the fixed box above misses one of them (0.3.0). The character list never
    // shows it, so a frame with the list does not read the band.
    if !list {
        let band = lines(ScreenRegion::HudBand);
        let found = match frame_width {
            Some(_) => anchors::find_hud_in_variants_in_frame(pack, &band, frame_height),
            None => anchors::find_hud_in_variants(pack, &band),
        };
        if found.is_some() {
            return Reading::without_cards(Screen::InGame);
        }
    }
    // The list's "Create New" button, searched for by its word in the bottom-right area when the fixed box above missed (the
    // same window and full-screen drift): only a frame that is neither the automap nor in game gets here, so an in-game
    // frame costs no read of this area.
    let list = list
        || anchors::find_create_new_in_variants(pack, &lines(ScreenRegion::CreateNewArea))
            .is_some();
    let popup_lines = lines(ScreenRegion::PopupArea);
    let popup_title = anchors::popup_title_in_variants(pack, &popup_lines);
    let popup_options = u8::try_from(anchors::popup_options_in_variants(pack, &popup_lines).len())
        .unwrap_or(u8::MAX);
    let popup = popup_difficulties(pack, &popup_lines, &mut field, &mut probes.lit);
    if !list && !popup_title && popup.is_none() {
        return Reading::without_cards(Screen::Unknown);
    }
    let popup_open = popup.is_some();
    let enabled = popup.filter(|difficulties| !difficulties.is_empty());
    let mut cards = Vec::new();
    let mut rejected = Vec::new();
    let mut popup_names = Vec::new();
    let mut refused = Vec::new();
    let mut slots_read = 0;
    let mut popup_applied = false;
    let column = lines(ScreenRegion::CardColumn);
    let found: Vec<_> = anchors::find_cards_in_variants(pack, &column, frame_height)
        .into_iter()
        .take(usize::from(CARD_SLOTS))
        .collect();
    // The scale of the interface the cards found measure (any-resolution-reading step 3): what depends on a label (the band
    // where a card's title would be) follows it; the search areas and the finding of the cards keep the guess `frame_height`,
    // because they were made before anything was measured. Nothing measured, or the measures disagree: the frame's own height.
    let ui_scale_permille = ui_scale::measure(&found, frame_height);
    let label_height = ui_scale_permille.map_or(frame_height, ui_scale::effective_height);
    for (slot, anchor) in found.into_iter().enumerate() {
        let slot = u8::try_from(slot).unwrap_or(u8::MAX);
        slots_read += 1;
        // A card with no title line has a blank title; a known title line is read like any other field; a line that is
        // there but is no title (the engine garbled it) settles nothing, so the card is refused with `title-unread`.
        let title = match anchor.title {
            anchors::TitleLine::Known(region) => field(region).map(|r| (TitleSource::Found, r)),
            anchors::TitleLine::None if anchor.title_unseen => {
                match anchors::title_band(anchor.name, label_height) {
                    None => Some((TitleSource::Absent, vec![String::new()])),
                    Some(band) => {
                        match settle_unseen_title(pack, (probes.title_ink)(band, anchor.name)) {
                            UnseenTitle::NoTitle => {
                                Some((TitleSource::Absent, vec![String::new()]))
                            }
                            UnseenTitle::Title(readings) => Some((TitleSource::Found, readings)),
                            UnseenTitle::Unread => None,
                        }
                    }
                }
            }
            anchors::TitleLine::None => Some((TitleSource::Absent, vec![String::new()])),
            anchors::TitleLine::Unknown => None,
        };
        let name = field(anchor.name);
        let level = field(anchor.level);
        // The popup belongs to the selected card: the first card with the gold frame (CHR-18).
        let is_selected = enabled.is_some() && !popup_applied && (probes.selected)(anchor.name);
        if is_selected {
            popup_applied = true;
        }
        let settled_name = popup_open.then(|| name_or_reason(name.as_deref()));
        let spare = (title.clone(), name.clone(), level.clone());
        let card = match read_card(pack, title, name, level) {
            Ok(card) => card,
            Err(reason) => {
                rejected.push(Rejection { slot, reason });
                refused.push(refused_card(pack, slot, &anchor, spare));
                if let Some(Ok(name)) = settled_name {
                    popup_names.push(PopupName {
                        slot,
                        name,
                        difficulties: enabled.clone().filter(|_| is_selected),
                    });
                }
                continue;
            }
        };
        let card = match (&enabled, is_selected) {
            (Some(difficulties), true) => card
                .clone()
                .with_popup_difficulties(difficulties)
                .unwrap_or(card),
            _ => card,
        };
        cards.push(card);
    }
    Reading {
        screen: Screen::CharacterSelect,
        cards,
        slots_read,
        popup_options,
        rejected,
        ui_scale_permille,
        popup_names,
        refused,
    }
}

/// What one OCR variant read on a refused card's name line, as a class (ARF-07). The class is a fixed word; the text is the
/// raw read, which only the full telemetry tier may carry.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NameClass {
    /// The variant read a name.
    Name,
    /// The variant read text that is no name, and why.
    NotName(NotName),
    /// The variant read a name that differs from the settled one by one round glyph: `position` (0-based) in the name, the
    /// glyph this variant read and the glyph of the settled name (lower case).
    Round {
        position: usize,
        read: char,
        settled: char,
    },
}

/// Why a read is no name.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotName {
    Empty,
    TooShort,
    TooLong,
    /// A character that is no letter, `-` or `_`.
    BadChar,
    /// A `-` or `_` that is first, last, doubled or a second one.
    Separator,
}

impl NotName {
    /// The code the span carries.
    pub const fn code(self) -> &'static str {
        match self {
            Self::Empty => "empty",
            Self::TooShort => "too-short",
            Self::TooLong => "too-long",
            Self::BadChar => "bad-char",
            Self::Separator => "separator",
        }
    }
}

/// One OCR variant's read of a name line.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NameRead {
    pub class: NameClass,
    /// The length of the read, in characters, once its words are joined.
    pub length: usize,
    /// The raw text of the read: a character's name, never logged and never put on a span outside the full tier.
    pub text: String,
}

/// A refused slot: where its lines are and what its readings showed (ARF-07). It decides nothing.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RefusedCard {
    pub slot: u8,
    /// The box around the card's lines (title when known, name and level).
    pub card: Region,
    pub name_line: Region,
    /// One entry per OCR variant of the name line; empty when the name line was not read at all.
    pub name_reads: Vec<NameRead>,
    /// Whether the name readings settle on a name.
    pub name_settled: bool,
    pub title_read: bool,
    pub level_read: bool,
    pub class_read: bool,
}

type Spare = (Option<(TitleSource, Vec<String>)>, Readings, Readings);

/// The diagnostic of a refused slot, from the readings the refusal was settled on.
fn refused_card(
    pack: &LanguagePack,
    slot: u8,
    anchor: &anchors::CardAnchor,
    (title, name, level): Spare,
) -> RefusedCard {
    let mut card = union(anchor.name, anchor.level);
    if let anchors::TitleLine::Known(region) = anchor.title {
        card = union(card, region);
    }
    let level_readings = level.as_deref().unwrap_or(&[]);
    RefusedCard {
        slot,
        card,
        name_line: anchor.name,
        name_reads: name_reads(name.as_deref()),
        name_settled: name
            .as_deref()
            .is_some_and(|readings| read_name_readings(readings).is_some()),
        title_read: title
            .as_ref()
            .and_then(|(source, readings)| read_title_readings(pack, *source, readings))
            .is_some(),
        level_read: level_readings
            .iter()
            .any(|read| level_of(read, pack).is_some()),
        class_read: level_readings
            .iter()
            .any(|read| parse_level_and_class(read, pack).is_some()),
    }
}

/// The smallest region holding both.
fn union(a: Region, b: Region) -> Region {
    let (x, y) = (a.x.min(b.x), a.y.min(b.y));
    let (right, bottom) = (
        (a.x + a.width).max(b.x + b.width),
        (a.y + a.height).max(b.y + b.height),
    );
    Region {
        x,
        y,
        width: right - x,
        height: bottom - y,
    }
}

/// The class of each variant's read of a name line, against the name the readings settle on (when they do).
fn name_reads(readings: Option<&[String]>) -> Vec<NameRead> {
    let Some(readings) = readings else {
        return Vec::new();
    };
    let settled = read_name_readings(readings);
    readings
        .iter()
        .map(|read| {
            let joined = joined_name_line(read);
            let class = match read_name_line(read) {
                Some(name) => settled
                    .as_deref()
                    .and_then(|settled| round_rival(&name, settled))
                    .unwrap_or(NameClass::Name),
                None => NameClass::NotName(not_a_name(&joined)),
            };
            NameRead {
                class,
                length: joined.chars().count(),
                text: read.clone(),
            }
        })
        .collect()
}

/// The words of a name line joined as `read_name_line` joins them, for the length and the reason of a read that is no name.
fn joined_name_line(read: &str) -> String {
    let mut words = read.split_whitespace().peekable();
    if words
        .peek()
        .is_some_and(|first| matches!(*first, "i" | "l" | "|"))
    {
        words.next();
    }
    words.collect::<String>()
}

/// Why a joined read is no name (it breaks the name rule of `is_character_name`).
fn not_a_name(joined: &str) -> NotName {
    let length = joined.chars().count();
    if length == 0 {
        NotName::Empty
    } else if length < 2 {
        NotName::TooShort
    } else if length > 15 {
        NotName::TooLong
    } else if joined
        .chars()
        .any(|c| !(c.is_ascii_alphabetic() || c == '-' || c == '_'))
    {
        NotName::BadChar
    } else {
        NotName::Separator
    }
}

/// `Round` when `name` differs from `settled` by exactly one round glyph (as `differs_by_one_round_glyph`).
fn round_rival(name: &str, settled: &str) -> Option<NameClass> {
    if !differs_by_one_round_glyph(name, settled) {
        return None;
    }
    let (a, b): (Vec<char>, Vec<char>) = (
        name.to_uppercase().chars().collect(),
        settled.to_uppercase().chars().collect(),
    );
    let position = a.iter().zip(&b).position(|(left, right)| left != right)?;
    Some(NameClass::Round {
        position,
        read: a[position].to_ascii_lowercase(),
        settled: b[position].to_ascii_lowercase(),
    })
}

/// How many of the popup's three difficulty words must read for the popup to count as open.
const POPUP_LABELS_TO_OPEN: usize = 2;

/// The popup, from its options (CHR-18): it is open when at least two of the three difficulty words are found (the title
/// reads too poorly to decide). An option is found by its word in the lines of the popup's area; one the lines missed is
/// looked for at the pitch of the other two and counts when any variant reading of that place shows its word. Then `Some`
/// holds the difficulties whose label is also as bright as an enabled one: a dimmed label may still read, so its brightness
/// decides too. `None` when the popup is not open.
fn popup_difficulties<F, L>(
    pack: &LanguagePack,
    lines: &[Vec<TextLine>],
    field: &mut F,
    lit: &mut L,
) -> Option<Vec<Difficulty>>
where
    F: FnMut(Region) -> Readings,
    L: FnMut(Region) -> bool,
{
    let found = anchors::popup_options_in_variants(pack, lines);
    let mut options = found.clone();
    for (difficulty, region) in anchors::missing_options(&found) {
        if any_reading(&field(region), |read| {
            pack.read_difficulty(read) == Some(difficulty)
        }) {
            options.push((difficulty, region));
        }
    }
    if options.len() < POPUP_LABELS_TO_OPEN {
        return None;
    }
    options.sort_by_key(|(difficulty, _)| {
        anchors::DIFFICULTIES
            .iter()
            .position(|listed| listed == difficulty)
    });
    Some(
        options
            .into_iter()
            .filter(|(_, region)| lit(*region))
            .map(|(difficulty, _)| difficulty)
            .collect(),
    )
}

/// The value most readings agree on: the one reading when there is one, else the value at least two readings agree on and
/// no other value matches in count. `None` outcomes (a reading that settled nothing) count for no value.
pub fn majority<T: PartialEq>(outcomes: Vec<Option<T>>) -> Option<T> {
    let total = outcomes.len();
    let mut tallies: Vec<(T, usize)> = Vec::new();
    for outcome in outcomes.into_iter().flatten() {
        match tallies.iter_mut().find(|(value, _)| *value == outcome) {
            Some((_, count)) => *count += 1,
            None => tallies.push((outcome, 1)),
        }
    }
    let top = tallies.iter().map(|(_, count)| *count).max()?;
    if top < total.min(2) {
        return None;
    }
    let mut leaders = tallies.into_iter().filter(|(_, count)| *count == top);
    let (winner, _) = leaders.next()?;
    leaders.next().is_none().then_some(winner)
}

/// A card from its three fields. A field that was not read, or that the readings do not settle, refuses the card (CHR-06): a
/// card with a missing title read is refused, while a title that reads blank is a card without a title.
fn read_card(
    pack: &LanguagePack,
    title: Option<(TitleSource, Vec<String>)>,
    name: Readings,
    level: Readings,
) -> Result<Card, RejectReason> {
    let title = title
        .as_ref()
        .and_then(|(source, readings)| read_title_readings(pack, *source, readings))
        .ok_or(RejectReason::TitleUnread)?;
    let name = name_or_reason(name.as_deref())?;
    let (level, class) = level_and_class(pack, level.as_deref())?;
    let mode = title.map_or(Mode::Softcore, Title::mode);
    Card::new(&name, class, level, mode, title).map_err(|_| RejectReason::CardInvalid)
}

/// The name a name line settles on, or why it does not.
fn name_or_reason(readings: Option<&[String]>) -> Result<String, RejectReason> {
    let readings = readings.ok_or(RejectReason::NameUnread)?;
    if let Some(name) = read_name_readings(readings) {
        // The round glyph `o` of the game's small caps reads as `e`, `g`, `b` or `q` in some variants (`ocr-variations`, 64 wrong, all
        // of this one class): when a variant differs from the settled name only by one of these round glyphs for another, the
        // majority cannot tell which spelling the screen shows when two or more readings dissent that way, or when one does and
        // the settled spelling leads it by a single reading (one isolated variant among three or more agreeing readings follows
        // the majority, as before), so the card is refused rather than settled.
        let names: Vec<String> = readings
            .iter()
            .filter_map(|read| read_name_line(read))
            .collect();
        let rivals = names
            .iter()
            .filter(|read| differs_by_one_round_glyph(read, &name))
            .count();
        let agreeing = names
            .iter()
            .filter(|read| read.to_uppercase() == name.to_uppercase())
            .count();
        if rivals >= 2 || (rivals == 1 && agreeing <= 2) {
            return Err(RejectReason::NameDisagree);
        }
        return Ok(name);
    }
    if readings.iter().any(|read| read_name_line(read).is_some()) {
        Err(RejectReason::NameDisagree)
    } else {
        Err(RejectReason::NameUnread)
    }
}

/// The level and class a level line settles on, or which of the two is missing.
fn level_and_class(
    pack: &LanguagePack,
    readings: Option<&[String]>,
) -> Result<(u8, Class), RejectReason> {
    let readings = readings.ok_or(RejectReason::LevelUnread)?;
    let settled = majority(
        readings
            .iter()
            .map(|read| parse_level_and_class(read, pack))
            .collect(),
    );
    if let Some(found) = settled {
        return Ok(found);
    }
    let level_read = readings.iter().any(|read| level_of(read, pack).is_some());
    Err(if level_read {
        RejectReason::ClassUnread
    } else {
        RejectReason::LevelUnread
    })
}

/// The level of a level line, whatever follows it.
pub(crate) fn level_of(text: &str, pack: &LanguagePack) -> Option<u8> {
    let mut words = text.split_whitespace();
    pack.is_level_word(words.next()?)
        .then(|| words.next().and_then(read_level))
        .flatten()
}

/// Where the readings of a title line come from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum TitleSource {
    /// The lines pass (or the band re-read) found a title line: a blank reading of it is the engine failing.
    Found,
    /// No line and no ink: the one blank reading says the card is untitled.
    Absent,
}

/// The title the readings of a title line settle on: `Some(None)` when the card is untitled, `Some(Some(title))` for a
/// title of the pack, `None` when they do not settle. For a found line a blank reading counts for no value (T18): the
/// blank readings stay in `majority`'s total as no value, so a title needs two agreeing readings (or to be the only
/// reading) and no rival: a lone title among blanks refuses the card.
fn read_title_readings(
    pack: &LanguagePack,
    source: TitleSource,
    readings: &[String],
) -> Option<Option<Title>> {
    let blank = |read: &String| read.trim().is_empty();
    match source {
        TitleSource::Found => majority(
            readings
                .iter()
                .map(|read| {
                    if blank(read) {
                        None
                    } else {
                        pack.read_title_word(read)
                    }
                })
                .collect(),
        )
        .map(Some),
        TitleSource::Absent => majority(
            readings
                .iter()
                .map(|read| {
                    if blank(read) {
                        Some(None)
                    } else {
                        pack.read_title_word(read).map(Some)
                    }
                })
                .collect(),
        ),
    }
}

/// The name the readings of a name line settle on: the spelling of the first reading among those that agree, compared in
/// upper case (the game draws names in small caps, so the case is not on the screen). Readings that are not a name (noise
/// such as "VI-JK VUKA") settle nothing. A name settles only when at least two readings agree on it and no rival name has
/// as many readings (a single-reading reader keeps its reading); `None` when names compete without a winner, or when none
/// reads (characters-reading T24).
fn read_name_readings(readings: &[String]) -> Option<String> {
    let names: Vec<Option<String>> = readings.iter().map(|read| read_name_line(read)).collect();
    let upper: Vec<Option<String>> = names
        .iter()
        .map(|name| name.as_ref().map(|name| name.to_uppercase()))
        .collect();
    let settled = majority(upper)?;
    names
        .into_iter()
        .flatten()
        .find(|name| name.to_uppercase() == settled)
}

/// The glyphs of the game's small caps that the engine reads for one another: the round `o` and its misreads.
const ROUND_GLYPHS: [char; 6] = ['O', '0', 'E', 'G', 'B', 'Q'];

/// Whether two names (compared in upper case) are as long as each other and differ in exactly one place, where both have a round
/// glyph (`vukaDao` and `vukaDag`).
fn differs_by_one_round_glyph(a: &str, b: &str) -> bool {
    let (a, b): (Vec<char>, Vec<char>) = (
        a.to_uppercase().chars().collect(),
        b.to_uppercase().chars().collect(),
    );
    if a.len() != b.len() {
        return false;
    }
    let mut differing = a.iter().zip(&b).filter(|(left, right)| left != right);
    match (differing.next(), differing.next()) {
        (Some((left, right)), None) => ROUND_GLYPHS.contains(left) && ROUND_GLYPHS.contains(right),
        _ => false,
    }
}

/// One reading of a name line: the words joined (a name has no space, so a space is a gap the engine left between glyphs),
/// after a lone leading stroke (`i`, `l`, `|`: the edge of the card's frame, as in "i vuKVUKA") is dropped.
fn read_name_line(read: &str) -> Option<String> {
    let mut words = read.split_whitespace().peekable();
    if words
        .peek()
        .is_some_and(|first| matches!(*first, "i" | "l" | "|"))
    {
        words.next();
    }
    read_name(&words.collect::<String>())
}

/// The title a title line reads: `Some(None)` for a blank line, `Some(Some(title))` for a title of the pack, and `None`
/// for any other text.
pub fn read_title(pack: &LanguagePack, text: &str) -> Option<Option<Title>> {
    let text = text.trim();
    if text.is_empty() {
        return Some(None);
    }
    Title::ALL
        .into_iter()
        .find(|title| pack.is_word(text, title_key(*title)))
        .map(Some)
}

/// The name a name line reads. The glyphs D2R draws for the letter o (`⊕`, `Ø`, `ø`) and the zero OCR reads for it are
/// letters in a name, since names hold letters only (CHR-10). `None` when the result breaks the name rule.
pub fn read_name(text: &str) -> Option<String> {
    let name: String = text
        .trim()
        .chars()
        .map(|c| match c {
            '⊕' | 'Ø' | 'ø' | '0' => 'o',
            other => other,
        })
        .collect();
    is_character_name(&name).then_some(name)
}

/// The level and the class of a "Level 88 Sorceress" line (CHR-06). The level word and the class are the nearest words of
/// the pack (`vocabulary`); the level is the token after the level word, read by `read_level`. The class is the rest of the
/// line.
pub fn parse_level_and_class(text: &str, pack: &LanguagePack) -> Option<(u8, Class)> {
    let mut words = text.split_whitespace();
    let word = words.next()?;
    if !pack.is_level_word(word) {
        return None;
    }
    let level = read_level(words.next()?)?;
    let rest = words.collect::<Vec<_>>().join(" ");
    let class = pack.read_class(&rest)?;
    Some((level, class))
}

/// A level from its token, 1 to 99. The engine confuses digits with letters, so the strokes `I`, `l` and `|` read as one,
/// `O`, `D`, `Q` and the D2R glyphs of the letter o as zero, `B` as eight, `S` as five, `Z` as two and `G` as six. Anything
/// else, or a level outside 1 to 99, is unknown.
pub fn read_level(token: &str) -> Option<u8> {
    let mut digits = String::new();
    for c in token.chars() {
        digits.push(match c {
            'I' | 'l' | '|' => '1',
            '⊕' | 'Ø' | 'ø' => '0',
            other => match other.to_ascii_uppercase() {
                'I' => '1',
                'O' | 'D' | 'Q' => '0',
                'B' => '8',
                'S' => '5',
                'Z' => '2',
                'G' => '6',
                digit if digit.is_ascii_digit() => digit,
                _ => return None,
            },
        });
    }
    let level: u32 = digits.parse().ok()?;
    u8::try_from(level)
        .ok()
        .filter(|level| (1..=99).contains(level))
}

#[cfg(test)]
mod tests {
    use super::{
        ENABLED_LABEL_LUMA, Probes, Reading, Readings, RejectReason, is_enabled_label, is_gold,
        label_brightness, luma, majority, parse_level_and_class, read_level, read_name,
        read_screen, read_title,
    };
    use crate::characters::{Class, Difficulty, Mode, Title};
    use crate::language::LanguagePack;
    use crate::layout::{CARD_SLOTS, ScreenRegion, screen_region};
    use crate::presence::Screen;
    use crate::vision::{Region, TextLine};

    use Difficulty::{Hell, Nightmare, Normal};

    /// The height of the client the scenes are drawn on: the 1920×1033 reference, where each region is a line's box.
    const HEIGHT: u32 = 1033;

    fn area(region: ScreenRegion) -> Region {
        screen_region(region, 1920, HEIGHT).expect("the reference client resolves every region")
    }

    /// The region a box of the reference client is, by name: the line a scene draws there.
    fn key_of(region: Region) -> Option<ScreenRegion> {
        let cards = (0..CARD_SLOTS).flat_map(|slot| {
            [
                ScreenRegion::CardTitle(slot),
                ScreenRegion::CardName(slot),
                ScreenRegion::CardLevel(slot),
            ]
        });
        cards
            .chain([
                ScreenRegion::PopupNormal,
                ScreenRegion::PopupNightmare,
                ScreenRegion::PopupHell,
            ])
            .find(|key| area(*key) == region)
    }

    /// A screen as the OCR shows it: the readings of each region, one per variant. The first reading of a card field or a
    /// popup option is the line the lines pass found there (a blank reading is no line); the readings are what the same
    /// place reads when it is read again, once per variant.
    struct Scene {
        sets: Vec<(ScreenRegion, Vec<String>)>,
    }

    impl Scene {
        fn of(sets: &[(ScreenRegion, &[&str])]) -> Self {
            Self {
                sets: sets
                    .iter()
                    .map(|(region, texts)| {
                        (
                            *region,
                            texts.iter().map(|text| (*text).to_string()).collect(),
                        )
                    })
                    .collect(),
            }
        }

        fn readings(&self, region: ScreenRegion) -> Readings {
            self.sets
                .iter()
                .find(|(listed, _)| *listed == region)
                .map(|(_, texts)| texts.clone())
        }

        /// The lines of a search area, one set per variant: each listed region of it whose reading in that variant is not blank.
        fn lines(&self, search: ScreenRegion) -> Vec<Vec<TextLine>> {
            let in_search = |region: &ScreenRegion| {
                matches!(
                    (search, region),
                    (
                        ScreenRegion::PopupArea,
                        ScreenRegion::SelectDifficulty
                            | ScreenRegion::PopupNormal
                            | ScreenRegion::PopupNightmare
                            | ScreenRegion::PopupHell,
                    ) | (
                        ScreenRegion::CardColumn,
                        ScreenRegion::CardTitle(_)
                            | ScreenRegion::CardName(_)
                            | ScreenRegion::CardLevel(_),
                    )
                )
            };
            let variants = self
                .sets
                .iter()
                .map(|(_, texts)| texts.len())
                .max()
                .unwrap_or(0);
            (0..variants)
                .map(|variant| {
                    self.sets
                        .iter()
                        .filter(|(region, _)| in_search(region))
                        .filter_map(|(region, texts)| {
                            let text = texts.get(variant).filter(|text| !text.trim().is_empty())?;
                            Some(TextLine {
                                text: text.clone(),
                                region: area(*region),
                            })
                        })
                        .collect()
                })
                .collect()
        }

        fn field(&self, region: Region) -> Readings {
            self.readings(key_of(region)?)
        }

        /// Reads the scene; the cards in `selected` show the gold frame, the popup options in `dimmed` are drawn dim.
        fn read(&self, selected: &[u8], dimmed: &[ScreenRegion]) -> Reading {
            self.read_with_ink(selected, dimmed, |_, _| super::BandRead::NoInk)
        }

        /// Reads the scene; `ink` answers for the band where the title of a card with no title line would be.
        fn read_with_ink(
            &self,
            selected: &[u8],
            dimmed: &[ScreenRegion],
            ink: impl FnMut(Region, Region) -> super::BandRead,
        ) -> Reading {
            self.read_with_pack(&LanguagePack::english(), selected, dimmed, ink)
        }

        /// Reads the scene with `pack`'s words.
        fn read_with_pack(
            &self,
            pack: &LanguagePack,
            selected: &[u8],
            dimmed: &[ScreenRegion],
            ink: impl FnMut(Region, Region) -> super::BandRead,
        ) -> Reading {
            read_screen(
                pack,
                HEIGHT,
                |region| self.readings(region),
                |search| self.lines(search),
                |region| self.field(region),
                Probes {
                    selected: |name| matches!(key_of(name), Some(ScreenRegion::CardName(slot)) if selected.contains(&slot)),
                    lit: |region| key_of(region).is_some_and(|key| !dimmed.contains(&key)),
                    title_ink: ink,
                },
            )
        }
    }

    /// The scene of a list of `(region, text)` pairs, one reading each.
    fn single(pairs: &[(ScreenRegion, &str)]) -> Scene {
        Scene {
            sets: pairs
                .iter()
                .map(|(region, text)| (*region, vec![(*text).to_string()]))
                .collect(),
        }
    }

    fn read(pairs: &[(ScreenRegion, &str)], selected: &[u8]) -> Reading {
        read_dimmed(pairs, selected, &[])
    }

    /// Reads the frame with the popup labels in `dimmed` as dim (not as bright as an enabled label): the text still reads.
    fn read_dimmed(
        pairs: &[(ScreenRegion, &str)],
        selected: &[u8],
        dimmed: &[ScreenRegion],
    ) -> Reading {
        single(pairs).read(selected, dimmed)
    }

    /// A selection screen with a titled Matriarch (slot 0, gold frame) and an untitled Sorceress (slot 1).
    fn list() -> Vec<(ScreenRegion, &'static str)> {
        vec![
            (ScreenRegion::CreateNew, "Create New"),
            (ScreenRegion::CardTitle(0), "Matriarch"),
            (ScreenRegion::CardName(0), "vukVuka"),
            (ScreenRegion::CardLevel(0), "Level 88 Sorceress"),
            (ScreenRegion::CardTitle(1), ""),
            (ScreenRegion::CardName(1), "vukaDao"),
            (ScreenRegion::CardLevel(1), "Level 11 Sorceress"),
        ]
    }

    /// A selection screen whose first OCR view boxes the level line of slot 1 without its class word (50 px wide) and
    /// whose second view boxes the whole line; the level line is read again from the box it is given, so a box too narrow
    /// to hold the class word reads "Level 11" only (field test 2026-12-01; drawn text, no print).
    fn read_with_a_clipped_first_view_of_slot_one() -> Reading {
        let scene = single(&list());
        let level_one = area(ScreenRegion::CardLevel(1));
        read_screen(
            &LanguagePack::english(),
            HEIGHT,
            |region| scene.readings(region),
            |search| {
                let mut views = scene.lines(search);
                if search == ScreenRegion::CardColumn {
                    let mut clipped = views[0].clone();
                    for line in &mut clipped {
                        if line.region == level_one {
                            line.text = "Level 11".to_string();
                            line.region.width = 50;
                        }
                    }
                    views.insert(0, clipped);
                }
                views
            },
            |region| {
                let at_level_one = region.y < level_one.bottom() && level_one.y < region.bottom();
                if at_level_one && region.x == level_one.x {
                    // the box is padded by 3 px on each side before it is read again
                    return Some(vec![if region.width < 100 {
                        "Level 11".to_string()
                    } else {
                        "Level 11 Sorceress".to_string()
                    }]);
                }
                scene.field(region)
            },
            Probes {
                selected: |name| key_of(name) == Some(ScreenRegion::CardName(0)),
                lit: |_| true,
                title_ink: |_, _| super::BandRead::NoInk,
            },
        )
    }

    #[test]
    fn a_card_whose_first_view_clips_the_level_line_is_read_from_the_widest_view() {
        // card-level-box T2 (rule 14), flipped by T3 (CLB-01): before, the first view's 50 px box (56 px re-read) held no
        // class word and the card was refused with `ClassUnread` (field test 2026-12-01).
        let reading = read_with_a_clipped_first_view_of_slot_one();
        assert!(reading.rejected.is_empty(), "{:?}", reading.rejected);
        let names: Vec<&str> = reading.cards.iter().map(|card| card.name()).collect();
        assert_eq!(names, vec!["vukVuka", "vukaDao"]);
        assert_eq!(reading.cards[1].class(), Class::Sorceress);
        assert_eq!(reading.cards[1].level(), 11);
    }

    #[test]
    fn the_same_card_with_the_whole_level_line_in_every_view_is_read() {
        let reading = single(&list()).read(&[0], &[]);
        assert!(reading.rejected.is_empty(), "{:?}", reading.rejected);
        assert_eq!(reading.cards.len(), 2);
    }

    /// The pt-BR pack as `resources/lang/pt-BR.json` held it before the field bug: the Party words and the two chat phrases.
    fn brazilian_party_only() -> LanguagePack {
        pack_of(&[
            ("party", "Grupo"),
            ("gameName", "Nome"),
            ("password", "Senha"),
        ])
    }

    /// The pt-BR pack with the words read on the maintainer's own pt-BR screenshots (2026-11-21): the selection screen, the
    /// difficulty popup and the HUD. No class or title that was not seen is here.
    fn brazilian_screens() -> LanguagePack {
        pack_of(&[
            ("party", "Grupo"),
            ("gameName", "Nome"),
            ("password", "Senha"),
            ("createNew", "Criar novo"),
            ("tabOnline", "Online"),
            ("tabOffline", "Offline"),
            ("characterLevel", "Nv."),
            ("titleMatriarch", "Matriarca"),
            ("classSorceress", "Maga"),
            ("classAmazon", "Amazona"),
            ("classNecromancer", "Necromante"),
            ("classAssassin", "Assassina"),
            ("selectDifficulty", "Selecionar dificuldade"),
            ("difficultyNormal", "Normal"),
            ("difficultyNightmare", "Pesadelo"),
            ("difficultyHell", "Tormento"),
            ("life", "Vida:"),
            ("mana", "Mana:"),
            ("difficultyLabel", "Dificuldade:"),
        ])
    }

    fn pack_of(words: &[(&str, &str)]) -> LanguagePack {
        LanguagePack::from_words(
            "pt-BR",
            words
                .iter()
                .map(|(key, word)| ((*key).to_string(), (*word).to_string())),
        )
        .expect("the pack builds")
    }

    /// A pt-BR selection screen with a titled Matriarca (slot 0, gold frame) and an untitled Maga (slot 1), and the popup.
    fn lista() -> Vec<(ScreenRegion, &'static str)> {
        vec![
            (ScreenRegion::CreateNew, "Criar novo"),
            (ScreenRegion::CardTitle(0), "Matriarca"),
            (ScreenRegion::CardName(0), "vukVuka"),
            (ScreenRegion::CardLevel(0), "Nv. 88 Maga"),
            (ScreenRegion::CardTitle(1), ""),
            (ScreenRegion::CardName(1), "vukaDao"),
            (ScreenRegion::CardLevel(1), "Nv. 11 Maga"),
            (ScreenRegion::SelectDifficulty, "Selecionar dificuldade"),
            (ScreenRegion::PopupNormal, "Normal"),
            (ScreenRegion::PopupNightmare, "Pesadelo"),
            (ScreenRegion::PopupHell, "Tormento"),
        ]
    }

    fn read_pt(pack: &LanguagePack, pairs: &[(ScreenRegion, &str)], selected: &[u8]) -> Reading {
        single(pairs).read_with_pack(pack, selected, &[], |_, _| super::BandRead::NoInk)
    }

    #[test]
    fn the_pt_br_pack_with_only_the_party_words_reads_no_character_screen_and_no_hud() {
        // Pin of the field bug (pt-BR client, "Tela: não reconhecida"): the pack held only the Party words, so the words
        // of the selection screen, the popup and the HUD found nothing and every frame read Unknown.
        let pack = brazilian_party_only();
        assert_eq!(read_pt(&pack, &lista(), &[0]).screen, Screen::Unknown);
        let hud = [(ScreenRegion::Life, "Vida: 925 / 925")];
        assert_eq!(read_pt(&pack, &hud, &[]).screen, Screen::Unknown);
        let automap = [(ScreenRegion::AreaDifficulty, "Dificuldade: Tormento")];
        assert_eq!(read_pt(&pack, &automap, &[]).screen, Screen::Unknown);
    }

    #[test]
    fn the_pt_br_selection_screen_reads_its_cards_and_its_popup_with_the_observed_words() {
        let reading = read_pt(&brazilian_screens(), &lista(), &[0]);
        assert_eq!(reading.screen, Screen::CharacterSelect);
        assert_eq!(reading.cards.len(), 2);
        let matriarca = &reading.cards[0];
        assert_eq!(matriarca.name(), "vukVuka");
        assert_eq!(matriarca.class(), Class::Sorceress);
        assert_eq!(matriarca.level(), 88);
        assert_eq!(matriarca.title(), Some(Title::Matriarch));
        assert_eq!(
            matriarca.unlocked_difficulties(),
            vec![Normal, Nightmare, Hell]
        );
        let untitled = &reading.cards[1];
        assert_eq!(untitled.class(), Class::Sorceress);
        assert_eq!(untitled.level(), 11);
        assert_eq!(untitled.title(), None);
        assert_eq!(untitled.unlocked_difficulties(), vec![Normal]);
    }

    /// `lista()` as the pt-BR popup print reads it (`maintainer-select-pt-difficulty.png`): the popup is open, the names read, and
    /// the class of the dimmed level lines does not.
    fn popup_with_unread_classes() -> Vec<(ScreenRegion, &'static str)> {
        let mut pairs = lista();
        for pair in &mut pairs {
            match pair.0 {
                ScreenRegion::CardLevel(0) => pair.1 = "Nv. 88 Zzzzzz",
                ScreenRegion::CardLevel(1) => pair.1 = "Nv. 11 Zzzzzz",
                _ => {}
            }
        }
        pairs
    }

    // pt-br-select-screen T14 (rule 14, b2): the popup frame itself still refuses a card whose class does not read; what changed
    // is that it now says which refused slots have a name that settles, for `inherit_known`.
    #[test]
    fn under_the_popup_a_card_whose_class_is_unread_is_refused_and_its_name_is_kept_for_inheritance()
     {
        let reading = read_pt(&brazilian_screens(), &popup_with_unread_classes(), &[0]);
        assert_eq!(reading.screen, Screen::CharacterSelect);
        assert_eq!(reading.popup_options, 3);
        assert!(reading.cards.is_empty());
        let reasons: Vec<_> = reading
            .rejected
            .iter()
            .map(|r| (r.slot, r.reason))
            .collect();
        assert_eq!(
            reasons,
            vec![
                (0, RejectReason::ClassUnread),
                (1, RejectReason::ClassUnread)
            ]
        );
        let named: Vec<_> = reading
            .popup_names
            .iter()
            .map(|n| (n.slot, n.name.as_str(), n.difficulties.clone()))
            .collect();
        assert_eq!(
            named,
            vec![
                (0, "vukVuka", Some(vec![Normal, Nightmare, Hell])),
                (1, "vukaDao", None)
            ]
        );
    }

    #[test]
    fn a_closed_popup_keeps_no_name_for_inheritance() {
        let reading = read_pt(&brazilian_screens(), &list_with_marker("Criar novo"), &[0]);
        assert!(reading.popup_names.is_empty());
    }

    fn known_list() -> Vec<crate::characters::Card> {
        read_pt(&brazilian_screens(), &list_with_marker("Criar novo"), &[0]).cards
    }

    #[test]
    fn a_card_refused_under_the_popup_inherits_the_card_of_its_name_from_a_bright_list() {
        let popup = read_pt(&brazilian_screens(), &popup_with_unread_classes(), &[0]);
        let reading = popup.inherit_known(&known_list());
        assert!(reading.rejected.is_empty(), "{:?}", reading.rejected);
        assert_eq!(reading.cards.len(), 2);
        let matriarca = &reading.cards[0];
        assert_eq!(
            (matriarca.name(), matriarca.class(), matriarca.level()),
            ("vukVuka", Class::Sorceress, 88)
        );
        assert_eq!(matriarca.title(), Some(Title::Matriarch));
        assert_eq!(
            matriarca.unlocked_difficulties(),
            vec![Normal, Nightmare, Hell]
        );
        let untitled = &reading.cards[1];
        assert_eq!(
            (untitled.name(), untitled.level(), untitled.title()),
            ("vukaDao", 11, None)
        );
        assert_eq!(untitled.unlocked_difficulties(), vec![Normal]);
    }

    #[test]
    fn an_inherited_card_takes_the_place_of_its_slot_among_the_cards_read() {
        // Slot 0 reads under the popup, slot 1's class does not: the card inherited for slot 1 goes after slot 0's, not before
        // (b2, pt-br-select-screen; `popup_with_unread_classes` with the first level line left readable).
        let mut pairs = popup_with_unread_classes();
        for pair in &mut pairs {
            if pair.0 == ScreenRegion::CardLevel(0) {
                pair.1 = "Nv. 88 Maga";
            }
        }
        let popup = read_pt(&brazilian_screens(), &pairs, &[0]);
        assert_eq!(popup.cards.len(), 1, "{:?}", popup.rejected);
        assert_eq!(popup.rejected.len(), 1);
        let reading = popup.inherit_known(&known_list());
        assert!(reading.rejected.is_empty());
        let names: Vec<&str> = reading.cards.iter().map(|card| card.name()).collect();
        assert_eq!(names, ["vukVuka", "vukaDao"]);
    }

    #[test]
    fn a_name_no_bright_list_showed_stays_refused_and_so_does_an_ambiguous_one() {
        let popup = read_pt(&brazilian_screens(), &popup_with_unread_classes(), &[0]);
        let none = popup.clone().inherit_known(&[]);
        assert!(none.cards.is_empty());
        assert_eq!(none.rejected.len(), 2);
        let mut known = known_list();
        let only_first = popup.clone().inherit_known(&known[..1]);
        assert_eq!(only_first.cards.len(), 1);
        assert_eq!(only_first.rejected.len(), 1);
        assert_eq!(only_first.rejected[0].slot, 1);
        // two known cards of one name settle neither of them
        known.push(known[0].clone());
        let twice = popup.inherit_known(&known);
        assert_eq!(twice.cards.len(), 1, "only the unambiguous name inherits");
        assert_eq!(twice.rejected[0].slot, 0);
    }

    #[test]
    fn a_selected_card_inherits_only_when_the_popup_shows_all_three_difficulties_lit() {
        // ocr-variations of d31ba7dc: under tone and combo variations only Normal (or Normal and Nightmare) passed the
        // brightness of an enabled label, and the inherited card read those difficulties: 33 wrong. A partial set may be
        // the tone of the image, so the card stays refused (the bright list showed it already).
        let popup = read_pt(&brazilian_screens(), &popup_with_unread_classes(), &[0]);
        for partial in [vec![Normal], vec![Normal, Nightmare]] {
            let mut dim = popup.clone();
            dim.popup_names[0].difficulties = Some(partial.clone());
            let reading = dim.inherit_known(&known_list());
            assert_eq!(reading.cards.len(), 1, "{partial:?}: only the other slot");
            assert_eq!(reading.rejected.len(), 1, "{partial:?}");
            assert_eq!(reading.rejected[0].slot, 0);
        }
        let mut full = popup;
        full.popup_names[0].difficulties = Some(vec![Normal, Nightmare, Hell]);
        let reading = full.inherit_known(&known_list());
        assert_eq!(reading.cards.len(), 2);
    }

    #[test]
    fn an_inherited_card_takes_its_slot_place_among_the_cards_read_directly() {
        // ocr-variations of 8ac36735: slot 0 was refused under the popup and inherited, slot 1 read on its own; the
        // inherited card was pushed last, so the first card of the reading was the slot-1 card (Normal only) and the check
        // of the selected card's difficulties read 32 wrong. The cards stay in slot order.
        let popup = read_pt(&brazilian_screens(), &popup_with_unread_classes(), &[0]);
        let known = known_list();
        let mut only_second = popup.clone();
        only_second.cards = vec![known[1].clone()];
        only_second.rejected.retain(|rejection| rejection.slot == 0);
        only_second.popup_names.retain(|named| named.slot == 0);
        let reading = only_second.inherit_known(&known);
        let names: Vec<&str> = reading.cards.iter().map(|card| card.name()).collect();
        assert_eq!(names, vec![known[0].name(), known[1].name()]);
    }

    #[test]
    fn the_name_is_compared_in_upper_case() {
        let mut pairs = popup_with_unread_classes();
        for pair in &mut pairs {
            if pair.0 == ScreenRegion::CardName(0) {
                pair.1 = "VUKVUKA";
            }
        }
        let popup = read_pt(&brazilian_screens(), &pairs, &[0]);
        let reading = popup.inherit_known(&known_list());
        assert!(reading.rejected.is_empty());
    }

    /// The list of `lista()` without the popup, with the marker the engine read.
    fn list_with_marker(marker: &'static str) -> Vec<(ScreenRegion, &'static str)> {
        let mut pairs: Vec<(ScreenRegion, &'static str)> = lista()
            .into_iter()
            .filter(|(region, _)| {
                !matches!(
                    region,
                    ScreenRegion::SelectDifficulty
                        | ScreenRegion::PopupNormal
                        | ScreenRegion::PopupNightmare
                        | ScreenRegion::PopupHell
                )
            })
            .collect();
        pairs[0] = (ScreenRegion::CreateNew, marker);
        pairs
    }

    #[test]
    fn the_pt_br_list_is_recognised_by_its_marker_word_and_by_the_real_misread_of_it() {
        // T10 pinned the unchanged code: the print's real misread "CRIAR Neve" (ocr-real, 2026-11-30, 7 of 8 variants) read
        // Unknown. T11 (rule 14): the whole label within the vocabulary distance counts; one of its two words alone does not.
        let pack = brazilian_screens();
        for marker in [
            "Criar novo",
            "CRIAR NOVO",
            "Criar Novo",
            "CRIAR Neve",
            "CRIAR NEVE",
            "criarnovo",
        ] {
            assert_eq!(
                read_pt(&pack, &list_with_marker(marker), &[0]).screen,
                Screen::CharacterSelect,
                "{marker}"
            );
        }
        for marker in [
            "CRIAR",
            "Neve",
            "Novo",
            "Criar",
            "",
            "Jogar",
            "Sair de Diablo II",
            "Opcoes",
        ] {
            assert_eq!(
                read_pt(&pack, &list_with_marker(marker), &[0]).screen,
                Screen::Unknown,
                "{marker:?}"
            );
        }
    }

    fn readings(texts: &[&str]) -> Vec<String> {
        texts.iter().map(|text| (*text).to_string()).collect()
    }

    /// A card of a known title and level whose name line was read as `names`, one reading per variant.
    fn card_named(names: &[&str]) -> Result<crate::characters::Card, RejectReason> {
        super::read_card(
            &brazilian_screens(),
            Some((
                super::TitleSource::Found,
                readings(&["Matriarca", "Matriarca", "Matriarca"]),
            )),
            Some(readings(names)),
            Some(readings(&["Nv. 88 Maga", "Nv. 88 Maga", "Nv. 88 Maga"])),
        )
    }

    // agent-reading-fixes T4b (rule 14): the field diagnostic of a refused card. It decides nothing: the refusal is the one the
    // readings gave before, and an accepted card has no entry.
    fn two_cards(second_name: &[&str]) -> Reading {
        let three = |text: &'static str| -> [&'static str; 3] { [text, text, text] };
        Scene::of(&[
            (ScreenRegion::CreateNew, &three("Create New")),
            (ScreenRegion::CardTitle(0), &three("Matriarch")),
            (ScreenRegion::CardName(0), &three("vukVuka")),
            (ScreenRegion::CardLevel(0), &three("Level 88 Sorceress")),
            (ScreenRegion::CardTitle(1), &three("")),
            (ScreenRegion::CardName(1), second_name),
            (ScreenRegion::CardLevel(1), &three("Level 11 Sorceress")),
        ])
        .read(&[], &[])
    }

    #[test]
    fn a_refused_card_carries_what_each_variant_read_and_an_accepted_one_carries_nothing() {
        use super::{NameClass, NotName};
        let accepted = two_cards(&["vukaDao", "vukaDao", "vukaDao"]);
        assert!(accepted.rejected.is_empty());
        assert!(accepted.refused.is_empty());

        let refused = two_cards(&["vukaDao", "vukaDao", "vukaDae"]);
        // The refusal is what it was before the diagnostic.
        assert_eq!(refused.cards.len(), 1);
        assert_eq!(refused.rejected.len(), 1);
        assert_eq!(refused.rejected[0].slot, 1);
        assert_eq!(refused.rejected[0].reason, RejectReason::NameDisagree);
        // The diagnostic.
        assert_eq!(refused.refused.len(), 1);
        let card = &refused.refused[0];
        assert_eq!(card.slot, 1);
        assert_eq!(card.name_line, area(ScreenRegion::CardName(1)));
        let (name, level) = (
            area(ScreenRegion::CardName(1)),
            area(ScreenRegion::CardLevel(1)),
        );
        assert!(card.card.x <= name.x.min(level.x));
        assert!(card.card.y <= name.y.min(level.y));
        assert!(card.card.bottom() >= name.bottom().max(level.bottom()));
        assert_eq!(
            card.name_reads
                .iter()
                .map(|read| (read.class.clone(), read.length, read.text.as_str()))
                .collect::<Vec<_>>(),
            vec![
                (NameClass::Name, 7, "vukaDao"),
                (NameClass::Name, 7, "vukaDao"),
                (
                    NameClass::Round {
                        position: 6,
                        read: 'e',
                        settled: 'o'
                    },
                    7,
                    "vukaDae"
                ),
            ]
        );
        assert!(card.name_settled && card.title_read && card.level_read && card.class_read);

        // A read that is no name says why; a name line nothing read has no variants.
        let noisy = two_cards(&["vukaDao", "vukaDao", "v"]);
        assert_eq!(noisy.refused.len(), 0, "two readings agree: settled");
        let unclear = two_cards(&["vuk4Dao", "vukaDao", "vuk4D"]);
        assert_eq!(unclear.rejected[0].reason, RejectReason::NameDisagree);
        assert_eq!(
            unclear.refused[0]
                .name_reads
                .iter()
                .map(|read| read.class.clone())
                .collect::<Vec<_>>(),
            vec![
                NameClass::NotName(NotName::BadChar),
                NameClass::Name,
                NameClass::NotName(NotName::BadChar),
            ]
        );
        assert!(!unclear.refused[0].name_settled);
    }

    #[test]
    fn the_reason_a_read_is_no_name() {
        use super::{NotName, not_a_name};
        assert_eq!(not_a_name(""), NotName::Empty);
        assert_eq!(not_a_name("v"), NotName::TooShort);
        assert_eq!(not_a_name("abcdefghijklmnop"), NotName::TooLong);
        assert_eq!(not_a_name("vuk4Dao"), NotName::BadChar);
        assert_eq!(not_a_name("vuka-"), NotName::Separator);
        assert_eq!(not_a_name("-vuka"), NotName::Separator);
        assert_eq!(not_a_name("vu-ka-d"), NotName::Separator);
        for reason in [
            NotName::Empty,
            NotName::TooShort,
            NotName::TooLong,
            NotName::BadChar,
            NotName::Separator,
        ] {
            assert!(!reason.code().is_empty());
        }
    }

    // pt-br-select-screen T13a (rule 14): how a card's name settles before the round-glyph rule. The `o@6` class of the real prints
    // (`ocr-variations`, 64 wrong): the last glyph `o` of "vukaDao" read as `g`, `b`, `e` or `q` by some variants.
    #[test]
    fn a_name_a_variant_misreads_by_a_round_glyph_is_refused_and_any_other_difference_settles_by_majority()
     {
        // T13b/T13c (rule 14): two or more readings that dissent by one round glyph for another refuse the card, and so does one
        // dissent that the settled spelling leads by a single reading (two agreeing readings against one).
        for names in [
            vec!["vukaDao", "vukaDao", "vukaDag"],
            vec!["vukaDao", "vukaDao", "vukaDab"],
            vec!["vukaDao", "vukaDao", "vukaDae"],
            vec!["vukaDao", "vukaDao", "vukaDaq"],
            vec!["vukaDag", "vukaDag", "vukaDao"],
            vec!["VUKADAO", "vukaDao", "vukaDae"],
            vec!["vukaDao", "vukaDao", "vukaDao", "vukaDag", "vukaDag"],
            vec!["vukaDao", "vukaDao", "vukaDao", "vukaDag", "vukaDab"],
            vec!["vukaDao", "vukaDao", "vukaDao", "vukaDae", "vukaDae"],
            vec!["vukaDag", "vukaDag", "vukaDag", "vukaDao", "vukaDae"],
            vec!["VUKADAO", "vukaDao", "vukaDao", "vukaDae", "vukaDaq"],
        ] {
            assert_eq!(
                card_named(&names).unwrap_err(),
                RejectReason::NameDisagree,
                "{names:?}"
            );
        }
        for (names, settled) in [
            (vec!["vukaDao", "vukaDao", "vukaDao", "vukaDag"], "vukaDao"),
            (
                vec!["vukaDao", "vukaDao", "vukaDao", "vukaDao", "vukaDae"],
                "vukaDao",
            ),
            (vec!["vukaDag", "vukaDag", "vukaDag", "vukaDao"], "vukaDag"),
            (vec!["VUKADAO", "vukaDao", "vukaDao", "vukaDae"], "VUKADAO"),
            (vec!["vukaDao", "vukaDao", "vukaDaz"], "vukaDao"),
            (vec!["vukaDao", "vukaDao", "vukaDao"], "vukaDao"),
            (vec!["vukaDao", "vukaDao", "VUKADAO"], "vukaDao"),
            (vec!["vukaDao", "vukaDao", ""], "vukaDao"),
            (vec!["vukaDao", "vukaDao", "v ukaDao"], "vukaDao"),
            (vec!["vukVuka", "vukVuka", "vukVuko"], "vukVuka"),
        ] {
            assert_eq!(
                card_named(&names).expect("settles").name(),
                settled,
                "{names:?}"
            );
        }
    }

    #[test]
    fn the_round_glyph_rule_needs_one_place_and_two_round_glyphs() {
        use super::differs_by_one_round_glyph as differs;
        assert!(differs("vukaDao", "vukaDag"));
        assert!(differs("VUKADAO", "vukaDa0"));
        assert!(differs("Bob", "Beb"));
        assert!(!differs("Bob", "BoB"), "case only: the same name");
        assert!(!differs("vukaDao", "vukaDao"), "the same name");
        assert!(!differs("vukaDao", "vukaDaz"), "z is not a round glyph");
        assert!(!differs("vukaDao", "vukaDgg"), "two places");
        assert!(!differs("vukaDao", "vukaDa"), "another length");
        assert!(!differs("vukVuka", "vukVuko"), "a is not a round glyph");
        assert!(!differs("", ""));
    }

    #[test]
    fn two_variants_that_differ_in_a_name_do_not_settle_before_the_rule_either() {
        assert_eq!(
            card_named(&["vukaDao", "vukaDag"]).unwrap_err(),
            RejectReason::NameDisagree
        );
    }

    #[test]
    fn the_nv_prefix_of_a_pt_br_card_is_data_the_card_parser_reads_like_the_english_level_word() {
        // "Nv." is not a word: its comparison form is "NV". It works as data because the reader squashes the pack word and
        // the read alike (punctuation dropped) and takes the first token of the line as the level word.
        let pack = brazilian_screens();
        assert_eq!(
            parse_level_and_class("Nv. 88 Maga", &pack),
            Some((88, Class::Sorceress))
        );
        assert_eq!(
            parse_level_and_class("NV. 5 AMAZONA", &pack),
            Some((5, Class::Amazon))
        );
        assert_eq!(
            parse_level_and_class("Nv. 45 Necromante", &pack),
            Some((45, Class::Necromancer))
        );
        assert_eq!(
            parse_level_and_class("Nv. 7 Assassina", &pack),
            Some((7, Class::Assassin))
        );
        for text in [
            "Level 88 Maga",
            "Nv. 88 Sorceress",
            "Nv. 88 Bárbaro",
            "Nv. 88",
        ] {
            assert_eq!(parse_level_and_class(text, &pack), None, "{text:?}");
        }
    }

    #[test]
    fn the_pt_br_hud_and_automap_read_in_game_and_the_english_words_do_not() {
        let pack = brazilian_screens();
        let hud = [(ScreenRegion::Life, "Vida: 925 / 925")];
        assert_eq!(read_pt(&pack, &hud, &[]).screen, Screen::InGame);
        let automap = [(ScreenRegion::AreaDifficulty, "Dificuldade: Tormento")];
        assert_eq!(read_pt(&pack, &automap, &[]).screen, Screen::AutomapOpen);
        let english = [(ScreenRegion::Life, "Life: 925 / 925")];
        assert_eq!(read_pt(&pack, &english, &[]).screen, Screen::Unknown);
    }

    #[test]
    fn the_gold_of_a_selected_frame_is_told_from_the_grey_of_an_unselected_one() {
        assert!(is_gold(227, 201, 97), "the selected card, lit");
        assert!(is_gold(114, 101, 49), "the selected card under the popup");
        assert!(!is_gold(108, 108, 105), "an unselected card, lit");
        assert!(!is_gold(54, 54, 53), "an unselected card under the popup");
    }

    #[test]
    fn the_automap_marker_reads_automap_open_before_the_in_game_marker() {
        let pairs = [
            (ScreenRegion::AreaDifficulty, "Difficulty: Hell"),
            (ScreenRegion::Life, "Life: 925 / 925"),
        ];
        assert_eq!(read(&pairs, &[]).screen, Screen::AutomapOpen);
    }

    #[test]
    fn the_life_label_reads_in_game_and_nothing_reads_unknown() {
        let in_game = [(ScreenRegion::Life, "Life: 925 / 925")];
        assert_eq!(read(&in_game, &[]).screen, Screen::InGame);
        assert_eq!(read(&[], &[]).screen, Screen::Unknown);
        assert!(read(&[], &[]).cards.is_empty());
    }

    #[test]
    fn the_fixed_life_box_reads_only_the_life_word_and_comes_before_the_list_marker() {
        // The order today: automap, the fixed Life box, the list marker. A Mana word in that box is no marker, and the
        // Life word wins over a list marker read in the same frame (screen-recognition keeps the fixed box first).
        let mana = [(ScreenRegion::Life, "Mana: 400 / 400")];
        assert_eq!(read(&mana, &[]).screen, Screen::Unknown);
        let both = [
            (ScreenRegion::Life, "Life: 925 / 925"),
            (ScreenRegion::CreateNew, "Create New"),
        ];
        assert_eq!(read(&both, &[]).screen, Screen::InGame);
        assert!(read(&both, &[]).cards.is_empty());
    }

    #[test]
    fn text_that_is_no_marker_reads_unknown_in_every_marker_region() {
        let other = [
            (ScreenRegion::AreaDifficulty, "Town Portal"),
            (ScreenRegion::Life, "Level 88"),
            (ScreenRegion::CreateNew, "Join Game"),
        ];
        let reading = read(&other, &[]);
        assert_eq!(reading.screen, Screen::Unknown);
        assert!(reading.cards.is_empty());
    }

    #[test]
    fn the_create_new_button_reads_the_selection_screen_and_its_cards() {
        let reading = read(&list(), &[0]);
        assert_eq!(reading.screen, Screen::CharacterSelect);
        assert_eq!(reading.cards.len(), 2);
        let matriarch = &reading.cards[0];
        assert_eq!(matriarch.name(), "vukVuka");
        assert_eq!(matriarch.class(), Class::Sorceress);
        assert_eq!(matriarch.level(), 88);
        assert_eq!(matriarch.mode(), Mode::Softcore);
        assert_eq!(matriarch.title(), Some(Title::Matriarch));
        let untitled = &reading.cards[1];
        assert_eq!(untitled.name(), "vukaDao");
        assert_eq!(untitled.title(), None);
        assert_eq!(untitled.unlocked_difficulties(), vec![Normal]);
    }

    #[test]
    fn a_hardcore_title_makes_the_card_hardcore() {
        let mut pairs = list();
        pairs.push((ScreenRegion::CardTitle(2), "Countess"));
        pairs.push((ScreenRegion::CardName(2), "Ember"));
        pairs.push((ScreenRegion::CardLevel(2), "Level 45 Barbarian"));
        let reading = read(&pairs, &[]);
        let ember = reading
            .cards
            .iter()
            .find(|card| card.name() == "Ember")
            .expect("the card");
        assert_eq!(ember.mode(), Mode::Hardcore);
        assert_eq!(ember.class(), Class::Barbarian);
        assert_eq!(ember.unlocked_difficulties(), vec![Normal, Nightmare]);
    }

    #[test]
    fn a_card_with_an_unread_or_unreadable_field_is_not_registered() {
        let mut pairs = list();
        // Slot 1 loses its level line: the card is refused, the other card is kept.
        pairs.retain(|(region, _)| *region != ScreenRegion::CardLevel(1));
        let reading = read(&pairs, &[]);
        let names: Vec<&str> = reading.cards.iter().map(|card| card.name()).collect();
        assert_eq!(names, ["vukVuka"]);
    }

    #[test]
    fn a_title_line_that_reads_no_title_refuses_the_card() {
        let mut pairs = list();
        pairs.retain(|(region, _)| *region != ScreenRegion::CardTitle(1));
        pairs.push((ScreenRegion::CardTitle(1), "Marshal"));
        let reading = read(&pairs, &[]);
        assert_eq!(
            reading.cards.len(),
            1,
            "a title line that is not of the pack refuses its card"
        );
        assert_eq!(reading.rejected.len(), 1);
        assert_eq!(reading.rejected[0].reason.code(), "title-unread");
    }

    #[test]
    fn an_unseen_title_is_settled_by_its_band() {
        use super::{BandRead, UnseenTitle, settle_unseen_title};
        let pack = LanguagePack::english();
        // One slice per OCR variant, each the lines that variant read.
        let ink = |variants: &[&[&str]]| {
            BandRead::Ink(Some(
                variants
                    .iter()
                    .map(|lines| lines.iter().map(|line| (*line).to_string()).collect())
                    .collect(),
            ))
        };
        // No ink: no title.
        assert_eq!(
            settle_unseen_title(&pack, BandRead::NoInk),
            UnseenTitle::NoTitle
        );
        // A name line too flat to judge the band by: refused.
        assert_eq!(
            settle_unseen_title(&pack, BandRead::Unclear),
            UnseenTitle::Unread
        );
        // Ink that reads as a title of the pack, in any variant: that title.
        assert_eq!(
            settle_unseen_title(&pack, ink(&[&[], &["Matriarch"]])),
            UnseenTitle::Title(vec![String::new(), "Matriarch".to_string()])
        );
        // The tab strip and a level line are no title.
        assert_eq!(
            settle_unseen_title(&pack, ink(&[&["ONLINE"]])),
            UnseenTitle::NoTitle
        );
        assert_eq!(
            settle_unseen_title(&pack, ink(&[&["Level 88 Sorceress"]])),
            UnseenTitle::NoTitle
        );
        // Ink nothing explains, or that could not be read at all: refused.
        assert_eq!(
            settle_unseen_title(&pack, ink(&[&["q%z"], &[]])),
            UnseenTitle::Unread
        );
        assert_eq!(
            settle_unseen_title(&pack, BandRead::Ink(None)),
            UnseenTitle::Unread
        );
        // The tab line beside the title line: the title (the tab does not hide it).
        assert_eq!(
            settle_unseen_title(&pack, ink(&[&["ONLINE OFFLINE", "MATRIARCH"]])),
            UnseenTitle::Title(vec!["MATRIARCH".to_string()])
        );
        // Ink every variant read as blank: seen but not read, so unread, never untitled.
        assert_eq!(
            settle_unseen_title(&pack, ink(&[&[], &[""], &["  "]])),
            UnseenTitle::Unread
        );
        assert_eq!(
            settle_unseen_title(&pack, ink(&[&[""], &["ONLINE"]])),
            UnseenTitle::NoTitle
        );
        assert_eq!(
            settle_unseen_title(&pack, ink(&[&["", "q%z"]])),
            UnseenTitle::Unread
        );
        // The tab line beside a garbled line: unread, never untitled.
        assert_eq!(
            settle_unseen_title(&pack, ink(&[&["ONLINE OFFLINE", "q%z"]])),
            UnseenTitle::Unread
        );
        // The tab line alone, or with a level line and blanks: no title.
        assert_eq!(
            settle_unseen_title(
                &pack,
                ink(&[&["ONLINE OFFLINE"], &["", "Level 88 Sorceress"]])
            ),
            UnseenTitle::NoTitle
        );
        // A variant that read nothing does not hide a garbled line of another.
        assert_eq!(
            settle_unseen_title(&pack, ink(&[&[], &["ONLINE OFFLINE", "q%z"]])),
            UnseenTitle::Unread
        );
    }

    #[test]
    fn a_card_whose_title_line_was_not_read_is_refused_or_titled_by_its_band() {
        use super::BandRead;
        let mut pairs = list();
        pairs[1] = (ScreenRegion::CardTitle(0), "");
        let scene = single(&pairs);
        let read_with = |band: BandRead| {
            let asked = std::cell::RefCell::new(Vec::new());
            let reading = scene.read_with_ink(&[0], &[], |_, name| {
                asked.borrow_mut().push(name);
                band.clone()
            });
            (reading, asked.into_inner().len())
        };
        // Ink the readings do not explain: the Matriarch card is refused, not read as untitled. Only the cards with no
        // line above (both here) ask.
        let (reading, asked) = read_with(BandRead::Ink(Some(vec![vec!["q%z".to_string()]])));
        assert_eq!(asked, 2);
        assert_eq!(reading.cards.len(), 0);
        assert!(
            reading
                .rejected
                .iter()
                .all(|rejection| rejection.reason == super::RejectReason::TitleUnread)
        );
        assert_eq!(reading.rejected.len(), 2);
        // The band reads as a title: the card has it.
        let (reading, _) = read_with(BandRead::Ink(Some(vec![vec!["Matriarch".to_string()]])));
        assert_eq!(reading.cards[0].title(), Some(Title::Matriarch));
        // No ink: untitled, as before.
        let (reading, _) = read_with(BandRead::NoInk);
        assert_eq!(reading.cards.len(), 2);
        assert_eq!(reading.cards[0].title(), None);
    }

    #[test]
    fn a_card_without_a_title_line_has_no_title() {
        let mut pairs = list();
        pairs.retain(|(region, _)| *region != ScreenRegion::CardTitle(1));
        let reading = read(&pairs, &[]);
        assert_eq!(reading.cards.len(), 2);
        assert_eq!(reading.cards[1].title(), None);
    }

    #[test]
    fn a_refused_card_is_reported_with_the_field_that_refused_it() {
        let reasons = |pairs: &[(ScreenRegion, &str)]| -> Vec<(u8, &'static str)> {
            read(pairs, &[])
                .rejected
                .iter()
                .map(|rejection| (rejection.slot, rejection.reason.code()))
                .collect()
        };
        let without = |region: ScreenRegion| -> Vec<(ScreenRegion, &'static str)> {
            let mut pairs = list();
            pairs.retain(|(found, _)| *found != region);
            pairs
        };
        let with = |region: ScreenRegion, text: &'static str| {
            let mut pairs = without(region);
            pairs.push((region, text));
            pairs
        };

        assert_eq!(reasons(&list()), []);
        assert_eq!(read(&list(), &[]).slots_read, 2);
        assert_eq!(
            reasons(&with(ScreenRegion::CardTitle(1), "Marshal")),
            [(1, "title-unread")]
        );
        assert_eq!(
            reasons(&with(ScreenRegion::CardName(1), "12-34")),
            [(1, "name-unread")]
        );
        assert_eq!(
            reasons(&with(ScreenRegion::CardLevel(1), "Level 88 Zzzz")),
            [(1, "class-unread")]
        );
        // A card is found by its level line: without a name line above it, or without a level line, there is no card to
        // refuse, and the other card is read all the same.
        for card_without in [ScreenRegion::CardName(1), ScreenRegion::CardLevel(1)] {
            let reading = read(&without(card_without), &[]);
            assert!(reading.rejected.is_empty());
            assert_eq!(reading.slots_read, 1);
            assert_eq!(reading.cards.len(), 1);
        }
    }

    #[test]
    fn readings_that_name_two_different_characters_refuse_with_name_disagree() {
        let scene = Scene::of(&[
            (ScreenRegion::CreateNew, &["Create New"]),
            (ScreenRegion::CardTitle(0), &["", ""]),
            (ScreenRegion::CardName(0), &["Alpha", "Bravo"]),
            (
                ScreenRegion::CardLevel(0),
                &["Level 88 Sorceress", "Level 88 Sorceress"],
            ),
        ]);
        let rejected = scene.read(&[], &[]).rejected;
        assert_eq!(rejected.len(), 1);
        assert_eq!(rejected[0].reason.code(), "name-disagree");
    }

    /// The refusal codes of a scene's slots, as `(slot, code)`, with the number of cards and of slots read.
    fn refusals(scene: &Scene) -> (Vec<(u8, &'static str)>, usize, u8) {
        let reading = scene.read(&[], &[]);
        let codes = reading
            .rejected
            .iter()
            .map(|rejection| (rejection.slot, rejection.reason.code()))
            .collect();
        (codes, reading.cards.len(), reading.slots_read)
    }

    const LEVEL: &str = "Level 88 Sorceress";

    // T9 pins: one test per reason class of the card screens (`t9-analysis.md`), so a later change to a rule is measured.

    #[test]
    fn t9_class_a_no_level_line_anchors_no_card_and_refuses_nothing() {
        // `slots0`: names and titles read, but no variant reads a level line: nothing is anchored, nothing is reported.
        let scene = Scene::of(&[
            (ScreenRegion::CreateNew, &["Create New"]),
            (ScreenRegion::CardTitle(0), &["Matriarch", "Matriarch"]),
            (ScreenRegion::CardName(0), &["Alpha", "Alpha"]),
            (ScreenRegion::CardLevel(0), &["", "Level"]),
        ]);
        assert_eq!(refusals(&scene), (vec![], 0, 0));
        // The level word with no level, or a level out of 1 to 99, is no level line either.
        for text in ["Level", "Level 0 Sorceress", "Level 100 Sorceress"] {
            let scene = Scene::of(&[
                (ScreenRegion::CreateNew, &["Create New"]),
                (ScreenRegion::CardName(0), &["Alpha"]),
                (ScreenRegion::CardLevel(0), &[text]),
            ]);
            assert_eq!(refusals(&scene), (vec![], 0, 0), "{text}");
        }
    }

    #[test]
    fn t9_class_e_a_second_card_with_no_level_line_is_not_refused() {
        let scene = Scene::of(&[
            (ScreenRegion::CreateNew, &["Create New"]),
            (ScreenRegion::CardTitle(0), &["", ""]),
            (ScreenRegion::CardName(0), &["Alpha", "Alpha"]),
            (ScreenRegion::CardLevel(0), &[LEVEL, LEVEL]),
            (ScreenRegion::CardName(1), &["Bravo", "Bravo"]),
            (ScreenRegion::CardLevel(1), &["", ""]),
        ]);
        assert_eq!(refusals(&scene), (vec![], 1, 1));
    }

    #[test]
    fn t9_class_b_a_title_nobody_reads_refuses_the_card_whatever_else_reads() {
        let card = |title: &[&str], name: &[&str], level: &[&str]| {
            Scene::of(&[
                (ScreenRegion::CreateNew, &["Create New"]),
                (ScreenRegion::CardTitle(0), title),
                (ScreenRegion::CardName(0), name),
                (ScreenRegion::CardLevel(0), level),
            ])
        };
        let ok_name = ["Alpha", "Alpha", "Alpha"];
        let ok_level = [LEVEL, LEVEL, LEVEL];
        // A found title line whose later readings are all blank or garbled: no title settles.
        let first_only = |rest: &'static str| ["Matriarch", rest, rest];
        assert_eq!(
            refusals(&card(&first_only(""), &ok_name, &ok_level)),
            (vec![(0, "title-unread")], 0, 1)
        );
        assert_eq!(
            refusals(&card(&first_only("Marshal"), &ok_name, &ok_level)),
            (vec![(0, "title-unread")], 0, 1)
        );
        // Two agreeing readings among blanks settle the title.
        let reading = card(&["Matriarch", "Matriarch", ""], &ok_name, &ok_level).read(&[], &[]);
        assert_eq!(reading.cards.len(), 1);
        assert_eq!(reading.cards[0].title(), Some(Title::Matriarch));
        // The title refuses first: a card whose other fields are unread too reports only the title.
        assert_eq!(
            refusals(&card(
                &first_only("Marshal"),
                &["12-34"],
                &["Level 88 Zzzz"]
            )),
            (vec![(0, "title-unread")], 0, 1)
        );
        assert_eq!(
            refusals(&card(
                &first_only("Marshal"),
                &["Alpha", "Bravo"],
                &ok_level
            )),
            (vec![(0, "title-unread")], 0, 1)
        );
    }

    #[test]
    fn t9_class_c_names_are_settled_by_two_agreeing_readings_with_no_tie() {
        let name = |names: &[&str]| {
            Scene::of(&[
                (ScreenRegion::CreateNew, &["Create New"]),
                (ScreenRegion::CardTitle(0), &["", "", ""]),
                (ScreenRegion::CardName(0), names),
                (ScreenRegion::CardLevel(0), &[LEVEL, LEVEL, LEVEL]),
            ])
        };
        // One row per reading set: the readings, then the refusal codes of slot 0 (empty = the card is accepted).
        type Row = (&'static [&'static str], &'static [(u8, &'static str)]);
        let table: [Row; 5] = [
            // Three different names: no two agree, name-disagree.
            (&["Alpha", "Bravo", "Charl"], &[(0, "name-disagree")]),
            // Two agreeing readings outnumber one rival: accepted.
            (&["Alpha", "Alpha", "Bravo"], &[]),
            // A tie of two against two: name-disagree.
            (
                &["Alpha", "Alpha", "Bravo", "Bravo"],
                &[(0, "name-disagree")],
            ),
            // Readings that are no name at all: name-unread, not a disagreement.
            (&["12-34", "12-34", "12-34"], &[(0, "name-unread")]),
            // One name among noise has no second reading to agree with: name-disagree (a name was read).
            (&["Alpha", "12-34", "12-34"], &[(0, "name-disagree")]),
        ];
        for (names, expected) in table {
            assert_eq!(refusals(&name(names)).0, expected, "{names:?}");
        }
    }

    #[test]
    fn t9_class_d_the_level_line_refuses_as_level_unread_or_class_unread() {
        let level = |levels: &[&str]| {
            Scene::of(&[
                (ScreenRegion::CreateNew, &["Create New"]),
                (ScreenRegion::CardTitle(0), &["", ""]),
                (ScreenRegion::CardName(0), &["Alpha", "Alpha"]),
                (ScreenRegion::CardLevel(0), levels),
            ])
        };
        // A level read, the class not settled: class-unread; two levels that disagree are class-unread too.
        assert_eq!(
            refusals(&level(&["Level 88 Zzzz", "Level 88 Zzzz"])).0,
            [(0, "class-unread")]
        );
        assert_eq!(
            refusals(&level(&["Level 88 Sorceress", "Level 87 Sorceress"])).0,
            [(0, "class-unread")]
        );
        // The first reading anchors the card but no reading settles a level: the line has no level word in the rest.
        assert_eq!(
            refusals(&level(&[LEVEL, "Sorceress"])).0,
            [(0, "class-unread")]
        );
        assert_eq!(
            refusals(&level(&[LEVEL, ""])).0,
            [(0, "class-unread")],
            "a lone settled reading among blanks needs a second one"
        );
    }

    #[test]
    fn a_screen_without_card_slots_reports_no_slot_and_no_rejection() {
        let reading = read(&[(ScreenRegion::Life, "Life: 925 / 925")], &[]);
        assert_eq!(reading.slots_read, 0);
        assert!(reading.rejected.is_empty());
    }

    #[test]
    fn the_popup_sets_the_unlocked_difficulties_of_the_selected_card() {
        let mut pairs = list();
        pairs.push((ScreenRegion::SelectDifficulty, "Select Difficulty"));
        pairs.push((ScreenRegion::PopupNormal, "Normal"));
        pairs.push((ScreenRegion::PopupNightmare, "Nightmare"));
        pairs.push((ScreenRegion::PopupHell, "Hell"));
        let reading = read(&pairs, &[0]);
        assert_eq!(
            reading.cards[0].unlocked_difficulties(),
            vec![Normal, Nightmare, Hell]
        );
        assert_eq!(
            reading.cards[1].unlocked_difficulties(),
            vec![Normal],
            "the other card keeps its own"
        );
    }

    #[test]
    fn a_popup_with_a_gap_in_its_difficulties_is_ignored() {
        let mut pairs = list();
        pairs.push((ScreenRegion::SelectDifficulty, "Select Difficulty"));
        pairs.push((ScreenRegion::PopupNormal, "Normal"));
        pairs.push((ScreenRegion::PopupHell, "Hell"));
        let reading = read(&pairs, &[0]);
        assert_eq!(
            reading.cards[0].unlocked_difficulties(),
            vec![Normal, Nightmare, Hell],
            "the title's difficulties stand"
        );
    }

    #[test]
    fn a_popup_without_a_gold_card_applies_to_no_card() {
        let mut pairs = list();
        pairs.push((ScreenRegion::SelectDifficulty, "Select Difficulty"));
        pairs.push((ScreenRegion::PopupNormal, "Normal"));
        let reading = read(&pairs, &[]);
        assert_eq!(
            reading.cards[0].unlocked_difficulties(),
            vec![Normal, Nightmare, Hell]
        );
        assert_eq!(reading.cards[1].unlocked_difficulties(), vec![Normal]);
    }

    #[test]
    fn the_popup_title_alone_reads_the_selection_screen() {
        let pairs = [(ScreenRegion::SelectDifficulty, "SELECT DIFFICULTY")];
        assert_eq!(read(&pairs, &[]).screen, Screen::CharacterSelect);
    }

    #[test]
    fn blank_readings_of_a_found_title_line_are_no_vote_for_no_title() {
        use super::{
            TitleSource::{Absent, Found},
            read_title_readings,
        };
        let pack = LanguagePack::english();
        let read = |source, texts: &[&str]| {
            let texts: Vec<String> = texts.iter().map(|t| (*t).to_string()).collect();
            read_title_readings(&pack, source, &texts)
        };
        assert_eq!(read(Found, &["", "", "MATRIARCH"]), None);
        assert_eq!(read(Found, &["MATRIARCH", ""]), None);
        assert_eq!(
            read(Found, &["MATRIARCH", "MATRIARCH", ""]),
            Some(Some(Title::Matriarch))
        );
        assert_eq!(read(Found, &["", "", ""]), None);
        assert_eq!(read(Found, &["MATRIARCH", "SLAYER", ""]), None);
        assert_eq!(read(Found, &["MATRIARCH", "q%z", ""]), None);
        assert_eq!(read(Absent, &[""]), Some(None));
    }

    #[test]
    fn a_titled_card_whose_title_reads_blank_in_some_variants_needs_two_title_readings() {
        let with_title = |texts: [&str; 4]| {
            let mut scene = single(&list());
            scene
                .sets
                .retain(|(region, _)| *region != ScreenRegion::CardTitle(0));
            scene.sets.push((
                ScreenRegion::CardTitle(0),
                texts.iter().map(|t| (*t).to_string()).collect(),
            ));
            scene.read(&[0], &[])
        };
        let settled = with_title(["Matriarch", "Matriarch", "", ""]);
        assert_eq!(settled.cards[0].title(), Some(Title::Matriarch));
        let lone = with_title(["Matriarch", "", "", ""]);
        assert!(lone.cards.iter().all(|card| card.name() != "vukVuka"));
        assert_eq!(lone.rejected.len(), 1);
        assert_eq!(lone.rejected[0].reason, super::RejectReason::TitleUnread);
    }

    #[test]
    fn a_title_reads_blank_as_no_title_and_others_as_a_title_or_nothing() {
        let pack = LanguagePack::english();
        assert_eq!(read_title(&pack, ""), Some(None));
        assert_eq!(read_title(&pack, "  "), Some(None));
        assert_eq!(read_title(&pack, "MATRIARCH"), Some(Some(Title::Matriarch)));
        assert_eq!(read_title(&pack, "Matriarc"), None);
    }

    #[test]
    fn the_level_and_class_line_reads_both_digits_and_the_strokes_of_one() {
        let pack = LanguagePack::english();
        assert_eq!(
            parse_level_and_class("Level 88 Sorceress", &pack),
            Some((88, Class::Sorceress))
        );
        assert_eq!(
            parse_level_and_class("LEVEL II SORCERESS", &pack),
            Some((11, Class::Sorceress))
        );
        assert_eq!(
            parse_level_and_class("Level 11 Sørceress", &pack),
            Some((11, Class::Sorceress))
        );
        assert_eq!(
            parse_level_and_class("Level 1Ø Warlock", &pack),
            Some((10, Class::Warlock))
        );
        assert_eq!(
            parse_level_and_class("Level 99 Amazon", &pack),
            Some((99, Class::Amazon))
        );
    }

    #[test]
    fn a_level_and_class_line_outside_the_rules_reads_nothing() {
        let pack = LanguagePack::english();
        for text in [
            "Level 88",
            "Level 100 Amazon",
            "Level 0 Amazon",
            "Lvl 88 Sorceress",
            "Level 88 Wizard",
            "",
        ] {
            assert_eq!(parse_level_and_class(text, &pack), None, "{text:?}");
        }
    }

    #[test]
    fn a_name_reads_the_drawn_o_as_a_letter_and_breaks_on_anything_else() {
        assert_eq!(read_name("vukaDa⊕"), Some("vukaDao".to_string()));
        assert_eq!(read_name("vukVuka"), Some("vukVuka".to_string()));
        assert_eq!(read_name("a name"), None);
        assert_eq!(read_name("Sorc2"), None);
    }

    #[test]
    fn a_dimmed_difficulty_label_is_not_an_enabled_difficulty_even_when_it_reads() {
        let mut pairs = list();
        pairs.push((ScreenRegion::SelectDifficulty, "Select Difficulty"));
        pairs.push((ScreenRegion::PopupNormal, "Normal"));
        pairs.push((ScreenRegion::PopupNightmare, "Nightmare"));
        pairs.push((ScreenRegion::PopupHell, "Hell"));
        let dimmed = [ScreenRegion::PopupNightmare, ScreenRegion::PopupHell];
        let reading = read_dimmed(&pairs, &[0], &dimmed);
        assert_eq!(
            reading.cards[0].unlocked_difficulties(),
            vec![Normal],
            "the popup with Nightmare and Hell dimmed enables Normal alone"
        );
    }

    #[test]
    fn a_popup_whose_labels_are_all_dimmed_enables_no_difficulty_and_applies_nothing() {
        let mut pairs = list();
        pairs.push((ScreenRegion::SelectDifficulty, "Select Difficulty"));
        pairs.push((ScreenRegion::PopupNormal, "Normal"));
        let dimmed = [ScreenRegion::PopupNormal];
        let reading = read_dimmed(&pairs, &[0], &dimmed);
        assert_eq!(
            reading.cards[0].unlocked_difficulties(),
            vec![Normal, Nightmare, Hell],
            "no enabled label: the title's difficulties stand"
        );
    }

    #[test]
    fn a_label_is_enabled_from_the_luma_of_an_enabled_label_down_to_60_percent() {
        assert_eq!(ENABLED_LABEL_LUMA, 148);
        assert!(!is_enabled_label(ENABLED_LABEL_LUMA - 1));
        assert!(is_enabled_label(ENABLED_LABEL_LUMA));
        assert!(is_enabled_label(246), "the maintainer's enabled labels");
    }

    #[test]
    fn the_label_brightness_is_the_brightest_percent_of_its_pixels() {
        assert_eq!(label_brightness(Vec::new()), None);
        assert_eq!(label_brightness(vec![60; 100]), Some(60));
        let mut text_and_frame = vec![60; 90];
        text_and_frame.extend([246; 10]);
        assert_eq!(
            label_brightness(text_and_frame),
            Some(246),
            "ten bright pixels of a hundred are the text"
        );
    }

    #[test]
    fn the_luma_weights_green_most_and_keeps_the_extremes() {
        assert_eq!(luma(0, 0, 0), 0);
        assert_eq!(luma(255, 255, 255), 255);
        assert_eq!(luma(236, 226, 196), 225);
        assert!(luma(0, 255, 0) > luma(255, 0, 0));
    }

    #[test]
    fn a_level_token_reads_the_digits_the_engine_confuses() {
        assert_eq!(read_level("88"), Some(88));
        assert_eq!(read_level("8B"), Some(88));
        assert_eq!(read_level("B8"), Some(88));
        assert_eq!(read_level("II"), Some(11));
        assert_eq!(read_level("1I"), Some(11));
        assert_eq!(read_level("l1"), Some(11));
        assert_eq!(read_level("S"), Some(5));
        assert_eq!(read_level("Z"), Some(2));
        assert_eq!(read_level("G9"), Some(69));
        assert_eq!(read_level("1O"), Some(10));
        assert_eq!(read_level("1D"), Some(10));
        assert_eq!(read_level("1Q"), Some(10));
        assert_eq!(read_level("1Ø"), Some(10));
        assert_eq!(read_level("99"), Some(99));
        assert_eq!(read_level("1"), Some(1));
    }

    #[test]
    fn a_level_token_outside_one_to_ninety_nine_or_with_another_letter_is_unknown() {
        assert_eq!(read_level("100"), None);
        assert_eq!(read_level("0"), None);
        assert_eq!(read_level("OO"), None);
        assert_eq!(read_level(""), None);
        assert_eq!(read_level("8X"), None);
        assert_eq!(read_level("A8"), None);
        assert_eq!(read_level("-8"), None);
    }

    #[test]
    fn a_confusable_letter_maps_only_as_documented_and_any_other_letter_stays_unknown() {
        // Documented map: I l | -> 1, O D Q Ø ø ⊕ -> 0, B -> 8, S -> 5, Z -> 2, G -> 6.
        assert_eq!(read_level("S0"), Some(50));
        assert_eq!(read_level("|0"), Some(10));
        // Letters outside the map never become a digit.
        for token in ["X8", "8X", "A8", "T5", "E8", "K1", "8 8", " 8", "8 ", "８8"] {
            assert_eq!(read_level(token), None, "{token:?}");
        }
        // A map that lands outside 1 to 99 is unknown.
        for token in ["0", "00", "O", "OO", "100", "1OO", "S00", "B88"] {
            assert_eq!(read_level(token), None, "{token:?}");
        }
    }

    #[test]
    fn the_real_reads_of_the_level_line_parse() {
        let pack = LanguagePack::english();
        for (read, expected) in [
            ("LEWEL 88 Sa RCERESS", (88, Class::Sorceress)),
            ("LEVEL 88 SBRCERESS", (88, Class::Sorceress)),
            ("LEVEL 88 SeRCERESS", (88, Class::Sorceress)),
            ("LEWEL II SBRCERESS", (11, Class::Sorceress)),
            ("LEVEL II SGRCERESS", (11, Class::Sorceress)),
            ("LEVEL 8B RCERESS", (88, Class::Sorceress)),
            ("LEVEL 88 S*acEREss", (88, Class::Sorceress)),
        ] {
            assert_eq!(
                parse_level_and_class(read, &pack),
                Some(expected),
                "{read:?}"
            );
        }
        assert_eq!(parse_level_and_class("LEVEL 88 WIZARD", &pack), None);
        assert_eq!(parse_level_and_class("LVL 88 SORCERESS", &pack), None);
    }

    fn read_variants(sets: &[(ScreenRegion, &[&str])], selected: &[u8]) -> Reading {
        Scene::of(sets).read(selected, &[])
    }

    /// The first `ocr-real` run on the maintainer's selection screen (2026-11-11): the variants of each region. The first
    /// card's name reads "VI-JK VUKA" (a valid name, with its hyphen), "i vuKVUKA" and twice blank: two valid names with one
    /// reading each, so the card is not sent rather than sent with a guess (CHR-06).
    #[test]
    fn the_real_selection_screen_refuses_the_card_whose_name_two_readings_contest() {
        let sets: [(ScreenRegion, &[&str]); 8] = [
            (
                ScreenRegion::CreateNew,
                &["CREATE NEW", "CREATE NEW", "CREATE NEW", "CREATE NEW"],
            ),
            (
                ScreenRegion::CardTitle(0),
                &["m ATRIARCH", "m ATRIARCH", "m A TRIARCH", "m ATRIA RCH"],
            ),
            (
                ScreenRegion::CardName(0),
                &["VI-JK VUKA", "i vuKVUKA", "", ""],
            ),
            (
                ScreenRegion::CardLevel(0),
                &[
                    "LEWEL 88 Sa RCERESS",
                    "LEVEL 88 SBRCERESS",
                    "LEVEL 88 SeRCERESS",
                    "LEVEL 88 SBRCERESS",
                ],
            ),
            (ScreenRegion::CardTitle(1), &["", "", "", ""]),
            (
                ScreenRegion::CardName(1),
                &["VUKA DAO", "VUKA DAO", "VUKA DAO", "VUKADAO"],
            ),
            (
                ScreenRegion::CardLevel(1),
                &[
                    "LEWEL II SBRCERESS",
                    "LEVEL II SBRCERESS",
                    "LEVEL II SGRCERESS",
                    "LEVEL II SeRCERESS",
                ],
            ),
            (ScreenRegion::Life, &["", "", "", ""]),
        ];
        let reading = read_variants(&sets, &[]);
        assert_eq!(reading.screen, Screen::CharacterSelect);
        let cards: Vec<String> = reading
            .cards
            .iter()
            .map(|card| {
                format!(
                    "{} {:?} {} {:?}",
                    card.name().to_uppercase(),
                    card.class(),
                    card.level(),
                    card.title()
                )
            })
            .collect();
        assert_eq!(cards, ["VUKADAO Sorceress 11 None"]);
    }

    /// The same run's popup screenshot: every variant of every region, as printed (2026-11-11).
    #[test]
    fn the_real_popup_screen_reads_both_cards_and_the_three_difficulties() {
        let sets: [(ScreenRegion, &[&str]); 12] = [
            (
                ScreenRegion::CreateNew,
                &["CREATE NEW", "CREATE NEW", "CREATE NEW", "CREATE NEW"],
            ),
            (
                ScreenRegion::SelectDifficulty,
                &[
                    "S CT D TY",
                    "S c T CULT Y",
                    "S CT D CULT Y",
                    "S CT D CU LTY",
                ],
            ),
            (
                ScreenRegion::PopupNormal,
                &["NeRtTIAL", "NeRfTIAL", "NeRrTIAL", "NeRrnAL"],
            ),
            (
                ScreenRegion::PopupNightmare,
                &["NIGHTmARE", "N IGHTrnARE", "N HTTTIARE", "NIG"],
            ),
            (ScreenRegion::PopupHell, &["HELL", "HELL", "HELL", "HELL"]),
            (
                ScreenRegion::CardTitle(0),
                &["m ATRIA RCH", "", "m ATRIA RCH", "m ATRIA RCH"],
            ),
            (
                ScreenRegion::CardName(0),
                &["U K VUKA", "VUKVUKA", "VI-JK VUKA", "VUKVUKA"],
            ),
            (
                ScreenRegion::CardLevel(0),
                &[
                    "LEVEL 8B RCERESS",
                    "LEVEL 88 S*acEREss",
                    "LEVEL 88 SBRCERESS",
                    "LEVEL 88 SBRCERESS",
                ],
            ),
            (ScreenRegion::CardTitle(1), &["", "", "", ""]),
            (
                ScreenRegion::CardName(1),
                &["I VUKA DAO", "VUKA DAO", "V I.J KA D A", "VUKA DAO"],
            ),
            (
                ScreenRegion::CardLevel(1),
                &[
                    "LEVEL II S*RCERESS",
                    "LEVEL II S*RCERESS",
                    "LEVEL II SBRCERESS",
                    "LEVEL II SBRCERESS",
                ],
            ),
            (ScreenRegion::Life, &["", "", "", ""]),
        ];
        let reading = read_variants(&sets, &[0]);
        assert_eq!(reading.screen, Screen::CharacterSelect);
        let cards: Vec<String> = reading
            .cards
            .iter()
            .map(|card| {
                format!(
                    "{} {:?} {} {:?}",
                    card.name().to_uppercase(),
                    card.class(),
                    card.level(),
                    card.title()
                )
            })
            .collect();
        assert_eq!(
            cards,
            [
                "VUKVUKA Sorceress 88 Some(Matriarch)",
                "VUKADAO Sorceress 11 None"
            ]
        );
        assert_eq!(
            reading.cards[0].unlocked_difficulties(),
            vec![Normal, Nightmare, Hell]
        );
    }

    fn card_strings(reading: &Reading) -> Vec<String> {
        reading
            .cards
            .iter()
            .map(|card| {
                format!(
                    "{} {:?} {} {:?}",
                    card.name().to_uppercase(),
                    card.class(),
                    card.level(),
                    card.title()
                )
            })
            .collect()
    }

    /// The second `ocr-real` run (2026-11-12), six readings per region (nearest 3x, 4x, 5x, bilinear 3x, 4x, 5x): the
    /// first card's name has two agreeing readings against one of each rival, so it settles (characters-reading T24).
    #[test]
    fn the_real_selection_screen_reads_both_cards_from_six_readings() {
        let sets: [(ScreenRegion, &[&str]); 8] = [
            (ScreenRegion::CreateNew, &["CREATE NEW"; 6]),
            (
                ScreenRegion::CardTitle(0),
                &[
                    "m ATRIARCH",
                    "m ATRIARCH",
                    "TRIARCH",
                    "m A TRIARCH",
                    "m ATRIA RCH",
                    "TRIARCH",
                ],
            ),
            (
                ScreenRegion::CardName(0),
                &["VI-JK VUKA", "i vuKVUKA", "", "", "", "VUKVUKA"],
            ),
            (
                ScreenRegion::CardLevel(0),
                &[
                    "LEWEL 88 Sa RCERESS",
                    "LEVEL 88 SBRCERESS",
                    "LEVEL 88 SBRCERESS",
                    "LEVEL 88 SeRCERESS",
                    "LEVEL 88 SBRCERESS",
                    "LEVEL 88 SBRCERESS",
                ],
            ),
            (ScreenRegion::CardTitle(1), &[""; 6]),
            (
                ScreenRegion::CardName(1),
                &[
                    "VUKA DAO", "VUKA DAO", "VUKA DAO", "VUKA DAO", "VUKADAO", "VUKA DAO",
                ],
            ),
            (
                ScreenRegion::CardLevel(1),
                &[
                    "LEWEL II SBRCERESS",
                    "LEVEL II SBRCERESS",
                    "LEVEL II SBRCERESS",
                    "LEVEL II SGRCERESS",
                    "LEVEL II SeRCERESS",
                    "LEVEL II SBRCERESS",
                ],
            ),
            (ScreenRegion::Life, &[""; 6]),
        ];
        let reading = read_variants(&sets, &[]);
        assert_eq!(reading.screen, Screen::CharacterSelect);
        assert_eq!(
            card_strings(&reading),
            [
                "VUKVUKA Sorceress 88 Some(Matriarch)",
                "VUKADAO Sorceress 11 None"
            ]
        );
    }

    /// The same run's popup screenshot, six readings per region.
    #[test]
    fn the_real_popup_screen_reads_both_cards_from_six_readings() {
        let sets: [(ScreenRegion, &[&str]); 12] = [
            (ScreenRegion::CreateNew, &["CREATE NEW"; 6]),
            (
                ScreenRegion::SelectDifficulty,
                &[
                    "S CT D TY",
                    "S c T CULT Y",
                    "S c T CULT Y",
                    "S CT D CULT Y",
                    "S CT D CU LTY",
                    "S CT DIFFI CULT Y",
                ],
            ),
            (
                ScreenRegion::PopupNormal,
                &[
                    "NeRtTIAL", "NeRfTIAL", "NeR(TlAL", "NeRrTIAL", "NeRrnAL", "NeRrTIAL",
                ],
            ),
            (
                ScreenRegion::PopupNightmare,
                &[
                    "NIGHTmARE",
                    "N IGHTrnARE",
                    "N HTrnARE",
                    "N HTTTIARE",
                    "NIG",
                    "N HTTTIARE",
                ],
            ),
            (ScreenRegion::PopupHell, &["HELL"; 6]),
            (
                ScreenRegion::CardTitle(0),
                &[
                    "m ATRIA RCH",
                    "",
                    "[TIA TRIARCH",
                    "m ATRIA RCH",
                    "m ATRIA RCH",
                    "m A TRIARCH",
                ],
            ),
            (
                ScreenRegion::CardName(0),
                &[
                    "U K VUKA",
                    "VUKVUKA",
                    "ID vuKVUKA",
                    "VI-JK VUKA",
                    "VUKVUKA",
                    "I VUKVUKA",
                ],
            ),
            (
                ScreenRegion::CardLevel(0),
                &[
                    "LEVEL 8B RCERESS",
                    "LEVEL 88 S*acEREss",
                    "LEVEL 88 S*acEREss",
                    "LEVEL 88 SBRCERESS",
                    "LEVEL 88 SBRCERESS",
                    "LEVEL 88 SBRCERESS",
                ],
            ),
            (ScreenRegion::CardTitle(1), &[""; 6]),
            (
                ScreenRegion::CardName(1),
                &[
                    "I VUKA DAO",
                    "VUKA DAO",
                    "U KA DAO",
                    "V I.J KA D A",
                    "VUKA DAO",
                    "VUKA DAO",
                ],
            ),
            (
                ScreenRegion::CardLevel(1),
                &[
                    "LEVEL II S*RCERESS",
                    "LEVEL II S*RCERESS",
                    "LEVEL II S*RCERESS",
                    "LEVEL II SBRCERESS",
                    "LEVEL II SBRCERESS",
                    "LEVEL II SBRCERESS",
                ],
            ),
            (ScreenRegion::Life, &[""; 6]),
        ];
        let reading = read_variants(&sets, &[0]);
        assert_eq!(reading.screen, Screen::CharacterSelect);
        assert_eq!(
            card_strings(&reading),
            [
                "VUKVUKA Sorceress 88 Some(Matriarch)",
                "VUKADAO Sorceress 11 None"
            ]
        );
        assert_eq!(
            reading.cards[0].unlocked_difficulties(),
            vec![Normal, Nightmare, Hell]
        );
    }

    #[test]
    fn a_name_needs_two_agreeing_readings_that_outnumber_every_rival() {
        let names = |reads: &[&str]| {
            super::read_name_readings(&reads.iter().map(|r| (*r).to_string()).collect::<Vec<_>>())
        };
        assert_eq!(names(&["VUKVUKA"]), Some("VUKVUKA".to_string()));
        assert_eq!(
            names(&["VUKVUKA", "", "vukvuka", "VUKADAO"]),
            Some("VUKVUKA".to_string()),
            "two agree, one rival"
        );
        assert_eq!(
            names(&["VUKVUKA", "VUKVUKA", "VUKADAO", "VUKADAO"]),
            None,
            "two against two"
        );
        assert_eq!(
            names(&["VUKVUKA", "", "", "VUKADAO"]),
            None,
            "one against one"
        );
        assert_eq!(
            names(&["VUKVUKA", "", "", ""]),
            None,
            "a lone reading among several is not an agreement"
        );
    }

    #[test]
    fn a_level_line_garbled_in_the_first_variants_still_yields_the_card_from_a_later_one() {
        let sets: [(ScreenRegion, &[&str]); 4] = [
            (ScreenRegion::CreateNew, &["CREATE NEW"]),
            (ScreenRegion::CardTitle(0), &["", "", "", ""]),
            (
                ScreenRegion::CardName(0),
                &["VUKVUKA", "VUKVUKA", "VUKVUKA", "VUKVUKA"],
            ),
            (
                ScreenRegion::CardLevel(0),
                &[
                    "LXXX 8B SQRCERESS",
                    "ZZZ",
                    "LEVEL 88 SORCERESS",
                    "LEVEL 88 SORCERESS",
                ],
            ),
        ];
        let reading = read_variants(&sets, &[]);
        assert_eq!(names_of(&reading), ["VUKVUKA"]);
        assert_eq!(reading.cards[0].level(), 88);
    }

    #[test]
    fn a_level_line_no_variant_reads_yields_no_card() {
        let sets: [(ScreenRegion, &[&str]); 3] = [
            (ScreenRegion::CreateNew, &["CREATE NEW"]),
            (ScreenRegion::CardName(0), &["VUKVUKA", "VUKVUKA"]),
            (ScreenRegion::CardLevel(0), &["LXXX 8B", "ZZZ"]),
        ];
        assert!(read_variants(&sets, &[]).cards.is_empty());
    }

    #[test]
    fn a_popup_word_found_in_one_variant_only_counts() {
        // Normal reads only in the second variant, Nightmare in both, Hell in none: two words are found, so the popup is
        // open, and its enabled difficulties are Normal and Nightmare.
        let sets: [(ScreenRegion, &[&str]); 6] = [
            (ScreenRegion::CreateNew, &["CREATE NEW", "CREATE NEW"]),
            (ScreenRegion::PopupNormal, &["", "NORMAL"]),
            (ScreenRegion::PopupNightmare, &["NIGHTMARE", "NIGHTMARE"]),
            (ScreenRegion::CardTitle(0), &["MATRIARCH", "MATRIARCH"]),
            (ScreenRegion::CardName(0), &["VUKVUKA", "VUKVUKA"]),
            (
                ScreenRegion::CardLevel(0),
                &["LEVEL 88 SORCERESS", "LEVEL 88 SORCERESS"],
            ),
        ];
        let reading = read_variants(&sets, &[0]);
        assert_eq!(
            reading.cards[0].unlocked_difficulties(),
            vec![Normal, Nightmare]
        );
        // The first variant alone finds one word: no popup, the title's difficulties stand.
        let first_only: Vec<(ScreenRegion, &[&str])> = sets
            .iter()
            .map(|(region, texts)| (*region, &texts[..1]))
            .collect();
        let reading = read_variants(&first_only, &[0]);
        assert_eq!(
            reading.cards[0].unlocked_difficulties(),
            vec![Normal, Nightmare, Hell]
        );
    }

    fn names_of(reading: &Reading) -> Vec<&str> {
        reading.cards.iter().map(|card| card.name()).collect()
    }

    #[test]
    fn a_name_the_readings_do_not_settle_refuses_the_card() {
        let sets: [(ScreenRegion, &[&str]); 5] = [
            (ScreenRegion::CreateNew, &["CREATE NEW", "CREATE NEW"]),
            (ScreenRegion::CardTitle(0), &["", ""]),
            (ScreenRegion::CardName(0), &["VUKVUKA", "VUKADAO"]),
            (
                ScreenRegion::CardLevel(0),
                &["LEVEL 88 SORCERESS", "LEVEL 88 SORCERESS"],
            ),
            (ScreenRegion::Life, &["", ""]),
        ];
        let reading = read_variants(&sets, &[]);
        assert_eq!(reading.screen, Screen::CharacterSelect);
        assert!(
            reading.cards.is_empty(),
            "two names that disagree: {reading:?}"
        );
    }

    #[test]
    fn a_title_that_readings_split_between_blank_and_a_title_refuses_the_card() {
        let sets: [(ScreenRegion, &[&str]); 5] = [
            (ScreenRegion::CreateNew, &["CREATE NEW", "CREATE NEW"]),
            (ScreenRegion::CardTitle(0), &["MATRIARCH", ""]),
            (ScreenRegion::CardName(0), &["VUKVUKA", "VUKVUKA"]),
            (
                ScreenRegion::CardLevel(0),
                &["LEVEL 88 SORCERESS", "LEVEL 88 SORCERESS"],
            ),
            (ScreenRegion::Life, &["", ""]),
        ];
        assert!(read_variants(&sets, &[]).cards.is_empty());
    }

    #[test]
    fn the_popup_is_recognised_by_two_labels_and_enables_only_the_labels_that_read() {
        // The maintainer's popup: the title reads "S CT D TY"; Normal reads only in the last variant, Hell in all.
        let sets: [(ScreenRegion, &[&str]); 8] = [
            (
                ScreenRegion::SelectDifficulty,
                &["S CT D TY", "S c T CULT Y"],
            ),
            (
                ScreenRegion::PopupNormal,
                &["NeRtTIAL", "NeRfTIAL", "NeRrTIAL", "NeRrnAL"],
            ),
            (
                ScreenRegion::PopupNightmare,
                &["NIGHTmARE", "N IGHTrnARE", "N HTTTIARE", "NIG"],
            ),
            (ScreenRegion::PopupHell, &["HELL", "HELL", "HELL", "HELL"]),
            (ScreenRegion::CardTitle(0), &["m ATRIARCH", "m ATRIARCH"]),
            (ScreenRegion::CardName(0), &["VUKVUKA", "VUKVUKA"]),
            (
                ScreenRegion::CardLevel(0),
                &["LEVEL 88 SBRCERESS", "LEVEL 88 SBRCERESS"],
            ),
            (ScreenRegion::Life, &["", ""]),
        ];
        let reading = read_variants(&sets, &[0]);
        assert_eq!(reading.screen, Screen::CharacterSelect);
        assert_eq!(
            reading.cards[0].unlocked_difficulties(),
            vec![Normal, Nightmare, Hell]
        );
    }

    #[test]
    fn a_single_reading_settles_a_field_and_two_disagreeing_readings_do_not() {
        assert_eq!(majority(vec![Some(1)]), Some(1));
        assert_eq!(majority(vec![Some(1), Some(1), None]), Some(1));
        assert_eq!(majority(vec![Some(1), Some(2)]), None, "a tie");
        assert_eq!(majority(vec![Some(1), None]), None, "one of two");
        assert_eq!(majority(vec![Some(1), Some(1), Some(2), Some(2)]), None);
        assert_eq!(majority(vec![Some(1), Some(1), Some(1), Some(2)]), Some(1));
        assert_eq!(majority::<u8>(Vec::new()), None);
        assert_eq!(majority::<u8>(vec![None, None]), None);
    }

    /// ocr-protection: the survivors of the nightly of 2026-11-19, pinned on the real values of the maintainer's prints.
    #[test]
    fn the_gold_border_is_pinned_at_each_of_its_three_thresholds() {
        // The selected card lit (227, 201, 97) and under the popup (114, 101, 49) are gold; the grey ones are not.
        // Each threshold, on the dimmed gold of the print: red at least 70 and 40 over blue, green 30 over blue.
        assert!(is_gold(114, 101, 49));
        assert!(
            is_gold(89, 79, 49),
            "red exactly 40 over blue, green 30 over"
        );
        assert!(!is_gold(88, 79, 49), "red 39 over blue");
        assert!(!is_gold(89, 78, 49), "green 29 over blue");
        assert!(is_gold(70, 70, 30), "red exactly 70");
        assert!(!is_gold(69, 70, 29), "red under 70");
        // Only one of the two margins holds: a card that is not gold.
        assert!(!is_gold(80, 100, 60), "green 40 over blue, red 20 over");
        assert!(!is_gold(100, 70, 60), "red 40 over blue, green 10 over");
        assert!(!is_gold(100, 100, 100), "a white border");
    }

    #[test]
    fn the_label_brightness_reads_the_pixel_at_ninety_nine_percent_of_the_last_index() {
        // A hundred pixels: the index is 99 * 99 / 100 = 98, so the very brightest pixel is not the brightness.
        let mut lumas = vec![60; 98];
        lumas.extend([100, 246]);
        assert_eq!(label_brightness(lumas), Some(100));
        assert_eq!(label_brightness(vec![7]), Some(7), "one pixel");
        assert_eq!(label_brightness(vec![9, 3]), Some(3), "two pixels: index 0");
    }

    #[test]
    fn a_create_new_label_with_stray_spaces_still_shows_the_list() {
        for label in ["Create Ne w", "CREATE NEW", "CreateNew"] {
            let reading = read(&[(ScreenRegion::CreateNew, label)], &[]);
            assert_eq!(reading.screen, Screen::CharacterSelect, "{label}");
        }
        let reading = read(&[(ScreenRegion::CreateNew, "Delete")], &[]);
        assert_eq!(reading.screen, Screen::Unknown);
    }

    #[test]
    fn a_title_line_that_is_a_level_line_is_no_title_and_asks_no_band() {
        use super::BandRead;
        let mut pairs = list();
        pairs[1] = (ScreenRegion::CardTitle(0), "Level 5 Amazon");
        pairs.retain(|(region, _)| *region != ScreenRegion::CardTitle(1));
        let scene = single(&pairs);
        let asked = std::cell::RefCell::new(0_u32);
        let reading = scene.read_with_ink(&[], &[], |_, _| {
            *asked.borrow_mut() += 1;
            BandRead::Unclear
        });
        // Slot 0 has a level line above its name: a card without a title, whose band is never read. Slot 1 has no line
        // above it, so its band is read (and refused here).
        assert_eq!(*asked.borrow(), 1, "only the card with no line above asks");
        assert_eq!(reading.cards.len(), 1);
        assert_eq!(reading.cards[0].title(), None);
    }

    #[test]
    fn only_the_first_gold_card_takes_the_popup() {
        let mut pairs = list();
        pairs.push((ScreenRegion::SelectDifficulty, "Select Difficulty"));
        pairs.push((ScreenRegion::PopupNormal, "Normal"));
        pairs.push((ScreenRegion::PopupNightmare, "Nightmare"));
        pairs.push((ScreenRegion::PopupHell, "Hell"));
        let reading = read(&pairs, &[0, 1]);
        assert_eq!(
            reading.cards[0].unlocked_difficulties(),
            vec![Normal, Nightmare, Hell]
        );
        assert_eq!(
            reading.cards[1].unlocked_difficulties(),
            vec![Normal],
            "a second gold frame does not take the popup"
        );
        // Without a popup, a gold frame changes nothing.
        let reading = read(&list(), &[0, 1]);
        assert_eq!(reading.cards, read(&list(), &[]).cards);
    }

    #[test]
    fn a_popup_option_the_lines_missed_counts_only_when_its_place_reads_as_its_word() {
        let popup = |hell: &'static str| {
            let mut pairs = list();
            pairs.push((ScreenRegion::SelectDifficulty, "Select Difficulty"));
            pairs.push((ScreenRegion::PopupNormal, "Normal"));
            pairs.push((ScreenRegion::PopupNightmare, "Nightmare"));
            pairs.push((ScreenRegion::PopupHell, hell));
            read(&pairs, &[0])
        };
        // A garbled Hell is found at the pitch of the other two by its nearest word.
        assert_eq!(
            popup("Hel1").cards[0].unlocked_difficulties(),
            vec![Normal, Nightmare, Hell]
        );
        // A place that reads as no difficulty adds nothing.
        assert_eq!(
            popup("Qxzvk").cards[0].unlocked_difficulties(),
            vec![Normal, Nightmare]
        );
    }

    #[test]
    fn a_lowercase_i_reads_as_one_in_a_level_and_a_plus_sign_is_no_digit() {
        assert_eq!(read_level("i"), Some(1));
        assert_eq!(read_level("ii"), Some(11));
        assert_eq!(read_level("8i"), Some(81));
        assert_eq!(read_level("+8"), None);
        assert_eq!(read_level("+88"), None);
        assert_eq!(read_level("8 "), None);
    }
}

#[cfg(test)]
mod hud_band_tests {
    use super::{BandRead, Probes, read_screen};
    use crate::language::LanguagePack;
    use crate::layout::ScreenRegion;
    use crate::presence::Screen;
    use crate::vision::{Region, TextLine};

    fn line(text: &str, x: u32, y: u32) -> TextLine {
        TextLine {
            text: text.to_string(),
            region: Region {
                x,
                y,
                width: 160,
                height: 22,
            },
        }
    }

    /// Reads a frame where only the band has lines, and `create_new` is what the list marker reads. Returns the screen and
    /// how many times the band was read.
    fn read(band: Vec<Vec<TextLine>>, create_new: &str) -> (Screen, usize) {
        let mut band_reads = 0;
        let reading = read_screen(
            &LanguagePack::english(),
            1080,
            |region| (region == ScreenRegion::CreateNew).then(|| vec![create_new.to_string()]),
            |search| {
                if search == ScreenRegion::HudBand {
                    band_reads += 1;
                    band.clone()
                } else {
                    Vec::new()
                }
            },
            |_| None,
            Probes {
                selected: |_| false,
                lit: |_| false,
                title_ink: |_, _| BandRead::NoInk,
            },
        );
        (reading.screen, band_reads)
    }

    #[test]
    fn a_life_line_anywhere_in_the_band_is_in_game_at_both_layouts() {
        // The window (1920×1056) and the full screen (1920×1080) put the label at other places.
        for (x, y) in [(400, 844), (432, 868)] {
            let (screen, _) = read(vec![vec![line("Life: 925 / 925", x, y)]], "");
            assert_eq!(screen, Screen::InGame);
        }
    }

    /// Reads a frame with lines in the automap area and in the HUD band; returns the screen and the areas read, in order.
    fn read_areas(
        automap: Vec<Vec<TextLine>>,
        band: Vec<Vec<TextLine>>,
        create_new: &str,
    ) -> (Screen, Vec<ScreenRegion>) {
        let mut asked = Vec::new();
        let reading = read_screen(
            &LanguagePack::english(),
            1080,
            |region| (region == ScreenRegion::CreateNew).then(|| vec![create_new.to_string()]),
            |search| {
                asked.push(search);
                match search {
                    ScreenRegion::AutomapArea => automap.clone(),
                    ScreenRegion::HudBand => band.clone(),
                    _ => Vec::new(),
                }
            },
            |_| None,
            Probes {
                selected: |_| false,
                lit: |_| false,
                title_ink: |_, _| BandRead::NoInk,
            },
        );
        (reading.screen, asked)
    }

    #[test]
    fn a_difficulty_line_anywhere_in_the_area_is_the_automap_and_wins_over_the_hud() {
        let automap = vec![vec![line("Difficulty: Hell", 1700, 90)]];
        let band = vec![vec![line("Life: 925 / 925", 436, 868)]];
        let (screen, asked) = read_areas(automap, band, "");
        assert_eq!(screen, Screen::AutomapOpen);
        assert_eq!(
            asked,
            [ScreenRegion::AutomapArea],
            "the HUD band is not read"
        );
    }

    #[test]
    fn no_difficulty_line_leaves_the_hud_to_decide_and_the_list_reads_neither_area() {
        let band = vec![vec![line("Life: 925 / 925", 436, 868)]];
        let other = vec![vec![line("Rogue Encampment", 1700, 40)]];
        let (screen, asked) = read_areas(other.clone(), band.clone(), "");
        assert_eq!(screen, Screen::InGame);
        assert_eq!(asked, [ScreenRegion::AutomapArea, ScreenRegion::HudBand]);
        let (_, asked) = read_areas(other, band, "Create New");
        assert!(!asked.contains(&ScreenRegion::AutomapArea));
        assert!(!asked.contains(&ScreenRegion::HudBand));
    }

    #[test]
    fn a_mana_line_alone_is_in_game() {
        let (screen, _) = read(vec![vec![line("Mana: 400 / 400", 1500, 868)]], "");
        assert_eq!(screen, Screen::InGame);
    }

    #[test]
    fn a_band_with_other_text_is_not_in_game() {
        let (screen, reads) = read(vec![vec![line("Town Portal", 900, 868)]], "");
        assert_eq!(screen, Screen::Unknown);
        assert_eq!(reads, 1);
    }

    /// Reads a frame whose fixed "Create New" box reads nothing, with `marker` the lines of the marker's wide area and the
    /// card column showing a list. Returns the screen and the areas read, in order.
    fn read_with_list_column(marker: Vec<Vec<TextLine>>) -> (Screen, Vec<ScreenRegion>) {
        let column = vec![vec![
            line("SORCERESS", 1576, 91),
            line("Level 88 Sorceress", 1576, 114),
        ]];
        let mut asked = Vec::new();
        let reading = read_screen(
            &LanguagePack::english(),
            1080,
            |_| None,
            |search| {
                asked.push(search);
                match search {
                    ScreenRegion::CardColumn => column.clone(),
                    ScreenRegion::CreateNewArea => marker.clone(),
                    _ => Vec::new(),
                }
            },
            |_| None,
            Probes {
                selected: |_| false,
                lit: |_| false,
                title_ink: |_, _| BandRead::NoInk,
            },
        );
        (reading.screen, asked)
    }

    /// Changed expectation (screen-recognition T10, the specified change; was `Unknown` with no wide marker area read): a list
    /// whose fixed "Create New" box reads nothing is the character selection screen when the word is found in the wider
    /// bottom-right area, read after the automap's and the HUD band's.
    #[test]
    fn a_list_whose_fixed_marker_misses_is_found_by_its_word_in_the_wide_area_after_the_other_areas()
     {
        let (screen, asked) = read_with_list_column(vec![vec![line("Create New", 1650, 905)]]);
        assert_eq!(screen, Screen::CharacterSelect);
        assert_eq!(
            asked[..4],
            [
                ScreenRegion::AutomapArea,
                ScreenRegion::HudBand,
                ScreenRegion::CreateNewArea,
                ScreenRegion::PopupArea
            ]
        );
    }

    #[test]
    fn a_list_whose_marker_is_nowhere_stays_unknown_and_other_bottom_right_text_is_no_marker() {
        let (screen, asked) = read_with_list_column(Vec::new());
        assert_eq!(screen, Screen::Unknown);
        assert!(asked.contains(&ScreenRegion::CreateNewArea));
        for other in ["Exit", "Create", "New Game", "Create New Character"] {
            let (screen, _) = read_with_list_column(vec![vec![line(other, 1650, 905)]]);
            assert_eq!(screen, Screen::Unknown, "{other}");
        }
    }

    #[test]
    fn a_noisy_read_of_the_marker_still_counts_when_it_is_the_word_with_stray_spaces_or_case() {
        for read in ["CREATE NEW", "C R E A T E  N E W", "create new"] {
            let (screen, _) = read_with_list_column(vec![vec![line(read, 1650, 905)]]);
            assert_eq!(screen, Screen::CharacterSelect, "{read}");
        }
    }

    #[test]
    fn the_marker_area_is_read_only_when_neither_the_fixed_box_nor_an_earlier_area_decided() {
        // The fixed box reads the marker: no wide read. In game (the band): decided before it. The automap: decided before.
        let in_game = vec![vec![line("Life: 925 / 925", 436, 868)]];
        let (screen, asked) = read_areas(Vec::new(), in_game, "");
        assert_eq!(screen, Screen::InGame);
        assert!(!asked.contains(&ScreenRegion::CreateNewArea));
        let automap = vec![vec![line("Difficulty: Hell", 1700, 90)]];
        let (screen, asked) = read_areas(automap, Vec::new(), "");
        assert_eq!(screen, Screen::AutomapOpen);
        assert!(!asked.contains(&ScreenRegion::CreateNewArea));
        let (_, asked) = read_areas(Vec::new(), Vec::new(), "Create New");
        assert!(!asked.contains(&ScreenRegion::CreateNewArea));
    }

    /// Rule 14 pin: a frame that shows neither the list marker nor the HUD, the automap or a popup is `Unknown`, whatever
    /// else it shows at the bottom right.
    #[test]
    fn text_at_the_bottom_right_that_is_not_the_marker_is_unknown() {
        let (screen, _) = read(vec![vec![line("Exit", 1700, 900)]], "Exit");
        assert_eq!(screen, Screen::Unknown);
    }

    #[test]
    fn the_character_list_never_reads_the_band() {
        let (screen, reads) = read(vec![vec![line("Life: 925 / 925", 400, 844)]], "Create New");
        assert_eq!(reads, 0, "the band is read only without the list");
        assert_ne!(screen, Screen::InGame);
    }
}

/// The popup over a dimmed list whose cards no reading finds (screen-recognition T9; the `cards-refused-0of2-slots0-options3`
/// class, 155 variations of the last `ocr-variations`).
#[cfg(test)]
mod popup_column_tests {
    use super::{BandRead, Probes, read_screen};
    use crate::language::LanguagePack;
    use crate::layout::ScreenRegion;
    use crate::presence::Screen;
    use crate::vision::{Region, TextLine};

    fn line(text: &str, x: u32, y: u32) -> TextLine {
        TextLine {
            text: text.to_string(),
            region: Region {
                x,
                y,
                width: 200,
                height: 20,
            },
        }
    }

    fn popup() -> Vec<Vec<TextLine>> {
        vec![vec![
            line("Select Difficulty", 940, 360),
            line("Normal", 940, 430),
            line("Nightmare", 940, 500),
            line("Hell", 940, 570),
        ]]
    }

    fn list_cards() -> Vec<Vec<TextLine>> {
        vec![vec![
            line("vukVuka", 1576, 91),
            line("Level 88 Sorceress", 1576, 114),
        ]]
    }

    /// Reads a frame with the popup open and `column` as what the card column reads; returns the reading's screen, cards
    /// found and slots, and the areas asked in order.
    fn read_popup(column: Vec<Vec<TextLine>>) -> (Screen, usize, u8, Vec<ScreenRegion>) {
        let mut asked = Vec::new();
        let reading = read_screen(
            &LanguagePack::english(),
            1080,
            |_| None,
            |search| {
                asked.push(search);
                match search {
                    ScreenRegion::PopupArea => popup(),
                    ScreenRegion::CardColumn => column.clone(),
                    _ => Vec::new(),
                }
            },
            |_| None,
            Probes {
                selected: |_| false,
                lit: |_| true,
                title_ink: |_, _| BandRead::NoInk,
            },
        );
        (
            reading.screen,
            reading.cards.len(),
            reading.slots_read,
            asked,
        )
    }

    #[test]
    fn a_popup_over_a_column_no_reading_finds_cards_in_is_the_selection_screen_with_no_slot_read() {
        // Pinned before the change: the popup decides the screen, the column is read once, nothing more is asked.
        let (screen, cards, slots, asked) = read_popup(Vec::new());
        assert_eq!((screen, cards, slots), (Screen::CharacterSelect, 0, 0));
        assert_eq!(
            asked
                .iter()
                .filter(|r| **r == ScreenRegion::CardColumn)
                .count(),
            1
        );
        assert_eq!(asked.last(), Some(&ScreenRegion::CardColumn));
    }

    #[test]
    fn a_popup_over_a_column_that_reads_cards_registers_them_with_one_column_read() {
        let (screen, _, slots, asked) = read_popup(list_cards());
        assert_eq!((screen, slots), (Screen::CharacterSelect, 1));
        assert_eq!(
            asked
                .iter()
                .filter(|r| **r == ScreenRegion::CardColumn)
                .count(),
            1
        );
    }

    /// The popup over a column whose cards read, with `name` and `level` as what the fields pass reads of each card's lines.
    fn read_fields(name: &[&str], level: &[&str]) -> super::Reading {
        let said = |texts: &[&str]| -> Option<Vec<String>> {
            Some(texts.iter().map(|t| (*t).to_string()).collect())
        };
        read_screen(
            &LanguagePack::english(),
            1080,
            |_| None,
            |search| match search {
                ScreenRegion::PopupArea => popup(),
                ScreenRegion::CardColumn => list_cards(),
                _ => Vec::new(),
            },
            |region| match region.y.saturating_sub(5) {
                86..=96 => said(name),
                109..=119 => said(level),
                _ => None,
            },
            Probes {
                selected: |_| false,
                lit: |_| true,
                title_ink: |_, _| BandRead::NoInk,
            },
        )
    }

    #[test]
    fn a_card_under_the_popup_settles_on_two_agreeing_readings_of_its_fields() {
        // Pinned before the lifted read is made stricter: a field read by three variants settles when two agree and no other
        // value matches in count, so a rival reading in the third does not refuse the card.
        let reading = read_fields(
            &["vukVuka", "vukVuka", "vukVuko"],
            &[
                "Level 88 Sorceress",
                "Level 88 Sorceress",
                "Level 83 Sorceress",
            ],
        );
        assert_eq!(reading.cards.len(), 1, "{:?}", reading.rejected);
        assert_eq!(reading.cards[0].name(), "vukVuka");
        assert_eq!(reading.cards[0].level(), 88);
    }

    #[test]
    fn a_card_under_the_popup_with_three_different_name_readings_is_refused() {
        let reading = read_fields(
            &["vukVuka", "vukVuko", "vukVukb"],
            &[
                "Level 88 Sorceress",
                "Level 88 Sorceress",
                "Level 88 Sorceress",
            ],
        );
        assert!(reading.cards.is_empty());
        assert_eq!(reading.rejected.len(), 1);
    }
}

/// A card whose title line the lines pass reads as no title in any variant (screen-recognition T9; the `title-unread` class,
/// about 235 of the selection and popup variations of the last `ocr-variations`).
#[cfg(test)]
mod garbled_title_tests {
    use super::{BandRead, Probes, RejectReason, read_screen};
    use crate::language::LanguagePack;
    use crate::layout::ScreenRegion;
    use crate::vision::{Region, TextLine};

    fn region(y: u32) -> Region {
        Region {
            x: 1576,
            y,
            width: 236,
            height: 18,
        }
    }

    fn line(text: &str, y: u32) -> TextLine {
        TextLine {
            text: text.to_string(),
            region: region(y),
        }
    }

    /// A list (the marker reads) with one card: the title line `title_lines` reads (in the lines pass), the name and the
    /// level, and `title_field` as what the fields pass reads of the title region. Returns the reading and the regions the
    /// fields pass was asked for.
    fn read(title_lines: &str, title_field: &[&str]) -> (super::Reading, Vec<Region>) {
        let column = vec![vec![
            line(title_lines, 60),
            line("vukVuka", 91),
            line("Level 88 Sorceress", 114),
        ]];
        let mut asked = Vec::new();
        let reading = read_screen(
            &LanguagePack::english(),
            1080,
            |text_region| {
                (text_region == ScreenRegion::CreateNew).then(|| vec!["Create New".to_string()])
            },
            |search| {
                if search == ScreenRegion::CardColumn {
                    column.clone()
                } else {
                    Vec::new()
                }
            },
            |asked_region| {
                asked.push(asked_region);
                let said = |texts: &[&str]| Some(texts.iter().map(|t| (*t).to_string()).collect());
                match asked_region.y {
                    60 => said(title_field),
                    91 => said(&["vukVuka", "vukVuka", "vukVuka"]),
                    114 => said(&[
                        "Level 88 Sorceress",
                        "Level 88 Sorceress",
                        "Level 88 Sorceress",
                    ]),
                    _ => None,
                }
            },
            Probes {
                selected: |_| false,
                lit: |_| true,
                title_ink: |_, _| BandRead::NoInk,
            },
        );
        (reading, asked)
    }

    const MATRIARCH: [&str; 3] = ["Matriarch", "MATRIARCH", "Matriarch"];

    #[test]
    fn a_known_title_line_is_read_again_as_a_field_and_the_card_reads() {
        let (reading, asked) = read("Matriarch", &MATRIARCH);
        assert_eq!(reading.cards.len(), 1);
        assert!(asked.contains(&region(60)), "the title line is read again");
    }

    #[test]
    fn a_title_line_that_reads_as_no_title_refuses_the_card_and_is_not_read_again() {
        // Pinned before the change: the field pass is never asked for a line the lines pass read as no title ("Marshal" is
        // none of the pack's), even when it would read as one.
        let (reading, asked) = read("Marshal", &MATRIARCH);
        assert!(reading.cards.is_empty());
        assert_eq!(reading.rejected.len(), 1);
        assert_eq!(reading.rejected[0].reason, RejectReason::TitleUnread);
        assert!(
            !asked.contains(&region(60)),
            "no read of that line: {asked:?}"
        );
    }
}

/// any-resolution-reading T20 (AGENTS.md rule 14): what depends on a label follows the interface scale the cards found measure,
/// not the guess `height / 1033`, and the scale measured is reported. The search and the finding of the cards keep the guess.
#[cfg(test)]
mod measured_scale {
    use super::{BandRead, Probes, read_screen};
    use crate::language::LanguagePack;
    use crate::layout::ScreenRegion;
    use crate::presence::Screen;
    use crate::vision::{Region, TextLine};

    fn line(text: &str, y: u32) -> TextLine {
        TextLine {
            text: text.to_string(),
            region: Region {
                x: 1576,
                y,
                width: 236,
                height: 13,
            },
        }
    }

    /// Reads a 1920 x `frame_height` selection frame whose column holds two untitled cards, the second `pitch` px under the
    /// first (names 22 px over their level lines). Returns the reading and the title bands the ink probe was asked about.
    fn read(frame_height: u32, pitch: u32) -> (super::Reading, Vec<Region>) {
        let mut bands = Vec::new();
        let column = vec![vec![
            line("vukVuka", 85),
            line("Level 88 Sorceress", 107),
            line("vukaDao", 85 + pitch),
            line("Level 11 Sorceress", 107 + pitch),
        ]];
        let reading = read_screen(
            &LanguagePack::english(),
            frame_height,
            |region| (region == ScreenRegion::CreateNew).then(|| vec!["Create New".to_string()]),
            |search| {
                if search == ScreenRegion::CardColumn {
                    column.clone()
                } else {
                    Vec::new()
                }
            },
            |_| None,
            Probes {
                selected: |_| false,
                lit: |_| false,
                title_ink: |band, _| {
                    bands.push(band);
                    BandRead::NoInk
                },
            },
        );
        (reading, bands)
    }

    #[test]
    fn the_title_band_follows_the_measured_scale_and_not_the_height_over_1033() {
        // A 1080 client whose UI is the reference one (pitch 90, as the real 1045 prints show at 1045): the guess says 1.045.
        let (reading, bands) = read(1080, 90);
        assert_eq!(reading.screen, Screen::CharacterSelect);
        assert_eq!(reading.ui_scale_permille, Some(1000));
        assert_eq!(
            bands.iter().map(|band| band.y).collect::<Vec<_>>(),
            [85 - 30, 175 - 30],
            "the band is 30 px over the name (31 x 1033 / 1080), not 31"
        );
    }

    #[test]
    fn a_ui_that_matches_the_guess_gives_the_band_the_guess_gives() {
        // Pitch 94 is the guess at 1080 (90 x 1.045): measured 1044, the effective height 1078, the offset 31 as before.
        let (reading, bands) = read(1080, 94);
        assert_eq!(reading.ui_scale_permille, Some(1044));
        assert_eq!(bands[0].y, 85 - 31);
    }

    #[test]
    fn a_frame_that_does_not_fit_one_scale_keeps_the_guess_and_reports_nothing() {
        // Name to name 130 px against name to level 22: 44% apart, refused; the band is the guess's, 31 px.
        let (reading, bands) = read(1080, 130);
        assert_eq!(reading.screen, Screen::CharacterSelect);
        assert_eq!(reading.ui_scale_permille, None);
        assert_eq!(bands[0].y, 85 - 31);
    }
}

#[cfg(test)]
mod lobby_lines_tests {
    use super::{BandRead, Probes, read_screen_in_frame};
    use crate::language::LanguagePack;
    use crate::layout::ScreenRegion;
    use crate::presence::Screen;
    use crate::vision::{Region, TextLine};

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

    /// Reads a frame of `width` x `height` whose automap area and HUD band hold the given lines; every marker box reads nothing.
    fn screen_of(width: u32, height: u32, automap: Vec<TextLine>, band: Vec<TextLine>) -> Screen {
        read_screen_in_frame(
            &LanguagePack::english(),
            width,
            height,
            |_| None,
            |search| match search {
                ScreenRegion::AutomapArea => vec![automap.clone()],
                ScreenRegion::HudBand => vec![band.clone()],
                _ => Vec::new(),
            },
            |_| None,
            Probes {
                selected: |_| false,
                lit: |_| false,
                title_ink: |_, _| BandRead::NoInk,
            },
        )
        .screen
    }

    #[test]
    fn the_real_labels_read_as_the_automap_and_in_game() {
        let automap = |x, y, width, height| vec![boxed("Difficulty: Hell", x, y, width, height)];
        let hud = vec![boxed("Life: 925 / 925", 400, 826, 161, 21)];
        for lines in [automap(1701, 85, 192, 11), automap(1750, 52, 150, 16)] {
            assert_eq!(
                screen_of(1920, 1080, lines, Vec::new()),
                Screen::AutomapOpen
            );
        }
        assert_eq!(screen_of(1920, 1033, Vec::new(), hud), Screen::InGame);
    }

    #[test]
    fn the_lobby_lines_are_not_the_automap_or_in_game() {
        // The game-search lobby's own lines (`ocr-real` 2026-12): "Difficulty" at x 1464, w 183, and a 9 px high label.
        let lobby_automap = vec![boxed("Difficulty: Hell", 1464, 156, 183, 14)];
        let lobby_hud = vec![boxed("Life: 925 / 925", 405, 1052, 162, 9)];
        for (automap, band) in [
            (lobby_automap.clone(), lobby_hud.clone()),
            (Vec::new(), lobby_hud),
            (lobby_automap, Vec::new()),
        ] {
            assert_eq!(screen_of(1920, 1080, automap, band), Screen::Unknown);
        }
    }
}
