//! The screen loop (design.md § Agent; CHR-01 to CHR-06). Once a second the agent asks whether the player has consented and
//! whether the game runs; only then does it capture the game window in memory, read the screen the frame shows and, on the
//! character selection screen, send the complete cards it read. Nothing captured leaves the process (ADR 010, NFR-04). The
//! screen is shared with the heartbeat, which beats at once when it changes (CHR-04, CHR-05).

use std::sync::Arc;
use std::time::Duration;

use d2rmm_agent_domain::capture_cascade::CascadeParams;
use d2rmm_agent_domain::character_screen::Rejection;
use d2rmm_agent_domain::characters::{Card, reconcile_names};
use d2rmm_agent_domain::frame_content::{FrameContent, summarize};
use d2rmm_agent_domain::game_search::GameSearchReading;
use d2rmm_agent_domain::language::LanguagePack;
use d2rmm_agent_domain::presence::game_running;
use d2rmm_agent_domain::remote_config::Effective;

use crate::automap_name;
use crate::chat_post;
use crate::chat_step;
use crate::detail;
use crate::device_state::DeviceState;
use crate::elsewhere;
use crate::game_search_reader::GameSearchReader;
use crate::messages::{CaptureReport, FrameReading, Screen};
use crate::party::{self, PartyLook, PartyPorts};
use crate::ports::{
    ApiError, ApiGateway, CaptureStatus, ConsentStore, FrameReader, FrameSource, ProcessSource,
    Rgba, TokenStore,
};
use crate::view::{
    CaptureView, DiagnosticsView, FieldDetailView, PartyLookView, RejectedSlot,
    resolution_not_verified,
};

/// The interval between two looks at the game (CHR-03: at most once per second).
pub const TICK: Duration = Duration::from_secs(1);

/// The time to the next look: the configured interval, never under `TICK` (CHR-03, RCF-09).
pub fn look_interval(configured_ms: u32) -> Duration {
    Duration::from_millis(u64::from(configured_ms)).max(TICK)
}

/// The ports the screen loop uses (AHM-17): five trait objects and the gateway, and the Party step's group (AGN-01).
pub struct ScreenPorts<G> {
    pub gateway: Arc<G>,
    pub tokens: Arc<dyn TokenStore + Send + Sync>,
    pub processes: Arc<dyn ProcessSource + Send + Sync>,
    pub frames: Arc<dyn FrameSource + Send + Sync>,
    pub reader: Arc<dyn FrameReader + Send + Sync>,
    /// Reads the game-search screen on a frame the reader left `Unknown` (game-search-reading). `None` while nothing uses it:
    /// the agent sends nothing of this reading before F4's opt-in (ADR 040), so the production agent does not run it.
    pub game_search: Option<Arc<GameSearchReader>>,
    pub consent: Arc<dyn ConsentStore + Send + Sync>,
    pub party: PartyPorts<G>,
}

/// Looks at the game for the life of the agent, one tick at a time.
pub async fn run<G: ApiGateway + Send + Sync + 'static>(
    device: Arc<DeviceState>,
    ports: ScreenPorts<G>,
) {
    let mut posted = None;
    loop {
        // The configuration in force at this look (RCF-08): the cascade's numbers and the time to the next look.
        let cadence = device.config.borrow().cadence;
        ports.frames.configure(CascadeParams {
            demote_after: cadence.demote_after,
            probe_every: cadence.probe_every,
            rate_window: cadence.rate_window as usize,
        });
        tick(&device, &ports, &mut posted).await;
        tokio::time::sleep(look_interval(cadence.look_interval_ms)).await;
    }
}

/// One look at the game. `posted` is the card set the API last accepted; cards are sent only when the set differs from it.
pub async fn tick<G: ApiGateway + Send + Sync>(
    device: &DeviceState,
    ports: &ScreenPorts<G>,
    posted: &mut Option<Vec<Card>>,
) {
    // One process snapshot per look: the capture and the window's room line read the same answer (agent-rejoin-fix ARJ-08).
    let running = game_running(&ports.processes.names());
    device.set_game_running(running);
    let Some(frame) = capture(ports, running) else {
        detail::set_look_failed(false);
        device.hub.end_unrecognised_spell();
        show_nothing_read(device);
        let status = ports.frames.status();
        device.set_capture_report(report_of(status));
        // The window's size is looked up only when the game runs and gave nothing to read: not once a second while it is gone.
        let window = if status.unusable {
            ports.frames.window_size()
        } else {
            None
        };
        device.hub.set_capture(unseen_capture(status, window));
        return;
    };
    let status = ports.frames.status();
    // A source that already measured the frame (the `Capturer` does, to accept it) hands the measure over: it is taken once.
    let content = status.content.unwrap_or_else(|| summarize(&frame.pixels));
    device.set_capture_report(report_of(status));
    if content.blank {
        // A blank frame is never read: no OCR call is made for it, and the Party step does not see it (CAP-02, NFR-02).
        device.hub.end_unrecognised_spell();
        show_nothing_read(device);
        device.hub.set_capture(CaptureView {
            reason: Some(NOTHING_SEEN),
            ..capture_of(
                content,
                ports.frames.window_size(),
                None,
                ports.frames.status(),
            )
        });
        return;
    }
    let frame = Arc::new(frame);
    let config = device.config.borrow().clone();
    let reading = read_screen(ports, &frame, config.clone()).await;
    device.set_screen(reading.screen);
    // The window says a resolution no real print has proved is not verified yet once nothing was recognised for a minute (ARR-08).
    let unrecognised_for = device.hub.note_screen(
        reading.screen != Screen::Unknown,
        ports.party.read.clock.now_utc(),
    );
    let not_verified = resolution_not_verified(frame.width, frame.height, unrecognised_for);
    device.hold_game_search(game_search_of(ports, &frame, reading.screen, config.clone()).await);
    party::look(device, &ports.party, Arc::clone(&frame)).await;
    // Once the presence is confirmed, the Party panel is read again to tell a player who left for another game (ARL-08).
    elsewhere::look(device, &ports.party, Arc::clone(&frame)).await;
    // The automap's name line and the chat's joined and left lines (game-name-reading), at most once a tick like the Party step.
    automap_name::look(device, &ports.party, Arc::clone(&frame)).await;
    let chat_events = chat_step::look_named(device, &ports.party, Arc::clone(&frame)).await;
    chat_post::post(device, &ports.party.read, chat_events).await;
    device.hub.set_capture(CaptureView {
        resolution_not_verified: not_verified,
        ..capture_of(
            content,
            ports.frames.window_size(),
            device
                .party_look_describes_screen()
                .then(|| device.with_party(|progress| progress.last_look()))
                .flatten(),
            status,
        )
    });
    let mut diagnostics = diagnostics_of(&reading, &frame, previous_post(device));
    let FrameReading {
        screen: Screen::CharacterSelect,
        cards,
        ..
    } = reading
    else {
        device.hub.set_diagnostics(diagnostics);
        return;
    };
    // A name the screen misread (I, l and 1 are one glyph to it) keeps the spelling the account already has (CHR-10).
    let cards = in_name_order(reconcile_names(cards, posted.as_deref().unwrap_or(&[])));
    // The API takes 1 to 24 cards; an empty reading sends nothing, and a set the API already has is not sent again.
    if cards.is_empty() || posted.as_ref() == Some(&cards) || !device.api_allowed() {
        device.hub.set_diagnostics(diagnostics);
        return;
    }
    let Some(token) = ports.tokens.load() else {
        device.hub.set_diagnostics(diagnostics);
        return;
    };
    let answer = ports.gateway.post_characters(&token, &cards).await;
    diagnostics.post = match &answer {
        Ok(()) => POST_OK,
        Err(error) => error_kind(error),
    };
    device.hub.set_diagnostics(diagnostics);
    match answer {
        Ok(()) => *posted = Some(cards),
        Err(error @ (ApiError::Unauthorized | ApiError::UpgradeRequired)) => {
            device.handle_api_error(&error, ports.tokens.as_ref());
        }
        // Any other failure keeps the set unsent, so the next tick sends it again.
        Err(_) => {}
    }
}

/// A look that read nothing: the screen is reported as `Unknown` and the diagnostics say the same, with no cards from an
/// earlier frame. One value feeds the heartbeat and the window, so they never disagree (ARL-06, CHR-04).
fn show_nothing_read(device: &DeviceState) {
    device.hold_game_search(None);
    device.set_screen(Screen::Unknown);
    if let Some(shown) = device.hub.snapshot().diagnostics {
        device.hub.set_diagnostics(DiagnosticsView {
            screen: screen_code(Screen::Unknown),
            cards_read: 0,
            cards_settled: 0,
            popup_options_found: 0,
            rejected: Vec::new(),
            ..shown
        });
    }
}

const POST_NOT_SENT: &str = "not-sent";
const POST_OK: &str = "ok";

/// The outcome of the last post, kept while no new post is made.
fn previous_post(device: &DeviceState) -> &'static str {
    device
        .hub
        .snapshot()
        .diagnostics
        .map_or(POST_NOT_SENT, |diagnostics| diagnostics.post)
}

/// The kind of an error, as a short code. No status line, body, header or URL: `ApiError` carries none.
fn error_kind(error: &ApiError) -> &'static str {
    match error {
        ApiError::Unauthorized => "unauthorized",
        ApiError::UpgradeRequired => "upgrade-required",
        ApiError::RateLimited { .. } => "rate-limited",
        ApiError::Gone => "gone",
        ApiError::Pending => "pending",
        ApiError::Server => "server",
        ApiError::Network => "network",
        ApiError::Invalid => "invalid",
        ApiError::CheckEnded => "check-ended",
    }
}

fn screen_code(screen: Screen) -> &'static str {
    match screen {
        Screen::Unknown => "unknown",
        Screen::CharacterSelect => "characterSelect",
        Screen::InGame => "inGame",
        Screen::AutomapOpen => "automapOpen",
    }
}

/// What the window shows of one read: counts, the frame size and reason codes, never a name or a line of text.
fn diagnostics_of(reading: &FrameReading, frame: &Rgba, post: &'static str) -> DiagnosticsView {
    DiagnosticsView {
        screen: screen_code(reading.screen),
        frame_width: frame.width,
        frame_height: frame.height,
        cards_read: reading.slots_read,
        cards_settled: u8::try_from(reading.cards.len()).unwrap_or(u8::MAX),
        popup_options_found: reading.popup_options,
        rejected: reading
            .rejected
            .iter()
            .map(|rejection| RejectedSlot {
                slot: rejection.slot,
                reason: rejection.reason.code(),
            })
            .collect(),
        post,
    }
}

/// What the capture itself shows: the frame's brightness, the window's size and the last Party look. Numbers and booleans.
fn capture_of(
    content: FrameContent,
    window: Option<(u32, u32)>,
    party: Option<PartyLook>,
    status: CaptureStatus,
) -> CaptureView {
    CaptureView {
        method: method_word(status),
        read_rate_percent: status.read_rate_percent,
        reason: None,
        resolution_not_verified: false,
        brightness: content.brightness,
        blank: content.blank,
        window_width: window.map(|(width, _)| width),
        window_height: window.map(|(_, height)| height),
        party: party.map(|look| PartyLookView {
            panel_open: look.panel_open,
            field: look.field.code(),
            matched: look.matched,
            detail: look.detail.map(|detail| FieldDetailView {
                source: detail.source,
                variants: detail.variants,
                diff: detail.diff,
            }),
        }),
    }
}

/// What the window shows when a look gave no frame: no brightness, the capture's status, and `nothing` as the reason when the
/// game runs and no method gave a usable frame (CAP-02). A look that was not allowed shows no reason.
fn unseen_capture(status: CaptureStatus, window: Option<(u32, u32)>) -> CaptureView {
    CaptureView {
        brightness: 0,
        blank: status.unusable,
        window_width: window.map(|(width, _)| width),
        window_height: window.map(|(_, height)| height),
        party: None,
        method: method_word(status),
        read_rate_percent: status.read_rate_percent,
        reason: status.unusable.then_some(NOTHING_SEEN),
        resolution_not_verified: false,
    }
}

/// The reason code of a look that gave no usable frame while the game ran.
const NOTHING_SEEN: &str = "nothing";

/// What the heartbeat reports of a capture status (CAP-07).
fn report_of(status: CaptureStatus) -> CaptureReport {
    CaptureReport {
        method: status.method,
        read_rate_percent: status.read_rate_percent,
    }
}

fn method_word(status: CaptureStatus) -> &'static str {
    status.method.map_or("none", |method| method.word())
}

/// The game window's frame, when the player has consented, the game runs and a frame came. `None` otherwise: in each case
/// nothing is captured past the check that failed (CHR-01, CHR-02, CHR-03).
fn capture<G>(ports: &ScreenPorts<G>, running: bool) -> Option<Rgba> {
    if !ports.consent.load() || !running {
        // No capture session stays open without consent or a game (CAP-05).
        ports.frames.release();
        return None;
    }
    ports.frames.capture()
}

/// What the game-search reader makes of a frame the screen reader left `Unknown`; nothing for any other screen, so the screens
/// the reader knows cost no call more (GSR-09). The OCR runs on a blocking thread like the other reads.
async fn game_search_of<G>(
    ports: &ScreenPorts<G>,
    frame: &Arc<Rgba>,
    screen: Screen,
    config: Effective,
) -> Option<GameSearchReading> {
    if screen != Screen::Unknown {
        return None;
    }
    let reader = Arc::clone(ports.game_search.as_ref()?);
    let frame = Arc::clone(frame);
    tokio::task::spawn_blocking(move || reader.read_with(&frame, &config))
        .await
        .ok()
        .flatten()
}

/// What the frame shows: its screen, and its cards on the character selection screen. The OCR runs on a blocking thread, as
/// the Party step's does, so a read never holds the async worker. The reader reads the card regions only for the selection
/// screen (`domain::character_screen::read_screen`). A reader that panics shows nothing (`Unknown`).
async fn read_screen<G>(
    ports: &ScreenPorts<G>,
    frame: &Arc<Rgba>,
    config: Effective,
) -> FrameReading {
    let span = detail::characters_span();
    let started = std::time::Instant::now();
    let reader = Arc::clone(&ports.reader);
    let frame_height = frame.height;
    let frame_width = frame.width;
    let frame = Arc::clone(frame);
    let reading = tokio::task::spawn_blocking(move || reader.read_with(&frame, &config))
        .await
        .unwrap_or_else(|_| FrameReading::without_cards(Screen::Unknown));
    // The sampler keeps the looks that follow a failed one (ARR-05).
    detail::set_look_failed(look_failed(&reading));
    span.record("screen", tracing::field::debug(&reading.screen));
    span.record("cards", reading.cards.len());
    // The decision (ARR-03): the language packs the reader holds, why a card was refused, and the scale the layout guessed.
    span.record("vision.lang", language_tags(&ports.party.language));
    if let Some(refusal) = refusal_class(&reading.rejected) {
        span.record("vision.refusal", refusal);
    }
    if let Some(slots) = refusal_slots(&reading.rejected) {
        span.record("vision.refusal.slots", slots);
    }
    // A slot the known cards later settled is no longer refused: only the slots still in `rejected` are described.
    let still_refused: Vec<_> = reading
        .refused
        .iter()
        .filter(|card| reading.rejected.iter().any(|r| r.slot == card.slot))
        .cloned()
        .collect();
    detail::record_refusal_detail(
        &span,
        detail::full_tier(),
        (frame_width, frame_height),
        &still_refused,
    );
    span.record("ui.scale.guess", ui_scale_guess(frame_height));
    detail::record_duration(&span, started.elapsed());
    // The names on the selection screen: the full tier only (OBT-06).
    detail::record_names(
        &span,
        detail::full_tier(),
        reading.cards.iter().map(Card::name),
    );
    reading
}

/// Whether a reading is a failed look (ARR-05): the screen is unknown, or a card slot was refused.
fn look_failed(reading: &FrameReading) -> bool {
    reading.screen == Screen::Unknown || !reading.rejected.is_empty()
}

/// The reference client height the layout's scale is measured against (`layout.rs`: boxes resolve by `height / 1033`).
const LAYOUT_REFERENCE_HEIGHT: f64 = 1033.0;

/// The scale the layout guesses for a frame `height` px high: `height / 1033`, to three decimals (ARR-03).
fn ui_scale_guess(height: u32) -> f64 {
    (f64::from(height) / LAYOUT_REFERENCE_HEIGHT * 1000.0).round() / 1000.0
}

/// The language tags of the pack the reader holds and of its fallback, comma-separated (`en`, `en,pt-BR`): the packs it tried,
/// not the one that matched. A fixed set of tags, never a text read from the screen.
fn language_tags(pack: &LanguagePack) -> String {
    let mut tags = vec![pack.tag()];
    if let Some(fallback) = pack.fallback() {
        tags.push(fallback.tag());
    }
    tags.join(",")
}

/// The reasons a card slot was refused, each once and in alphabetical order, comma-separated (`level-unread,name-unread`); the
/// codes `ocr-variations` prints. `None` when no slot was refused.
fn refusal_class(rejected: &[Rejection]) -> Option<String> {
    let mut codes: Vec<&str> = rejected
        .iter()
        .map(|rejection| rejection.reason.code())
        .collect();
    codes.sort_unstable();
    codes.dedup();
    (!codes.is_empty()).then(|| codes.join(","))
}

/// The refused slots with the reason of each, `slot:code` in slot order (`0:level-unread,1:class-unread`): a slot is one digit
/// and a code one of `RejectReason::code`, never a text of the game (CLB-02). `None` when no slot was refused.
fn refusal_slots(rejected: &[Rejection]) -> Option<String> {
    let mut slots: Vec<(u8, &str)> = rejected
        .iter()
        .map(|rejection| (rejection.slot, rejection.reason.code()))
        .collect();
    slots.sort_unstable();
    let pairs: Vec<String> = slots
        .iter()
        .map(|(slot, code)| format!("{slot}:{code}"))
        .collect();
    (!pairs.is_empty()).then(|| pairs.join(","))
}

fn in_name_order(mut cards: Vec<Card>) -> Vec<Card> {
    cards.sort_by(|left, right| left.name().cmp(right.name()));
    cards
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;
    use std::sync::Mutex;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

    use d2rmm_agent_domain::capture_cascade::CaptureMethod;
    use d2rmm_agent_domain::characters::{Card, Class, Mode, Title};

    use d2rmm_agent_domain::character_screen::{RejectReason, Rejection};

    use super::{ScreenPorts, capture_of, game_search_of, show_nothing_read, tick, unseen_capture};
    use crate::device_state::DeviceState;
    use crate::fakes::{Call, FakeApiGateway, MemoryTokens, NoText, NullSink};
    use crate::game_search_reader::GameSearchReader;
    use crate::groups::ReadPorts;
    use crate::messages::{CaptureReport, FrameReading, Screen};
    use crate::party::{FieldDetail, FieldState, PartyLook, PartyPorts};
    use crate::ports::{
        ApiError, CaptureStatus, ConsentStore, FrameReader, FrameSource, PausedWallClock,
        ProcessSource, ReadError, Rgba, SequentialIds, StoreError, TextReader, TokenStore,
    };
    use crate::secret::Secret;
    use crate::view::{CaptureView, DiagnosticsView, FieldDetailView, PartyLookView, RejectedSlot};
    use d2rmm_agent_domain::frame_content::summarize;
    use d2rmm_agent_domain::language::LanguagePack;
    use d2rmm_agent_domain::room_assignment::{Assignment, GameName, RoomId};
    use d2rmm_agent_domain::vision::{ReadText, Region};

    const TOKEN: &str = "d2rmm_a_0123456789abcdefghijklmnopqrstuvwxyzABCDE";

    /// A frame source that counts every capture; it holds a frame or none (a minimized window).
    struct Frames {
        frame: Option<Rgba>,
        captures: AtomicUsize,
    }

    impl FrameSource for Frames {
        fn capture(&self) -> Option<Rgba> {
            self.captures.fetch_add(1, Ordering::SeqCst);
            self.frame.clone()
        }
    }

    /// A reader that answers one reading and counts the frames it read.
    struct Reader {
        reading: Mutex<FrameReading>,
        reads: AtomicUsize,
        /// The tracking padding of the configuration each look passed down (`read_with`).
        pads: Mutex<Vec<u32>>,
    }

    impl FrameReader for Reader {
        fn read(&self, _frame: &Rgba) -> FrameReading {
            self.reads.fetch_add(1, Ordering::SeqCst);
            self.reading.lock().expect("the reading lock").clone()
        }

        fn read_with(&self, frame: &Rgba, config: &super::Effective) -> FrameReading {
            self.pads
                .lock()
                .expect("the pads lock")
                .push(config.thresholds.track_pad);
            self.read(frame)
        }
    }

    /// The consent flag, held in memory.
    struct Consent(AtomicBool);

    impl ConsentStore for Consent {
        fn load(&self) -> bool {
            self.0.load(Ordering::SeqCst)
        }

        fn save(&self, consent: bool) -> Result<(), StoreError> {
            self.0.store(consent, Ordering::SeqCst);
            Ok(())
        }
    }

    /// A process snapshot: the game runs, or it does not.
    struct Processes {
        game: bool,
    }

    impl ProcessSource for Processes {
        fn names(&self) -> Vec<String> {
            if self.game {
                vec!["D2R.exe".to_string()]
            } else {
                Vec::new()
            }
        }
    }

    struct Rig {
        device: DeviceState,
        ports: ScreenPorts<FakeApiGateway>,
        gateway: Arc<FakeApiGateway>,
        frames: Arc<Frames>,
        reader: Arc<Reader>,
        consent: Arc<Consent>,
        tokens: Arc<MemoryTokens>,
    }

    fn card(name: &str) -> Card {
        Card::new(
            name,
            Class::Sorceress,
            85,
            Mode::Softcore,
            Some(Title::Lord),
        )
        .expect("the card builds")
    }

    fn rig(consent: bool, game: bool, frame: Option<Rgba>, reading: FrameReading) -> Rig {
        let gateway = Arc::new(FakeApiGateway::new());
        let tokens = Arc::new(MemoryTokens::default());
        tokens
            .save(&Secret::new(TOKEN))
            .expect("the memory store accepts a write");
        let device = DeviceState::new(Arc::new(NullSink));
        device.set_paired(true);
        let frames = Arc::new(Frames {
            frame,
            captures: AtomicUsize::new(0),
        });
        let reader = Arc::new(Reader {
            reading: Mutex::new(reading),
            reads: AtomicUsize::new(0),
            pads: Mutex::new(Vec::new()),
        });
        let consent = Arc::new(Consent(AtomicBool::new(consent)));
        let ports = ScreenPorts {
            game_search: None,
            gateway: Arc::clone(&gateway),
            tokens: Arc::clone(&tokens) as Arc<dyn TokenStore + Send + Sync>,
            processes: Arc::new(Processes { game }),
            frames: Arc::clone(&frames) as Arc<dyn FrameSource + Send + Sync>,
            reader: Arc::clone(&reader) as Arc<dyn FrameReader + Send + Sync>,
            consent: Arc::clone(&consent) as Arc<dyn ConsentStore + Send + Sync>,
            party: PartyPorts {
                read: ReadPorts {
                    reader: Arc::new(NoText),
                    ids: Arc::new(SequentialIds::new()),
                    clock: Arc::new(PausedWallClock::starting_at(
                        "2026-11-10T10:00:00Z".parse().expect("a valid instant"),
                    )),
                    gateway: Arc::clone(&gateway),
                    tokens: Arc::clone(&tokens) as Arc<dyn TokenStore + Send + Sync>,
                },
                language: Arc::new(LanguagePack::english()),
            },
        };
        Rig {
            device,
            ports,
            gateway,
            frames,
            reader,
            consent,
            tokens,
        }
    }

    /// A frame with something drawn on it. It says it is 1920×1080 and holds a few hundred drawn pixels: the fake reader
    /// never looks at them, and `summarize` samples them, so the frame is neither blank nor eight megabytes.
    fn frame() -> Option<Rgba> {
        let mut pixels = Vec::new();
        for at in 0..512_u32 {
            let value = u8::try_from(40 + at % 150).expect("a byte");
            pixels.extend_from_slice(&[value, value, value, 255]);
        }
        Some(Rgba {
            width: 1920,
            height: 1080,
            pixels,
        })
    }

    /// A frame with no pixels drawn: a blank capture.
    fn blank_frame() -> Option<Rgba> {
        Some(Rgba {
            width: 1920,
            height: 1080,
            pixels: vec![0; 2048],
        })
    }

    fn selecting(cards: Vec<Card>) -> FrameReading {
        FrameReading {
            screen: Screen::CharacterSelect,
            refused: Vec::new(),
            slots_read: u8::try_from(cards.len()).expect("a few cards"),
            popup_options: 0,
            rejected: Vec::new(),
            cards,
        }
    }

    fn posts(gateway: &FakeApiGateway) -> Vec<Call> {
        gateway
            .calls()
            .into_iter()
            .filter(|call| matches!(call, Call::PostCharacters { .. }))
            .collect()
    }

    async fn look(rig: &Rig, posted: &mut Option<Vec<Card>>) {
        tick(&rig.device, &rig.ports, posted).await;
    }

    #[tokio::test]
    async fn a_look_with_no_game_marks_the_confirmed_room_closed_and_a_look_with_the_game_does_not()
    {
        // agent-rejoin-fix ARJ-08: the window must not say "you are in" while D2R.exe does not run.
        for (game, closed) in [(false, true), (true, false)] {
            let rig = rig(true, game, frame(), selecting(vec![card("Sorc")]));
            let held = assignment();
            rig.device.replace_assignment(Some(held.clone()));
            rig.device.confirm_run(held.room.as_str(), held.run);

            look(&rig, &mut None).await;

            let room = rig.device.hub.snapshot().room.expect("the room is held");
            assert!(room.confirmed, "the run stays confirmed (game {game})");
            assert_eq!(room.game_closed, closed, "game running: {game}");
        }
    }

    #[tokio::test]
    async fn without_consent_nothing_is_captured_or_read_and_the_screen_is_unknown() {
        let rig = rig(false, true, frame(), selecting(vec![card("Sorc")]));
        rig.device.set_screen(Screen::CharacterSelect);

        look(&rig, &mut None).await;

        assert_eq!(
            rig.frames.captures.load(Ordering::SeqCst),
            0,
            "no capture without consent"
        );
        assert_eq!(
            rig.reader.reads.load(Ordering::SeqCst),
            0,
            "no read without consent"
        );
        assert_eq!(rig.device.screen.borrow().clone(), Screen::Unknown);
        assert!(
            rig.gateway.calls().is_empty(),
            "nothing is sent without consent"
        );
    }

    #[tokio::test]
    async fn consent_reads_the_character_select_screen_and_posts_its_cards_once() {
        let rig = rig(true, true, frame(), selecting(vec![card("Sorc")]));
        rig.gateway.script_post_characters([Ok(())]);
        let mut posted = None;

        look(&rig, &mut posted).await;
        look(&rig, &mut posted).await;

        assert_eq!(*rig.device.screen.borrow(), Screen::CharacterSelect);
        assert_eq!(
            posts(&rig.gateway),
            vec![Call::PostCharacters {
                cards: vec![card("Sorc")],
            }],
            "the same card set is sent once"
        );
    }

    #[tokio::test]
    async fn a_changed_card_set_is_sent_again() {
        let rig = rig(true, true, frame(), selecting(vec![card("Sorc")]));
        rig.gateway.script_post_characters([Ok(()), Ok(())]);
        let mut posted = None;
        look(&rig, &mut posted).await;

        *rig.reader.reading.lock().expect("the reading lock") =
            selecting(vec![card("Sorc"), card("Hammer")]);
        look(&rig, &mut posted).await;

        assert_eq!(posts(&rig.gateway).len(), 2, "the new card set is sent");
    }

    #[tokio::test]
    async fn a_misread_name_of_a_posted_character_keeps_the_posted_spelling() {
        let rig = rig(true, true, frame(), selecting(vec![card("Illusion")]));
        rig.gateway.script_post_characters([Ok(()), Ok(())]);
        let mut posted = None;
        look(&rig, &mut posted).await;

        *rig.reader.reading.lock().expect("the reading lock") =
            selecting(vec![card("lllusion"), card("Hammer")]);
        look(&rig, &mut posted).await;

        assert_eq!(
            posts(&rig.gateway),
            vec![
                Call::PostCharacters {
                    cards: vec![card("Illusion")],
                },
                Call::PostCharacters {
                    cards: vec![card("Hammer"), card("Illusion")],
                },
            ],
            "the second set keeps the account's spelling of Illusion"
        );
    }

    #[tokio::test]
    async fn a_misread_alone_is_the_same_card_set_and_is_not_sent_again() {
        let rig = rig(true, true, frame(), selecting(vec![card("Illusion")]));
        rig.gateway.script_post_characters([Ok(())]);
        let mut posted = None;
        look(&rig, &mut posted).await;

        *rig.reader.reading.lock().expect("the reading lock") = selecting(vec![card("lllusion")]);
        look(&rig, &mut posted).await;

        assert_eq!(
            posts(&rig.gateway).len(),
            1,
            "the reconciled set is unchanged"
        );
    }

    /// A blank frame is never read (capture-cascade CAP-02, NFR-02). Before the cascade it was read like any other one
    /// (once per look); a blank capture cannot hold a screen, so the read is pure cost and the screen reads `Unknown`.
    #[tokio::test]
    async fn a_blank_frame_is_captured_but_never_read() {
        let rig = rig(true, true, blank_frame(), selecting(vec![card("Sorc")]));
        rig.device.set_screen(Screen::CharacterSelect);

        for _ in 0..600 {
            look(&rig, &mut None).await;
        }

        assert_eq!(rig.frames.captures.load(Ordering::SeqCst), 600);
        assert_eq!(
            rig.reader.reads.load(Ordering::SeqCst),
            0,
            "no OCR call for a blank frame"
        );
        assert_eq!(*rig.device.screen.borrow(), Screen::Unknown);
        assert!(
            rig.gateway.calls().is_empty(),
            "nothing is sent from a blank frame"
        );
    }

    #[tokio::test]
    async fn the_heartbeat_reports_the_capture_status_of_the_last_look() {
        let rig = rig(true, true, frame(), selecting(Vec::new()));
        assert_eq!(rig.device.capture_report().method_word(), "none");

        look(&rig, &mut None).await;

        // A raw frame source has no cascade: no method, a rate of 0, until a `Capturer` says otherwise.
        assert_eq!(rig.device.capture_report(), CaptureReport::default());
    }

    #[tokio::test]
    async fn six_hundred_usable_looks_make_six_hundred_captures_and_six_hundred_reads() {
        let rig = rig(true, true, frame(), selecting(Vec::new()));

        for _ in 0..600 {
            look(&rig, &mut None).await;
        }

        assert_eq!(rig.frames.captures.load(Ordering::SeqCst), 600);
        assert_eq!(rig.reader.reads.load(Ordering::SeqCst), 600);
    }

    #[tokio::test]
    async fn a_look_without_a_frame_shows_no_method_and_a_reason_only_when_the_game_runs() {
        // The game runs and nothing came: the window says the capture shows nothing.
        let running = rig(true, true, None, selecting(Vec::new()));
        look(&running, &mut None).await;
        let seen = running
            .device
            .hub
            .snapshot()
            .capture
            .expect("a capture view");
        assert_eq!(
            (seen.method, seen.reason),
            ("none", None),
            "a raw source has no status to say it"
        );

        // Consent is not given: nothing is captured, and the view says no method and no reason.
        let silent = rig(false, true, frame(), selecting(Vec::new()));
        look(&silent, &mut None).await;
        let view = silent
            .device
            .hub
            .snapshot()
            .capture
            .expect("a capture view");
        assert_eq!(
            (view.method, view.reason, view.blank),
            ("none", None, false)
        );
    }

    #[tokio::test]
    async fn withdrawing_consent_stops_the_capture_before_the_next_frame() {
        let rig = rig(true, true, frame(), selecting(vec![card("Sorc")]));
        look(&rig, &mut None).await;
        assert_eq!(rig.frames.captures.load(Ordering::SeqCst), 1);

        rig.consent
            .save(false)
            .expect("the consent store accepts a write");
        look(&rig, &mut None).await;

        assert_eq!(
            rig.frames.captures.load(Ordering::SeqCst),
            1,
            "no capture after the withdrawal"
        );
        assert_eq!(rig.device.screen.borrow().clone(), Screen::Unknown);
    }

    #[tokio::test]
    async fn no_capture_while_the_game_is_not_running() {
        let rig = rig(true, false, frame(), selecting(vec![card("Sorc")]));

        look(&rig, &mut None).await;

        assert_eq!(rig.frames.captures.load(Ordering::SeqCst), 0);
        assert!(rig.gateway.calls().is_empty());
    }

    /// A text reader that counts its reads and reads nothing.
    struct CountingText(AtomicUsize);

    impl TextReader for CountingText {
        fn read(&self, _image: &Rgba, _region: Region) -> Result<ReadText, ReadError> {
            self.0.fetch_add(1, Ordering::SeqCst);
            Err(ReadError::EngineUnavailable)
        }
    }

    /// The Party step looks at a frame the screen loop captured, and the loop captures only with the player's consent and
    /// a running game (AGT-06, NFR-04): with a room held, a withdrawn consent or a closed game leaves the step with no
    /// frame to read and nothing to send. The last case shows that the counter works. That the capture source opens the
    /// game window alone is pinned by the window-capture allow-list rules in `scripts/test/agent-source-rules.test.mjs`.
    #[tokio::test]
    async fn the_party_step_reads_nothing_without_consent_or_without_the_game() {
        for (consent, game, expected_reads) in [
            (false, true, false),
            (true, false, false),
            (false, false, false),
            (true, true, true),
        ] {
            let mut rig = rig(
                consent,
                game,
                frame(),
                FrameReading::without_cards(Screen::InGame),
            );
            let text = Arc::new(CountingText(AtomicUsize::new(0)));
            rig.ports.party.read.reader = Arc::clone(&text) as Arc<dyn TextReader + Send + Sync>;
            rig.device.replace_assignment(Some(Assignment {
                room: RoomId::new("7d9f2c1e-0000-4000-8000-000000000001"),
                run: std::num::NonZeroU64::new(1).expect("a non-zero run"),
                expected_game_name: GameName::new("mmbaalh-12"),
                members: Vec::new(),
            }));

            look(&rig, &mut None).await;

            let reads = text.0.load(Ordering::SeqCst);
            assert_eq!(
                reads > 0,
                expected_reads,
                "consent {consent}, game {game}: {reads} reads"
            );
            if !expected_reads {
                assert_eq!(
                    rig.frames.captures.load(Ordering::SeqCst),
                    0,
                    "no frame captured"
                );
                assert!(rig.gateway.calls().is_empty(), "nothing is sent");
            }
        }
    }

    #[tokio::test]
    async fn a_minimized_window_reads_as_unknown() {
        let rig = rig(true, true, None, selecting(vec![card("Sorc")]));

        look(&rig, &mut None).await;

        assert_eq!(
            rig.reader.reads.load(Ordering::SeqCst),
            0,
            "no frame, no read"
        );
        assert_eq!(rig.device.screen.borrow().clone(), Screen::Unknown);
    }

    #[tokio::test]
    async fn other_screens_post_nothing() {
        let rig = rig(
            true,
            true,
            frame(),
            FrameReading::without_cards(Screen::InGame),
        );

        look(&rig, &mut None).await;

        assert_eq!(*rig.device.screen.borrow(), Screen::InGame);
        assert!(rig.gateway.calls().is_empty());
    }

    #[tokio::test]
    async fn an_empty_card_set_is_never_sent() {
        let rig = rig(true, true, frame(), selecting(Vec::new()));

        look(&rig, &mut None).await;

        assert!(
            rig.gateway.calls().is_empty(),
            "the API takes one to 24 cards"
        );
    }

    #[tokio::test]
    async fn a_failed_post_is_sent_again_on_the_next_frame() {
        let rig = rig(true, true, frame(), selecting(vec![card("Sorc")]));
        rig.gateway
            .script_post_characters([Err(ApiError::Network), Ok(())]);
        let mut posted = None;

        look(&rig, &mut posted).await;
        assert!(
            posted.is_none(),
            "a set the API did not take is not recorded"
        );
        look(&rig, &mut posted).await;
        look(&rig, &mut posted).await;

        assert_eq!(
            posts(&rig.gateway).len(),
            2,
            "one failure, one success, then no more"
        );
    }

    #[tokio::test]
    async fn an_unauthorized_post_drops_the_token() {
        let rig = rig(true, true, frame(), selecting(vec![card("Sorc")]));
        rig.gateway
            .script_post_characters([Err(ApiError::Unauthorized)]);

        look(&rig, &mut None).await;

        assert!(rig.tokens.load().is_none(), "a 401 forgets the token");
        assert!(!rig.device.is_paired());
    }

    fn diagnostics(rig: &Rig) -> DiagnosticsView {
        rig.device
            .hub
            .snapshot()
            .diagnostics
            .expect("a look was taken")
    }

    #[tokio::test]
    async fn zero_settled_cards_show_the_reasons_and_the_frame_size() {
        let reading = FrameReading {
            screen: Screen::CharacterSelect,
            refused: Vec::new(),
            cards: Vec::new(),
            slots_read: 2,
            popup_options: 3,
            rejected: vec![
                Rejection {
                    slot: 0,
                    reason: RejectReason::NameDisagree,
                },
                Rejection {
                    slot: 1,
                    reason: RejectReason::LevelUnread,
                },
            ],
        };
        let rig = rig(true, true, frame(), reading);

        look(&rig, &mut None).await;

        assert_eq!(
            diagnostics(&rig),
            DiagnosticsView {
                screen: "characterSelect",
                frame_width: 1920,
                frame_height: 1080,
                cards_read: 2,
                cards_settled: 0,
                popup_options_found: 3,
                rejected: vec![
                    RejectedSlot {
                        slot: 0,
                        reason: "name-disagree",
                    },
                    RejectedSlot {
                        slot: 1,
                        reason: "level-unread",
                    },
                ],
                post: "not-sent",
            }
        );
        assert!(rig.gateway.calls().is_empty());
    }

    #[tokio::test]
    async fn the_look_says_the_languages_the_refusals_and_the_scale_it_guessed() {
        let reading = FrameReading {
            screen: Screen::CharacterSelect,
            refused: Vec::new(),
            cards: Vec::new(),
            slots_read: 3,
            popup_options: 0,
            rejected: vec![
                Rejection {
                    slot: 0,
                    reason: RejectReason::NameUnread,
                },
                Rejection {
                    slot: 1,
                    reason: RejectReason::LevelUnread,
                },
                Rejection {
                    slot: 2,
                    reason: RejectReason::NameUnread,
                },
            ],
        };
        let rig = rig(true, true, frame(), reading);
        let probe = crate::event_probe::EventProbe::default();
        let _guard = probe.install();

        look(&rig, &mut None).await;

        let span = probe
            .spans()
            .into_iter()
            .find(|span| span.message == "agent.vision.read-characters")
            .expect("the characters span");
        assert_eq!(span.fields["vision.lang"], "\"en\"");
        assert_eq!(
            span.fields["vision.refusal"],
            "\"level-unread,name-unread\""
        );
        // CLB-02: which slot was refused, and why, in slot order.
        assert_eq!(
            span.fields["vision.refusal.slots"],
            "\"0:name-unread,1:level-unread,2:name-unread\""
        );
        assert_eq!(span.fields["ui.scale.guess"], "1.045");
    }

    fn refused_slot(slot: u8) -> d2rmm_agent_domain::character_screen::RefusedCard {
        use d2rmm_agent_domain::character_screen::{NameClass, NameRead, RefusedCard};
        use d2rmm_agent_domain::vision::Region;
        let read = |text: &str| NameRead {
            class: NameClass::Name,
            length: text.chars().count(),
            text: text.to_string(),
        };
        RefusedCard {
            slot,
            card: Region {
                x: 100,
                y: 200,
                width: 300,
                height: 80,
            },
            name_line: Region {
                x: 110,
                y: 210,
                width: 150,
                height: 20,
            },
            name_reads: vec![read("vukaDao"), read("vukaDae")],
            name_settled: false,
            title_read: true,
            level_read: true,
            class_read: true,
        }
    }

    async fn characters_span_of(
        reading: FrameReading,
    ) -> std::collections::BTreeMap<String, String> {
        let rig = rig(true, true, frame(), reading);
        let probe = crate::event_probe::EventProbe::default();
        let _guard = probe.install();
        look(&rig, &mut None).await;
        probe
            .spans()
            .into_iter()
            .find(|span| span.message == "agent.vision.read-characters")
            .expect("the characters span")
            .fields
    }

    #[tokio::test]
    async fn a_refused_card_describes_itself_on_the_span_and_production_carries_no_read_text() {
        let reading = FrameReading {
            screen: Screen::CharacterSelect,
            cards: Vec::new(),
            slots_read: 2,
            popup_options: 0,
            rejected: vec![Rejection {
                slot: 1,
                reason: RejectReason::NameDisagree,
            }],
            refused: vec![refused_slot(1), refused_slot(0)],
        };
        let fields = characters_span_of(reading).await;
        // The process runs the production tier unless a test sets it: no read text.
        assert!(!fields.contains_key("d2r.ocr.refused.reads"));
        assert!(fields.values().all(|value| !value.contains("vukaDa")));
        assert_eq!(fields["vision.refusal.slots"], "\"1:name-disagree\"");
        assert_eq!(fields["frame.width"], frame().unwrap().width.to_string());
        assert_eq!(fields["frame.height"], frame().unwrap().height.to_string());
        // Only the slot still refused is described (slot 0 is not in `rejected`).
        assert_eq!(
            fields["vision.refusal.boxes"],
            "\"1:c=100,200,300,80/n=110,210,150,20\""
        );
        assert_eq!(fields["vision.refusal.reads"], "\"1:name/7,name/7\"");
        assert_eq!(fields["vision.refusal.flags"], "\"1:n0t1l1c1\"");
    }

    #[tokio::test]
    async fn an_accepted_read_carries_none_of_the_new_refusal_fields() {
        let fields = characters_span_of(selecting(vec![card("Sorc")])).await;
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

    #[tokio::test]
    async fn a_look_with_no_refusal_carries_no_refusal_class() {
        let rig = rig(true, true, frame(), selecting(vec![card("Sorc")]));
        let probe = crate::event_probe::EventProbe::default();
        let _guard = probe.install();

        look(&rig, &mut None).await;

        let span = probe
            .spans()
            .into_iter()
            .find(|span| span.message == "agent.vision.read-characters")
            .expect("the characters span");
        assert!(!span.fields.contains_key("vision.refusal"));
        assert!(!span.fields.contains_key("vision.refusal.slots"));
        assert!(span.fields.contains_key("vision.lang"));
    }

    #[test]
    fn an_unknown_screen_and_a_refused_slot_are_failed_looks_and_a_read_one_is_not() {
        let selecting = FrameReading::without_cards(Screen::CharacterSelect);
        assert!(!super::look_failed(&selecting));
        assert!(super::look_failed(&FrameReading::without_cards(
            Screen::Unknown
        )));
        let refused = FrameReading {
            rejected: vec![Rejection {
                slot: 0,
                reason: RejectReason::NameUnread,
            }],
            ..selecting
        };
        assert!(super::look_failed(&refused));
    }

    #[test]
    fn the_scale_guess_is_the_height_over_the_reference_height() {
        assert_eq!(super::ui_scale_guess(1033), 1.0);
        assert_eq!(super::ui_scale_guess(720), 0.697);
        assert_eq!(super::ui_scale_guess(2160), 2.091);
        assert_eq!(super::ui_scale_guess(0), 0.0);
    }

    #[test]
    fn the_language_tags_name_the_pack_and_its_fallback() {
        let english = LanguagePack::english();
        assert_eq!(super::language_tags(&english), "en");
        let both = english.with_fallback(
            LanguagePack::from_words(
                "pt-BR",
                ["party", "gameName", "password"].map(|key| (key.to_string(), "x".to_string())),
            )
            .expect("a pack"),
        );
        assert_eq!(super::language_tags(&both), "en,pt-BR");
    }

    fn frame_of_size(width: u32, height: u32) -> Option<Rgba> {
        frame().map(|frame| Rgba {
            width,
            height,
            ..frame
        })
    }

    fn capture_notice(rig: &Rig) -> bool {
        rig.device
            .hub
            .snapshot()
            .capture
            .expect("a look was taken")
            .resolution_not_verified
    }

    #[tokio::test(start_paused = true)]
    async fn a_menu_size_nothing_proved_says_so_after_a_minute_of_no_screen() {
        let rig = rig(
            true,
            true,
            frame_of_size(1440, 900),
            FrameReading::without_cards(Screen::Unknown),
        );
        look(&rig, &mut None).await;
        assert!(!capture_notice(&rig), "not at the first look");
        tokio::time::advance(std::time::Duration::from_secs(59)).await;
        look(&rig, &mut None).await;
        assert!(!capture_notice(&rig), "not at 59 seconds");
        tokio::time::advance(std::time::Duration::from_secs(2)).await;
        look(&rig, &mut None).await;
        assert!(capture_notice(&rig), "a full minute without a screen");
    }

    #[tokio::test(start_paused = true)]
    async fn a_recognised_screen_ends_the_minute_and_a_proved_size_never_says_it() {
        let proved = rig(
            true,
            true,
            frame_of_size(1920, 1080),
            FrameReading::without_cards(Screen::Unknown),
        );
        look(&proved, &mut None).await;
        tokio::time::advance(std::time::Duration::from_secs(120)).await;
        look(&proved, &mut None).await;
        assert!(!capture_notice(&proved), "a proved size says nothing");

        let rig = rig(
            true,
            true,
            frame_of_size(1440, 900),
            FrameReading::without_cards(Screen::Unknown),
        );
        look(&rig, &mut None).await;
        tokio::time::advance(std::time::Duration::from_secs(61)).await;
        *rig.reader.reading.lock().expect("the reading lock") =
            FrameReading::without_cards(Screen::InGame);
        look(&rig, &mut None).await;
        assert!(!capture_notice(&rig), "the screen was recognised");
    }

    #[tokio::test]
    async fn a_failed_post_shows_the_error_kind_and_a_taken_one_shows_ok() {
        let rig = rig(true, true, frame(), selecting(vec![card("Sorc")]));
        rig.gateway
            .script_post_characters([Err(ApiError::Server), Ok(())]);
        let mut posted = None;

        look(&rig, &mut posted).await;
        let failed = diagnostics(&rig);
        assert_eq!(failed.post, "server");
        assert_eq!((failed.cards_read, failed.cards_settled), (1, 1));

        look(&rig, &mut posted).await;
        assert_eq!(diagnostics(&rig).post, "ok");

        look(&rig, &mut posted).await;
        assert_eq!(
            diagnostics(&rig).post,
            "ok",
            "no new post keeps the outcome"
        );
    }

    #[tokio::test]
    async fn another_screen_shows_its_name_and_no_cards() {
        let rig = rig(
            true,
            true,
            frame(),
            FrameReading::without_cards(Screen::InGame),
        );

        look(&rig, &mut None).await;

        let shown = diagnostics(&rig);
        assert_eq!(shown.screen, "inGame");
        assert_eq!((shown.cards_read, shown.cards_settled), (0, 0));
        assert_eq!(shown.post, "not-sent");
    }
    fn assignment() -> d2rmm_agent_domain::room_assignment::Assignment {
        use d2rmm_agent_domain::room_assignment::{Assignment, GameName, RoomId};
        Assignment {
            room: RoomId::new("7d9f2c1e-0000-4000-8000-000000000001"),
            run: std::num::NonZeroU64::new(1).expect("a non-zero run"),
            expected_game_name: GameName::new("mmbaalh-16"),
            members: Vec::new(),
        }
    }

    /// Field test 2026-11-21 (ARL-06, CHR-04): the window said "Em jogo" while the site showed an unknown screen, because a
    /// look that gave no usable frame reported `Unknown` and left the last good read in the diagnostics. The window and the
    /// heartbeat now come from one value: a look that sees nothing shows `unknown` in both.
    #[tokio::test]
    async fn a_blank_frame_after_a_game_read_shows_the_reported_screen_in_the_diagnostics() {
        let mut rig = rig(
            true,
            true,
            frame(),
            FrameReading::without_cards(Screen::InGame),
        );
        look(&rig, &mut None).await;
        assert_eq!(diagnostics(&rig).screen, "inGame");
        assert_eq!(*rig.device.screen.borrow(), Screen::InGame);

        rig.ports.frames = Arc::new(Frames {
            frame: blank_frame(),
            captures: AtomicUsize::new(0),
        });
        look(&rig, &mut None).await;

        assert_eq!(*rig.device.screen.borrow(), Screen::Unknown);
        let shown = diagnostics(&rig);
        assert_eq!(shown.screen, "unknown", "what the heartbeat reports");
        assert_eq!((shown.cards_read, shown.cards_settled), (0, 0));
        assert!(shown.rejected.is_empty());
        assert_eq!(shown.post, "not-sent", "the last post is not a screen read");
    }

    #[tokio::test]
    async fn a_look_without_a_frame_after_a_game_read_shows_the_reported_screen_in_the_diagnostics()
    {
        let mut rig = rig(
            true,
            true,
            frame(),
            FrameReading::without_cards(Screen::InGame),
        );
        look(&rig, &mut None).await;
        assert_eq!(diagnostics(&rig).screen, "inGame");

        rig.ports.frames = Arc::new(Frames {
            frame: None,
            captures: AtomicUsize::new(0),
        });
        look(&rig, &mut None).await;

        assert_eq!(*rig.device.screen.borrow(), Screen::Unknown);
        assert_eq!(diagnostics(&rig).screen, "unknown");
    }

    #[tokio::test]
    async fn the_capture_shows_a_blank_frame_and_no_party_look_without_a_room() {
        let rig = rig(
            true,
            true,
            blank_frame(),
            FrameReading::without_cards(Screen::Unknown),
        );

        look(&rig, &mut None).await;

        let capture = rig
            .device
            .hub
            .snapshot()
            .capture
            .expect("a frame was captured");
        assert!(capture.blank, "a frame with no pixels is blank");
        assert_eq!(
            capture.reason,
            Some("nothing"),
            "the window says the capture shows nothing"
        );
        assert_eq!(capture.brightness, 0);
        assert_eq!((capture.window_width, capture.window_height), (None, None));
        assert_eq!(capture.party, None, "no room, no Party look");
    }

    /// Lesson "A diagnostic line in the agent window must reflect state changes": the Party line kept the look of the game
    /// after the player left it (field test 2026-11-21: "panel open, name matches" on the character selection screen).
    #[tokio::test]
    async fn the_party_look_is_not_shown_once_the_screen_leaves_the_game() {
        let rig = rig(
            true,
            true,
            frame(),
            FrameReading::without_cards(Screen::InGame),
        );
        rig.device.replace_assignment(Some(assignment()));
        let party = |rig: &Rig| rig.device.hub.snapshot().capture.and_then(|c| c.party);

        look(&rig, &mut None).await;
        assert!(party(&rig).is_some(), "in the game the look is shown");

        // The held run is done matching, so later looks do not replace the look the game left behind.
        rig.device.set_paired(false);
        *rig.reader.reading.lock().expect("the reading lock") = selecting(Vec::new());
        look(&rig, &mut None).await;
        assert_eq!(party(&rig), None, "left the game: no Party look");

        look(&rig, &mut None).await;
        assert_eq!(party(&rig), None, "and it stays hidden on the next look");

        *rig.reader.reading.lock().expect("the reading lock") =
            FrameReading::without_cards(Screen::InGame);
        look(&rig, &mut None).await;
        assert!(party(&rig).is_some(), "back in the game the look is shown");
    }

    #[tokio::test]
    async fn the_capture_shows_the_party_look_of_the_held_run() {
        let rig = rig(
            true,
            true,
            frame(),
            FrameReading::without_cards(Screen::Unknown),
        );
        rig.device.replace_assignment(Some(assignment()));

        look(&rig, &mut None).await;

        let party = rig.device.hub.snapshot().capture.and_then(|c| c.party);
        assert_eq!(
            party,
            Some(PartyLookView {
                panel_open: false,
                field: "notRead",
                matched: false,
                detail: None,
            }),
            "the panel did not read as open"
        );
    }

    #[test]
    fn the_capture_carries_the_window_size_and_the_look_as_codes() {
        let frame = Rgba {
            width: 1,
            height: 1,
            pixels: vec![200, 200, 200, 255],
        };
        let look = PartyLook {
            panel_open: true,
            field: FieldState::Masked,
            matched: false,
            detail: Some(FieldDetail {
                source: "labelLine",
                variants: 2,
                diff: None,
            }),
        };

        let capture = capture_of(
            summarize(&frame.pixels),
            Some((1936, 1063)),
            Some(look),
            CaptureStatus {
                method: Some(CaptureMethod::GraphicsCapture),
                read_rate_percent: 97,
                unusable: false,
                content: None,
            },
        );

        assert_eq!(
            capture,
            CaptureView {
                brightness: 200,
                blank: true,
                window_width: Some(1936),
                window_height: Some(1063),
                party: Some(PartyLookView {
                    panel_open: true,
                    field: "masked",
                    matched: false,
                    detail: Some(FieldDetailView {
                        source: "labelLine",
                        variants: 2,
                        diff: None,
                    }),
                }),
                method: "graphics-capture",
                read_rate_percent: 97,
                reason: None,
                resolution_not_verified: false,
            }
        );
    }

    #[test]
    fn a_look_that_gave_nothing_says_why_and_carries_the_window_size() {
        let status = CaptureStatus {
            method: None,
            read_rate_percent: 0,
            unusable: true,
            content: None,
        };
        let view = unseen_capture(status, Some((1936, 1063)));
        assert_eq!(
            (view.method, view.reason, view.blank, view.window_width),
            ("none", Some("nothing"), true, Some(1936))
        );
        let skipped = unseen_capture(CaptureStatus::default(), None);
        assert_eq!((skipped.reason, skipped.blank), (None, false));
    }

    /// RCF-07: the look interval is today's value, one look a second (CHR-03), before the configuration can replace it.
    #[test]
    fn the_look_interval_is_pinned_to_one_second() {
        assert_eq!(super::TICK, std::time::Duration::from_secs(1));
    }

    use super::look_interval;
    use std::time::Duration;

    #[test]
    fn the_look_interval_is_the_configured_one_and_never_under_a_second() {
        for (configured, expected) in [
            (0, 1_000),
            (1, 1_000),
            (999, 1_000),
            (1_000, 1_000),
            (1_001, 1_001),
            (2_500, 2_500),
            (10_000, 10_000),
        ] {
            assert_eq!(
                look_interval(configured),
                Duration::from_millis(expected),
                "{configured} ms"
            );
        }
    }

    /// RCF-09: at every interval of the range, 600 seconds make at most 600 looks, and each look makes one capture and, with a
    /// frame, one read.
    #[test]
    fn at_every_interval_six_hundred_seconds_make_at_most_six_hundred_looks_and_reads() {
        for (interval_ms, looks) in [
            (0, 600),
            (999, 600),
            (1_000, 600),
            (2_000, 300),
            (10_000, 60),
        ] {
            let captured = std::thread::spawn(move || {
                tokio::runtime::Builder::new_current_thread()
                    .enable_time()
                    .start_paused(true)
                    .build()
                    .expect("a paused runtime")
                    .block_on(async move {
                        let rig = rig(true, true, frame(), selecting(vec![]));
                        rig.device.config.send_modify(|config| {
                            config.cadence.look_interval_ms = interval_ms;
                        });
                        let (frames, reader) = (Arc::clone(&rig.frames), Arc::clone(&rig.reader));
                        tokio::spawn(super::run(Arc::new(rig.device), rig.ports));
                        // Looks fall at 0 s, then every interval: this stops half a second before the 600th second ends.
                        tokio::time::sleep(Duration::from_millis(599_500)).await;
                        (
                            frames.captures.load(Ordering::SeqCst),
                            reader.reads.load(Ordering::SeqCst),
                        )
                    })
            })
            .join()
            .expect("the scenario ran");
            assert_eq!(captured, (looks, looks), "interval {interval_ms} ms");
        }
    }

    #[test]
    fn each_look_reads_under_the_configuration_of_that_moment() {
        // RCF-08: a configuration applied between two looks is the one the next look reads under, with no restart.
        let pads = std::thread::spawn(|| {
            tokio::runtime::Builder::new_current_thread()
                .enable_time()
                .start_paused(true)
                .build()
                .expect("a paused runtime")
                .block_on(async {
                    let rig = rig(true, true, frame(), selecting(vec![]));
                    rig.device.config.send_modify(|config| {
                        config.thresholds.track_pad = 40;
                    });
                    let device = Arc::new(rig.device);
                    let reader = Arc::clone(&rig.reader);
                    tokio::spawn(super::run(Arc::clone(&device), rig.ports));
                    tokio::time::sleep(Duration::from_millis(2_500)).await;
                    device.config.send_modify(|config| {
                        config.thresholds.track_pad = 12;
                    });
                    tokio::time::sleep(Duration::from_millis(3_000)).await;
                    reader.pads.lock().expect("the pads lock").clone()
                })
        })
        .join()
        .expect("the scenario ran");
        assert_eq!(pads.first(), Some(&40), "{pads:?}");
        assert_eq!(pads.last(), Some(&12), "{pads:?}");
        assert!(
            pads.windows(2).all(|pair| pair[0] == 40 || pair[1] == 12),
            "{pads:?}"
        );
    }

    // --- game-search-reading T7: the call site (GSR-06, GSR-09) ---

    const GAME_SEARCH: &str =
        include_str!("../../../fixtures/game-search/game-search-selected.png.json");

    fn with_game_search() -> (Rig, Arc<crate::sidecar_reader::SidecarText>, Arc<Rgba>) {
        let text = Arc::new(crate::sidecar_reader::SidecarText::of(GAME_SEARCH));
        let frame = Arc::new(text.frame());
        let mut rig = rig(true, true, None, selecting(vec![]));
        rig.ports.game_search = Some(Arc::new(GameSearchReader::new(
            Arc::clone(&text) as Arc<dyn TextReader + Send + Sync>
        )));
        (rig, text, frame)
    }

    #[tokio::test]
    async fn a_frame_the_screen_reader_left_unknown_is_offered_to_the_game_search_reader() {
        let (rig, _text, frame) = with_game_search();
        let reading = game_search_of(
            &rig.ports,
            &frame,
            Screen::Unknown,
            super::Effective::built_in(),
        )
        .await
        .expect("the game-search screen is read");
        assert_eq!(reading.rows.len(), 6);
        assert_eq!(reading.selected, Some(2));
    }

    #[tokio::test]
    async fn a_screen_the_reader_knows_is_never_offered_and_costs_no_call() {
        let (rig, text, frame) = with_game_search();
        for screen in [Screen::CharacterSelect, Screen::InGame, Screen::AutomapOpen] {
            assert_eq!(
                game_search_of(&rig.ports, &frame, screen, super::Effective::built_in()).await,
                None
            );
        }
        assert_eq!(text.take(), 0, "no OCR call for a known screen");
    }

    #[tokio::test]
    async fn without_a_game_search_reader_nothing_is_read_or_held() {
        let (mut rig, text, frame) = with_game_search();
        rig.ports.game_search = None;
        assert_eq!(
            game_search_of(
                &rig.ports,
                &frame,
                Screen::Unknown,
                super::Effective::built_in()
            )
            .await,
            None
        );
        assert_eq!(text.take(), 0);
        assert_eq!(rig.device.game_search(), None);
    }

    #[tokio::test]
    async fn what_is_read_is_held_in_memory_and_dropped_when_nothing_is_read() {
        let (rig, _text, frame) = with_game_search();
        let reading = game_search_of(
            &rig.ports,
            &frame,
            Screen::Unknown,
            super::Effective::built_in(),
        )
        .await;
        rig.device.hold_game_search(reading.clone());
        assert_eq!(rig.device.game_search(), reading);
        show_nothing_read(&rig.device);
        assert_eq!(rig.device.game_search(), None);
    }

    #[tokio::test]
    async fn the_heartbeats_screen_stays_unknown_while_the_game_search_screen_is_read() {
        let (rig, _text, frame) = with_game_search();
        let reading = game_search_of(
            &rig.ports,
            &frame,
            Screen::Unknown,
            super::Effective::built_in(),
        )
        .await;
        rig.device.set_screen(Screen::Unknown);
        rig.device.hold_game_search(reading);
        assert_eq!(*rig.device.screen.borrow(), Screen::Unknown);
        assert!(rig.gateway.calls().is_empty(), "nothing was sent");
    }
}
