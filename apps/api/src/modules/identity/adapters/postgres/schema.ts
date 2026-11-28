import type { Generated } from 'kysely';

/** The Identity module's tables (design.md § Data Models). Owned by this module; no other module reads them. */
export interface IdentityDatabase {
  'identity.accounts': {
    id: string;
    battletag: string;
    display_name: string;
    test_key: string | null;
    bnet_sub: string | null;
    /** The player's region (room-list D-02); `americas` until the profile sets it. */
    region: Generated<'americas' | 'europe' | 'asia'>;
    created_at: Date;
  };
  'identity.sessions': {
    token_hash: string;
    account_id: string;
    expires_at: Date;
  };
  'identity.characters': {
    id: Generated<string>;
    account_id: string;
    name: string;
    class: string;
    level: number;
    hardcore: boolean;
    ladder: string | null;
    era: string | null;
    unlocked_difficulties: string[];
    read_at: Date;
  };
}
