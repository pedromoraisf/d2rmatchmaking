// The one rule that picks what the window shows (AGW-02). The components draw what they are given; this function holds
// the order. It reads the view the core publishes and the stored consent, nothing else.
import type { AgentView } from '../shared/labels.ts';

export type AttentionCause =
  | 'updateRequired'
  | 'offline'
  | 'pairingFailed'
  | 'hotkeyRefused'
  | 'updateFailed'
  | 'noFrame'
  | 'notVerified';

export type WindowState =
  | { screen: 'terms' }
  | { screen: 'attention'; cause: AttentionCause }
  | { screen: 'readyCheck' }
  | { screen: 'confirmed' }
  | { screen: 'joining' }
  | { screen: 'connected' }
  | { screen: 'pair' };

// Why the window needs the player's attention, the first cause of this order, or null (AGW-08).
export function attentionCause(view: AgentView): AttentionCause | null {
  if (view.update === 'required') {
    return 'updateRequired';
  }
  if (view.pairing === 'unreachable' || (view.pairing === 'paired' && view.connectivity === 'unreachable')) {
    return 'offline';
  }
  if (view.pairing === 'saveFailed') {
    return 'pairingFailed';
  }
  if (view.hotkeyUnavailable !== undefined) {
    return 'hotkeyRefused';
  }
  if (view.update === 'failed') {
    return 'updateFailed';
  }
  if (view.capture?.reason === 'nothing') {
    return 'noFrame';
  }
  if (view.capture?.resolutionNotVerified === true) {
    return 'notVerified';
  }
  return null;
}

// Before the first state the core publishes (`view` null) the window is asking for a code: the pairing screen.
export function windowState(view: AgentView | null, consent: boolean): WindowState {
  if (!consent) {
    return { screen: 'terms' };
  }
  if (view === null) {
    return { screen: 'pair' };
  }
  const cause = attentionCause(view);
  if (cause !== null) {
    return { screen: 'attention', cause };
  }
  if (view.readyCheckOpen) {
    return { screen: 'readyCheck' };
  }
  // A closed game is never "you are in" (ARJ-08): the joining screen says it is closed.
  if (view.room?.confirmed === true && view.room.elsewhere !== true && view.room.gameClosed !== true) {
    return { screen: 'confirmed' };
  }
  if (view.room !== null) {
    return { screen: 'joining' };
  }
  return view.pairing === 'paired' ? { screen: 'connected' } : { screen: 'pair' };
}
