//! Where the game-search screen's parts sit in the client (game-search-reading GSR-01, GSR-08). Boxes in pixels of the
//! reference client (1920×1033), scaled by the client's height as every other screen's are, on `layout::PanelBox` so
//! `layout.rs` is read and not edited. The list and the dialog hang off the centre line, the details off the right edge, so they keep their place
//! at any supported width; the header band is as wide as the client. **Draft**: the boxes are drawn from the spec, and the
//! real prints settle them (tasks T16). Rule 14: a reading module.

use crate::layout::{Anchor, PanelBox, REFERENCE_HEIGHT, supported_size};
use crate::remote_config::{Area, Regions};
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
    /// The strip at the right end of the list's rows where each row's player count sits as a lone digit: the engine does not read
    /// it as text, so it is read by its pixels (`game_search::read_digit`).
    CountColumn,
    /// Where the answer dialog's message sits: read only while its button was found in the list column.
    AnswerDialog,
}

/// The box of a part in the reference client.
fn panel_box(region: GameSearchRegion) -> PanelBox {
    match region {
        // Measured on the maintainer's prints (1920x1045 window and 1920x1080 full screen, both languages): the tab strip sits at
        // y 58 to 72, the list's column headings at y 215 to 233 and the right-hand panel's tabs below them, between x 1195 and
        // x 1740. The box is wider and taller than that on every side, so a few percent of error in the scale still holds them.
        GameSearchRegion::HeaderBand => PanelBox::new(Anchor::Right, 150, 30, 600, 260),
        // The list's rows, measured on the prints (OCR boxes, 1920x1045 window and 1920x1080 full screen): names start at x 1199 to
        // 1231 and end by x 1330, the count's digit sits at x 1455 to 1466, the first row's text at y 240 (window) or 259 (full) and
        // the last at y 585 to 604. The box starts under the column headings (their text ends at y 224 and 243) and ends above the
        // Join Game button (y 641 and 675), between the left of the names and the right panel (x 1526 and up).
        GameSearchRegion::ListColumn => PanelBox::new(Anchor::Right, 415, 232, 316, 388),
        // The right-hand panel (Settings): its tabs at y 240 and its fields from y 276 to 560, between x 1526 and x 1710 (window) and
        // 11 px further right on the full screen. A draft for the fields of the selected game (stage 5).
        GameSearchRegion::DetailsPanel => PanelBox::new(Anchor::Right, 175, 235, 215, 360),
        // The answer dialog's message, on the prints of the modal: "Game is full" is one line centred on the client at y 464 of the
        // 1920x1045 window and y 488 of the full screen, 107 to 133 px wide; the "does not exist" message is two lines from x 727 to
        // x 1189. The band holds both with room to spare.
        GameSearchRegion::AnswerDialog => PanelBox::new(Anchor::Centre, -260, 420, 520, 150),
        // The count's digit: x 1442 to 1468 (window and full screen alike, 26 px wide), between the name and the scrollbar.
        GameSearchRegion::CountColumn => PanelBox::new(Anchor::Right, 425, 232, 60, 388),
    }
}

/// The pixels of a part in a client of `width` × `height`; `None` for a size the screens do not support (GSR-08).
pub fn game_search_region(region: GameSearchRegion, width: u32, height: u32) -> Option<Region> {
    if !supported_size(width, height) {
        return None;
    }
    panel_box(region).resolve(width, height)
}

/// `game_search_region` with the configuration's list region (T15, GSR-08): the configured fractions of the client for the list
/// column when they land inside it and cover no more pixels than the built-in column at this size, else the built-in one
/// (RCF-05, RCF-09: a configured region never reads more than its default). The same integer rule as `layout.rs`'s, written
/// here so that reading module is not edited; the other parts have no configured region.
pub fn game_search_region_with(
    region: GameSearchRegion,
    width: u32,
    height: u32,
    regions: &Regions,
) -> Option<Region> {
    let built_in = game_search_region(region, width, height)?;
    match region {
        GameSearchRegion::ListColumn => Some(smaller_configured(
            built_in,
            regions.game_search_list,
            width,
            height,
        )),
        _ => Some(built_in),
    }
}

fn smaller_configured(built_in: Region, area: Option<Area>, width: u32, height: u32) -> Region {
    let Some(area) = area else {
        return built_in;
    };
    let pixel = |fraction: f64, side: u32| -> Option<u32> {
        (fraction.is_finite() && (0.0..=1.0).contains(&fraction))
            .then(|| (fraction * f64::from(side)).round() as u32)
    };
    let (Some(x), Some(y), Some(w), Some(h)) = (
        pixel(area.x, width),
        pixel(area.y, height),
        pixel(area.width, width),
        pixel(area.height, height),
    ) else {
        return built_in;
    };
    let inside = w >= 1
        && h >= 1
        && u64::from(x) + u64::from(w) <= u64::from(width)
        && u64::from(y) + u64::from(h) <= u64::from(height);
    let reads = u64::from(w) * u64::from(h);
    let built_in_reads = u64::from(built_in.width) * u64::from(built_in.height);
    if inside && reads <= built_in_reads {
        Region {
            x,
            y,
            width: w,
            height: h,
        }
    } else {
        built_in
    }
}

/// How far a name cell's left edge may sit from the list's grid, in pixels of a client of this height: 8 px of the reference
/// client, scaled, and never under 6 (the engine places the same left edge at x 1199 to 1209 from one variant to the next).
pub fn grid_tolerance(height: u32) -> u32 {
    scaled(8, height).max(6)
}

/// How far to the right of the list's grid a line may start and still be the rest of a name the engine cut: it dropped the first
/// word of a row, or read an icon first (the prints show names starting 18 to 47 px right of the grid). 56 px of the reference
/// client, scaled.
pub fn fragment_reach(height: u32) -> u32 {
    scaled(56, height)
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
            Some((1170, 30, 600, 260))
        );
        assert_eq!(
            at(GameSearchRegion::ListColumn, 1033),
            Some((1189, 232, 316, 388))
        );
        assert_eq!(
            at(GameSearchRegion::DetailsPanel, 1033),
            Some((1530, 235, 215, 360))
        );
        assert_eq!(
            at(GameSearchRegion::AnswerDialog, 1033),
            Some((700, 420, 520, 150))
        );
    }

    #[test]
    fn the_parts_scale_with_the_clients_height() {
        let cases = [
            (
                1045,
                (1161, 30, 607, 263),
                (1180, 235, 320, 393),
                (1526, 238, 217, 364),
                (697, 425, 526, 152),
            ),
            (
                1056,
                (1154, 31, 613, 266),
                (1173, 237, 323, 397),
                (1521, 240, 220, 368),
                (694, 429, 532, 153),
            ),
            (
                1080,
                (1136, 31, 627, 272),
                (1156, 243, 330, 406),
                (1512, 246, 225, 376),
                (688, 439, 544, 157),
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

    /// The answer dialog's lines as the OCR engine's boxes `(x, y, width, height)` in the ocr-real log of 2026-11-30: "Game is full"
    /// on the 1920x1045 window and the 1920x1080 full screen, and the two lines of the "does not exist" message on both.
    const DIALOG_LINES: [(u32, u32, u32, u32, u32); 7] = [
        (1045, 905, 464, 107, 12),
        (1080, 905, 488, 108, 12),
        (1045, 727, 454, 462, 12),
        (1045, 822, 458, 270, 11),
        (1045, 861, 477, 140, 11),
        (1080, 728, 477, 364, 15),
        (1080, 930, 500, 120, 8),
    ];

    #[test]
    fn the_dialog_band_holds_every_measured_message_line_with_room_to_spare() {
        let room = 12;
        for (height, x, y, width, line_height) in DIALOG_LINES {
            let band =
                game_search_region(GameSearchRegion::AnswerDialog, 1920, height).expect("dialog");
            assert!(
                x >= band.x + room
                    && y >= band.y + room
                    && x + width + room <= band.right()
                    && y + line_height + room <= band.bottom(),
                "{x},{y} {width}x{line_height} at {height} in {band:?}"
            );
        }
    }

    /// The list's lines as OCR boxes `(x, y, width, height)` in the ocr-real log: the first rows of the 1920x1045 window's top and
    /// the last row, and the first rows of the 1920x1080 full screen.
    const LIST_LINES: [(u32, u32, u32, u32, u32); 8] = [
        (1045, 1200, 241, 100, 10),
        (1045, 1200, 266, 114, 9),
        (1045, 1231, 319, 79, 9),
        (1045, 1201, 585, 36, 7),
        (1045, 1457, 266, 12, 9),
        (1080, 1206, 259, 100, 10),
        (1080, 1206, 285, 92, 10),
        (1080, 1218, 604, 36, 7),
    ];

    /// Lines of the print that are not rows: the column headings, the right-hand panel and the Join Game button.
    const NOT_LIST_LINES: [(u32, u32, u32, u32, u32); 6] = [
        (1045, 1196, 215, 85, 9),
        (1045, 1426, 215, 55, 9),
        (1045, 1538, 240, 63, 11),
        (1045, 1458, 641, 54, 14),
        (1080, 1437, 233, 55, 10),
        (1080, 1552, 258, 63, 11),
    ];

    #[test]
    fn the_list_box_holds_the_rows_and_leaves_out_the_headings_the_panel_and_the_button() {
        for (height, x, y, width, line_height) in LIST_LINES {
            let list =
                game_search_region(GameSearchRegion::ListColumn, 1920, height).expect("list");
            assert!(
                x >= list.x + 8
                    && y >= list.y + 2
                    && x + width + 8 <= list.right()
                    && y + line_height + 2 <= list.bottom(),
                "{x},{y} {width}x{line_height} at {height} in {list:?}"
            );
        }
        for (height, x, y, width, line_height) in NOT_LIST_LINES {
            let list =
                game_search_region(GameSearchRegion::ListColumn, 1920, height).expect("list");
            let centre_x = x + width / 2;
            let centre_y = y + line_height / 2;
            let inside = list.x <= centre_x
                && centre_x < list.right()
                && list.y <= centre_y
                && centre_y < list.bottom();
            assert!(!inside, "{x},{y} at {height} is not a row: {list:?}");
        }
    }

    #[test]
    fn the_count_column_holds_the_digits_and_leaves_out_the_names_and_the_panel() {
        // The count digits' OCR boxes (x, y, width, height) of the 1920x1080 print (x 1442, 26 wide), and of the window (x 1454, 5 wide).
        for (height, x, width) in [(1080, 1442, 26), (1045, 1454, 5), (1045, 1447, 20)] {
            let column =
                game_search_region(GameSearchRegion::CountColumn, 1920, height).expect("column");
            assert!(
                x >= column.x && x + width <= column.right(),
                "{x} {width} at {height} in {column:?}"
            );
            let list =
                game_search_region(GameSearchRegion::ListColumn, 1920, height).expect("list");
            assert!(column.right() <= list.right() && column.y == list.y);
        }
        // A name at its widest (x 1199 + 125) ends before the column starts.
        let column = game_search_region(GameSearchRegion::CountColumn, 1920, 1045).expect("column");
        assert!(1199 + 125 < column.x);
    }

    #[test]
    fn the_details_panel_is_beside_the_list() {
        for height in [1033, 1045, 1056, 1080] {
            let list =
                game_search_region(GameSearchRegion::ListColumn, 1920, height).expect("list");
            let details =
                game_search_region(GameSearchRegion::DetailsPanel, 1920, height).expect("details");
            assert!(
                details.x >= list.right(),
                "the panel is beside the list at {height}"
            );
        }
    }

    /// The header labels the maintainer's prints show, as the OCR engine's boxes `(x, y, width, height)` read in the ocr-real log
    /// of 2026-11-30 (`gs` lines): the tab strip, the list's column heading and the right-hand panel's tab, in both languages.
    const WINDOW_LABELS: [(u32, u32, u32, u32); 7] = [
        (1210, 59, 116, 10), // en "Create Game"
        (1413, 58, 90, 14),  // en "Join Game"
        (1617, 58, 60, 12),  // en "Ladder"
        (1426, 215, 55, 9),  // en "Players", the list's heading
        (1643, 241, 55, 9),  // en "Players", the right-hand panel's tab
        (1427, 58, 62, 12),  // pt "Entrar"
        (1594, 58, 105, 13), // pt "Competição"
    ];

    /// The same labels on the 1920x1080 full-screen prints.
    const FULL_SCREEN_LABELS: [(u32, u32, u32, u32); 7] = [
        (1218, 73, 116, 10),
        (1425, 72, 90, 14),
        (1634, 72, 60, 12),
        (1437, 233, 55, 10),
        (1660, 259, 55, 9),
        (1439, 72, 62, 12),
        (1610, 72, 105, 14),
    ];

    #[test]
    fn the_header_band_holds_every_measured_label_with_room_to_spare() {
        // The band shrunk by this many pixels on each side still holds every label: a few percent of error in the scale
        // (the full-screen print sits 3 % higher than the window's) moves a label by less than this.
        let room = 12;
        for (height, labels) in [(1045, WINDOW_LABELS), (1080, FULL_SCREEN_LABELS)] {
            let band =
                game_search_region(GameSearchRegion::HeaderBand, 1920, height).expect("band");
            for (x, y, width, label_height) in labels {
                assert!(
                    x >= band.x + room
                        && y >= band.y + room
                        && x + width + room <= band.right()
                        && y + label_height + room <= band.bottom(),
                    "{x},{y} {width}x{label_height} at {height} in {band:?}"
                );
            }
        }
    }

    #[test]
    fn the_header_keeps_the_right_edge_at_other_widths_and_scales_with_the_height() {
        let narrow = game_search_region(GameSearchRegion::HeaderBand, 1728, 1080).expect("band");
        let wide = game_search_region(GameSearchRegion::HeaderBand, 2160, 1080).expect("band");
        assert_eq!(wide.right() - narrow.right(), 432, "the right edge moved");
        assert_eq!(wide.width, narrow.width);
        let small = game_search_region(GameSearchRegion::HeaderBand, 1280, 720).expect("band");
        assert_eq!((small.width, small.height), (418, 181));
        assert_eq!(
            1280 - small.right(),
            105,
            "the same distance from the right edge"
        );
        let list_1920 = game_search_region(GameSearchRegion::ListColumn, 1920, 1080).expect("list");
        let list_2160 = game_search_region(GameSearchRegion::ListColumn, 2160, 1080).expect("list");
        assert_eq!(
            list_2160.x - list_1920.x,
            240,
            "the right edge moved 240 px"
        );
        assert_eq!(list_2160.width, list_1920.width);
    }

    #[test]
    fn an_unsupported_size_has_no_part_and_the_aspect_edges_are_inclusive() {
        for region in [
            GameSearchRegion::HeaderBand,
            GameSearchRegion::ListColumn,
            GameSearchRegion::DetailsPanel,
            GameSearchRegion::AnswerDialog,
            GameSearchRegion::CountColumn,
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
        assert_eq!(grid_tolerance(1033), 8);
        assert_eq!(grid_tolerance(720), 6, "never under 6");
        assert_eq!(grid_tolerance(2160), 17);
        assert_eq!(fragment_reach(1033), 56, "56 px of the reference client");
        assert_eq!(fragment_reach(2066), 112);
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

    // --- The configured list region (T15) ---

    fn area(x: f64, y: f64, width: f64, height: f64) -> Area {
        Area {
            x,
            y,
            width,
            height,
        }
    }

    fn list_with(area: Option<Area>, width: u32, height: u32) -> Option<Region> {
        let regions = Regions {
            game_search_list: area,
            ..Regions::default()
        };
        game_search_region_with(GameSearchRegion::ListColumn, width, height, &regions)
    }

    #[test]
    fn without_a_configured_region_the_list_is_the_built_in_column() {
        for height in [1033, 1056, 1080] {
            assert_eq!(
                list_with(None, 1920, height),
                game_search_region(GameSearchRegion::ListColumn, 1920, height)
            );
        }
    }

    #[test]
    fn a_smaller_configured_region_inside_the_client_is_taken_in_pixels_of_the_client() {
        // 1920x1056: 0.62 x 1920 = 1190.4 -> 1190, 0.24 x 1056 = 253.4 -> 253, 0.15 x 1920 = 288, 0.3 x 1056 = 316.8 -> 317.
        assert_eq!(
            list_with(Some(area(0.62, 0.24, 0.15, 0.3)), 1920, 1056),
            Some(Region {
                x: 1190,
                y: 253,
                width: 288,
                height: 317
            })
        );
    }

    #[test]
    fn a_configured_region_that_reads_more_pixels_than_the_built_in_column_is_refused_to_the_pixel()
    {
        let built_in =
            game_search_region(GameSearchRegion::ListColumn, 1920, 1056).expect("a column");
        let reads = u64::from(built_in.width) * u64::from(built_in.height);
        // The same pixel count as a whole region: taken. One more pixel on a side: the built-in column.
        let same = area(
            0.0,
            0.0,
            f64::from(built_in.width) / 1920.0,
            f64::from(built_in.height) / 1056.0,
        );
        let taken = list_with(Some(same), 1920, 1056).expect("a region");
        assert_eq!(u64::from(taken.width) * u64::from(taken.height), reads);
        let wider = area(
            0.0,
            0.0,
            f64::from(built_in.width + 1) / 1920.0,
            f64::from(built_in.height) / 1056.0,
        );
        assert_eq!(list_with(Some(wider), 1920, 1056), Some(built_in));
    }

    #[test]
    fn a_configured_region_outside_the_client_or_not_a_fraction_is_the_built_in_column() {
        let built_in = game_search_region(GameSearchRegion::ListColumn, 1920, 1056);
        for bad in [
            area(0.9, 0.0, 0.2, 0.1),
            area(0.0, 0.95, 0.1, 0.1),
            area(-0.1, 0.0, 0.1, 0.1),
            area(0.0, 0.0, 1.5, 0.1),
            area(f64::NAN, 0.0, 0.1, 0.1),
            area(0.0, 0.0, 0.0, 0.1),
            area(0.0, f64::INFINITY, 0.1, 0.1),
        ] {
            assert_eq!(list_with(Some(bad), 1920, 1056), built_in, "{bad:?}");
        }
    }

    #[test]
    fn only_the_list_column_has_a_configured_region_and_an_unsupported_size_has_none() {
        let regions = Regions {
            game_search_list: Some(area(0.0, 0.0, 0.1, 0.1)),
            ..Regions::default()
        };
        for part in [
            GameSearchRegion::HeaderBand,
            GameSearchRegion::DetailsPanel,
            GameSearchRegion::AnswerDialog,
        ] {
            assert_eq!(
                game_search_region_with(part, 1920, 1056, &regions),
                game_search_region(part, 1920, 1056)
            );
        }
        assert_eq!(list_with(Some(area(0.0, 0.0, 0.1, 0.1)), 1920, 700), None);
    }
}
