//! SPIKE (throwaway, never merged): the raw-line measure of `ocr-check --raw-lines`. For every print with an expectation it
//! reads the production search area of each expected field with every reader configuration and counts how often the expected
//! string is inside a line the reader returned, at its native size and resampled to 1080 high. It reports counts, the fixed
//! kind words, reader names, file names and milliseconds: never a text read from a print and never an expected text. The
//! public CI log stays free of names.
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;
use std::time::Instant;

use d2rmm_agent_core::ports::{Rgba, TextReader};
use d2rmm_agent_domain::game_name_match::FieldRead;
use d2rmm_agent_domain::language::{
    CHARACTER_LEVEL, CREATE_NEW, DIFFICULTY_HELL, DIFFICULTY_LABEL, DIFFICULTY_NIGHTMARE,
    DIFFICULTY_NORMAL, GAME_NAME, JOINED_GAME, LEFT_GAME, LanguagePack, PARTY, SELECT_DIFFICULTY,
    class_key, title_key,
};
use d2rmm_agent_domain::layout::{PanelRegion, ScreenRegion, panel_region, screen_region};
use d2rmm_agent_domain::vision::Region;
use serde_json::{Value, json};

use crate::ocr_check::{
    ChatClass, PrintLanguage, automap_band, automap_expectation, chat_band, chat_expectation,
    folder_screenshots, party_expectation, read_screenshot, resampled_to_client,
    select_expectation,
};

/// What an expected string is, as a fixed word of the report.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Kind {
    GameName,
    FixedWord,
    LevelLine,
    Title,
    CharName,
}

impl Kind {
    pub const ALL: [Kind; 5] = [
        Kind::GameName,
        Kind::FixedWord,
        Kind::LevelLine,
        Kind::Title,
        Kind::CharName,
    ];

    pub fn word(self) -> &'static str {
        match self {
            Kind::GameName => "game-name",
            Kind::FixedWord => "fixed-word",
            Kind::LevelLine => "level-line",
            Kind::Title => "title",
            Kind::CharName => "char-name",
        }
    }
}

/// The language of the client a print was taken on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Lang {
    En,
    Pt,
}

impl Lang {
    pub fn word(self) -> &'static str {
        match self {
            Lang::En => "en",
            Lang::Pt => "pt",
        }
    }
}

/// The size a print is read at.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Size {
    Native,
    Resampled,
}

impl Size {
    pub const ALL: [Size; 2] = [Size::Native, Size::Resampled];

    pub fn word(self) -> &'static str {
        match self {
            Size::Native => "native",
            Size::Resampled => "1080",
        }
    }
}

/// One expected string and the production area it is looked for in. The text never leaves this module.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Expected {
    pub kind: Kind,
    pub text: String,
    pub area: Region,
}

/// The expected strings of the file `file` on a frame of `width` x `height`, with the print's language. `None` for a file with
/// no expectation. A field whose production area has no layout at this size is left out.
///
/// Derived kinds: the generated game name of a Party or an automap print (`game-name`); the pack's words the print's screen
/// must show (`fixed-word`: the Party title and label, the automap's difficulty label, the chat phrase when the file names the
/// event, the list's Create New word, the popup's title and three buttons); and for a selection print, per expected card, the
/// level line as the pack writes it (`level-line`), the title word (`title`) and the name (`char-name`). Not derived: a chat
/// line's player name, a chat print that names no event, a masked Party print and the prints of the join-a-game search screen.
pub fn expectations(
    file: &str,
    width: u32,
    height: u32,
    english: &LanguagePack,
    portuguese: &LanguagePack,
) -> Option<(Lang, Vec<Expected>)> {
    let screen = |region| screen_region(region, width, height);
    let mut out = Vec::new();
    let mut add = |kind: Kind, text: Option<&str>, area: Option<Region>| {
        if let (Some(text), Some(area)) = (text, area) {
            out.push(Expected {
                kind,
                text: text.to_string(),
                area,
            });
        }
    };
    let lang = if let Some((name, read)) = party_expectation(file) {
        let area = panel_region(PanelRegion::PartyPanel, width, height);
        if read == FieldRead::Matched {
            add(Kind::GameName, Some(name), area);
        }
        add(Kind::FixedWord, english.word(PARTY), area);
        add(Kind::FixedWord, english.word(GAME_NAME), area);
        Lang::En
    } else if let Some(name) = automap_expectation(file) {
        let lang = file_language(file, "maintainer-automap-");
        let words = pack_of(lang, english, portuguese);
        add(
            Kind::GameName,
            Some(name),
            Some(automap_band(width, height)),
        );
        add(
            Kind::FixedWord,
            words.word(DIFFICULTY_LABEL),
            screen(ScreenRegion::AutomapArea),
        );
        lang
    } else if let Some(chat) = chat_expectation(file) {
        let lang = lang_of(chat.language);
        let words = pack_of(lang, english, portuguese);
        let key = match chat.class {
            Some(ChatClass::Joined) => Some(JOINED_GAME),
            Some(ChatClass::Left) => Some(LEFT_GAME),
            Some(ChatClass::Both) | None => None,
        };
        if let Some(key) = key {
            add(
                Kind::FixedWord,
                words.word(key),
                Some(chat_band(width, height)),
            );
        }
        lang
    } else {
        let select = select_expectation(file)?;
        let lang = lang_of(select.language);
        let words = pack_of(lang, english, portuguese);
        let column = screen(ScreenRegion::CardColumn);
        add(
            Kind::FixedWord,
            words.word(CREATE_NEW),
            screen(ScreenRegion::CreateNewArea),
        );
        if select.popup {
            for key in [
                SELECT_DIFFICULTY,
                DIFFICULTY_NORMAL,
                DIFFICULTY_NIGHTMARE,
                DIFFICULTY_HELL,
            ] {
                add(
                    Kind::FixedWord,
                    words.word(key),
                    screen(ScreenRegion::PopupArea),
                );
            }
        }
        for (name, class, level, title) in select.cards {
            add(Kind::CharName, Some(name), column);
            let level_line = level_line_of(words, *level, class_key(*class));
            add(Kind::LevelLine, level_line.as_deref(), column);
            if let Some(title) = title {
                add(Kind::Title, words.word(title_key(*title)), column);
            }
        }
        lang
    };
    Some((lang, out))
}

/// The level line as the pack writes it: the level word, the level, the class word ("Level 88 Sorceress").
fn level_line_of(pack: &LanguagePack, level: u8, class_key: &str) -> Option<String> {
    Some(format!(
        "{} {} {}",
        pack.word(CHARACTER_LEVEL)?,
        level,
        pack.word(class_key)?
    ))
}

fn lang_of(language: PrintLanguage) -> Lang {
    match language {
        PrintLanguage::English => Lang::En,
        PrintLanguage::Portuguese => Lang::Pt,
    }
}

/// The language of `<prefix><language>-...` (English unless the file says `pt`).
fn file_language(file: &str, prefix: &str) -> Lang {
    if file
        .strip_prefix(prefix)
        .is_some_and(|rest| rest.starts_with("pt-"))
    {
        Lang::Pt
    } else {
        Lang::En
    }
}

fn pack_of<'a>(
    lang: Lang,
    english: &'a LanguagePack,
    portuguese: &'a LanguagePack,
) -> &'a LanguagePack {
    match lang {
        Lang::En => english,
        Lang::Pt => portuguese,
    }
}

/// Whitespace collapsed to single spaces and trimmed.
pub fn collapse(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Whether `expected` is inside one of `lines` after collapsing whitespace: `(exact, caseless)`. An exact hit is also a caseless
/// one. An empty expected string never hits.
pub fn hit(lines: &[String], expected: &str) -> (bool, bool) {
    let wanted = collapse(expected);
    if wanted.is_empty() {
        return (false, false);
    }
    let lower = wanted.to_lowercase();
    let mut exact = false;
    let mut caseless = false;
    for line in lines {
        let line = collapse(line);
        if line.contains(&wanted) {
            exact = true;
        }
        if line.to_lowercase().contains(&lower) {
            caseless = true;
        }
    }
    (exact, caseless || exact)
}

/// The counts of one cell.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Counts {
    pub expected: u32,
    pub exact: u32,
    pub caseless: u32,
}

/// A reader configuration of the measure: a name, the reader, and whether it is one of the Windows ones (`windows-any`).
pub struct Config {
    pub name: String,
    pub reader: Arc<dyn TextReader + Send + Sync>,
    pub windows: bool,
}

/// The name of the aggregate that hits when any Windows configuration does.
pub const WINDOWS_ANY: &str = "windows-any";

type Key = (String, Kind, Lang, Size);

/// What the run counted.
#[derive(Debug, Default)]
pub struct Report {
    /// The configuration names, in report order (`windows-any` after the last Windows one).
    pub order: Vec<String>,
    pub counts: BTreeMap<Key, Counts>,
    /// Milliseconds per read, by configuration.
    pub millis: BTreeMap<String, Vec<f64>>,
    /// The prints that had an expectation.
    pub prints: Vec<String>,
}

impl Report {
    pub fn new(configs: &[&str], has_windows: bool) -> Self {
        let mut order: Vec<String> = Vec::new();
        for name in configs {
            order.push((*name).to_string());
        }
        if has_windows {
            let last = configs
                .iter()
                .rposition(|name| name.starts_with("windows-"));
            let at = last.map_or(0, |index| index + 1);
            order.insert(at, WINDOWS_ANY.to_string());
        }
        Report {
            order,
            ..Report::default()
        }
    }

    /// Counts one expected string for a configuration.
    pub fn record(&mut self, config: &str, kind: Kind, lang: Lang, size: Size, hit: (bool, bool)) {
        let cell = self
            .counts
            .entry((config.to_string(), kind, lang, size))
            .or_default();
        cell.expected += 1;
        cell.exact += u32::from(hit.0);
        cell.caseless += u32::from(hit.1);
    }

    fn cell(&self, config: &str, kind: Kind, lang: Lang, size: Size) -> Counts {
        self.counts
            .get(&(config.to_string(), kind, lang, size))
            .copied()
            .unwrap_or_default()
    }

    /// The (kind, language, size) rows that hold any expected string.
    fn rows(&self) -> Vec<(Kind, Lang, Size)> {
        let mut rows: Vec<(Kind, Lang, Size)> = self
            .counts
            .keys()
            .map(|(_, kind, lang, size)| (*kind, *lang, *size))
            .collect();
        rows.sort_by_key(|(kind, lang, size)| (*lang, *size, *kind));
        rows.dedup();
        rows
    }
}

/// `(mean, p95)` of the milliseconds, `None` when there are none. The p95 is the value at rank `ceil(0.95 n)`.
pub fn mean_and_p95(values: &[f64]) -> Option<(f64, f64)> {
    if values.is_empty() {
        return None;
    }
    let mut sorted = values.to_vec();
    sorted.sort_by(f64::total_cmp);
    let mean = sorted.iter().sum::<f64>() / sorted.len() as f64;
    let rank = ((sorted.len() as f64) * 0.95).ceil() as usize;
    Some((mean, sorted[rank.clamp(1, sorted.len()) - 1]))
}

/// Reads every print of `dir` that has an expectation with every configuration, at the native size and resampled to 1080 high.
/// `log` receives one line per print (file name and counts only).
pub fn run_folder(
    dir: &Path,
    configs: &[Config],
    log: &mut dyn FnMut(&str),
) -> Result<Report, String> {
    if !dir.is_dir() {
        return Err(format!("{} is not a folder", dir.display()));
    }
    let english =
        crate::language_pack::shipped_english().unwrap_or_else(|_| LanguagePack::english());
    let portuguese = crate::language_pack::shipped_portuguese()
        .map_err(|_| "the Brazilian language file does not parse".to_string())?;
    let names: Vec<&str> = configs.iter().map(|config| config.name.as_str()).collect();
    let mut report = Report::new(&names, configs.iter().any(|config| config.windows));
    for file in folder_screenshots(dir) {
        let path = dir.join(&file);
        if !path.is_file() {
            continue;
        }
        let native = match read_screenshot(&path) {
            Ok(image) => image,
            Err(error) => {
                log(&format!("{file}: skipped, {error}"));
                continue;
            }
        };
        let mut counted = 0;
        let resampled = resampled_to_client(&native);
        for (size, image) in [(Size::Native, &native), (Size::Resampled, &resampled)] {
            let Some((lang, expected)) =
                expectations(&file, image.width, image.height, &english, &portuguese)
            else {
                break;
            };
            counted += expected.len();
            read_print(&mut report, configs, size, lang, &expected, image);
        }
        if counted > 0 {
            log(&format!(
                "{file}: {counted} expected strings read at two sizes"
            ));
            report.prints.push(file);
        }
    }
    Ok(report)
}

/// Reads each distinct area of `expected` once per configuration and records the hits.
fn read_print(
    report: &mut Report,
    configs: &[Config],
    size: Size,
    lang: Lang,
    expected: &[Expected],
    image: &Rgba,
) {
    let mut areas: Vec<Region> = Vec::new();
    for item in expected {
        if !areas.contains(&item.area) {
            areas.push(item.area);
        }
    }
    // Per expected string: whether any Windows configuration hit it, exact and caseless.
    let mut any: Vec<(bool, bool)> = vec![(false, false); expected.len()];
    for config in configs {
        let mut reads: Vec<Vec<String>> = Vec::new();
        for area in &areas {
            let started = Instant::now();
            let lines = config.reader.read_lines(image, *area);
            report
                .millis
                .entry(config.name.clone())
                .or_default()
                .push(started.elapsed().as_secs_f64() * 1000.0);
            reads.push(lines.into_iter().map(|line| line.text).collect());
        }
        for (index, item) in expected.iter().enumerate() {
            let at = areas
                .iter()
                .position(|area| *area == item.area)
                .unwrap_or(0);
            let result = hit(&reads[at], &item.text);
            report.record(&config.name, item.kind, lang, size, result);
            if config.windows {
                any[index] = (any[index].0 || result.0, any[index].1 || result.1);
            }
        }
    }
    if configs.iter().any(|config| config.windows) {
        for (index, item) in expected.iter().enumerate() {
            report.record(WINDOWS_ANY, item.kind, lang, size, any[index]);
        }
    }
}

/// The byte size of each model file of `models_dir`, by file name (`None` when it is missing).
pub fn model_sizes(models_dir: &Path, files: &[&str]) -> Vec<(String, Option<u64>)> {
    files
        .iter()
        .map(|file| {
            (
                (*file).to_string(),
                std::fs::metadata(models_dir.join(file))
                    .ok()
                    .map(|meta| meta.len()),
            )
        })
        .collect()
}

/// The report as markdown: one table of `exact/caseless` per configuration, a row per kind, language and size, then the
/// milliseconds per read and the model sizes.
pub fn markdown(report: &Report, sizes: &[(String, Option<u64>)]) -> String {
    let mut out = String::from("## Raw-line measure (counts only)\n\n");
    out.push_str(&format!(
        "{} prints with an expectation. Each cell is `exact/caseless` of `expected`.\n\n",
        report.prints.len()
    ));
    out.push_str("| kind | lang | size | expected |");
    for name in &report.order {
        out.push_str(&format!(" {name} |"));
    }
    out.push('\n');
    out.push_str(&format!(
        "|---|---|---|---|{}\n",
        "---|".repeat(report.order.len())
    ));
    for (kind, lang, size) in report.rows() {
        let expected = report
            .order
            .first()
            .map_or(0, |name| report.cell(name, kind, lang, size).expected);
        out.push_str(&format!(
            "| {} | {} | {} | {expected} |",
            kind.word(),
            lang.word(),
            size.word()
        ));
        for name in &report.order {
            let cell = report.cell(name, kind, lang, size);
            out.push_str(&format!(" {}/{} |", cell.exact, cell.caseless));
        }
        out.push('\n');
    }
    out.push_str("\n| reader | reads | mean ms | p95 ms |\n|---|---|---|---|\n");
    for name in &report.order {
        if let Some(values) = report.millis.get(name)
            && let Some((mean, p95)) = mean_and_p95(values)
        {
            out.push_str(&format!(
                "| {name} | {} | {mean:.1} | {p95:.1} |\n",
                values.len()
            ));
        }
    }
    out.push_str("\n| model file | bytes |\n|---|---|\n");
    for (file, bytes) in sizes {
        match bytes {
            Some(bytes) => out.push_str(&format!("| {file} | {bytes} |\n")),
            None => out.push_str(&format!("| {file} | missing |\n")),
        }
    }
    out
}

/// The same counts as JSON.
pub fn to_json(report: &Report, sizes: &[(String, Option<u64>)]) -> Value {
    let cells: Vec<Value> = report
        .counts
        .iter()
        .map(|((config, kind, lang, size), counts)| {
            json!({
                "reader": config,
                "kind": kind.word(),
                "lang": lang.word(),
                "size": size.word(),
                "expected": counts.expected,
                "exact": counts.exact,
                "caseless": counts.caseless,
            })
        })
        .collect();
    let timings: Vec<Value> = report
        .order
        .iter()
        .filter_map(|name| {
            let values = report.millis.get(name)?;
            let (mean, p95) = mean_and_p95(values)?;
            Some(json!({"reader": name, "reads": values.len(), "meanMs": mean, "p95Ms": p95}))
        })
        .collect();
    let models: Vec<Value> = sizes
        .iter()
        .map(|(file, bytes)| json!({"file": file, "bytes": bytes}))
        .collect();
    json!({
        "prints": report.prints.len(),
        "cells": cells,
        "timings": timings,
        "models": models,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lines(items: &[&str]) -> Vec<String> {
        items.iter().map(|item| item.to_string()).collect()
    }

    #[test]
    fn a_hit_is_the_expected_string_inside_a_line_with_whitespace_collapsed() {
        let read = lines(&["Name:   Abc   Def  ok"]);
        assert_eq!(hit(&read, "Abc Def"), (true, true));
        assert_eq!(hit(&read, "abc def"), (false, true));
        assert_eq!(hit(&read, "Abc Xyz"), (false, false));
        assert_eq!(hit(&[], "Abc"), (false, false));
        assert_eq!(hit(&read, "   "), (false, false));
        // A string split over two lines is not inside one line.
        assert_eq!(hit(&lines(&["Abc", "Def"]), "Abc Def"), (false, false));
    }

    #[test]
    fn the_p95_is_the_value_at_rank_ceil_of_95_percent() {
        assert_eq!(mean_and_p95(&[]), None);
        assert_eq!(mean_and_p95(&[4.0]), Some((4.0, 4.0)));
        let twenty: Vec<f64> = (1..=20).map(f64::from).collect();
        assert_eq!(mean_and_p95(&twenty), Some((10.5, 19.0)));
        let ten: Vec<f64> = (1..=10).rev().map(f64::from).collect();
        assert_eq!(mean_and_p95(&ten), Some((5.5, 10.0)));
    }

    #[test]
    fn the_report_counts_per_cell_and_orders_windows_any_after_the_windows_readers() {
        let mut report = Report::new(
            &["windows-3x-nearest", "windows-3x-bilinear", "embedded-1x"],
            true,
        );
        assert_eq!(
            report.order,
            [
                "windows-3x-nearest",
                "windows-3x-bilinear",
                WINDOWS_ANY,
                "embedded-1x"
            ]
        );
        report.record(
            "embedded-1x",
            Kind::GameName,
            Lang::En,
            Size::Native,
            (true, true),
        );
        report.record(
            "embedded-1x",
            Kind::GameName,
            Lang::En,
            Size::Native,
            (false, true),
        );
        report.record(
            "embedded-1x",
            Kind::GameName,
            Lang::En,
            Size::Native,
            (false, false),
        );
        let cell = report.cell("embedded-1x", Kind::GameName, Lang::En, Size::Native);
        assert_eq!(
            cell,
            Counts {
                expected: 3,
                exact: 1,
                caseless: 2
            }
        );
        assert_eq!(
            report.cell("embedded-1x", Kind::Title, Lang::En, Size::Native),
            Counts::default()
        );
        assert_eq!(Report::new(&["embedded-1x"], false).order, ["embedded-1x"]);
    }

    #[test]
    fn the_markdown_and_the_json_hold_counts_and_fixed_words_only() {
        let mut report = Report::new(&["embedded-2x"], false);
        report.record(
            "embedded-2x",
            Kind::LevelLine,
            Lang::Pt,
            Size::Resampled,
            (true, true),
        );
        report
            .millis
            .insert("embedded-2x".to_string(), vec![10.0, 30.0]);
        report
            .prints
            .push("maintainer-automap-en-mmbaalh-19.png".to_string());
        let sizes = vec![
            ("det.onnx".to_string(), Some(42)),
            ("rec.onnx".to_string(), None),
        ];
        let text = markdown(&report, &sizes);
        assert!(text.contains("| level-line | pt | 1080 | 1 | 1/1 |"));
        assert!(text.contains("| embedded-2x | 2 | 20.0 | 30.0 |"));
        assert!(text.contains("| det.onnx | 42 |"));
        assert!(text.contains("| rec.onnx | missing |"));
        let value = to_json(&report, &sizes);
        assert_eq!(value["cells"][0]["kind"], "level-line");
        assert_eq!(value["cells"][0]["exact"], 1);
        assert_eq!(value["timings"][0]["reads"], 2);
    }

    fn packs() -> (LanguagePack, LanguagePack) {
        (
            crate::language_pack::shipped_english().expect("english"),
            crate::language_pack::shipped_portuguese().expect("portuguese"),
        )
    }

    #[test]
    fn an_automap_print_expects_its_game_name_in_the_band_and_the_difficulty_label() {
        let (english, portuguese) = packs();
        let (lang, expected) = expectations(
            "maintainer-automap-pt-mmbaalh-19.png",
            1920,
            1080,
            &english,
            &portuguese,
        )
        .expect("an expectation");
        assert_eq!(lang, Lang::Pt);
        assert_eq!(expected.len(), 2);
        assert_eq!(expected[0].kind, Kind::GameName);
        assert_eq!(expected[0].text, "mmbaalh-19");
        assert_eq!(expected[0].area, automap_band(1920, 1080));
        assert_eq!(expected[1].kind, Kind::FixedWord);
        assert_eq!(expected[1].text, "Dificuldade:");
    }

    #[test]
    fn a_selection_print_expects_its_cards_as_the_pack_writes_them() {
        let (english, portuguese) = packs();
        let (lang, expected) = expectations(
            "maintainer-select-pt-difficulty.png",
            1920,
            1080,
            &english,
            &portuguese,
        )
        .expect("an expectation");
        assert_eq!(lang, Lang::Pt);
        let count = |kind| expected.iter().filter(|item| item.kind == kind).count();
        assert_eq!(
            count(Kind::FixedWord),
            5,
            "Create New, the popup title and three buttons"
        );
        assert_eq!(count(Kind::CharName), 2);
        assert_eq!(count(Kind::LevelLine), 2);
        assert_eq!(count(Kind::Title), 1);
        assert!(expected.iter().any(|item| item.text == "Nv. 88 Maga"));
        assert!(expected.iter().any(|item| item.text == "Matriarca"));
        let (_, english_print) = expectations(
            "maintainer-select-screen.png",
            1920,
            1080,
            &english,
            &portuguese,
        )
        .expect("an expectation");
        assert!(
            english_print
                .iter()
                .any(|item| item.text == "Level 88 Sorceress")
        );
        assert!(
            english_print
                .iter()
                .all(|item| item.kind != Kind::FixedWord || item.text == "Create New")
        );
    }

    #[test]
    fn a_chat_print_expects_its_phrase_only_when_the_file_names_the_event() {
        let (english, portuguese) = packs();
        let (_, joined) = expectations(
            "maintainer-chat-en-joined-x.png",
            1920,
            1080,
            &english,
            &portuguese,
        )
        .expect("an expectation");
        assert_eq!(joined.len(), 1);
        assert_eq!(joined[0].text, "joined our world");
        let (_, unnamed) = expectations(
            "maintainer-chat-en-mmbaalh-19.png",
            1920,
            1080,
            &english,
            &portuguese,
        )
        .expect("an expectation");
        assert!(unnamed.is_empty());
        assert!(expectations("other.png", 1920, 1080, &english, &portuguese).is_none());
    }

    #[test]
    fn a_party_print_expects_its_name_unless_it_is_masked() {
        let (english, portuguese) = packs();
        let (_, revealed) = expectations(
            "maintainer-party-revealed.png",
            1920,
            1080,
            &english,
            &portuguese,
        )
        .expect("an expectation");
        assert_eq!(
            revealed
                .iter()
                .filter(|item| item.kind == Kind::GameName)
                .count(),
            1
        );
        let (_, masked) = expectations(
            "maintainer-party-masked.png",
            1920,
            1080,
            &english,
            &portuguese,
        )
        .expect("an expectation");
        assert_eq!(
            masked
                .iter()
                .filter(|item| item.kind == Kind::GameName)
                .count(),
            0
        );
        assert_eq!(
            masked
                .iter()
                .filter(|item| item.kind == Kind::FixedWord)
                .count(),
            2
        );
    }
}
