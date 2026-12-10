//! The fixed shapes of the reading telemetry's keys (ARR-02 to ARR-04; ADR 042): the frame and window sizes, the area searched,
//! the enlargements, the lines' boxes and heights, their shapes, nearest tags and the vocabulary words they equal. Each value
//! is checked here, whatever the recorder meant to send, and a value of any other shape is dropped with its key (never
//! truncated): a name cannot ride in a key meant for a tag. Pure, no I/O.

use std::sync::OnceLock;

use d2rmm_agent_domain::capture_geometry::WINDOW_MODES;
use d2rmm_agent_domain::language::LanguagePack;
use d2rmm_agent_domain::line_diagnosis::{area_names, is_generated_name, public_text, tag_names};
use opentelemetry::Value;

use crate::language::parse_pack;

/// The keys of the reading telemetry that both tiers carry.
pub const OCR_KEYS: [&str; 24] = [
    "frame.width",
    "frame.height",
    "window.width",
    "window.height",
    "window.mode",
    "frame.brightness",
    "vision.lang",
    "vision.refusal",
    "vision.refusal.slots",
    "vision.refusal.boxes",
    "vision.refusal.reads",
    "vision.refusal.flags",
    "ui.scale.guess",
    "ui.scale.measured",
    "ocr.area",
    "ocr.area.box",
    "ocr.scale",
    "ocr.filter",
    "ocr.lines",
    "ocr.line.boxes",
    "ocr.line.heights",
    "ocr.line.shapes",
    "ocr.nearest",
    "ocr.words",
];

/// The keys whose value is a whole number: the tracing bridge may hand an unsigned one over as its decimal text.
pub const OCR_INTEGER_KEYS: [&str; 6] = [
    "frame.width",
    "frame.height",
    "window.width",
    "window.height",
    "frame.brightness",
    "ocr.lines",
];

/// The longest a window or frame side may be, in pixels.
const SIDE_MAX: i64 = 32_768;
/// The most lines a list describes (`core::reading_diagnostics::MAX_LINES`).
const MAX_ITEMS: usize = 40;
/// The longest a list value may be, in characters: 40 entries of the longest shape or box.
pub const LIST_MAX_CHARS: usize = 2_048;
/// The longest one shape may be, in characters.
const SHAPE_MAX_CHARS: usize = 32;
/// The most enlargements one call asks (`base`, `base + 1`, `base + 2`, each in two filters).
const MAX_VARIANTS: usize = 6;
/// The most card slots one reading refuses (the selection screen shows nine cards).
const MAX_SLOTS: usize = 9;
/// The language tags a pack and its fallback hold.
const LANGUAGES: [&str; 4] = ["en", "pt-BR", "en,pt-BR", "pt-BR,en"];
/// The reasons a card slot is refused (`RejectReason::code`).
const REFUSALS: [&str; 6] = [
    "title-unread",
    "name-unread",
    "name-disagree",
    "level-unread",
    "class-unread",
    "card-invalid",
];
const FILTERS: [&str; 2] = ["nearest", "bilinear"];
/// The placeholder of a line that has no shape or no tag in a list.
const NONE: &str = "-";

/// Whether `value` is a valid value of `key`: `Some(verdict)` for a key of the reading telemetry, `None` for any other key.
pub fn check(key: &str, value: &Value) -> Option<bool> {
    if !OCR_KEYS.contains(&key) {
        return None;
    }
    Some(match (key, value) {
        ("frame.width" | "frame.height" | "window.width" | "window.height", Value::I64(side)) => {
            (0..=SIDE_MAX).contains(side)
        }
        ("frame.brightness", Value::I64(level)) => (0..=255).contains(level),
        ("ocr.lines", Value::I64(count)) => (0..=100_000).contains(count),
        ("ui.scale.guess" | "ui.scale.measured", Value::F64(scale)) => {
            scale.is_finite() && (0.0..=10.0).contains(scale)
        }
        (_, Value::String(text)) => text_shape_ok(key, text.as_str()),
        _ => false,
    })
}

fn text_shape_ok(key: &str, text: &str) -> bool {
    match key {
        "window.mode" => WINDOW_MODES.contains(&text),
        "vision.lang" => LANGUAGES.contains(&text),
        "vision.refusal" => list(text, ',', MAX_VARIANTS, |item| REFUSALS.contains(&item)),
        // The refused slots, `slot:code` pairs (`1:class-unread`): one digit of slot and a fixed code, never a text (CLB-02).
        "vision.refusal.slots" => list(text, ',', MAX_SLOTS, |item| {
            item.split_once(':').is_some_and(|(slot, code)| {
                slot.len() == 1
                    && slot.bytes().all(|b| b.is_ascii_digit())
                    && REFUSALS.contains(&code)
            })
        }),
        // The field diagnostic of a refused card (ARF-07): boxes, classes of the readings with their lengths, flags; never a text.
        "vision.refusal.boxes" => list(text, ';', MAX_SLOTS, is_refused_boxes),
        "vision.refusal.reads" => list(text, ';', MAX_SLOTS, is_refused_reads),
        "vision.refusal.flags" => list(text, ';', MAX_SLOTS, is_refused_flags),
        "ocr.area" => area_names().any(|name| name == text),
        "ocr.area.box" => is_box(text),
        "ocr.scale" => list(text, ',', MAX_VARIANTS, |item| {
            matches!(item.len(), 1) && item.bytes().all(|b| (b'1'..=b'9').contains(&b))
        }),
        "ocr.filter" => list(text, ',', MAX_VARIANTS, |item| FILTERS.contains(&item)),
        "ocr.line.boxes" => list(text, ';', MAX_ITEMS, is_box),
        "ocr.line.heights" => list(text, ',', MAX_ITEMS, |item| digits(item, 4)),
        "ocr.line.shapes" => list(text, '|', MAX_ITEMS, is_shape_or_none),
        "ocr.nearest" => list(text, ',', MAX_ITEMS, is_nearest_or_none),
        "ocr.words" => list(text, '|', MAX_ITEMS, is_public_word),
        _ => false,
    }
}

/// The text after a slot digit and a colon (`1:...`).
fn slot_item(item: &str) -> Option<&str> {
    let (slot, rest) = item.split_once(':')?;
    (slot.len() == 1 && slot.bytes().all(|b| b.is_ascii_digit())).then_some(rest)
}

/// `1:c=x,y,w,h/n=x,y,w,h`: the card's box and its name line's.
fn is_refused_boxes(item: &str) -> bool {
    slot_item(item).is_some_and(|rest| {
        rest.strip_prefix("c=")
            .and_then(|rest| rest.split_once("/n="))
            .is_some_and(|(card, name)| is_box(card) && is_box(name))
    })
}

/// `1:unread` or `1:` the variants' classes, comma-separated: `name/7`, `not-name:too-short/2`, `round@5:o>e/7`.
fn is_refused_reads(item: &str) -> bool {
    slot_item(item)
        .is_some_and(|rest| rest == "unread" || list(rest, ',', MAX_VARIANTS, is_name_read_class))
}

/// The round glyphs of a name (`character_screen::ROUND_GLYPHS`, lower case).
const ROUND_GLYPH_CHARS: &str = "o0egbq";
/// The reasons a read is no name (`NotName::code`).
const NOT_NAME_REASONS: [&str; 5] = ["empty", "too-short", "too-long", "bad-char", "separator"];

fn is_name_read_class(item: &str) -> bool {
    let Some((class, length)) = item.rsplit_once('/') else {
        return false;
    };
    if !digits(length, 2) {
        return false;
    }
    if class == "name" {
        return true;
    }
    if let Some(reason) = class.strip_prefix("not-name:") {
        return NOT_NAME_REASONS.contains(&reason);
    }
    class
        .strip_prefix("round@")
        .and_then(|rest| rest.split_once(':'))
        .is_some_and(|(position, glyphs)| {
            let mut glyphs = glyphs.chars();
            digits(position, 2)
                && matches!(
                    (glyphs.next(), glyphs.next(), glyphs.next(), glyphs.next()),
                    (Some(a), Some('>'), Some(b), None)
                        if ROUND_GLYPH_CHARS.contains(a) && ROUND_GLYPH_CHARS.contains(b)
                )
        })
}

/// `1:n1t1l1c0`: whether the name settled and the title, the level and the class read.
fn is_refused_flags(item: &str) -> bool {
    slot_item(item).is_some_and(|rest| {
        let bytes = rest.as_bytes();
        bytes.len() == 8
            && b"ntlc".iter().enumerate().all(|(index, letter)| {
                bytes[index * 2] == *letter && matches!(bytes[index * 2 + 1], b'0' | b'1')
            })
    })
}

/// A list of `separator`-separated items, at most `max` of them, each passing `item_ok`, and no longer than `LIST_MAX_CHARS`.
/// An empty text is no list.
fn list(text: &str, separator: char, max: usize, item_ok: impl Fn(&str) -> bool) -> bool {
    !text.is_empty()
        && text.chars().count() <= LIST_MAX_CHARS
        && text.split(separator).count() <= max
        && text.split(separator).all(item_ok)
}

/// A whole number of at most `max_digits` digits.
fn digits(text: &str, max_digits: usize) -> bool {
    !text.is_empty() && text.len() <= max_digits && text.bytes().all(|b| b.is_ascii_digit())
}

/// `x,y,width,height`: four whole numbers of at most five digits.
fn is_box(text: &str) -> bool {
    let parts: Vec<&str> = text.split(',').collect();
    parts.len() == 4 && parts.iter().all(|part| digits(part, 5))
}

/// A shape: letters as `A` or `a`, digits as `9`, other marks as `_`, spaces; or the placeholder `-`.
fn is_shape_or_none(text: &str) -> bool {
    text == NONE
        || (!text.is_empty()
            && text.chars().count() <= SHAPE_MAX_CHARS
            && text
                .chars()
                .all(|c| matches!(c, 'A' | 'a' | '9' | '_' | ' ')))
}

/// A nearest tag with its edits (`create-new/2`), or the placeholder `-`.
fn is_nearest_or_none(text: &str) -> bool {
    if text == NONE {
        return true;
    }
    text.split_once('/')
        .is_some_and(|(tag, edits)| tag_names().any(|name| name == tag) && digits(edits, 3))
}

/// The packs whose words are public: the English and Brazilian files the agent ships.
fn packs() -> &'static [LanguagePack] {
    static PACKS: OnceLock<Vec<LanguagePack>> = OnceLock::new();
    PACKS.get_or_init(|| {
        let english = parse_pack(include_str!("../../../resources/lang/en.json"))
            .unwrap_or_else(|_| LanguagePack::english());
        let mut packs = vec![LanguagePack::english(), english];
        if let Ok(portuguese) = parse_pack(include_str!("../../../resources/lang/pt-BR.json")) {
            packs.push(portuguese);
        }
        packs
    })
}

/// Whether `text` is, letter for letter, a word of the vocabulary or a generated game name: the only text that leaves the PC
/// from a read line (ARR-04). A name a player wrote is neither, whatever the recorder sent.
fn is_public_word(text: &str) -> bool {
    is_generated_name(text)
        || packs()
            .iter()
            .any(|pack| public_text(text, pack).as_deref() == Some(text))
}

#[cfg(test)]
mod tests {
    use opentelemetry::Value;

    use super::{LIST_MAX_CHARS, OCR_KEYS, check};

    fn text(value: &str) -> Value {
        Value::String(value.to_string().into())
    }

    fn ok(key: &str, value: &str) -> bool {
        check(key, &text(value)).expect("an ocr key")
    }

    #[test]
    fn a_key_outside_the_reading_telemetry_is_not_decided_here() {
        assert_eq!(check("d2r.game.name", &text("mmbaalh-19")), None);
    }

    #[test]
    fn the_sizes_and_the_brightness_are_whole_numbers_in_range() {
        for key in [
            "frame.width",
            "frame.height",
            "window.width",
            "window.height",
        ] {
            assert_eq!(check(key, &Value::I64(1920)), Some(true));
            assert_eq!(check(key, &Value::I64(0)), Some(true));
            assert_eq!(check(key, &Value::I64(-1)), Some(false));
            assert_eq!(check(key, &Value::I64(40_000)), Some(false));
            assert_eq!(check(key, &text("1920")), Some(false), "a text is no size");
        }
        assert_eq!(check("frame.brightness", &Value::I64(255)), Some(true));
        assert_eq!(check("frame.brightness", &Value::I64(256)), Some(false));
        assert_eq!(check("ui.scale.guess", &Value::F64(0.697)), Some(true));
        assert_eq!(check("ui.scale.guess", &Value::F64(f64::NAN)), Some(false));
        assert_eq!(check("ui.scale.guess", &Value::F64(11.0)), Some(false));
    }

    #[test]
    fn the_fixed_words_are_closed_lists() {
        assert!(ok("window.mode", "borderless"));
        assert!(!ok("window.mode", "Diablo II: Resurrected"));
        assert!(ok("vision.lang", "en,pt-BR"));
        assert!(!ok("vision.lang", "fr"));
        assert!(ok("vision.refusal", "level-unread,name-unread"));
        assert!(!ok("vision.refusal", "Alice"));
        assert!(!ok("vision.refusal", ""));
        assert!(ok("vision.refusal.slots", "1:class-unread"));
        assert!(ok("vision.refusal.slots", "0:level-unread,1:class-unread"));
        for bad in [
            "",
            "1",
            "1:",
            ":class-unread",
            "10:class-unread",
            "a:class-unread",
            "1:Alice",
            "1:class-unread,",
            "Alice:class-unread",
            "1:class-unread 1:class-unread",
        ] {
            assert!(!ok("vision.refusal.slots", bad), "{bad}");
        }
        assert!(!ok(
            "vision.refusal.slots",
            &["1:class-unread"; 10].join(",")
        ));
        assert!(ok("ocr.area", "create-new-area"));
        assert!(ok("ocr.area", "other"));
        assert!(!ok("ocr.area", "Alice"));
        assert!(ok("ocr.filter", "nearest,bilinear"));
        assert!(!ok("ocr.filter", "nearest,Alice"));
        assert!(ok("ocr.scale", "5,5,6,6,7,7"));
        assert!(!ok("ocr.scale", "12"));
        assert!(!ok("ocr.scale", "5,5,6,6,7,7,8"));
    }

    #[test]
    fn the_refusal_diagnostic_is_classes_numbers_and_flags_never_a_text() {
        assert!(ok(
            "vision.refusal.boxes",
            "1:c=100,200,300,80/n=110,210,150,20;2:c=1,2,3,4/n=5,6,7,8"
        ));
        for bad in [
            "1:c=100,200,300/n=110,210,150,20",
            "1:c=100,200,300,80/n=110,210,150,Alice",
            "1:n=1,2,3,4/c=1,2,3,4",
            "x:c=1,2,3,4/n=5,6,7,8",
            "Alice",
        ] {
            assert!(!ok("vision.refusal.boxes", bad), "{bad}");
        }
        assert!(ok(
            "vision.refusal.reads",
            "1:name/7,round@6:e>o/7,not-name:bad-char/7;0:unread"
        ));
        for bad in [
            "1:vukaDao/7",
            "1:name/777",
            "1:name",
            "1:round@6:z>o/7",
            "1:round@6:eo/7",
            "1:round@666:e>o/7",
            "1:not-name:Alice/7",
            "1:name/7,name/7,name/7,name/7,name/7,name/7,name/7",
            "1:",
        ] {
            assert!(!ok("vision.refusal.reads", bad), "{bad}");
        }
        assert!(ok("vision.refusal.flags", "1:n0t1l1c0;2:n1t1l1c1"));
        for bad in [
            "1:n2t1l1c0",
            "1:n0t1l1",
            "1:t0n1l1c0",
            "1:n0t1l1c0x",
            "1:Alice",
        ] {
            assert!(!ok("vision.refusal.flags", bad), "{bad}");
        }
    }

    #[test]
    fn the_geometry_is_numbers_only() {
        assert!(ok("ocr.area.box", "1500,90,300,400"));
        assert!(!ok("ocr.area.box", "1500,90,300"));
        assert!(!ok("ocr.area.box", "1500,90,300,Alice"));
        assert!(ok("ocr.line.boxes", "1544,700,120,14;1544,720,120,14"));
        assert!(!ok("ocr.line.boxes", "1544,700,120,14;Alice"));
        assert!(ok("ocr.line.heights", "14,14,11"));
        assert!(!ok("ocr.line.heights", "14,x"));
        assert_eq!(check("ocr.lines", &Value::I64(3)), Some(true));
    }

    #[test]
    fn a_shape_has_no_letter_or_digit_of_its_own() {
        assert!(ok("ocr.line.shapes", "Aaaaaa Aaa|-|aaaaaaa_99"));
        assert!(!ok("ocr.line.shapes", "Alice"), "a name is no shape");
        assert!(!ok("ocr.line.shapes", "Aaaa|bob"));
        assert!(!ok("ocr.line.shapes", &"A".repeat(33)));
        assert!(!ok("ocr.line.shapes", ""));
    }

    #[test]
    fn a_tag_is_one_of_the_list_with_its_edits() {
        assert!(ok("ocr.nearest", "create-new/2,-,party/0"));
        assert!(!ok("ocr.nearest", "alice/2"), "a name is no tag");
        assert!(!ok("ocr.nearest", "create-new/x"));
        assert!(!ok("ocr.nearest", "create-new/12345"));
    }

    #[test]
    fn only_a_vocabulary_word_or_a_generated_name_is_a_word() {
        assert!(ok("ocr.words", "Create New|mmbaalh-19|Sorceress"));
        assert!(
            ok("ocr.words", "Criar novo"),
            "a word of the Brazilian pack"
        );
        assert!(!ok("ocr.words", "Alice"));
        assert!(!ok("ocr.words", "Create New|Alice"));
        assert!(
            !ok("ocr.words", "create new"),
            "the pack's spelling, letter for letter"
        );
        assert!(!ok("ocr.words", "mmBob-1"));
    }

    #[test]
    fn a_list_is_capped_in_items_and_in_length() {
        let forty = vec!["14"; 40].join(",");
        let forty_one = vec!["14"; 41].join(",");
        assert!(ok("ocr.line.heights", &forty));
        assert!(!ok("ocr.line.heights", &forty_one));
        assert!(!ok("ocr.line.shapes", &vec!["a"; LIST_MAX_CHARS].join("|")));
    }

    #[test]
    fn every_key_of_the_list_has_a_decision() {
        for key in OCR_KEYS {
            assert!(
                check(key, &Value::Bool(true)).is_some_and(|ok| !ok),
                "{key}"
            );
        }
    }
}
