// The agent window's text rules as pure functions (design.md § UI; AGS-05, AGS-31, AGS-32). The core decides every state
// and publishes it as one AgentView; this file names the translation key that renders each state, so the window holds
// no rule of its own.

export type PairingState =
  | 'requesting'
  | { showingCode: { code: string; minutesLeft: number } }
  | 'paused'
  | 'rateLimited'
  | 'unreachable'
  | 'saveFailed'
  | 'paired';

export type Connectivity = 'connected' | 'unreachable';

export type UpdateState = 'idle' | 'failed' | 'required';

export interface RoomState {
  gameName: string;
  // The Party panel showed the masked game name and no match has come yet (AGN-04).
  needsReveal: boolean;
  // The Party panel showed the expected game name in this run (AGN-03).
  matched: boolean;
  // The API accepted the observation for the held run (ARL-03). The core omits it while false.
  confirmed?: boolean;
  // The Party panel showed another game's name on two looks in a row after the presence was confirmed (ARL-08). The core
  // omits it while false, and never sends the other name.
  elsewhere?: boolean;
  // The game is not running (ARJ-08). The core omits it while false. The window then says the game is closed, for a confirmed
  // run too, and returns to the run's state when the game runs again.
  gameClosed?: boolean;
}

export interface RejectedSlot {
  slot: number;
  // A short code (`name-disagree`, `level-unread`…): never the text the screen showed.
  reason: string;
}

// What the last look at the game window read: counts, the frame size and codes, shown in the window only.
export interface Diagnostics {
  screen: 'unknown' | 'characterSelect' | 'inGame' | 'automapOpen';
  frameWidth: number;
  frameHeight: number;
  cardsRead: number;
  cardsSettled: number;
  // How many popup options were found by their word (0 to 3): a count, never a text.
  popupOptionsFound: number;
  rejected: RejectedSlot[];
  // `not-sent`, `ok` or the kind of the error the last post carried.
  post: string;
}

// What the last Party look saw, as state: never the text the field showed.
export interface PartyLook {
  panelOpen: boolean;
  field: 'notRead' | 'empty' | 'masked' | 'text';
  matched: boolean;
  // How the field was read; absent or null when it was not.
  detail?: FieldDetail | null;
}

// How the Game Name field was read: where, by how many OCR variants and, for another name, the edit operations of the
// closest variant against the expected name (`sub(l>9)@9`, `?` for a character outside [a-z0-9 -], `far`, `same`).
export interface FieldDetail {
  source: 'label' | 'labelLine' | 'layoutBox';
  variants: number;
  diff: string | null;
}

// What the capture itself holds: numbers and booleans, never a pixel (the geometry-or-blank-frame check).
export interface CaptureDiagnostics {
  brightness: number;
  blank: boolean;
  windowWidth: number | null;
  windowHeight: number | null;
  party: PartyLook | null;
  // The method that gave the last usable frame, as the core's fixed word, or `none` (capture-cascade CAP-07).
  method: CaptureMethodWord;
  // The usable share of the last looks, a whole percent.
  readRatePercent: number;
  // Present when the game runs and no method gave a usable frame (CAP-02).
  reason?: 'nothing';
  // The frames are usable, no screen was recognised for a minute and the size is one no real print has proved (ARR-08).
  resolutionNotVerified?: boolean;
}

export type CaptureMethodWord = 'print-window' | 'graphics-capture' | 'screen-crop' | 'none';

// Why the OS did not let the agent register the hotkey it wants (AST-08, RDY-07): a closed set of codes from the core, no
// OS text.
export type HotkeyFailure = 'no-manager' | 'refused' | 'unmapped' | 'dispatch';

// The last hotkey press the agent received from the OS; absent until the first one.
export type HotkeyPress = 'accept' | 'unmatched';

export interface AgentView {
  pairing: PairingState;
  connectivity: Connectivity;
  room: RoomState | null;
  update: UpdateState;
  // A ready check is open for the account: the hotkey that accepts it is registered (RDY-07).
  readyCheckOpen: boolean;
  // The keys that accept a ready check (RDY-07, AST-01), as the core spells them.
  hotkey: string;
  // Why the OS refused to register the hotkey while it is wanted (AST-08); absent when it is registered.
  hotkeyUnavailable?: HotkeyFailure;
  // The last hotkey press the OS delivered to the agent (proves delivery); absent until the first one.
  lastPress?: HotkeyPress;
  diagnostics: Diagnostics | null;
  // Absent until the first frame was captured.
  capture?: CaptureDiagnostics;
  // The version of the remote configuration the agent runs; absent for the built-in defaults, version 0 (RCF-08).
  configVersion?: number;
}

export interface Label {
  key: string;
  values?: Record<string, string | number>;
}

export type Translate = (key: string, values?: Record<string, string | number>) => string;

// The hint to reveal the game name: shown while the agent holds the room, the Party panel showed the masked name and no
// match has come for this run (AGN-04).
export function revealLabel(room: RoomState | null): Label | null {
  return room !== null && room.needsReveal && !room.matched ? { key: 'room.revealHint' } : null;
}

export function translateLabel(translate: Translate, label: Label): string {
  return translate(label.key, label.values);
}
