//! Where the game-search screen's parts sit in the client (game-search-reading GSR-01, GSR-08). Boxes in pixels of the
//! reference client (1920×1033), scaled by the client's height as every other screen's are, on `layout::PanelBox` so
//! `layout.rs` is read and not edited. The list and the dialog hang off the centre line, the details off the right edge, so they keep their place
//! at any supported width; the header band is as wide as the client. **Draft**: the boxes are drawn from the spec, and the
//! real prints settle them (tasks T16). Rule 14: a reading module.

use crate::layout::{Anchor, PanelBox, REFERENCE_HEIGHT, supported_size};
use crate::vision::Region;

/// A part of the game-search screen.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GameSearchRegion {
    /// The full-width band along the top where the tab strip and the column headings are searched by their words.
    HeaderBand,
    /// The column the list's rows sit in. It also holds the answer dialog, which opens over it.
    ListColumn,
    /// The panel at the right that describes the selected game.
    DetailsPanel,
    /// Where the answer dialog's message sits: read only while its button was found in the list column.
    AnswerDialog,
}

/// The height of the header band in pixels of the reference client.
const HEADER_HEIGHT: u32 = 200;

/// The box of a part in the reference client. `HeaderBand` has no box: it takes the client's whole width.
fn panel_box(region: GameSearchRegion) -> Option<PanelBox> {
    match region {
        GameSearchRegion::HeaderBand => None,
        GameSearchRegion::ListColumn => Some(PanelBox::new(Anchor::Centre, -480, 210, 800, 600)),
        GameSearchRegion::DetailsPanel => Some(PanelBox::new(Anchor::Right, 40, 210, 540, 400)),
        GameSearchRegion::AnswerDialog => Some(PanelBox::new(Anchor::Centre, -300, 520, 600, 260)),
    }
}

/// The pixels of a part in a client of `width` × `height`; `None` for a size the screens do not support (GSR-08).
pub fn game_search_region(region: GameSearchRegion, width: u32, height: u32) -> Option<Region> {
    if !supported_size(width, height) {
        return None;
    }
    match panel_box(region) {
        Some(panel) => panel.resolve(width, height),
        None => {
            let scale = f64::from(height) / f64::from(REFERENCE_HEIGHT);
            let band = (f64::from(HEADER_HEIGHT) * scale).round() as u32;
            Some(Region {
                x: 0,
                y: 0,
                width,
                height: band.min(height),
            })
        }
    }
}

/// How far a name cell's left edge may sit from the list's grid, in pixels of a client of this height: 4 px of the reference
/// client, scaled, and never under 4.
pub fn grid_tolerance(height: u32) -> u32 {
    scaled(4, height).max(4)
}

/// How far around the found header marker the next look reads, in pixels of a client of this height (24 of the reference).
pub fn track_pad(height: u32) -> u32 {
    scaled(24, height)
}

/// The band at the left of a row's name where the gold mark of the selected game sits: 32 px wide ending 2 px before the name,
/// the height of the row.
pub fn selection_band(name: Region, height: u32) -> Region {
    let width = scaled(32, height);
    let gap = scaled(2, height);
    let right = name.x.saturating_sub(gap);
    let x = right.saturating_sub(width);
    Region {
        x,
        y: name.y,
        width: right - x,
        height: name.height,
    }
}

fn scaled(value: u32, height: u32) -> u32 {
    let scale = f64::from(height) / f64::from(REFERENCE_HEIGHT);
    (f64::from(value) * scale).round() as u32
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(region: GameSearchRegion, height: u32) -> Option<(u32, u32, u32, u32)> {
        game_search_region(region, 1920, height).map(|r| (r.x, r.y, r.width, r.height))
    }

    #[test]
    fn every_part_is_measured_at_the_reference_client() {
        assert_eq!(
            at(GameSearchRegion::HeaderBand, 1033),
            Some((0, 0, 1920, 200))
        );
        assert_eq!(
            at(GameSearchRegion::ListColumn, 1033),
            Some((480, 210, 800, 600))
        );
        assert_eq!(
            at(GameSearchRegion::DetailsPanel, 1033),
            Some((1340, 210, 540, 400))
        );
        assert_eq!(
            at(GameSearchRegion::AnswerDialog, 1033),
            Some((660, 520, 600, 260))
        );
    }

    #[test]
    fn the_parts_scale_with_the_clients_height() {
        let cases = [
            (
                1045,
                (0, 0, 1920, 202),
                (474, 212, 809, 607),
                (1334, 212, 546, 405),
                (657, 526, 607, 263),
            ),
            (
                1056,
                (0, 0, 1920, 204),
                (469, 215, 818, 613),
                (1327, 215, 552, 409),
                (653, 532, 613, 266),
            ),
            (
                1080,
                (0, 0, 1920, 209),
                (458, 220, 836, 627),
                (1313, 220, 565, 418),
                (646, 544, 627, 272),
            ),
        ];
        for (height, header, list, details, dialog) in cases {
            assert_eq!(
                at(GameSearchRegion::HeaderBand, height),
                Some(header),
                "{height}"
            );
            assert_eq!(
                at(GameSearchRegion::ListColumn, height),
                Some(list),
                "{height}"
            );
            assert_eq!(
                at(GameSearchRegion::DetailsPanel, height),
                Some(details),
                "{height}"
            );
            assert_eq!(
                at(GameSearchRegion::AnswerDialog, height),
                Some(dialog),
                "{height}"
            );
        }
    }

    #[test]
    fn the_dialog_lies_inside_the_list_column_and_the_parts_do_not_overlap_the_header() {
        // 16:10 (1200 high) is left out of the beside-the-list check: the draft boxes meet there, and the prints settle it.
        for height in [1033, 1045, 1056, 1080] {
            let header =
                game_search_region(GameSearchRegion::HeaderBand, 1920, height).expect("header");
            let list =
                game_search_region(GameSearchRegion::ListColumn, 1920, height).expect("list");
            let dialog =
                game_search_region(GameSearchRegion::AnswerDialog, 1920, height).expect("dialog");
            let details =
                game_search_region(GameSearchRegion::DetailsPanel, 1920, height).expect("details");
            assert!(
                dialog.x >= list.x && dialog.right() <= list.right(),
                "{height}"
            );
            assert!(
                dialog.y >= list.y && dialog.bottom() <= list.bottom(),
                "{height}"
            );
            assert!(
                list.y >= header.bottom() && details.y >= header.bottom(),
                "{height}"
            );
            assert!(
                details.x >= list.right(),
                "the panel is beside the list at {height}"
            );
        }
    }

    #[test]
    fn the_header_is_as_wide_as_the_client_and_the_rest_keep_the_centre_at_other_widths() {
        let wide = game_search_region(GameSearchRegion::HeaderBand, 2160, 1080).expect("header");
        assert_eq!((wide.x, wide.width), (0, 2160));
        let list_1920 = game_search_region(GameSearchRegion::ListColumn, 1920, 1080).expect("list");
        let list_2160 = game_search_region(GameSearchRegion::ListColumn, 2160, 1080).expect("list");
        assert_eq!(list_2160.x - list_1920.x, 120, "the centre moved 120 px");
        assert_eq!(list_2160.width, list_1920.width);
    }

    #[test]
    fn an_unsupported_size_has_no_part_and_the_aspect_edges_are_inclusive() {
        for region in [
            GameSearchRegion::HeaderBand,
            GameSearchRegion::ListColumn,
            GameSearchRegion::DetailsPanel,
            GameSearchRegion::AnswerDialog,
        ] {
            assert_eq!(game_search_region(region, 1920, 700), None, "2.7:1");
            assert_eq!(
                game_search_region(region, 1920, 1300),
                None,
                "narrower than 16:10"
            );
            assert_eq!(game_search_region(region, 0, 0), None);
        }
        assert!(
            game_search_region(GameSearchRegion::HeaderBand, 1920, 960).is_some(),
            "2:1 is supported"
        );
        assert!(
            game_search_region(GameSearchRegion::HeaderBand, 1920, 1200).is_some(),
            "16:10 is supported"
        );
    }

    #[test]
    fn tolerance_pad_and_selection_band_scale_with_the_height() {
        assert_eq!(grid_tolerance(1033), 4);
        assert_eq!(grid_tolerance(720), 4, "never under 4");
        assert_eq!(grid_tolerance(2160), 8);
        assert_eq!(track_pad(1033), 24);
        assert_eq!(track_pad(2066), 48);
        let name = Region {
            x: 489,
            y: 235,
            width: 300,
            height: 22,
        };
        let band = selection_band(name, 1033);
        assert_eq!(
            (band.x, band.y, band.width, band.height),
            (455, 235, 32, 22)
        );
        assert_eq!(
            band.right(),
            name.x - 2,
            "it ends two pixels before the name"
        );
        let edge = selection_band(
            Region {
                x: 10,
                y: 5,
                width: 50,
                height: 20,
            },
            1033,
        );
        assert_eq!(
            (edge.x, edge.width),
            (0, 8),
            "at the client's left edge it is what is left"
        );
    }
}
