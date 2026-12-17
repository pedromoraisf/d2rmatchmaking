//! THROWAWAY (x3): the Party panel read by image comparison instead of OCR, measured next to the OCR reading.
//! Never merged. `template` is the pure matcher, `run` the stage A measurement behind `ocr-check --label-shadow` (the label),
//! `name` the stage B measurement behind `ocr-check --name-shadow` (the expected game name in the field next to the label).
pub mod name;
pub mod run;
pub mod template;
