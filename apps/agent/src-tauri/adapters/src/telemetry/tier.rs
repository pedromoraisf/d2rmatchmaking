//! The telemetry tier of the agent (OBT-01, OBT-02, OBT-05; ADR 037). The tier is fixed at compile time by the build
//! channel: `preview` and `staging` builds export the full tier, `production`, no channel and any other value export the
//! production tier. The app crate passes the channel string; nothing here reads the environment.

/// How much detail the agent's spans carry.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TelemetryTier {
    /// Staging and preview builds: names and read text too, every trace sampled.
    Full,
    /// Production builds: ids, game data and timings, never a name or a read text.
    Production,
}

impl TelemetryTier {
    /// The value of the `d2r.telemetry.tier` resource attribute.
    pub fn name(self) -> &'static str {
        match self {
            TelemetryTier::Full => "full",
            TelemetryTier::Production => "production",
        }
    }
}

/// The tier of a build channel. Only `preview` and `staging` are full; a missing or unknown channel is production, so a
/// typo can never widen what leaves the machine (OBT-01).
pub fn tier_of(channel: Option<&str>) -> TelemetryTier {
    match channel {
        Some("preview" | "staging") => TelemetryTier::Full,
        _ => TelemetryTier::Production,
    }
}

/// The sampling ratio of a tier: every trace in the full tier, the production ratio otherwise (OBT-05).
pub fn ratio_of(tier: TelemetryTier, production_ratio: f64) -> f64 {
    match tier {
        TelemetryTier::Full => 1.0,
        TelemetryTier::Production => production_ratio,
    }
}

/// The sampling ratio of a per-frame vision span in the production tier (ATF-07): about one trace in a hundred.
pub const VISION_RATIO: f64 = 0.01;

/// What a span is for, which decides how much of it leaves the machine in production (ATF-06, ADR 037, AD-128).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SpanClass {
    /// The per-frame vision loop (`agent.vision.*`): thousands an hour while the game is open.
    Vision,
    /// A step of a room's journey: assignment, ready check, stream, observation, run confirmation, pairing.
    RoomPath,
    /// Everything else: heartbeats, configuration, update checks, chat posts, and any name not listed.
    Other,
}

/// The prefix of the vision spans.
const VISION_PREFIX: &str = "agent.vision.";
/// The prefix of the run spans (`agent.run.confirm`, `agent.run.elsewhere`, `agent.run.returned`).
const RUN_PREFIX: &str = "agent.run.";
/// The room-path spans by exact name. Deny by default: a new span is `Other` until it is added here.
pub const ROOM_PATH_SPANS: [&str; 12] = [
    "agent.assignment.dropped",
    "agent.pairing.claim",
    "agent.stream.connect",
    "agent.observation.post",
    "agent.other_game.post",
    "agent.http.assignment",
    "agent.http.ready_check",
    "agent.http.my_ready_check",
    "agent.http.observation",
    "agent.http.stream",
    "agent.http.claim",
    "agent.http.request_code",
];
/// The spans that are neither: named so a test can tell a span that was classified from one that was forgotten (T4).
pub const OTHER_SPANS: [&str; 7] = [
    "agent.heartbeat",
    "agent.http.heartbeat",
    "agent.http.characters",
    "agent.http.config",
    "agent.config.fetch",
    "agent.update.check",
    "agent.chat.post",
];

/// The class of a span name. `agent.vision` alone, a name that only contains a listed word, and an empty name are `Other`.
pub fn class_of(name: &str) -> SpanClass {
    if name.len() > VISION_PREFIX.len() && name.starts_with(VISION_PREFIX) {
        SpanClass::Vision
    } else if (name.len() > RUN_PREFIX.len() && name.starts_with(RUN_PREFIX))
        || ROOM_PATH_SPANS.contains(&name)
    {
        SpanClass::RoomPath
    } else {
        SpanClass::Other
    }
}

/// The ratio at which a root span called `name` is exported (ATF-06 to ATF-09). Pure: no clock, no I/O, no environment.
/// The full tier exports every span; production exports vision spans at `VISION_RATIO`, room-path spans at
/// `production_ratio` and nothing else (0.0).
pub fn span_ratio(tier: TelemetryTier, name: &str, production_ratio: f64) -> f64 {
    class_ratio(tier, class_of(name), production_ratio)
}

/// [`span_ratio`] for a class already known.
pub fn class_ratio(tier: TelemetryTier, class: SpanClass, production_ratio: f64) -> f64 {
    match (tier, class) {
        (TelemetryTier::Full, _) => 1.0,
        (TelemetryTier::Production, SpanClass::Vision) => VISION_RATIO,
        (TelemetryTier::Production, SpanClass::RoomPath) => production_ratio,
        (TelemetryTier::Production, SpanClass::Other) => 0.0,
    }
}

#[cfg(test)]
mod tests {
    use super::{
        OTHER_SPANS, ROOM_PATH_SPANS, SpanClass, TelemetryTier, VISION_RATIO, class_of, ratio_of,
        span_ratio, tier_of,
    };

    #[test]
    fn preview_and_staging_are_full() {
        assert_eq!(tier_of(Some("preview")), TelemetryTier::Full);
        assert_eq!(tier_of(Some("staging")), TelemetryTier::Full);
    }

    #[test]
    fn production_none_and_unknown_channels_are_production() {
        for channel in [
            Some("production"),
            None,
            Some(""),
            Some("Staging"),
            Some("staging "),
            Some("full"),
            Some("development"),
        ] {
            assert_eq!(tier_of(channel), TelemetryTier::Production, "{channel:?}");
        }
    }

    #[test]
    fn the_tier_names_are_the_resource_values() {
        assert_eq!(TelemetryTier::Full.name(), "full");
        assert_eq!(TelemetryTier::Production.name(), "production");
    }

    #[test]
    fn the_full_tier_samples_everything_and_production_keeps_its_ratio() {
        assert_eq!(ratio_of(TelemetryTier::Full, 0.1), 1.0);
        assert_eq!(ratio_of(TelemetryTier::Production, 0.1), 0.1);
    }

    #[test]
    fn every_room_path_name_is_room_path_and_every_other_name_is_other() {
        for name in ROOM_PATH_SPANS {
            assert_eq!(class_of(name), SpanClass::RoomPath, "{name}");
        }
        for name in OTHER_SPANS {
            assert_eq!(class_of(name), SpanClass::Other, "{name}");
        }
        for name in [
            "agent.run.confirm",
            "agent.run.elsewhere",
            "agent.run.returned",
            "agent.run.confirmed",
        ] {
            assert_eq!(class_of(name), SpanClass::RoomPath, "{name}");
        }
    }

    #[test]
    fn the_vision_prefix_needs_a_suffix_and_the_exact_prefix() {
        for name in [
            "agent.vision.read",
            "agent.vision.capture",
            "agent.vision.read-chat",
            "agent.vision.x",
        ] {
            assert_eq!(class_of(name), SpanClass::Vision, "{name}");
        }
        for name in [
            "agent.vision",
            "agent.vision.",
            "agent.visions.read",
            "agent.vision-read",
            "x.agent.vision.read",
            "vision.read",
            "agent.run.",
            "agent.run",
            "",
        ] {
            assert_eq!(class_of(name), SpanClass::Other, "{name:?}");
        }
    }

    #[test]
    fn a_name_that_only_contains_a_listed_word_is_other() {
        for name in [
            "agent.heartbeat.extra",
            "agent.http.assignment.extra",
            "xagent.http.stream",
            "agent.HTTP.stream",
            "agent.observation.post ",
            "agent.http.heartbeat2",
            "agent.runs.confirm",
        ] {
            assert_eq!(class_of(name), SpanClass::Other, "{name:?}");
        }
    }

    #[test]
    fn production_exports_vision_at_one_percent_the_room_path_at_its_ratio_and_nothing_else() {
        assert_eq!(VISION_RATIO, 0.01);
        let production = TelemetryTier::Production;
        assert_eq!(span_ratio(production, "agent.vision.read", 0.1), 0.01);
        assert_eq!(span_ratio(production, "agent.vision.read", 1.0), 0.01);
        assert_eq!(span_ratio(production, "agent.run.confirm", 0.1), 0.1);
        assert_eq!(span_ratio(production, "agent.http.observation", 0.25), 0.25);
        assert_eq!(span_ratio(production, "agent.run.confirm", 0.0), 0.0);
        assert_eq!(span_ratio(production, "agent.run.confirm", 1.0), 1.0);
        for name in ["agent.heartbeat", "agent.config.fetch", "agent.unknown", ""] {
            assert_eq!(span_ratio(production, name, 1.0), 0.0, "{name:?}");
        }
    }

    #[test]
    fn the_full_tier_exports_every_span_at_one() {
        for name in [
            "agent.vision.read",
            "agent.run.confirm",
            "agent.heartbeat",
            "agent.unknown",
            "",
        ] {
            assert_eq!(span_ratio(TelemetryTier::Full, name, 0.1), 1.0, "{name:?}");
            assert_eq!(span_ratio(TelemetryTier::Full, name, 0.0), 1.0, "{name:?}");
        }
    }

    #[test]
    fn no_channel_and_an_unknown_channel_decide_like_production() {
        for channel in [
            None,
            Some(""),
            Some("Staging"),
            Some("prod"),
            Some("stagin"),
        ] {
            let tier = tier_of(channel);
            assert_eq!(
                span_ratio(tier, "agent.vision.read", 0.1),
                0.01,
                "{channel:?}"
            );
            assert_eq!(span_ratio(tier, "agent.heartbeat", 0.1), 0.0, "{channel:?}");
        }
        for channel in ["preview", "staging"] {
            assert_eq!(
                span_ratio(tier_of(Some(channel)), "agent.heartbeat", 0.1),
                1.0
            );
        }
    }
}
