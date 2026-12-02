// Identity, configuration and error schemas shared by the site routes.
import { z } from 'zod';
import { Id, SemVer } from './common.ts';
import { Region } from './queues.ts';

export const TestLoginRequest = z.object({
  name: z.string().max(64),
});
export type TestLoginRequest = z.infer<typeof TestLoginRequest>;

// The staging match body (`POST /v1/staging/match-formed`): the empty JSON object the same-origin guard requires.
export const MatchFormedRequest = z.object({});
export type MatchFormedRequest = z.infer<typeof MatchFormedRequest>;

export const MeResponse = z.object({
  accountId: Id,
  displayName: z.string().max(64),
  // The region of the player's room list (room-list D-02): the Americas until the profile sets another.
  region: Region,
});
export type MeResponse = z.infer<typeof MeResponse>;

// The player's region, set from the profile (`PUT /v1/me/region`, PRF-11). Only the three regions of the glossary.
export const SetRegionRequest = z.object({ region: Region }).strict();
export type SetRegionRequest = z.infer<typeof SetRegionRequest>;

// The query of `GET /v1/auth/bnet/login` (preview sign-in, PSI-01): the address of a feature preview to return to. The API
// checks it against its allowed domain (PSI-02); the contract only bounds its size.
export const BnetLoginQuery = z.object({ return: z.string().max(256).optional() });
export type BnetLoginQuery = z.infer<typeof BnetLoginQuery>;

// The body of `POST /v1/auth/bnet/preview-exchange` (PSI-04): the one-use code from the preview's address fragment. An empty or malformed code is refused by the use case with the same answer as any other bad code.
export const PreviewSignInExchangeRequest = z.object({ code: z.string().max(128) }).strict();
export type PreviewSignInExchangeRequest = z.infer<typeof PreviewSignInExchangeRequest>;

export const ConfigResponse = z.object({
  stagingEndpoints: z.boolean(),
  minAgentVersion: SemVer,
  // True when Battle.net sign-in is configured: the site offers its button only then (IDB-06).
  bnetSignIn: z.boolean(),
  // The detail tier of the environment's telemetry (ADR 037, OBT-01): the site reads it once at start. `full` is staging
  // and local; everything else is `production`.
  telemetryTier: z.enum(['full', 'production']),
});
export type ConfigResponse = z.infer<typeof ConfigResponse>;

export const ErrorResponse = z.object({
  error: z.string().min(1).max(64),
  fields: z.array(z.string()).optional(),
});
export type ErrorResponse = z.infer<typeof ErrorResponse>;

// The telemetry relay's answers (`POST /v1/telemetry/traces`, OBS-42). `202` has no content: the relay never returns what the
// backend answered. Every other status is the shared error body, with `429` for the rate and budget refusals.
export const RelayAccepted = z.undefined();
export type RelayAccepted = z.infer<typeof RelayAccepted>;
