//! The device state the loops share (design.md § State): the paired device rules, the room assignment, the signals that
//! wake the loops, the dropped-observation count and the hub. The rules run under a short lock. The effects a rule returns
//! are applied here, to the token store, the view and the update loop. No lock is held across an await.

use std::num::NonZeroU64;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use chrono::{DateTime, Utc};
use d2rmm_agent_domain::chat::ChatTracker;
use d2rmm_agent_domain::game_search::GameSearchReading;
use d2rmm_agent_domain::hotkey::HotkeyChoice;
use d2rmm_agent_domain::language::LanguagePack;
use d2rmm_agent_domain::paired_device::{DeviceEffect, PairedDevice};
use d2rmm_agent_domain::post_bucket::PostBucket;
use d2rmm_agent_domain::remote_config::{Effective, Phrases};
use d2rmm_agent_domain::room_assignment::{Assignment, RoomAssignment};
use tokio::sync::{Notify, watch};
use tokio::time::Instant;

use crate::elsewhere::Watch;
use crate::hub::Hub;
use crate::messages::{CaptureReport, ReadyCheckOpen, Screen};
use crate::party::PartyProgress;
use crate::ports::{ApiError, StateSink, TokenStore};
use crate::remote_config::ConfigFetch;
use crate::view::{HotkeyFailure, HotkeyPress, PairingView, RoomView, UpdateView};

/// How many chat sightings the agent posts in a minute (server-name-match).
const CHAT_POSTS_PER_MINUTE: usize = 20;

/// What the loops share about the device: the aggregate, the room and the signals that wake the loops.
pub struct DeviceState {
    device: Mutex<PairedDevice>,
    /// Publishes the agent view and owns the state sink (AGS-34).
    pub hub: Hub,
    /// `true` while the agent holds a token. Each change wakes the loops that wait on it.
    pub paired: watch::Sender<bool>,
    /// `true` after a 426 until an update installs (AGS-27). Each change wakes the loops that wait on it.
    pub update_required: watch::Sender<bool>,
    /// Wakes the update loop for a check right after a 426 (AD-049).
    pub update_now: Notify,
    /// The current room assignment (AGS-14). Latest `room.assigned` wins.
    pub assignment: watch::Sender<RoomAssignment>,
    /// The screen the last frame showed (CHR-04). The heartbeat reports it and beats at once when it changes.
    pub screen: watch::Sender<Screen>,
    /// The configuration the loops read at each look (RCF-08): the built-in defaults until a fetch applies a newer one.
    pub config: watch::Sender<Effective>,
    /// How the last fetch of the configuration ended, for the window and the headless agent (RCF-08, RCF-11).
    pub config_fetch: watch::Sender<ConfigFetch>,
    /// What the capture is doing, for the heartbeat (CAP-07). It does not wake the heartbeat: it rides the next beat.
    capture_report: Mutex<CaptureReport>,
    /// What the last look read on the game-search screen (game-search-reading GSR-06): held in memory for that look and replaced
    /// at the next. Never sent, never logged; nothing reads it but the headless agent's fixture line and the tests.
    game_search: watch::Sender<Option<GameSearchReading>>,
    /// Observations dropped after their retries ran out or were overtaken (AD-051).
    observations_dropped: AtomicU64,
    /// What the Party step has seen for the held run (AGN-05). It follows the assignment and is forgotten with it.
    party: Mutex<PartyProgress>,
    /// The chat lines the last frame showed (GNR-07): a line that stays on screen is counted once. Never sent or logged.
    chat: Mutex<ChatTracker>,
    /// The language pack built from the configured chat phrases, kept until the phrases change (the chat step).
    chat_language: Mutex<Option<ChatLanguage>>,
    /// The cap on chat sightings posted (server-name-match): 20 a minute.
    chat_posts: Mutex<PostBucket>,
    /// The ready check the account is in, while its time has not run out (RDY-07). The hotkey answers it.
    ready_check: Mutex<Option<HeldReadyCheck>>,
    /// The run the API last accepted an observation for (ARL-03): its room and run number. It counts only while the held
    /// assignment names the same run.
    confirmed_run: Mutex<Option<(String, NonZeroU64)>>,
    /// Whether the Party panel showed another game's name on two looks in a row for the held run (ARL-08). Counts and flags only.
    elsewhere: Mutex<Watch>,
    /// `true` from the look that finds the screen out of the game until a look finds it in the game again: the Party look
    /// kept for the run describes the game, so the window stops showing it meanwhile.
    party_look_left_behind: AtomicBool,
    /// Whether the game process runs, as the last look found it (agent-rejoin-fix ARJ-08). `true` until a look finds it gone, so
    /// a window that has not looked yet never claims the game is closed.
    game_running: AtomicBool,
    /// The accept hotkey the agent registers (RDY-07, AST-01); the app sets it from its local file at start.
    hotkey: Mutex<HotkeyChoice>,
}

/// A held ready check and the monotonic instant its time runs out: the time left came from the server (RDY-11).
#[derive(Debug, Clone)]
struct HeldReadyCheck {
    id: String,
    until: Instant,
}

impl DeviceState {
    /// A device that holds no token, no room and no pending update.
    pub fn new(sink: Arc<dyn StateSink + Send + Sync>) -> Self {
        Self {
            device: Mutex::new(PairedDevice::unpaired()),
            hub: Hub::new(sink),
            paired: watch::channel(false).0,
            update_required: watch::channel(false).0,
            update_now: Notify::new(),
            assignment: watch::channel(RoomAssignment::empty()).0,
            screen: watch::channel(Screen::Unknown).0,
            config: watch::channel(Effective::built_in()).0,
            config_fetch: watch::channel(ConfigFetch::default()).0,
            capture_report: Mutex::new(CaptureReport::default()),
            game_search: watch::channel(None).0,
            observations_dropped: AtomicU64::new(0),
            party: Mutex::new(PartyProgress::default()),
            chat: Mutex::new(ChatTracker::default()),
            chat_language: Mutex::new(None),
            chat_posts: Mutex::new(PostBucket::per_minute(CHAT_POSTS_PER_MINUTE)),
            ready_check: Mutex::new(None),
            confirmed_run: Mutex::new(None),
            elsewhere: Mutex::new(Watch::default()),
            party_look_left_behind: AtomicBool::new(false),
            game_running: AtomicBool::new(true),
            hotkey: Mutex::new(HotkeyChoice::default_accept()),
        }
    }

    /// Forgets the held ready check, when the stream or the API says the account is in none (RDY-11).
    pub fn forget_ready_check(&self) {
        *lock(&self.ready_check) = None;
        self.hub.set_ready_check_open(false);
    }

    /// Holds a ready check the stream or the API says is open, and shows the hotkey that accepts it (RDY-07). Its time is
    /// counted from now on the monotonic clock, so the agent's own wall clock plays no part (RDY-11).
    pub fn open_ready_check(&self, check: ReadyCheckOpen) {
        *lock(&self.ready_check) = Some(HeldReadyCheck {
            id: check.id,
            until: Instant::now() + check.remaining,
        });
        self.hub.set_ready_check_open(true);
    }

    /// Forgets the held ready check when the stream says it ended, or the API says it is gone. A different id changes
    /// nothing, so a late end of an older check never hides the newer one.
    pub fn close_ready_check(&self, id: &str) {
        let mut held = lock(&self.ready_check);
        if held.as_ref().is_some_and(|check| check.id == id) {
            *held = None;
            drop(held);
            self.hub.set_ready_check_open(false);
        }
    }

    /// The id of the held ready check while the hotkey may still answer it: held, and its time has not run out (RDY-07).
    pub fn answerable_ready_check(&self) -> Option<String> {
        lock(&self.ready_check)
            .as_ref()
            .filter(|check| Instant::now() < check.until)
            .map(|check| check.id.clone())
    }

    /// Waits until the held check's time runs out and then forgets it, so the hotkey disarms even when no resolution
    /// arrives (RDY-11). Waits forever when no check is held; the select that calls it restarts whenever the held check
    /// changes.
    pub async fn disarm_at_deadline(&self) {
        let Some(until) = lock(&self.ready_check).as_ref().map(|check| check.until) else {
            std::future::pending::<()>().await;
            return;
        };
        tokio::time::sleep_until(until).await;
        let mut held = lock(&self.ready_check);
        if held
            .as_ref()
            .is_some_and(|check| Instant::now() >= check.until)
        {
            *held = None;
            drop(held);
            self.hub.set_ready_check_open(false);
        }
    }

    /// Records what the capture is doing (the method of the last usable frame and its read rate) for the next heartbeat.
    pub fn set_capture_report(&self, report: CaptureReport) {
        *self
            .capture_report
            .lock()
            .unwrap_or_else(PoisonError::into_inner) = report;
    }

    /// What the heartbeat reports of the capture (CAP-07).
    pub fn capture_report(&self) -> CaptureReport {
        *self
            .capture_report
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    /// Holds what the last look read on the game-search screen, or nothing, and wakes whoever watches (the headless agent's
    /// fixture line, once per look). Memory only: no loop sends it (GSR-06).
    pub fn hold_game_search(&self, reading: Option<GameSearchReading>) {
        self.game_search.send_replace(reading);
    }

    /// What the last look read on the game-search screen.
    pub fn game_search(&self) -> Option<GameSearchReading> {
        self.game_search.borrow().clone()
    }

    /// The reading of every look, as it is held.
    pub fn game_search_looks(&self) -> watch::Receiver<Option<GameSearchReading>> {
        self.game_search.subscribe()
    }

    /// Records the screen the last frame showed. Only a change wakes the heartbeat (CHR-05).
    pub fn set_screen(&self, screen: Screen) {
        if matches!(screen, Screen::InGame | Screen::AutomapOpen) {
            self.party_look_left_behind.store(false, Ordering::SeqCst);
        } else if matches!(*self.screen.borrow(), Screen::InGame | Screen::AutomapOpen) {
            self.party_look_left_behind.store(true, Ordering::SeqCst);
        }
        self.screen.send_if_modified(|current| {
            if *current == screen {
                false
            } else {
                *current = screen;
                true
            }
        });
    }

    /// Whether the Party look kept for the run still describes the screen: `false` once the screen left the game (the
    /// diagnostics must follow the state, not the last good look), until the game shows again.
    pub fn party_look_describes_screen(&self) -> bool {
        !self.party_look_left_behind.load(Ordering::SeqCst)
    }

    /// The accept hotkey the agent registers now.
    pub fn hotkey(&self) -> HotkeyChoice {
        *lock(&self.hotkey)
    }

    /// Holds the accept hotkey and shows it in the window (AST-01).
    pub fn set_hotkey(&self, choice: HotkeyChoice) {
        *lock(&self.hotkey) = choice;
        self.hub.set_hotkey(&choice);
    }

    /// Shows why the OS refused the hotkey the agent wants, or (`None`) that it holds it now (RDY-07). A refusal is one span
    /// event with a fixed reason word, never the OS error text (AGS-09); a retry that fails the same way records nothing more.
    pub fn set_hotkey_unavailable(&self, reason: Option<HotkeyFailure>) {
        if self.hub.set_hotkey_unavailable(reason)
            && let Some(reason) = reason
        {
            tracing::warn!(reason = reason.as_str(), "hotkey.unavailable");
        }
    }

    /// Records a hotkey press the OS delivered and shows it in the window. A press that matched no registered combination
    /// is also one span event with a fixed word and nothing else.
    pub fn record_hotkey_press(&self, press: HotkeyPress) {
        if press == HotkeyPress::Unmatched {
            tracing::info!("hotkey.unmatched");
        }
        self.hub.set_last_press(press);
    }

    /// Whether a token is held.
    pub fn is_paired(&self) -> bool {
        lock(&self.device).is_paired()
    }

    /// Records whether a token is held and wakes the loops that wait on it.
    pub fn set_paired(&self, paired: bool) {
        let mut device = lock(&self.device);
        device.set_paired(paired);
        self.publish(&device);
    }

    /// An installed update clears the pending 426 and wakes the API loops.
    pub fn update_installed(&self) {
        let mut device = lock(&self.device);
        device.update_installed();
        self.publish(&device);
    }

    /// Stores the assignment the API states (`Some`) or forgets the current one (`None`). A newer assignment replaces the
    /// older one.
    ///
    /// The confirmed run goes with its assignment (agent-rejoin-fix ARJ-02, ARJ-04): `None`, or an assignment of another room
    /// or run, forgets it; the same assignment again keeps it and the Party progress (ARJ-05).
    pub fn replace_assignment(&self, assignment: Option<Assignment>) {
        lock(&self.party).follow(assignment.as_ref());
        lock(&self.confirmed_run).take_if(|(room, run)| {
            !assignment
                .as_ref()
                .is_some_and(|held| room == held.room.as_str() && *run == held.run)
        });
        if assignment.is_none() {
            lock(&self.elsewhere).forget();
        }
        self.assignment.send_modify(|slot| match assignment {
            Some(assignment) => {
                slot.receive(assignment);
            }
            None => slot.clear(),
        });
    }

    /// Runs `apply` on the Party progress of the held run (AGN-05). Publish the room after a change with `publish_room`.
    pub fn with_party<T>(&self, apply: impl FnOnce(&mut PartyProgress) -> T) -> T {
        apply(&mut lock(&self.party))
    }

    /// Runs `apply` on the elsewhere watch of the held run (ARL-08). Publish the room after a change with `publish_room`.
    pub fn with_elsewhere<T>(&self, apply: impl FnOnce(&mut Watch) -> T) -> T {
        apply(&mut lock(&self.elsewhere))
    }

    /// Whether the API accepted the observation of the run `assignment` names (ARL-03).
    pub fn run_confirmed(&self, assignment: &Assignment) -> bool {
        lock(&self.confirmed_run)
            .as_ref()
            .is_some_and(|(room, run)| room == assignment.room.as_str() && *run == assignment.run)
    }

    /// Runs `apply` on the chat tracker (the chat step, GNR-07).
    pub fn with_chat<T>(&self, apply: impl FnOnce(&mut ChatTracker) -> T) -> T {
        apply(&mut lock(&self.chat))
    }

    /// The pack `build` makes from `base` and `phrases`, built once and reused while the phrases (and the base pack) are the
    /// same; a change of either builds it again.
    pub fn chat_language(
        &self,
        base: &Arc<LanguagePack>,
        phrases: &Phrases,
        build: impl FnOnce() -> LanguagePack,
    ) -> Arc<LanguagePack> {
        let mut cached = lock(&self.chat_language);
        if let Some(held) = cached.as_ref()
            && Arc::ptr_eq(&held.base, base)
            && held.phrases == *phrases
        {
            return Arc::clone(&held.pack);
        }
        let pack = Arc::new(build());
        *cached = Some(ChatLanguage {
            base: Arc::clone(base),
            phrases: phrases.clone(),
            pack: Arc::clone(&pack),
        });
        pack
    }

    /// Takes a place under the chat post's cap at `now`: `false` when the minute's places are spent.
    pub fn take_chat_post(&self, now: DateTime<Utc>) -> bool {
        lock(&self.chat_posts).take(now)
    }

    /// Shows the held room with the Party progress: the name, the reveal hint (AGN-04) and the match (AGN-03). Publishes only
    /// a change, so a reading that changes nothing sends nothing to the window.
    pub fn publish_room(&self) {
        let room = self.assignment.borrow().current().map(|assignment| {
            let progress = lock(&self.party);
            let confirmed = lock(&self.confirmed_run)
                .as_ref()
                .is_some_and(|(room, run)| {
                    room == assignment.room.as_str() && *run == assignment.run
                });
            RoomView {
                game_name: assignment.expected_game_name.as_str().to_string(),
                needs_reveal: progress.needs_reveal(),
                matched: progress.matched(),
                confirmed,
                elsewhere: confirmed
                    && lock(&self.elsewhere).is_elsewhere(assignment.room.as_str(), assignment.run),
                game_closed: !self.game_running.load(Ordering::SeqCst),
            }
        });
        if self.hub.snapshot().room != room {
            self.hub.set_room(room);
        }
    }

    /// Records whether the game process runs, as the look found it, and shows the room again when that changed: the window says
    /// the game is closed while it does not run (agent-rejoin-fix ARJ-08).
    ///
    /// The system mirrors the game (game-closed-mirror GCM-05): when the game stops, the confirmed run and the Party progress
    /// of the held assignment are forgotten, and the assignment is kept, so the Party step reads the room's game name again and
    /// posts it once the game is back. The server marks the member game closed from the heartbeat and lifts the mark on that post.
    pub fn set_game_running(&self, running: bool) {
        if self.game_running.swap(running, Ordering::SeqCst) != running {
            if !running {
                lock(&self.party).game_stopped();
                *lock(&self.confirmed_run) = None;
            }
            self.publish_room();
        }
    }

    /// The API accepted the observation of this run (ARL-03): the window says the presence is confirmed until the run changes
    /// or the room ends. Holds the run, not the name, and publishes the room.
    pub fn confirm_run(&self, room: &str, run: NonZeroU64) {
        *lock(&self.confirmed_run) = Some((room.to_string(), run));
        self.publish_room();
    }

    /// A 401 on any request: the token goes, the room goes, and the pairing loop shows a new code (AGS-08).
    pub fn on_unauthorized(&self, tokens: &dyn TokenStore) {
        self.change(tokens, PairedDevice::on_unauthorized);
    }

    /// A 426 on any request: the API loops stop until an update installs, and the update loop checks now (AGS-27).
    pub fn on_upgrade_required(&self, tokens: &dyn TokenStore) {
        self.change(tokens, PairedDevice::on_upgrade_required);
    }

    /// Applies what a failed API request means for the whole agent: a 401 is `on_unauthorized`, a 426 is
    /// `on_upgrade_required`. Every other error changes nothing here; each loop decides what its own failure means.
    pub fn handle_api_error(&self, error: &ApiError, tokens: &dyn TokenStore) {
        match error {
            ApiError::Unauthorized => self.on_unauthorized(tokens),
            ApiError::UpgradeRequired => self.on_upgrade_required(tokens),
            _ => {}
        }
    }

    /// The current retry epoch. A retry that started under an older epoch was overtaken by a 401 or a 426.
    pub fn epoch(&self) -> u64 {
        lock(&self.device).retry_epoch()
    }

    pub fn count_dropped_observation(&self) {
        self.observations_dropped.fetch_add(1, Ordering::SeqCst);
    }

    /// Observations dropped after their retries ran out or were overtaken (AD-051).
    pub fn dropped_observations(&self) -> u64 {
        self.observations_dropped.load(Ordering::SeqCst)
    }

    /// Whether the API loops may run: the agent holds a token and no 426 is pending.
    pub fn api_allowed(&self) -> bool {
        lock(&self.device).api_allowed()
    }

    /// Whether the pairing loop may run: no 426 is pending.
    pub fn pairing_allowed(&self) -> bool {
        lock(&self.device).pairing_allowed()
    }

    /// Resolves once `allowed` holds, re-checking whenever the paired or update state changes.
    pub async fn wait_until_allowed(&self, allowed: fn(&DeviceState) -> bool) {
        let mut paired = self.paired.subscribe();
        let mut blocked = self.update_required.subscribe();
        while !allowed(self) {
            tokio::select! {
                _ = paired.changed() => {}
                _ = blocked.changed() => {}
            }
        }
    }

    /// Resolves once `allowed` stops holding: the stream reader uses it to close a connection on a 401 or a 426.
    pub async fn wait_until_closed(&self, allowed: fn(&DeviceState) -> bool) {
        let mut paired = self.paired.subscribe();
        let mut blocked = self.update_required.subscribe();
        while allowed(self) {
            tokio::select! {
                _ = paired.changed() => {}
                _ = blocked.changed() => {}
            }
        }
    }

    /// Sleeps until `deadline`. Returns `true` when the deadline passed while `allowed` still holds, `false` as soon as
    /// it stops holding (a 401 or a 426 interrupts the sleep).
    pub async fn sleep_while_allowed(
        &self,
        deadline: Instant,
        allowed: fn(&DeviceState) -> bool,
    ) -> bool {
        let mut paired = self.paired.subscribe();
        let mut blocked = self.update_required.subscribe();
        loop {
            if !allowed(self) {
                return false;
            }
            if Instant::now() >= deadline {
                return true;
            }
            tokio::select! {
                () = tokio::time::sleep_until(deadline) => {}
                _ = paired.changed() => {}
                _ = blocked.changed() => {}
            }
        }
    }

    /// Runs one rule of the aggregate, mirrors its flags onto the wake signals and applies the effects it returns.
    fn change(&self, tokens: &dyn TokenStore, rule: fn(&mut PairedDevice) -> Vec<DeviceEffect>) {
        let effects = {
            let mut device = lock(&self.device);
            let effects = rule(&mut device);
            self.publish(&device);
            effects
        };
        self.apply(tokens, &effects);
    }

    /// Mirrors the aggregate's flags onto the watch channels the loops wait on.
    fn publish(&self, device: &PairedDevice) {
        self.paired.send_replace(device.is_paired());
        self.update_required.send_replace(device.update_required());
    }

    /// Applies each effect, in the order the rule returned it.
    fn apply(&self, tokens: &dyn TokenStore, effects: &[DeviceEffect]) {
        for effect in effects {
            match effect {
                DeviceEffect::ForgetToken => tokens.delete(),
                DeviceEffect::ClearRoom => {
                    self.assignment.send_modify(RoomAssignment::clear);
                    lock(&self.party).follow(None);
                    *lock(&self.confirmed_run) = None;
                    self.hub.set_room(None);
                }
                // The retry epoch moved with the aggregate; a waiting retry compares it and drops its observation.
                DeviceEffect::DropPendingRetries => {}
                DeviceEffect::AskNewCode => self.hub.set_pairing(PairingView::Requesting),
                DeviceEffect::RequireUpdate => self.hub.set_update(UpdateView::Required),
                DeviceEffect::CheckForUpdateNow => self.update_now.notify_one(),
            }
        }
    }
}

fn lock<T>(value: &Mutex<T>) -> MutexGuard<'_, T> {
    value.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The pack of one set of chat phrases over one base pack.
struct ChatLanguage {
    base: Arc<LanguagePack>,
    phrases: Phrases,
    pack: Arc<LanguagePack>,
}

#[cfg(test)]
mod tests {
    use std::num::NonZeroU64;
    use std::sync::{Arc, Mutex};
    use std::time::Duration;

    use d2rmm_agent_domain::room_assignment::{Assignment, GameName, RoomId};

    use super::DeviceState;
    use crate::fakes::{MemoryTokens, NullSink};
    use crate::ports::{ApiError, TokenStore};
    use crate::secret::Secret;
    use crate::view::{HotkeyFailure, HotkeyPress, PairingView, RoomView, UpdateView};

    const TOKEN: &str = "d2rmm_a_0123456789abcdefghijklmnopqrstuvwxyzABCDE";

    /// remote-config: the pack of the configured chat phrases is built once for the same phrases, and again after a change.
    #[test]
    fn the_chat_pack_is_built_once_per_phrases() {
        use d2rmm_agent_domain::language::LanguagePack;
        use d2rmm_agent_domain::remote_config::{Phrases, Words};
        use std::sync::atomic::{AtomicUsize, Ordering};

        let (device, _tokens) = paired();
        let base = Arc::new(LanguagePack::english());
        let builds = AtomicUsize::new(0);
        let mut phrases = Phrases {
            en: Words {
                joined_game: Some("entered".to_string()),
                ..Words::default()
            },
            ..Phrases::default()
        };
        let get = |phrases: &Phrases| {
            device.chat_language(&base, phrases, || {
                builds.fetch_add(1, Ordering::SeqCst);
                base.with_phrases(phrases)
            })
        };
        let first = get(&phrases);
        for _ in 0..10 {
            assert!(
                Arc::ptr_eq(&first, &get(&phrases)),
                "the same pack is reused"
            );
        }
        assert_eq!(builds.load(Ordering::SeqCst), 1);

        phrases.en.joined_game = Some("arrived".to_string());
        let second = get(&phrases);
        assert!(!Arc::ptr_eq(&first, &second));
        assert_eq!(builds.load(Ordering::SeqCst), 2);
        assert!(Arc::ptr_eq(&second, &get(&phrases)));
        assert_eq!(builds.load(Ordering::SeqCst), 2);
    }

    /// A paired device and a token store that holds its token, with every port faked in memory.
    fn paired() -> (DeviceState, MemoryTokens) {
        let tokens = MemoryTokens::default();
        tokens
            .save(&Secret::new(TOKEN))
            .expect("the memory store accepts a write");
        let device = DeviceState::new(Arc::new(NullSink));
        device.set_paired(true);
        (device, tokens)
    }

    fn assignment() -> Assignment {
        Assignment {
            room: RoomId::new("7d9f2c1e-0000-4000-8000-000000000001"),
            run: NonZeroU64::MIN,
            expected_game_name: GameName::new("mmbaalh-12"),
            members: Vec::new(),
        }
    }

    /// Every event recorded while it is the default subscriber, as `message slot=value`.
    #[derive(Default)]
    struct Events(Mutex<Vec<String>>);

    struct Line(String);

    impl tracing::field::Visit for Line {
        fn record_str(&mut self, field: &tracing::field::Field, value: &str) {
            self.0.push_str(&format!(" {}={value}", field.name()));
        }

        fn record_debug(&mut self, field: &tracing::field::Field, value: &dyn std::fmt::Debug) {
            if field.name() == "message" {
                self.0.insert_str(0, &format!("{value:?}"));
            } else {
                self.0.push_str(&format!(" {}={value:?}", field.name()));
            }
        }
    }

    impl tracing::Subscriber for Events {
        fn enabled(&self, _metadata: &tracing::Metadata<'_>) -> bool {
            true
        }

        fn new_span(&self, _attrs: &tracing::span::Attributes<'_>) -> tracing::Id {
            tracing::Id::from_u64(1)
        }

        fn record(&self, _span: &tracing::Id, _values: &tracing::span::Record<'_>) {}

        fn record_follows_from(&self, _span: &tracing::Id, _follows: &tracing::Id) {}

        fn event(&self, event: &tracing::Event<'_>) {
            let mut line = Line(String::new());
            event.record(&mut line);
            self.0.lock().expect("events").push(line.0);
        }

        fn enter(&self, _span: &tracing::Id) {}

        fn exit(&self, _span: &tracing::Id) {}
    }

    #[test]
    fn a_refused_hotkey_is_one_event_with_its_reason_and_a_retry_that_fails_again_adds_none() {
        let (device, _tokens) = paired();
        let events = Arc::new(Events::default());
        crate::test_interest::always();
        let guard = tracing::subscriber::set_default(Arc::clone(&events));
        tracing::callsite::rebuild_interest_cache();

        device.set_hotkey_unavailable(Some(HotkeyFailure::Refused));
        device.set_hotkey_unavailable(Some(HotkeyFailure::Refused));
        device.set_hotkey_unavailable(Some(HotkeyFailure::NoManager));
        device.set_hotkey_unavailable(None);
        device.record_hotkey_press(HotkeyPress::Accept);
        device.record_hotkey_press(HotkeyPress::Unmatched);
        drop(guard);

        assert_eq!(
            *events.0.lock().expect("events"),
            [
                "hotkey.unavailable reason=refused",
                "hotkey.unavailable reason=no-manager",
                "hotkey.unmatched"
            ]
        );
    }

    #[test]
    fn unauthorized_applies_forget_clear_drop_ask() {
        let (device, tokens) = paired();
        device.replace_assignment(Some(assignment()));
        device.hub.set_room(Some(RoomView {
            game_name: "mmbaalh-12".to_string(),
            needs_reveal: false,
            matched: false,
            confirmed: false,
            elsewhere: false,
            game_closed: false,
        }));
        let epoch = device.epoch();

        device.on_unauthorized(&tokens);

        assert!(tokens.load().is_none(), "ForgetToken deletes the token");
        assert!(!device.is_paired(), "the agent is no longer paired");
        assert!(
            device.assignment.borrow().current().is_none(),
            "ClearRoom clears the assignment"
        );
        assert_eq!(
            device.hub.snapshot().room,
            None,
            "ClearRoom clears the room"
        );
        assert_eq!(
            device.hub.snapshot().pairing,
            PairingView::Requesting,
            "AskNewCode shows the pairing screen"
        );
        assert_eq!(
            device.epoch(),
            epoch + 1,
            "DropPendingRetries overtakes pending retries"
        );
    }

    #[tokio::test(start_paused = true)]
    async fn upgrade_required_applies_require_drop_check_now() {
        let (device, tokens) = paired();
        assert!(
            device.api_allowed(),
            "a paired agent with no 426 may call the API"
        );
        let epoch = device.epoch();

        device.on_upgrade_required(&tokens);

        assert!(!device.api_allowed(), "a pending 426 blocks the API loops");
        assert!(
            *device.update_required.borrow(),
            "RequireUpdate raises the gate"
        );
        assert_eq!(
            device.hub.snapshot().update,
            UpdateView::Required,
            "RequireUpdate shows update required"
        );
        assert_eq!(
            device.epoch(),
            epoch + 1,
            "DropPendingRetries overtakes pending retries"
        );
        tokio::time::timeout(Duration::from_secs(1), device.update_now.notified())
            .await
            .expect("CheckForUpdateNow wakes the update check at once");
        assert!(device.is_paired(), "a 426 keeps the token");
    }

    #[test]
    fn handle_api_error_routes_401_and_426_only() {
        let other_errors = [
            ApiError::Network,
            ApiError::Server,
            ApiError::Invalid,
            ApiError::Gone,
            ApiError::Pending,
            ApiError::RateLimited { retry_after: None },
        ];
        for error in other_errors {
            let (device, tokens) = paired();
            device.handle_api_error(&error, &tokens);
            assert!(tokens.load().is_some(), "{error:?} keeps the token");
            assert!(device.is_paired(), "{error:?} keeps the agent paired");
            assert!(!*device.update_required.borrow(), "{error:?} sets no 426");
            assert_eq!(device.epoch(), 0, "{error:?} overtakes no retry");
        }

        let (device, tokens) = paired();
        device.handle_api_error(&ApiError::Unauthorized, &tokens);
        assert!(tokens.load().is_none(), "a 401 deletes the token");
        assert_eq!(device.epoch(), 1);

        let (device, tokens) = paired();
        device.handle_api_error(&ApiError::UpgradeRequired, &tokens);
        assert!(*device.update_required.borrow(), "a 426 sets the flag");
        assert_eq!(device.epoch(), 1);
    }

    fn confirmed_view(device: &DeviceState) -> Option<bool> {
        device.hub.snapshot().room.map(|room| room.confirmed)
    }

    fn assignment_of(room: &str, run: u64) -> Assignment {
        Assignment {
            room: RoomId::new(room),
            run: NonZeroU64::new(run).expect("a non-zero run"),
            expected_game_name: GameName::new("mmbaalh-12"),
            members: Vec::new(),
        }
    }

    #[test]
    fn a_dropped_assignment_takes_its_confirmation_with_it_and_the_same_run_handed_again_is_not_confirmed()
     {
        let (device, _tokens) = paired();
        let held = assignment();
        device.replace_assignment(Some(held.clone()));
        device.confirm_run(held.room.as_str(), held.run);
        assert!(device.run_confirmed(&held));
        assert_eq!(confirmed_view(&device), Some(true));

        device.replace_assignment(None);
        device.publish_room();
        assert_eq!(confirmed_view(&device), None, "no room is held");

        device.replace_assignment(Some(held.clone()));
        device.publish_room();
        assert!(!device.run_confirmed(&held), "ARJ-04: not confirmed again");
        assert_eq!(confirmed_view(&device), Some(false), "the window waits");

        device.confirm_run(held.room.as_str(), held.run);
        assert_eq!(
            confirmed_view(&device),
            Some(true),
            "ARL-03: a new acceptance"
        );
    }

    #[test]
    fn an_assignment_of_another_room_or_run_forgets_the_confirmation_for_good() {
        let held = assignment();
        for other in [
            assignment_of(held.room.as_str(), 2),
            assignment_of("7d9f2c1e-0000-4000-8000-000000000002", 1),
        ] {
            let (device, _tokens) = paired();
            device.replace_assignment(Some(held.clone()));
            device.confirm_run(held.room.as_str(), held.run);

            device.replace_assignment(Some(other));
            device.replace_assignment(Some(held.clone()));

            assert!(
                !device.run_confirmed(&held),
                "the earlier run was forgotten when another came"
            );
        }
    }

    #[test]
    fn the_same_assignment_again_keeps_the_confirmation() {
        let (device, _tokens) = paired();
        let held = assignment();
        device.replace_assignment(Some(held.clone()));
        device.confirm_run(held.room.as_str(), held.run);

        device.replace_assignment(Some(held.clone()));
        device.publish_room();

        assert!(device.run_confirmed(&held), "ARJ-05: nothing changed");
        assert_eq!(confirmed_view(&device), Some(true));
    }

    #[test]
    fn clearing_the_room_forgets_the_confirmation() {
        let (device, tokens) = paired();
        let held = assignment();
        device.replace_assignment(Some(held.clone()));
        device.confirm_run(held.room.as_str(), held.run);

        device.on_unauthorized(&tokens);
        device.replace_assignment(Some(held.clone()));

        assert!(!device.run_confirmed(&held), "ClearRoom forgets the run");
    }

    fn closed_view(device: &DeviceState) -> Option<bool> {
        device.hub.snapshot().room.map(|room| room.game_closed)
    }

    #[test]
    fn a_confirmed_room_says_the_game_is_closed_while_it_does_not_run_and_returns_when_it_runs() {
        let (device, _tokens) = paired();
        let held = assignment();
        device.replace_assignment(Some(held.clone()));
        device.confirm_run(held.room.as_str(), held.run);
        assert_eq!(closed_view(&device), Some(false));

        device.set_game_running(false);
        assert_eq!(closed_view(&device), Some(true), "the game closed");
        // game-closed-mirror GCM-05 supersedes ARJ-08 here: the system mirrors the game, so a closed game forgets the confirmed
        // run (the assignment stays), and the Party step confirms it again when the name is read.
        assert_eq!(
            confirmed_view(&device),
            Some(false),
            "the closed game is not confirmed"
        );
        assert!(!device.run_confirmed(&held), "the run is forgotten");

        device.set_game_running(true);
        assert_eq!(closed_view(&device), Some(false), "the game runs again");
        assert_eq!(
            confirmed_view(&device),
            Some(false),
            "waiting for the name to be read again"
        );
    }

    #[test]
    fn a_room_never_confirmed_says_the_game_is_closed_too_and_a_window_that_has_not_looked_does_not()
     {
        let (device, _tokens) = paired();
        device.replace_assignment(Some(assignment()));
        device.publish_room();
        assert_eq!(closed_view(&device), Some(false), "no look yet: not closed");

        device.set_game_running(false);

        assert_eq!(closed_view(&device), Some(true));
        assert_eq!(confirmed_view(&device), Some(false));
    }

    #[test]
    fn a_room_held_after_the_game_closed_starts_closed_and_no_room_shows_no_line() {
        let (device, _tokens) = paired();
        device.set_game_running(false);
        assert_eq!(closed_view(&device), None, "no room, no line");

        device.replace_assignment(Some(assignment()));
        device.publish_room();

        assert_eq!(closed_view(&device), Some(true));
    }
}
