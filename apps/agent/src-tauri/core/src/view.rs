//! The one state the core publishes to the agent window (design.md § Data Models). Serialized as camelCase; the window
//! maps it to translated strings with a pure function, so the window holds no rule.

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum PairingView {
    Requesting,
    ShowingCode { code: String, minutes_left: u8 },
    Paused,
    RateLimited,
    Unreachable,
    SaveFailed,
    Paired,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Connectivity {
    Connected,
    Unreachable,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum UpdateView {
    Idle,
    Failed,
    Required,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomView {
    pub game_name: String,
    /// The Party panel showed the masked game name, so the player must click the eye (AGN-04). Cleared by a match.
    pub needs_reveal: bool,
    /// The Party panel showed the expected game name in this run, so the room's observation is sent (AGN-03).
    pub matched: bool,
    /// The API accepted the observation for this run (ARL-03). Sent only when true; the window then says "presence
    /// confirmed" instead of "waiting for the game". A new run or a dropped room clears it (ARL-04).
    #[serde(skip_serializing_if = "is_false")]
    pub confirmed: bool,
    /// The Party panel showed another game's name on two looks in a row after the presence was confirmed (ARL-08). Sent only
    /// when true; the window then says "You are in another game". The name is never in the view. The held name read again
    /// clears it, and so does a new run or a dropped room.
    #[serde(skip_serializing_if = "is_false")]
    pub elsewhere: bool,
    /// The game is not running (agent-rejoin-fix ARJ-08). Sent only when true; the window then says the game is closed, whatever
    /// the run's state, and returns to it when the game runs again.
    #[serde(skip_serializing_if = "is_false")]
    pub game_closed: bool,
}

fn is_false(value: &bool) -> bool {
    !*value
}

/// One card slot that held text but settled no card, and the short code of the field that refused it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RejectedSlot {
    pub slot: u8,
    pub reason: &'static str,
}

/// What the last look at the game window read, for the player to see in the window and nowhere else (CHR-03, NFR-04).
/// Counts, sizes and codes only: never a character name, a line of game text or any pixel.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticsView {
    /// The screen the frame was placed on: `unknown`, `characterSelect`, `inGame` or `automapOpen`.
    pub screen: &'static str,
    pub frame_width: u32,
    pub frame_height: u32,
    /// How many card slots held text.
    pub cards_read: u8,
    /// How many of them settled into a complete card.
    pub cards_settled: u8,
    /// How many popup options were found by their word (0 to 3). A count, never a text.
    pub popup_options_found: u8,
    pub rejected: Vec<RejectedSlot>,
    /// The outcome of the last character post: `not-sent`, `ok` or the kind of the error it carried.
    pub post: &'static str,
}

/// What the last Party look saw, as plain state for the diagnostics (never the text it read, NFR-04, NFR-05).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PartyLookView {
    /// The Party panel was open: its title read as its word.
    pub panel_open: bool,
    /// What the Game Name field showed: `notRead`, `empty`, `masked` or `text`.
    pub field: &'static str,
    /// The field read as the expected game name.
    pub matched: bool,
    /// How the field was read; `None` when it was not.
    pub detail: Option<FieldDetailView>,
}

/// How the Game Name field was read: where, by how many OCR variants and, for another name, the edit operations of the
/// closest variant against the expected name (`[a-z0-9 -]`, `?` for any other character, `far` past a few edits). Never text.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FieldDetailView {
    /// `label`, `labelLine` or `layoutBox`.
    pub source: &'static str,
    pub variants: usize,
    pub diff: Option<String>,
}

/// What the capture itself shows, to tell a wrong geometry from a blank frame (the Windows incident of 2026-11-19). Numbers
/// and booleans only: never a pixel, a text or a name.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureView {
    /// The mean luminance of the frame, 0 to 255.
    pub brightness: u8,
    /// The frame is uniform or near-black.
    pub blank: bool,
    /// The size of the whole game window (title bar and borders included), when the platform can say it.
    pub window_width: Option<u32>,
    pub window_height: Option<u32>,
    /// The last Party look of the held run; `None` before one was made, or without a held room.
    pub party: Option<PartyLookView>,
    /// The capture method of the last usable frame, as its fixed word (`print-window`, `graphics-capture`,
    /// `screen-crop`), or `none` (CAP-07).
    pub method: &'static str,
    /// The usable share of the last looks, a whole percent (CAP-07).
    pub read_rate_percent: u8,
    /// Why there is no frame to read, as a fixed code: `nothing` when the game runs and no method gave a usable frame
    /// (CAP-02). Absent while there is a frame, or while nothing is captured.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<&'static str>,
    /// The frames are usable, no screen was recognised for a full minute and the client size is one no real print or field data
    /// has proved: the window says the resolution is not verified yet (ARR-08). Left out while false.
    #[serde(skip_serializing_if = "is_false")]
    pub resolution_not_verified: bool,
}

/// How long the screen has stayed unrecognised: the instant of the first unrecognised look of the current spell. Pure; the
/// caller passes the clock's instant (ARR-08).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct UnrecognisedSpell {
    since: Option<chrono::DateTime<chrono::Utc>>,
}

impl UnrecognisedSpell {
    /// One look at `now`: a recognised screen ends the spell, an unrecognised one starts it or goes on with it. Returns how long
    /// the spell has lasted (zero for a recognised screen and for the first unrecognised look).
    pub fn look(
        &mut self,
        recognised: bool,
        now: chrono::DateTime<chrono::Utc>,
    ) -> std::time::Duration {
        if recognised {
            self.since = None;
            return std::time::Duration::ZERO;
        }
        let since = *self.since.get_or_insert(now);
        (now - since).to_std().unwrap_or_default()
    }

    /// The game gave no usable frame: there is nothing to say about a screen.
    pub fn reset(&mut self) {
        self.since = None;
    }
}

/// Whether the window says the resolution is not verified yet (ARR-08): the size is not proved but supported, and the screen has
/// stayed unrecognised for `UNRECOGNISED_GRACE_SECONDS`. A proved size says nothing (its failure is a failure), and neither does
/// an unsupported one (the window says that already).
pub fn resolution_not_verified(
    width: u32,
    height: u32,
    unrecognised_for: std::time::Duration,
) -> bool {
    use d2rmm_agent_domain::resolution_status::{
        ResolutionStatus, UNRECOGNISED_GRACE_SECONDS, status,
    };
    status(width, height) == ResolutionStatus::NotProved
        && unrecognised_for >= std::time::Duration::from_secs(UNRECOGNISED_GRACE_SECONDS)
}

/// Why the OS does not hold the hotkey the agent wants: a closed set of codes, never the OS error text (AGS-09).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum HotkeyFailure {
    /// The hotkey manager could not be created, so nothing can register.
    NoManager,
    /// The OS refused the registration (another program holds the combination, or the OS said no).
    Refused,
    /// The combination maps to no OS key.
    Unmapped,
    /// The registration could not be queued on the main thread.
    Dispatch,
}

impl HotkeyFailure {
    /// The reason as the span event and the window spell it.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::NoManager => "no-manager",
            Self::Refused => "refused",
            Self::Unmapped => "unmapped",
            Self::Dispatch => "dispatch",
        }
    }
}

/// The last hotkey event the agent received from the OS: which combination it was, or that it matched none.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum HotkeyPress {
    Accept,
    Unmatched,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentView {
    pub pairing: PairingView,
    pub connectivity: Connectivity,
    pub room: Option<RoomView>,
    pub update: UpdateView,
    /// A ready check is open for the account: the window shows the hotkey that accepts it (RDY-07).
    pub ready_check_open: bool,
    /// The keys that accept a ready check, such as `Ctrl+Shift+A` (RDY-07, AST-01).
    pub hotkey: String,
    /// Why the OS did not let the agent register the hotkey while it wants it (field test of 2026-11-21). A closed set of
    /// codes, no OS text; absent while the hotkey is registered or not wanted.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hotkey_unavailable: Option<HotkeyFailure>,
    /// The last hotkey press the agent received, which proves the OS delivers presses at all; absent until the first one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_press: Option<HotkeyPress>,
    /// The last look at the game window, once the agent has looked at one.
    pub diagnostics: Option<DiagnosticsView>,
    /// What the capture showed in the last look; absent until the first frame.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub capture: Option<CaptureView>,
    /// The version of the remote configuration the agent runs, `0` for the built-in defaults (RCF-08). Left out while it is `0`.
    #[serde(skip_serializing_if = "is_built_in_version")]
    pub config_version: u32,
}

fn is_built_in_version(version: &u32) -> bool {
    *version == 0
}

#[cfg(test)]
mod resolution_tests {
    use std::time::Duration;

    use chrono::{DateTime, TimeZone, Utc};

    use super::{UnrecognisedSpell, resolution_not_verified};

    fn at(seconds: i64) -> DateTime<Utc> {
        Utc.timestamp_opt(1_800_000_000 + seconds, 0)
            .single()
            .expect("a time")
    }

    #[test]
    fn a_menu_size_not_proved_says_so_after_a_full_minute_unrecognised() {
        assert!(!resolution_not_verified(1440, 900, Duration::from_secs(59)));
        assert!(resolution_not_verified(1440, 900, Duration::from_secs(60)));
        assert!(resolution_not_verified(1280, 720, Duration::from_secs(600)));
    }

    #[test]
    fn a_proved_size_and_an_unsupported_size_never_say_it() {
        assert!(!resolution_not_verified(
            1920,
            1080,
            Duration::from_secs(600)
        ));
        assert!(!resolution_not_verified(
            1920,
            1033,
            Duration::from_secs(600)
        ));
        assert!(!resolution_not_verified(
            2560,
            1080,
            Duration::from_secs(600)
        ));
    }

    #[test]
    fn the_spell_counts_from_the_first_unrecognised_look_and_a_recognised_one_ends_it() {
        let mut spell = UnrecognisedSpell::default();
        assert_eq!(spell.look(false, at(0)), Duration::ZERO);
        assert_eq!(spell.look(false, at(30)), Duration::from_secs(30));
        assert_eq!(spell.look(false, at(61)), Duration::from_secs(61));
        assert_eq!(spell.look(true, at(62)), Duration::ZERO, "recognised");
        assert_eq!(spell.look(false, at(70)), Duration::ZERO, "a new spell");
        assert_eq!(spell.look(false, at(75)), Duration::from_secs(5));
    }

    #[test]
    fn no_frame_ends_the_spell_and_a_clock_that_goes_back_counts_nothing() {
        let mut spell = UnrecognisedSpell::default();
        spell.look(false, at(0));
        spell.reset();
        assert_eq!(spell.look(false, at(100)), Duration::ZERO);
        assert_eq!(
            spell.look(false, at(50)),
            Duration::ZERO,
            "an earlier instant"
        );
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{
        AgentView, Connectivity, DiagnosticsView, HotkeyFailure, HotkeyPress, PairingView,
        RejectedSlot, RoomView, UpdateView,
    };

    #[test]
    fn agent_view_serialises_in_camel_case() {
        let view = AgentView {
            pairing: PairingView::ShowingCode {
                code: "123456".to_string(),
                minutes_left: 5,
            },
            connectivity: Connectivity::Connected,
            room: Some(RoomView {
                game_name: "mmbaalh-12".to_string(),
                needs_reveal: true,
                matched: false,
                confirmed: false,
                elsewhere: false,
                game_closed: false,
            }),
            update: UpdateView::Idle,
            ready_check_open: true,
            hotkey: "Ctrl+Shift+A".to_string(),
            hotkey_unavailable: None,
            last_press: None,
            diagnostics: None,
            capture: None,
            config_version: 0,
        };

        assert_eq!(
            serde_json::to_value(&view).expect("the view serializes"),
            json!({
                "pairing": { "showingCode": { "code": "123456", "minutesLeft": 5 } },
                "connectivity": "connected",
                "room": { "gameName": "mmbaalh-12", "needsReveal": true, "matched": false },
                "update": "idle",
                "readyCheckOpen": true,
                "hotkey": "Ctrl+Shift+A",
                "diagnostics": null,
            })
        );
    }

    #[test]
    fn a_confirmed_room_serialises_its_flag_and_an_unconfirmed_one_omits_it() {
        let room = |confirmed| RoomView {
            game_name: "mmbaalh-12".to_string(),
            needs_reveal: false,
            matched: true,
            confirmed,
            elsewhere: false,
            game_closed: false,
        };

        assert_eq!(
            serde_json::to_value(room(true)).expect("the room serializes"),
            json!({ "gameName": "mmbaalh-12", "needsReveal": false, "matched": true, "confirmed": true })
        );
        assert_eq!(
            serde_json::to_value(room(false)).expect("the room serializes"),
            json!({ "gameName": "mmbaalh-12", "needsReveal": false, "matched": true })
        );
    }

    #[test]
    fn an_elsewhere_room_serialises_its_flag_and_never_a_name() {
        let room = |elsewhere| RoomView {
            game_name: "mmbaalh-12".to_string(),
            needs_reveal: false,
            matched: true,
            confirmed: true,
            elsewhere,
            game_closed: false,
        };

        assert_eq!(
            serde_json::to_value(room(true)).expect("the room serializes"),
            json!({ "gameName": "mmbaalh-12", "needsReveal": false, "matched": true, "confirmed": true, "elsewhere": true })
        );
        assert_eq!(
            serde_json::to_value(room(false)).expect("the room serializes"),
            json!({ "gameName": "mmbaalh-12", "needsReveal": false, "matched": true, "confirmed": true })
        );
    }

    #[test]
    fn unit_states_serialise_as_camel_case_names() {
        let view = AgentView {
            pairing: PairingView::RateLimited,
            connectivity: Connectivity::Unreachable,
            room: None,
            update: UpdateView::Required,
            ready_check_open: false,
            hotkey: "Ctrl+Shift+A".to_string(),
            hotkey_unavailable: Some(HotkeyFailure::NoManager),
            last_press: Some(HotkeyPress::Unmatched),
            diagnostics: None,
            capture: None,
            config_version: 0,
        };

        assert_eq!(
            serde_json::to_value(&view).expect("the view serializes"),
            json!({
                "pairing": "rateLimited",
                "connectivity": "unreachable",
                "room": null,
                "update": "required",
                "readyCheckOpen": false,
                "hotkey": "Ctrl+Shift+A",
                "hotkeyUnavailable": "no-manager",
                "lastPress": "unmatched",
                "diagnostics": null,
            })
        );
    }

    #[test]
    fn diagnostics_serialise_as_camel_case_counts_and_codes() {
        let diagnostics = DiagnosticsView {
            screen: "characterSelect",
            frame_width: 1920,
            frame_height: 1080,
            cards_read: 2,
            cards_settled: 1,
            popup_options_found: 2,
            rejected: vec![RejectedSlot {
                slot: 1,
                reason: "name-disagree",
            }],
            post: "not-sent",
        };

        assert_eq!(
            serde_json::to_value(&diagnostics).expect("the diagnostics serialize"),
            json!({
                "screen": "characterSelect",
                "frameWidth": 1920,
                "frameHeight": 1080,
                "cardsRead": 2,
                "cardsSettled": 1,
                "popupOptionsFound": 2,
                "rejected": [{ "slot": 1, "reason": "name-disagree" }],
                "post": "not-sent",
            })
        );
    }
    #[test]
    fn the_capture_serialises_as_numbers_and_codes_and_is_left_out_when_absent() {
        use super::{CaptureView, FieldDetailView, PartyLookView};
        let capture = CaptureView {
            brightness: 42,
            blank: false,
            window_width: Some(1936),
            window_height: None,
            party: Some(PartyLookView {
                panel_open: true,
                field: "text",
                matched: false,
                detail: Some(FieldDetailView {
                    source: "label",
                    variants: 3,
                    diff: Some("sub(l>9)@9".to_string()),
                }),
            }),
            method: "graphics-capture",
            read_rate_percent: 97,
            reason: None,
            resolution_not_verified: false,
        };

        assert_eq!(
            serde_json::to_value(capture).expect("the capture serializes"),
            json!({
                "brightness": 42,
                "blank": false,
                "windowWidth": 1936,
                "windowHeight": null,
                "party": {
                    "panelOpen": true,
                    "field": "text",
                    "matched": false,
                    "detail": { "source": "label", "variants": 3, "diff": "sub(l>9)@9" },
                },
                "method": "graphics-capture",
                "readRatePercent": 97,
            })
        );
    }

    #[test]
    fn the_configuration_version_is_left_out_while_built_in_and_shown_once_it_is_not() {
        let mut view = AgentView {
            pairing: PairingView::Requesting,
            connectivity: Connectivity::Connected,
            room: None,
            update: UpdateView::Idle,
            ready_check_open: false,
            hotkey: "Ctrl+Shift+A".to_string(),
            diagnostics: None,
            capture: None,
            hotkey_unavailable: None,
            last_press: None,
            config_version: 0,
        };
        let built_in = serde_json::to_value(&view).expect("the view serializes");
        assert!(built_in.get("configVersion").is_none());
        view.config_version = 5;
        let configured = serde_json::to_value(&view).expect("the view serializes");
        assert_eq!(configured["configVersion"], 5);
    }
}
