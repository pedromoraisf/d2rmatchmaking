//! The agent's app crate as a library: the app shell (`main.rs` is the composition root that calls `app::run`) and the
//! maintainer's OCR check (`ocr_check`, `examples/ocr-check.rs`). Both the check and the `ocr_check` test read screenshots
//! with the same code, so the check is a library item the example and the test call (T-characters-reading).
#![deny(unsafe_code)]

pub mod adapters;
#[cfg(any(windows, test))]
pub mod app;
#[cfg(any(windows, test))]
pub mod channel;
#[cfg(any(windows, test))]
pub mod config;
#[cfg(any(windows, test))]
pub mod fixture_read;
pub mod game_search_check;
pub mod language_pack;
pub mod ocr_check;
pub mod ocr_variations;
// SPIKE (never merged): the raw-line measure of the embedded reader against the Windows one.
#[cfg(feature = "embedded-ocr")]
pub mod ocr_raw_lines;
#[cfg(any(windows, test))]
pub mod self_check;
pub mod site_links;
pub mod tray;
