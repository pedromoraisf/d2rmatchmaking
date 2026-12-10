// One agent view per window state and per attention cause, for the component tests and the stories (AGW-02…AGW-08).
import type { AgentView, RoomState } from '../shared/labels.ts';

export const FIXTURE_HOTKEY = 'Ctrl+Shift+A';
export const FIXTURE_GAME_NAME = 'mmbaalh-34';
export const FIXTURE_VERSION = '0.5.0';

const BASE: AgentView = {
  pairing: 'paired',
  connectivity: 'connected',
  room: null,
  update: 'idle',
  readyCheckOpen: false,
  hotkey: FIXTURE_HOTKEY,
  diagnostics: null,
};

const room = (overrides: Partial<RoomState> = {}): RoomState => ({
  gameName: FIXTURE_GAME_NAME,
  needsReveal: false,
  matched: false,
  ...overrides,
});

export const PAIR_VIEW: AgentView = {
  ...BASE,
  pairing: { showingCode: { code: '482915', minutesLeft: 4 } },
};
export const CONNECTED_VIEW: AgentView = { ...BASE };
export const READY_CHECK_VIEW: AgentView = { ...BASE, readyCheckOpen: true };
export const JOINING_VIEW: AgentView = { ...BASE, room: room({ needsReveal: true }) };
export const ELSEWHERE_VIEW: AgentView = { ...BASE, room: room({ matched: true, elsewhere: true }) };
export const GAME_CLOSED_VIEW: AgentView = {
  ...BASE,
  room: room({ matched: true, confirmed: true, gameClosed: true }),
};
export const CONFIRMED_VIEW: AgentView = { ...BASE, room: room({ matched: true, confirmed: true }) };

export const ATTENTION_VIEWS = {
  updateRequired: { ...BASE, update: 'required' },
  offline: { ...BASE, connectivity: 'unreachable' },
  pairingFailed: { ...BASE, pairing: 'saveFailed' },
  hotkeyRefused: { ...BASE, hotkeyUnavailable: 'refused' },
  updateFailed: { ...BASE, update: 'failed' },
  noFrame: {
    ...BASE,
    capture: {
      brightness: 0,
      blank: true,
      windowWidth: null,
      windowHeight: null,
      party: null,
      method: 'none',
      readRatePercent: 0,
      reason: 'nothing',
    },
  },
  notVerified: {
    ...BASE,
    capture: {
      brightness: 40,
      blank: false,
      windowWidth: null,
      windowHeight: null,
      party: null,
      method: 'graphics-capture',
      readRatePercent: 100,
      resolutionNotVerified: true,
    },
  },
} satisfies Record<string, AgentView>;
