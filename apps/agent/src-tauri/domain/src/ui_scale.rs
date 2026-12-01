//! The scale of the game's interface measured on the frame (any-resolution-reading ARR-09, ARR-10; ADR 042; design.md step 3).
//! D2R scales its UI with the client height, but not linearly: on the maintainer's real prints the distance between two cards'
//! names is 90 px at 1033 and at 1045 px of height and 92 px at 1080, where `height / 1033` says 91 and 94. The label-relative
//! positions (the title band above a name, the gold band, the field under a label) are measured from the lines that were
//! found, so they follow the UI and not the guess; the guess stays the bound of the search areas, which must contain the text
//! before anything is measured. No I/O, no clock.
//!
//! **What is measured.** Two distances of the cards found, both integers of a few pixels, so their resolution is the pixel:
//! the pitch between the names of consecutive cards (90 px on the reference client, about 1% per pixel) and the distance from a
//! card's name to its level line (22 px, about 4.5% per pixel), each from the middle of one line to the middle of the other.
//! The height of the lines is **not** a measure: the engine returns heights of 11 to 15 px for the same text across its
//! variants (pooled median 13 over 123 lines of the four real selection prints, `ocr-real` run of head `4a60eb08`), a
//! resolution of 8% per pixel, and the drawn fixtures place boxes, not glyphs.
//!
//! **Agreement.** The pitch and the name-to-level distance estimate the same scale; they disagree when they differ by more than
//! `TOLERANCE_PERMILLE`. On the real prints the two agree within 4.5% (the name-to-level distance is 22 or 23 px where 22.0 is
//! expected); the tolerance is set at 12%, above that and the resolution of one pixel on the shorter distance (4.5%) with a
//! margin, and below the 25% shifted layouts the tests must refuse.

use crate::anchors::CardAnchor;
use crate::layout::REFERENCE_HEIGHT;

/// The distance from the middle of a card's name line to the middle of the next card's name line on the reference client
/// (`layout::CARD_PITCH`: the first card at y 46, the pitch 90; measured on the real prints).
pub const REFERENCE_PITCH: u32 = 90;

/// The distance from the middle of a card's name line to the middle of its level line on the reference client: 22 px on the
/// maintainer's 1033 prints, 22 or 23 across the OCR variants.
pub const REFERENCE_NAME_TO_LEVEL: u32 = 22;

/// The most the two estimates may differ, in thousandths of the pitch estimate.
pub const TOLERANCE_PERMILLE: u32 = 120;

/// The most the measured scale may differ from the guess `height / 1033`, in thousandths of the guess: the search areas were
/// sized with the guess, so lines found in them cannot be of a UI far from it.
pub const GUESS_BOUND_PERMILLE: u32 = 250;

/// One thousand: the scale of the reference client, as a permille.
pub const REFERENCE_PERMILLE: u32 = 1000;

/// The guess of the UI scale for a client `frame_height` px high, in thousandths of the reference client's: `height / 1033`.
pub fn guess_permille(frame_height: u32) -> u32 {
    scaled_permille(frame_height, REFERENCE_HEIGHT)
}

fn scaled_permille(value: u32, reference: u32) -> u32 {
    let permille =
        (u64::from(value) * 1000 + u64::from(reference) / 2) / u64::from(reference.max(1));
    u32::try_from(permille).unwrap_or(u32::MAX)
}

fn median(mut values: Vec<u32>) -> Option<u32> {
    if values.is_empty() {
        return None;
    }
    values.sort_unstable();
    let middle = values.len() / 2;
    Some(if values.len() % 2 == 1 {
        values[middle]
    } else {
        (values[middle - 1] + values[middle]) / 2
    })
}

/// The UI scale the cards found say, in thousandths of the reference client's (1000 is the 1033 client), or `None` when the
/// frame cannot be measured or what it shows does not fit one scale:
///
/// - the pitch between the names of consecutive cards, when two cards were found, is the measure; the name-to-level distances
///   of the cards found are the cross-check, and a disagreement of more than `TOLERANCE_PERMILLE` refuses the frame;
/// - with one card, the name-to-level distance alone is the measure;
/// - no card, no measure;
/// - a measure farther from the guess `height / 1033` than `GUESS_BOUND_PERMILLE` is refused.
pub fn measure(cards: &[CardAnchor], frame_height: u32) -> Option<u32> {
    let pitches: Vec<u32> = cards
        .windows(2)
        .filter_map(|pair| {
            let distance = pair[1]
                .name
                .middle_y()
                .checked_sub(pair[0].name.middle_y())?;
            (distance > 0).then(|| scaled_permille(distance, REFERENCE_PITCH))
        })
        .collect();
    let gaps: Vec<u32> = cards
        .iter()
        .filter_map(|card| {
            let distance = card.level.middle_y().checked_sub(card.name.middle_y())?;
            (distance > 0).then(|| scaled_permille(distance, REFERENCE_NAME_TO_LEVEL))
        })
        .collect();
    let pitch = median(pitches);
    let gap = median(gaps);
    let measured = match (pitch, gap) {
        (Some(pitch), Some(gap)) => {
            let difference = u64::from(pitch.abs_diff(gap)) * 1000;
            if difference > u64::from(TOLERANCE_PERMILLE) * u64::from(pitch) {
                return None;
            }
            pitch
        }
        (Some(pitch), None) => pitch,
        (None, Some(gap)) => gap,
        (None, None) => return None,
    };
    let guess = guess_permille(frame_height);
    let off = u64::from(measured.abs_diff(guess)) * 1000;
    (off <= u64::from(GUESS_BOUND_PERMILLE) * u64::from(guess)).then_some(measured)
}

/// The client height that has the measured UI scale: `1033` px at 1000 permille. The label-relative functions of `anchors` and
/// `layout` scale by `height / 1033`, so handing them this height makes them follow the measured scale and not the guess.
pub fn effective_height(permille: u32) -> u32 {
    let height = (u64::from(REFERENCE_HEIGHT) * u64::from(permille) + 500) / 1000;
    u32::try_from(height).unwrap_or(u32::MAX)
}

/// The height the label-relative positions of a frame `frame_height` px high are computed with: the measured scale's, or the
/// frame's own when the cards say nothing or disagree.
pub fn height_for_labels(cards: &[CardAnchor], frame_height: u32) -> u32 {
    measure(cards, frame_height).map_or(frame_height, effective_height)
}

#[cfg(test)]
mod tests {
    use super::{
        GUESS_BOUND_PERMILLE, REFERENCE_NAME_TO_LEVEL, REFERENCE_PITCH, TOLERANCE_PERMILLE,
        effective_height, guess_permille, height_for_labels, measure,
    };
    use crate::anchors::{CardAnchor, TitleLine};
    use crate::layout::{ScreenRegion, screen_region};
    use crate::vision::Region;

    const fn r(x: u32, y: u32, width: u32, height: u32) -> Region {
        Region {
            x,
            y,
            width,
            height,
        }
    }

    /// A card whose name line has its middle at `name_middle` and whose level line is `to_level` px lower.
    fn card(name_middle: u32, to_level: u32) -> CardAnchor {
        CardAnchor {
            title: TitleLine::None,
            title_unseen: false,
            name: r(1576, name_middle - 6, 236, 13),
            level: r(1576, name_middle + to_level - 6, 236, 13),
        }
    }

    /// The cards the four real selection prints give (`ocr-real`, `maintainer-select-screen.png` at 1033: the names' middles at
    /// 91 and 181 and the level lines 22 px under them).
    #[test]
    fn the_real_1033_print_measures_the_reference_scale() {
        let cards = [card(91, 22), card(181, 22)];
        assert_eq!(measure(&cards, 1033), Some(1000));
    }

    /// The pt-BR prints at 1045: the same pitch, 90 px, and the level line 23 px under the name (`ocr-real`).
    #[test]
    fn the_real_1045_print_measures_the_ui_scale_not_the_height_over_1033() {
        let cards = [card(103, 23), card(193, 23)];
        assert_eq!(measure(&cards, 1045), Some(1000));
        assert_eq!(guess_permille(1045), 1012, "the guess is 1.2% above");
    }

    #[test]
    fn the_full_screen_1080_print_measures_its_scale_two_percent_above_the_reference() {
        // Name to name 92 px (23 + 69), name to level 23 px (anchors.rs, measured on the real full-screen prints).
        let cards = [card(100, 23), card(192, 23)];
        assert_eq!(measure(&cards, 1080), Some(1022));
        assert_eq!(guess_permille(1080), 1045);
    }

    #[test]
    fn one_card_is_measured_by_its_name_to_level_distance_alone() {
        assert_eq!(measure(&[card(91, 22)], 1033), Some(1000));
        assert_eq!(measure(&[card(91, 23)], 1033), Some(1045));
    }

    #[test]
    fn the_pitch_of_three_cards_is_the_mean_of_the_two_middle_pitches() {
        // Pitches of 90 and 94 px read 1000 and 1044; with an even count the median is their mean, 1022 (the name-to-level
        // distances, 22 px, say 1000, within the tolerance).
        let cards = [card(91, 22), card(181, 22), card(275, 22)];
        assert_eq!(measure(&cards, 1033), Some(1022));
    }

    #[test]
    fn two_cards_on_one_line_or_a_level_on_the_name_line_are_no_measure_of_their_own() {
        // A pitch of 0 px is no pitch: the name-to-level distance alone measures the two cards.
        assert_eq!(measure(&[card(91, 22), card(91, 22)], 1033), Some(1000));
        // A card whose level line is on its name line gives no gap: the other card's gap and the pitch (90 px) measure.
        assert_eq!(measure(&[card(91, 0), card(181, 22)], 1033), Some(1000));
    }

    #[test]
    fn a_gap_exactly_at_the_tolerance_of_the_pitch_is_still_one_scale() {
        // Pitch 72 px reads 800; the level lines 15 and 16 px under their names read 682 and 727, median 704: 96 apart, which
        // is exactly 120 thousandths of the pitch. The measure is the pitch, 800, at a frame whose guess is 800.
        let cards = [card(91, 15), card(163, 16)];
        assert_eq!(measure(&cards, 826), Some(800));
    }

    #[test]
    fn no_card_no_distance_or_a_level_above_its_name_measure_nothing() {
        assert_eq!(measure(&[], 1033), None);
        let upside_down = CardAnchor {
            level: r(1576, 60, 236, 13),
            ..card(91, 22)
        };
        assert_eq!(measure(&[upside_down], 1033), None);
    }

    /// Every size of the drawn matrix (layout boxes at each client, two cards): the measure is the guess within 3%.
    #[test]
    fn the_drawn_matrix_measures_the_guess_at_every_menu_size_and_client() {
        for (width, menu_height) in [
            (1280, 720),
            (1280, 800),
            (1366, 768),
            (1440, 900),
            (1600, 900),
            (1760, 990),
            (1680, 1050),
            (1920, 1080),
        ] {
            for height in [menu_height, menu_height - 44] {
                let at = |region| screen_region(region, width, height).expect("a box");
                let cards = [0u8, 1].map(|slot| CardAnchor {
                    title: TitleLine::None,
                    title_unseen: false,
                    name: at(ScreenRegion::CardName(slot)),
                    level: at(ScreenRegion::CardLevel(slot)),
                });
                let measured = measure(&cards, height)
                    .unwrap_or_else(|| panic!("{width}x{height} measures nothing"));
                let guess = guess_permille(height);
                assert!(
                    measured.abs_diff(guess) <= 30,
                    "{width}x{height}: measured {measured}, guess {guess}"
                );
            }
        }
    }

    /// Shifted layouts, at twice the reference scale so that a shift is whole pixels (pitch 180, name to level 44 px, a 2066 px
    /// high client): the name-to-level distance 10% off the pitch's estimate passes (the pitch is the measure); 25% off is
    /// refused, whichever way it goes.
    #[test]
    fn a_ten_percent_disagreement_passes_and_a_twenty_five_percent_one_is_refused() {
        let cards = |to_level: u32| {
            [
                card(182, to_level),
                card(182 + 2 * REFERENCE_PITCH, to_level),
            ]
        };
        let level = 2 * REFERENCE_NAME_TO_LEVEL;
        assert_eq!(level, 44);
        assert_eq!(measure(&cards(level), 2066), Some(2000));
        assert_eq!(measure(&cards(48), 2066), Some(2000), "about 10% longer");
        assert_eq!(measure(&cards(40), 2066), Some(2000), "about 10% shorter");
        assert_eq!(measure(&cards(55), 2066), None, "25% longer");
        assert_eq!(measure(&cards(33), 2066), None, "25% shorter");
        assert_eq!(TOLERANCE_PERMILLE, 120);
    }

    #[test]
    fn a_uniform_layout_far_from_the_guess_is_refused() {
        // Every distance 1.3 times the reference at a 1033 client: the two agree, the guess is 30% away.
        let cards = [card(91, 29), card(91 + 117, 29)];
        assert_eq!(measure(&cards, 1033), None);
        // 1.2 times is inside the bound.
        let cards = [card(91, 26), card(91 + 108, 26)];
        assert_eq!(measure(&cards, 1033), Some(1200));
        assert_eq!(GUESS_BOUND_PERMILLE, 250);
    }

    #[test]
    fn the_effective_height_is_the_client_that_has_the_measured_scale() {
        assert_eq!(effective_height(1000), 1033);
        assert_eq!(effective_height(1022), 1056);
        assert_eq!(effective_height(0), 0);
        // With nothing measured the frame's own height stays.
        assert_eq!(height_for_labels(&[], 1080), 1080);
        assert_eq!(
            height_for_labels(&[card(100, 23), card(192, 23)], 1080),
            1056
        );
    }
}
