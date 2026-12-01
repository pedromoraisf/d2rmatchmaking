//! Which game resolutions the agent's reading is proved at (any-resolution-reading ARR-08; ADR 042). A size is **proved** only
//! when a real print or field data shows the reading works at it: the client sizes of the maintainer's real prints, 1920 wide
//! and 1033, 1045, 1056 or 1080 high. Any other size inside the supported range is **not proved**: the reading is believed to
//! work (the drawn matrix passes) but nothing real has shown it. A size outside the range is **unsupported**. The list grows by
//! a maintainer decision in the phase review, from the field numbers. Pure; no clock.

use crate::layout::supported_size;

/// What is known of the reading at a client size.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ResolutionStatus {
    /// A real print or field data shows the reading works at this size.
    Proved,
    /// A supported size no real print or field data has shown yet.
    NotProved,
    /// A size the layout does not support (`layout::supported_size`).
    Unsupported,
}

/// The width of every real print.
pub const PROVED_WIDTH: u32 = 1920;

/// The client heights of the real prints: a window under its title bar (1033, 1045, 1056) and full screen (1080).
pub const PROVED_HEIGHTS: [u32; 4] = [1033, 1045, 1056, 1080];

/// The seconds the screen must stay unrecognised before the window says the size is not verified yet.
pub const UNRECOGNISED_GRACE_SECONDS: u64 = 60;

/// The status of a client of `width` x `height`.
pub fn status(width: u32, height: u32) -> ResolutionStatus {
    if !supported_size(width, height) {
        ResolutionStatus::Unsupported
    } else if width == PROVED_WIDTH && PROVED_HEIGHTS.contains(&height) {
        ResolutionStatus::Proved
    } else {
        ResolutionStatus::NotProved
    }
}

#[cfg(test)]
mod tests {
    use super::{ResolutionStatus, status};

    #[test]
    fn the_sizes_of_the_real_prints_are_proved() {
        for height in [1033, 1045, 1056, 1080] {
            assert_eq!(status(1920, height), ResolutionStatus::Proved, "{height}");
        }
    }

    #[test]
    fn a_menu_size_no_print_shows_is_not_proved() {
        for (width, height) in [
            (1280, 720),
            (1280, 800),
            (1366, 768),
            (1440, 900),
            (1600, 900),
            (1760, 990),
            (1680, 1050),
        ] {
            assert_eq!(
                status(width, height),
                ResolutionStatus::NotProved,
                "{width}x{height}"
            );
        }
        assert_eq!(
            status(1920, 1050),
            ResolutionStatus::NotProved,
            "the width is proved, this height is not"
        );
        assert_eq!(status(2560, 1440), ResolutionStatus::NotProved);
    }

    #[test]
    fn a_size_outside_the_supported_range_is_unsupported() {
        for (width, height) in [
            (2560, 1080),
            (3440, 1440),
            (1280, 1024),
            (1024, 768),
            (0, 0),
        ] {
            assert_eq!(
                status(width, height),
                ResolutionStatus::Unsupported,
                "{width}x{height}"
            );
        }
    }
}
