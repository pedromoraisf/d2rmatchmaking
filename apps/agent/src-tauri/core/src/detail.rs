//! The fields the agent's spans carry for a journey (OBT-05, OBT-06; ADR 037). The ids and game data go on in both tiers;
//! the names read on screen go on only in the full tier, so a production process does not even build them. The sanitizer of
//! the adapters drops them again by key (defence in depth, OBT-08); this module is the one place the agent's core sets a
//! staging-only key (OBT-10).
//!
//! The tier is a process-wide switch the composition root sets once at start, from the build channel. Every function that
//! decides takes the tier as an argument, so tests never share state.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use d2rmm_agent_domain::character_screen::{NameClass, RefusedCard};
use d2rmm_agent_domain::vision::Region;
use tracing::Span;

static FULL_TIER: AtomicBool = AtomicBool::new(false);

/// Sets the tier of this process: `true` for the full tier (staging and preview builds). The composition root calls it once,
/// before any span. Without a call the tier is production.
pub fn set_full_tier(full: bool) {
    FULL_TIER.store(full, Ordering::Relaxed);
}

/// Whether this process runs the full tier.
pub fn full_tier() -> bool {
    FULL_TIER.load(Ordering::Relaxed)
}

static LOOK_FAILED: AtomicBool = AtomicBool::new(false);

/// Says whether the last look ended as an unknown screen or a refusal (ARR-05). The production sampler reads it to keep the
/// looks that follow a failure; the look loop sets it after each reading and clears it when the game gives no frame.
pub fn set_look_failed(failed: bool) {
    LOOK_FAILED.store(failed, Ordering::Relaxed);
}

/// Whether the last look failed (`set_look_failed`).
pub fn look_failed() -> bool {
    LOOK_FAILED.load(Ordering::Relaxed)
}

/// The `d2r.run.id` of a run: its room and its number, the same value the API puts on its spans.
pub fn run_id(room: &str, run: u64) -> String {
    format!("{room}/{run}")
}

/// The names of one read as the single attribute value: comma-separated, in the order read. `None` when nothing was read.
pub fn names_value<'a>(names: impl IntoIterator<Item = &'a str>) -> Option<String> {
    let joined = names.into_iter().collect::<Vec<_>>().join(", ");
    (!joined.is_empty()).then_some(joined)
}

/// A step's duration as whole milliseconds, saturating.
pub fn millis(elapsed: Duration) -> i64 {
    i64::try_from(elapsed.as_millis()).unwrap_or(i64::MAX)
}

/// The span of one read of the character selection screen. It declares the full-tier `d2r.ocr.names` here, so no other
/// module of the agent names a staging-only key (OBT-10).
pub fn characters_span() -> Span {
    tracing::info_span!(
        "agent.vision.read-characters",
        screen = tracing::field::Empty,
        cards = tracing::field::Empty,
        "d2r.ocr.names" = tracing::field::Empty,
        "d2r.step.duration_ms" = tracing::field::Empty,
        "vision.lang" = tracing::field::Empty,
        "vision.refusal" = tracing::field::Empty,
        "vision.refusal.slots" = tracing::field::Empty,
        "vision.refusal.boxes" = tracing::field::Empty,
        "vision.refusal.reads" = tracing::field::Empty,
        "vision.refusal.flags" = tracing::field::Empty,
        "d2r.ocr.refused.reads" = tracing::field::Empty,
        "frame.width" = tracing::field::Empty,
        "frame.height" = tracing::field::Empty,
        "ui.scale.guess" = tracing::field::Empty,
    )
}

/// The most card slots one reading refuses (the selection screen shows nine cards).
const MAX_REFUSED_SLOTS: usize = 9;
/// The most OCR variants one refused slot lists (`ocr_values::MAX_VARIANTS`).
const MAX_VARIANT_READS: usize = 6;
/// The most characters of one read text on the full-tier key.
const MAX_READ_TEXT_CHARS: usize = 32;

fn region_text(region: Region) -> String {
    format!(
        "{},{},{},{}",
        region.x, region.y, region.width, region.height
    )
}

/// `1:c=x,y,w,h/n=x,y,w,h;2:...`: each refused slot's card box and name-line box, in frame pixels.
fn refusal_boxes(refused: &[RefusedCard]) -> String {
    refused
        .iter()
        .take(MAX_REFUSED_SLOTS)
        .map(|card| {
            format!(
                "{}:c={}/n={}",
                card.slot,
                region_text(card.card),
                region_text(card.name_line)
            )
        })
        .collect::<Vec<_>>()
        .join(";")
}

/// `1:name/7,round@5:o>e/7,not-name:too-short/2;...`: the class and length of each variant's name read; `1:unread` when the
/// name line was not read. Never a text.
fn refusal_reads(refused: &[RefusedCard]) -> String {
    refused
        .iter()
        .take(MAX_REFUSED_SLOTS)
        .map(|card| {
            if card.name_reads.is_empty() {
                return format!("{}:unread", card.slot);
            }
            let variants = card
                .name_reads
                .iter()
                .take(MAX_VARIANT_READS)
                .map(|read| match &read.class {
                    NameClass::Name => format!("name/{}", read.length),
                    NameClass::NotName(why) => format!("not-name:{}/{}", why.code(), read.length),
                    NameClass::Round {
                        position,
                        read: glyph,
                        settled,
                    } => format!("round@{position}:{glyph}>{settled}/{}", read.length),
                })
                .collect::<Vec<_>>()
                .join(",");
            format!("{}:{variants}", card.slot)
        })
        .collect::<Vec<_>>()
        .join(";")
}

/// `1:n0t1l1c1;...`: whether the name settled and the title, the level and the class read, per refused slot.
fn refusal_flags(refused: &[RefusedCard]) -> String {
    refused
        .iter()
        .take(MAX_REFUSED_SLOTS)
        .map(|card| {
            format!(
                "{}:n{}t{}l{}c{}",
                card.slot,
                u8::from(card.name_settled),
                u8::from(card.title_read),
                u8::from(card.level_read),
                u8::from(card.class_read)
            )
        })
        .collect::<Vec<_>>()
        .join(";")
}

/// `1:vukaDao|vukaDae;...`: the raw text of each variant's name read, capped in number and length, with the separators
/// replaced so the list stays parseable. The full tier only.
fn refusal_texts(refused: &[RefusedCard]) -> String {
    refused
        .iter()
        .take(MAX_REFUSED_SLOTS)
        .map(|card| {
            let texts = card
                .name_reads
                .iter()
                .take(MAX_VARIANT_READS)
                .map(|read| {
                    read.text
                        .chars()
                        .take(MAX_READ_TEXT_CHARS)
                        .map(|c| if matches!(c, '|' | ';') { '?' } else { c })
                        .collect::<String>()
                })
                .collect::<Vec<_>>()
                .join("|");
            format!("{}:{texts}", card.slot)
        })
        .collect::<Vec<_>>()
        .join(";")
}

/// Records on the characters `span` the field diagnostic of the refused cards (ARF-07): the frame size, each slot's boxes,
/// the class and length of each variant's name read, and the read flags, in both tiers; and, in the full tier only, each
/// variant's raw read text. Nothing is recorded when no slot was refused. `full` is the tier of the process (`full_tier()`);
/// in production the texts are not even built.
pub fn record_refusal_detail(span: &Span, full: bool, frame: (u32, u32), refused: &[RefusedCard]) {
    if refused.is_empty() {
        return;
    }
    span.record("frame.width", u64::from(frame.0));
    span.record("frame.height", u64::from(frame.1));
    span.record("vision.refusal.boxes", refusal_boxes(refused));
    span.record("vision.refusal.reads", refusal_reads(refused));
    span.record("vision.refusal.flags", refusal_flags(refused));
    if full {
        span.record("d2r.ocr.refused.reads", refusal_texts(refused));
    }
}

/// The span of one call of the OCR engine (`agent.vision.ocr`, ARR-02, ARR-03): a child of the look that asked for it. It
/// declares the staging-only `d2r.ocr.text` and `ocr.line.shapes.all` here, so no other module names them (OBT-10).
pub fn ocr_span() -> Span {
    tracing::info_span!(
        "agent.vision.ocr",
        "ocr.area" = tracing::field::Empty,
        "ocr.area.box" = tracing::field::Empty,
        "ocr.scale" = tracing::field::Empty,
        "ocr.filter" = tracing::field::Empty,
        "ocr.lines" = tracing::field::Empty,
        "ocr.line.boxes" = tracing::field::Empty,
        "ocr.line.heights" = tracing::field::Empty,
        "ocr.line.shapes" = tracing::field::Empty,
        "ocr.line.shapes.all" = tracing::field::Empty,
        "ocr.nearest" = tracing::field::Empty,
        "ocr.words" = tracing::field::Empty,
        "d2r.step.duration_ms" = tracing::field::Empty,
        "d2r.ocr.text" = tracing::field::Empty,
    )
}

/// Records on `span` what only the full tier carries: the shape of every line and the raw text of the lines. `full` is the
/// tier of the process (`full_tier()`); in production nothing is recorded and the values are not even built (`build` is not
/// called).
pub fn record_ocr_full(span: &Span, full: bool, build: impl FnOnce() -> (String, String)) {
    if !full {
        return;
    }
    let (shapes_all, text) = build();
    span.record("ocr.line.shapes.all", shapes_all);
    span.record("d2r.ocr.text", text);
}

/// Records the ids and game data of an observation on `span`: the room, the run, the generated game name and the read's
/// confidence. All four are allowed in both tiers. The span declares the fields as `tracing::field::Empty`.
pub fn record_observation(span: &Span, room: &str, run: u64, game_name: &str, confidence: f64) {
    span.record("d2r.room.id", room);
    span.record("d2r.run.id", run_id(room, run));
    span.record("d2r.game.name", game_name);
    span.record("d2r.ocr.confidence", confidence);
}

/// Records a step's duration on `span` (`d2r.step.duration_ms`, both tiers).
pub fn record_duration(span: &Span, elapsed: Duration) {
    span.record("d2r.step.duration_ms", millis(elapsed));
}

/// Records the names a read gave on `span` as `d2r.ocr.names`, in the full tier only. `full` is the tier of the process
/// (`full_tier()`); in production nothing is recorded and `names` is not even joined.
pub fn record_names<'a>(span: &Span, full: bool, names: impl IntoIterator<Item = &'a str>) {
    if !full {
        return;
    }
    if let Some(value) = names_value(names) {
        span.record("d2r.ocr.names", value);
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use d2rmm_agent_domain::character_screen::{NameClass, NameRead, NotName, RefusedCard};
    use d2rmm_agent_domain::vision::Region;

    use super::{
        characters_span, full_tier, millis, names_value, record_duration, record_names,
        record_observation, record_refusal_detail, refusal_boxes, refusal_flags, refusal_reads,
        refusal_texts, run_id,
    };
    use crate::event_probe::EventProbe;

    fn probe_span() -> (EventProbe, tracing::Span, tracing::subscriber::DefaultGuard) {
        let probe = EventProbe::default();
        let guard = probe.install();
        let span = tracing::info_span!(
            "agent.test",
            "d2r.room.id" = tracing::field::Empty,
            "d2r.run.id" = tracing::field::Empty,
            "d2r.game.name" = tracing::field::Empty,
            "d2r.ocr.confidence" = tracing::field::Empty,
            "d2r.ocr.names" = tracing::field::Empty,
            "d2r.step.duration_ms" = tracing::field::Empty,
        );
        (probe, span, guard)
    }

    fn fields(probe: &EventProbe) -> std::collections::BTreeMap<String, String> {
        probe.spans().remove(0).fields
    }

    #[test]
    fn a_process_without_a_call_runs_the_production_tier() {
        assert!(!full_tier());
    }

    #[test]
    fn the_run_id_is_the_room_and_the_number() {
        assert_eq!(run_id("room-1", 3), "room-1/3");
    }

    #[test]
    fn names_are_joined_in_the_order_read_and_nothing_gives_none() {
        assert_eq!(
            names_value(["Alice", "Bob"]),
            Some("Alice, Bob".to_string())
        );
        assert_eq!(names_value(std::iter::empty()), None);
    }

    #[test]
    fn an_observation_records_the_ids_and_game_data() {
        let (probe, span, _guard) = probe_span();
        record_observation(&span, "room-1", 2, "mmpvphell-12", 0.9);
        let fields = fields(&probe);
        assert_eq!(fields["d2r.room.id"], "\"room-1\"");
        assert_eq!(fields["d2r.run.id"], "\"room-1/2\"");
        assert_eq!(fields["d2r.game.name"], "\"mmpvphell-12\"");
        assert_eq!(fields["d2r.ocr.confidence"], "0.9");
        assert!(!fields.contains_key("d2r.ocr.names"));
    }

    #[test]
    fn names_are_recorded_in_the_full_tier_only() {
        let (probe, span, _guard) = probe_span();
        record_names(&span, false, ["Alice"]);
        assert!(
            !fields(&probe).contains_key("d2r.ocr.names"),
            "production records no name"
        );
        record_names(&span, true, ["Alice", "Bob"]);
        assert_eq!(fields(&probe)["d2r.ocr.names"], "\"Alice, Bob\"");
    }

    #[test]
    fn a_full_tier_read_without_names_records_nothing() {
        let (probe, span, _guard) = probe_span();
        record_names(&span, true, std::iter::empty());
        assert!(!fields(&probe).contains_key("d2r.ocr.names"));
    }

    fn region(x: u32, y: u32, width: u32, height: u32) -> Region {
        Region {
            x,
            y,
            width,
            height,
        }
    }

    fn read(class: NameClass, length: usize, text: &str) -> NameRead {
        NameRead {
            class,
            length,
            text: text.to_string(),
        }
    }

    fn refused_slot_one() -> RefusedCard {
        RefusedCard {
            slot: 1,
            card: region(100, 200, 300, 80),
            name_line: region(110, 210, 150, 20),
            name_reads: vec![
                read(NameClass::Name, 7, "vukaDao"),
                read(
                    NameClass::Round {
                        position: 6,
                        read: 'e',
                        settled: 'o',
                    },
                    7,
                    "vukaDae",
                ),
                read(NameClass::NotName(NotName::BadChar), 7, "vuk4Dao"),
            ],
            name_settled: false,
            title_read: true,
            level_read: true,
            class_read: false,
        }
    }

    fn characters_fields(
        full: bool,
        refused: &[RefusedCard],
    ) -> std::collections::BTreeMap<String, String> {
        let probe = EventProbe::default();
        let _guard = probe.install();
        let span = characters_span();
        record_refusal_detail(&span, full, (1920, 1080), refused);
        drop(span);
        fields(&probe)
    }

    #[test]
    fn a_refused_card_carries_its_boxes_classes_and_flags_in_both_tiers() {
        for full in [false, true] {
            let fields = characters_fields(full, &[refused_slot_one()]);
            assert_eq!(fields["frame.width"], "1920");
            assert_eq!(fields["frame.height"], "1080");
            assert_eq!(
                fields["vision.refusal.boxes"],
                "\"1:c=100,200,300,80/n=110,210,150,20\""
            );
            assert_eq!(
                fields["vision.refusal.reads"],
                "\"1:name/7,round@6:e>o/7,not-name:bad-char/7\""
            );
            assert_eq!(fields["vision.refusal.flags"], "\"1:n0t1l1c0\"");
        }
    }

    #[test]
    fn the_read_texts_ride_in_the_full_tier_only() {
        let production = characters_fields(false, &[refused_slot_one()]);
        assert!(!production.contains_key("d2r.ocr.refused.reads"));
        for (key, value) in &production {
            assert!(
                !value.contains("vuka") && !value.contains("vuk4"),
                "{key} carries a read text in production: {value}"
            );
        }
        let full = characters_fields(true, &[refused_slot_one()]);
        assert_eq!(
            full["d2r.ocr.refused.reads"],
            "\"1:vukaDao|vukaDae|vuk4Dao\""
        );
    }

    #[test]
    fn an_accepted_read_carries_none_of_the_refusal_fields() {
        for full in [false, true] {
            let fields = characters_fields(full, &[]);
            for key in [
                "frame.width",
                "frame.height",
                "vision.refusal.boxes",
                "vision.refusal.reads",
                "vision.refusal.flags",
                "d2r.ocr.refused.reads",
            ] {
                assert!(!fields.contains_key(key), "{key}");
            }
        }
    }

    #[test]
    fn a_name_line_nothing_read_is_unread_and_the_lists_are_bounded() {
        let mut unread = refused_slot_one();
        unread.name_reads.clear();
        assert_eq!(refusal_reads(&[unread]), "1:unread");
        let mut many = refused_slot_one();
        many.name_reads = (0..10)
            .map(|_| read(NameClass::Name, 7, &"x".repeat(100)))
            .collect();
        assert_eq!(refusal_reads(&[many.clone()]).matches("name/7").count(), 6);
        let texts = refusal_texts(&[many]);
        assert_eq!(texts.matches('|').count(), 5);
        assert!(texts.chars().all(|c| c != 'y'));
        assert_eq!(texts.chars().count(), "1:".len() + 6 * 32 + 5);
        let slots: Vec<RefusedCard> = (0..12).map(|_| refused_slot_one()).collect();
        assert_eq!(refusal_flags(&slots).matches(';').count(), 8);
        assert_eq!(refusal_boxes(&slots).matches(';').count(), 8);
        let mut separators = refused_slot_one();
        separators.name_reads = vec![read(NameClass::Name, 3, "a|b;c")];
        assert_eq!(refusal_texts(&[separators]), "1:a?b?c");
    }

    #[test]
    fn a_duration_is_whole_milliseconds_and_saturates() {
        assert_eq!(millis(Duration::from_micros(1_999)), 1);
        assert_eq!(millis(Duration::MAX), i64::MAX);
        let (probe, span, _guard) = probe_span();
        record_duration(&span, Duration::from_millis(42));
        assert_eq!(fields(&probe)["d2r.step.duration_ms"], "42");
    }
}
