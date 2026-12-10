// Site root: reads the configuration, the signed-in player, the agent and the room, then keeps them current from the
// stream. Every stream open and every action re-reads what it may have changed.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type {
  AgentView,
  CharacterView,
  ConfigResponse,
  MeResponse,
  QueueTicketView,
  ReadyCheckView,
} from '@d2rmm/contracts';
import { useTranslation } from 'react-i18next';
import { AgentPill } from '../features/agents/AgentPill.tsx';
import { PairingSteps } from '../features/agents/PairingSteps.tsx';
import { PresencePanel } from '../features/agents/PresencePanel.tsx';
import { HomePage } from '../features/home/HomePage.tsx';
import { ProfilePage } from '../features/profile/ProfilePage.tsx';
import { isLegacyMatchmakingPath, ROOM_LIST_PATH } from '../shared/legacy-paths.ts';
import { isProfilePath } from '../shared/profile-path.ts';
import { CharacterList } from '../features/identity/CharacterList.tsx';
import { BNET_LOGIN_PATH, SignInPanel } from '../features/identity/SignInPanel.tsx';
import { RoomArea } from '../features/lobby-room/RoomArea.tsx';
import type { RoomShown } from '../features/lobby-room/room-shown.ts';
import { ReadyCheckOverlay } from '../features/quick-match/ReadyCheckOverlay.tsx';
import { QuickMatchDialog } from '../features/quick-match/QuickMatchDialog.tsx';
import { QuickMatchNotices } from '../features/quick-match/QuickMatchNotices.tsx';
import { SearchingBanner } from '../features/quick-match/SearchingBanner.tsx';
import { quickMatchFilters } from '../features/quick-match/list-filters.ts';
import { formatWait } from '../features/quick-match/format-wait.ts';
import { characterGate, type QuickMatchFilters } from '../features/quick-match/quick-match-request.ts';
import { usePenalty } from '../features/quick-match/use-penalty.ts';
import { reasonKey } from '../shared/queue-labels.ts';
import { StartTestMatchButton } from '../features/lobby-room/StartTestMatchButton.tsx';
import { type ApiClient, type ApiResult, createApiClient } from '../shared/api-client.ts';
import { setSiteJourney, tracedAction, tracingFetcher } from '../shared/telemetry.ts';
import { currentTier, subscribeTier } from '../shared/telemetry-tier.ts';
import {
  applyRoomListEvent,
  EMPTY_ROOM_LIST,
  type RoomListState,
} from '../features/room-list/room-list-state.ts';
import { RoomListScreen } from '../features/room-list/RoomListScreen.tsx';
import { openSiteStream, type StreamOpener } from '../shared/stream.ts';
import { AGENT_DOWNLOAD_URL, Layout } from './Layout.tsx';
import { readWhenAwake, type WakeOptions } from './wake-retry.ts';
import { clearSignInFailure, signInFailedIn } from './sign-in-failure.ts';
import { CODE_SIGNING_PATH, REPOSITORY_URL } from './signing-policy.ts';
import {
  applyStreamEvent,
  isEndedRoom,
  mergeRoomRead,
  roomListShown,
  shownRoom,
  type ReadyOutcome,
  type SiteNotice,
} from './site-state.ts';

export interface AppProps {
  client?: ApiClient;
  /** Test seam for the wait on a sleeping server (DLP-07). */
  sleep?: (ms: number) => Promise<void>;
  openStream?: StreamOpener;
  /** Whether the latest installer is code-signed (AGR-09), read once in main.tsx and passed to every frame. */
  installerSigned?: boolean;
  /** The exchange of a preview's sign-in code, started once in main.tsx before the page read anything (PSI-09). */
  previewSignIn?: Promise<ApiResult<MeResponse>> | null;
}

interface Ready {
  status: 'ready';
  config: ConfigResponse;
  session: MeResponse | null;
  agent: AgentView | null;
  room: RoomShown | null;
  characters: CharacterView[];
  pairedNotice: boolean;
  queue: QueueTicketView | null;
  queueNotice: SiteNotice;
  /** The open ready check the player is in; the site reads it from the stream only (RDY-01). */
  readyCheck: ReadyCheckView | null;
  /** How the last ready check ended, until the player dismisses it (QMT-07). */
  readyOutcome: ReadyOutcome | null;
}

type Boot = { status: 'loading' } | { status: 'waking' } | { status: 'failed' } | Ready;

const defaultClient = createApiClient(tracingFetcher((url, init) => fetch(url, init)));
/**
 * How often an agent shown online is read again: 12 times an hour (stream-egress SEG-05). The API tells the site once when
 * an agent goes quiet, within a second of its 45 s limit, so this read is only the safety net for an event that was lost.
 * The load journey reads at the same rate (`PRESENCE_EVERY_SECONDS`, scripts/load/lib/journey-state.mjs).
 */
export const AGENT_PRESENCE_REREAD_MS = 300_000;

const defaultOpenStream: StreamOpener = (handlers, options) =>
  openSiteStream(handlers, (url) => new EventSource(url), options);

// A 401 on /v1/me is the signed-out view, not a failure (AWS-03, AWS-04).
async function loadBoot(client: ApiClient, wake: WakeOptions): Promise<Boot> {
  const config = await readWhenAwake((signal) => client.config(signal), wake);
  if (!config.ok) {
    return { status: 'failed' };
  }
  const me = await client.me();
  if (!me.ok) {
    return me.failure === 'unauthenticated'
      ? {
          status: 'ready',
          config: config.value,
          session: null,
          agent: null,
          room: null,
          characters: [],
          pairedNotice: false,
          queue: null,
          queueNotice: null,
          readyCheck: null,
          readyOutcome: null,
        }
      : { status: 'failed' };
  }
  const [agent, room, characters, queue, readyCheck] = await Promise.all([
    client.myAgent(),
    client.myRoom(),
    client.myCharacters(),
    client.myQueueTicket(),
    client.myReadyCheck(),
  ]);
  return {
    status: 'ready',
    config: config.value,
    session: me.value,
    agent: agent.ok ? agent.value : null,
    room: room.ok ? shownRoom(room.value) : null,
    characters: characters.ok ? characters.value.characters : [],
    pairedNotice: false,
    queue: queue.ok ? queue.value.ticket : null,
    queueNotice: null,
    readyCheck: readyCheck.ok ? readyCheck.value : null,
    readyOutcome: null,
  };
}

export function App({
  client = defaultClient,
  openStream = defaultOpenStream,
  sleep,
  installerSigned = false,
  previewSignIn = null,
}: AppProps) {
  const { t } = useTranslation();
  const [boot, setBoot] = useState<Boot>({ status: 'loading' });
  const signedIn = boot.status === 'ready' && boot.session !== null;
  // Quick match (QMT-01 … QMT-07): the filters and character the step opened with, and what the page knows that the stream does
  // not say: whether the player asked to leave the queue, and which check the player declined.
  const [quickMatchOpen, setQuickMatchOpen] = useState<{
    filters: QuickMatchFilters;
    character: CharacterView | null;
  } | null>(null);
  const [leaveAsked, setLeaveAsked] = useState(false);
  const [declinedCheck, setDeclinedCheck] = useState<string | null>(null);
  // The five minutes after a ready check the player did not answer (QMT-07): the button says so before a request.
  const penaltyLeft = usePenalty(boot.status === 'ready' ? boot.readyOutcome : null);

  // The ids of this player's journey go on the site's spans from now on (OBT-07); the BattleTag only in the full tier.
  const tier = useSyncExternalStore(subscribeTier, currentTier);
  const journeyAccount = boot.status === 'ready' ? (boot.session?.accountId ?? null) : null;
  const journeyName = boot.status === 'ready' ? (boot.session?.displayName ?? null) : null;
  const journeyRoom = boot.status === 'ready' ? (boot.room?.roomId ?? null) : null;
  const journeyTicket = boot.status === 'ready' ? (boot.queue?.id ?? null) : null;
  const journeyCheck = boot.status === 'ready' ? (boot.readyCheck?.id ?? null) : null;
  useEffect(() => {
    setSiteJourney(
      {
        accountId: journeyAccount ?? undefined,
        battletag: journeyName ?? undefined,
        roomId: journeyRoom ?? undefined,
        ticketId: journeyTicket ?? undefined,
        readyCheckId: journeyCheck ?? undefined,
      },
      tier,
    );
  }, [journeyAccount, journeyName, journeyRoom, journeyTicket, journeyCheck, tier]);

  // The Battle.net callback's failure flag is read once, on the first render, and then removed from the address bar.
  const [callbackFailed] = useState(() => signInFailedIn(window.location.search));
  // A preview's code that the API refused ends like a refused callback: the same message, still signed out (PSI-09).
  const [exchangeFailed, setExchangeFailed] = useState(false);
  const signInFailed = callbackFailed || exchangeFailed;
  useEffect(() => {
    clearSignInFailure(window.location, window.history);
  }, []);

  // The matchmaking page is gone (QMT-08): its old address shows the room list and the address bar says so.
  useEffect(() => {
    if (isLegacyMatchmakingPath(window.location.pathname)) {
      window.history.replaceState(window.history.state, '', ROOM_LIST_PATH);
    }
  }, []);

  // The list of open rooms comes from the stream only (RLU-06); it is shown while the player is in no room, and the stream
  // carries it (`rooms=1`) only then (D-09). Leaving the list drops it, and the next open brings a new snapshot.
  const [roomList, setRoomList] = useState<RoomListState>(EMPTY_ROOM_LIST);
  const endedRoomShown = boot.status === 'ready' && isEndedRoom(boot.room);
  const listShown = roomListShown(
    signedIn,
    boot.status === 'ready',
    boot.status === 'ready' ? boot.room : null,
  );

  // Stream events applied so far. A read that an event overtook may answer older than that event, so its answer is
  // ignored and the site reads again.
  const streamEvents = useRef(0);
  // True while the read that an unparseable event asked for is under way: a burst of such events reads once (SBG-09).
  const rereadingInvalid = useRef(false);

  // The characters are read again on every `characters.updated` (CHR-12). Only the latest read may update the list, so
  // a slow answer to an older read never shows over a newer one. A failed read keeps what is on screen.
  const characterReads = useRef(0);
  const refreshCharacters = useCallback(async () => {
    characterReads.current += 1;
    const read = characterReads.current;
    const listed = await client.myCharacters();
    if (read === characterReads.current && listed.ok) {
      setBoot((current) =>
        current.status === 'ready' ? { ...current, characters: listed.value.characters } : current,
      );
    }
  }, [client]);

  // The player's waiting ticket is read again after every queue change (QUE-15). A failed read keeps what is on screen.
  const refreshQueue = useCallback(async () => {
    const read = await client.myQueueTicket();
    if (read.ok) {
      setBoot((current) =>
        current.status === 'ready' ? { ...current, queue: read.value.ticket, queueNotice: null } : current,
      );
    }
  }, [client]);

  // A room the stream announces carries neither its expiry, the server's time, its activity nor its members' class and level
  // (events carry none, LBR-12, RSC-07): the room is read again and the read is merged into what the events built, so a
  // stage or run the events already reached is never rolled back by an older read.
  const refreshRoom = useCallback(
    async (roomId: string) => {
      const read = await client.myRoom();
      if (!read.ok || read.value.roomId !== roomId) {
        return;
      }
      const view = shownRoom(read.value);
      setBoot((current) =>
        current.status === 'ready' && current.room?.roomId === roomId
          ? { ...current, room: mergeRoomRead(current.room, view) }
          : current,
      );
    },
    [client],
  );

  // Re-reads the agent, the room and the queue. A failed read keeps what is on screen; "no room" (404) clears it.
  const refreshSite = useCallback(async () => {
    void refreshCharacters();
    let overtaken = true;
    while (overtaken) {
      const seen = streamEvents.current;
      const [agent, room, queue, readyCheck] = await Promise.all([
        client.myAgent(),
        client.myRoom(),
        client.myQueueTicket(),
        client.myReadyCheck(),
      ]);
      overtaken = streamEvents.current !== seen;
      if (!overtaken) {
        setBoot((current) =>
          current.status === 'ready'
            ? {
                ...current,
                agent: agent.ok ? agent.value : current.agent,
                room: room.ok ? shownRoom(room.value) : room.failure === 'not-found' ? null : current.room,
                queue: queue.ok ? queue.value.ticket : current.queue,
                // The open check is read again on every load and stream reopen (RDY-11); a failed read keeps what is shown.
                readyCheck: readyCheck.ok ? readyCheck.value : current.readyCheck,
              }
            : current,
        );
      }
    }
  }, [client, refreshCharacters]);

  useEffect(() => {
    let current = true;
    const wake: WakeOptions = {
      onWaking: () => setBoot({ status: 'waking' }),
      active: () => current,
      random: Math.random,
      ...(sleep === undefined ? {} : { sleep }),
    };
    const exchanged = previewSignIn === null ? Promise.resolve(null) : previewSignIn;
    void exchanged
      .then((result) => {
        if (current && result !== null && !result.ok) {
          setExchangeFailed(true);
        }
        return loadBoot(client, wake);
      })
      .then((next) => {
        if (current) {
          setBoot(next);
        }
      });
    return () => {
      current = false;
    };
  }, [client, sleep, previewSignIn]);

  // One stream per signed-in site. Every open re-reads the state, so an event lost in a reconnect is never stale.
  useEffect(() => {
    if (!signedIn) {
      return undefined;
    }
    const closeStream = openStream(
      {
        onOpen: () => {
          void refreshSite();
        },
        // An event the site cannot parse (the room list's two included) is one the API and the site disagree on (a deploy in
        // between): the state is read again, as on an open, and a span names the event's type, never its data (SBG-09). A burst of
        // them reads once at a time.
        onInvalid: (type) => {
          void tracedAction(`web.stream.invalid-event.${type}`, () => undefined);
          if (!rereadingInvalid.current) {
            rereadingInvalid.current = true;
            void refreshSite().finally(() => {
              rereadingInvalid.current = false;
            });
          }
        },
        onEvent: (event) => {
          streamEvents.current += 1;
          setRoomList((current) => applyRoomListEvent(current, event));
          setBoot((current) => (current.status === 'ready' ? applyStreamEvent(current, event) : current));
          if (event.type === 'characters.updated') {
            void refreshCharacters();
          }
          if (
            event.type === 'room.assigned' ||
            (event.type === 'room.stage_changed' &&
              (event.data.stage === 'formed' || event.data.stage === 'awaiting_host')) ||
            event.type === 'room.run_opened' ||
            (event.type === 'room.member_changed' &&
              event.data.change !== 'confirmed' &&
              event.data.change !== 'elsewhere' &&
              event.data.change !== 'game_closed' &&
              event.data.change !== 'returned')
          ) {
            void refreshRoom(event.data.roomId);
          }
        },
      },
      { rooms: listShown },
    );
    return () => {
      closeStream();
      setRoomList(EMPTY_ROOM_LIST);
    };
  }, [signedIn, listShown, openStream, refreshSite, refreshCharacters, refreshRoom]);

  // The agent is read again while it shows online (ARL-06, SEG-05). The API marks an agent offline 45 s after its last
  // heartbeat and says so once, as a transient event that is never replayed; a browser keeps a half-dead event stream open
  // without noticing. A lost event would leave "online" on screen until the next page load. The read gives the API's own
  // answer (computed from the last heartbeat). It runs every AGENT_PRESENCE_REREAD_MS while the page is in view, never while
  // it is hidden, and once when the page comes back into view, so a tab that slept does not show a stale agent. A stream
  // reconnect needs no read here: every open reaches `onOpen`, and `refreshSite` reads the agent again (shared/stream.ts).
  const agentShownOnline = signedIn && boot.agent?.status === 'paired' && boot.agent.online;
  useEffect(() => {
    if (!agentShownOnline) {
      return undefined;
    }
    const read = () => {
      const seen = streamEvents.current;
      void client.myAgent().then((agent) => {
        // An event that arrived while the read ran is newer than the answer.
        if (agent.ok && streamEvents.current === seen) {
          setBoot((current) => (current.status === 'ready' ? { ...current, agent: agent.value } : current));
        }
      });
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        read();
      }
    }, AGENT_PRESENCE_REREAD_MS);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        read();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
    };
  }, [agentShownOnline, client]);

  if (boot.status === 'loading') {
    return (
      <Layout installerSigned={installerSigned}>
        <p>{t('app.loading')}</p>
      </Layout>
    );
  }
  if (boot.status === 'waking') {
    return (
      <Layout installerSigned={installerSigned}>
        <p role="status">{t('app.waking')}</p>
      </Layout>
    );
  }
  if (boot.status === 'failed') {
    return (
      <Layout installerSigned={installerSigned}>
        <p role="alert">{t('app.error')}</p>
      </Layout>
    );
  }

  const { session, agent, room, pairedNotice, queue, queueNotice, readyCheck, readyOutcome } = boot;
  // The agent panel (presence, or the pairing form) is the status column; the header shows the agent's state and the
  // account. Characters, queues and rooms are the main column.
  const showPresence = session !== null && agent?.status === 'paired';
  const showPairing = session !== null && (agent?.status === 'none' || pairedNotice);
  const account = (
    <SignInPanel
      client={client}
      staging={boot.config.stagingEndpoints}
      bnetSignIn={boot.config.bnetSignIn}
      bnetFailed={signInFailed}
      session={session}
      onSignedIn={(next) => {
        setBoot((current) => (current.status === 'ready' ? { ...current, session: next } : current));
        void refreshSite();
      }}
      onSignedOut={() => {
        // Signed out: nothing of the player's stays on screen, and the stream closes with the signed-in state.
        setBoot((current) =>
          current.status === 'ready'
            ? { ...current, session: null, agent: null, room: null, pairedNotice: false }
            : current,
        );
      }}
    />
  );
  // A visitor who is not signed in gets the landing page (SHM-09); the sign-in controls stay in the header (SHM-05).
  if (session === null) {
    return (
      <Layout landing installerSigned={installerSigned} account={account}>
        <HomePage
          bnetSignIn={boot.config.bnetSignIn}
          bnetLoginPath={BNET_LOGIN_PATH}
          downloadUrl={AGENT_DOWNLOAD_URL}
          policyPath={CODE_SIGNING_PATH}
          sourceUrl={REPOSITORY_URL}
          installerSigned={installerSigned}
        />
      </Layout>
    );
  }
  // The profile (PRF-01): the signed-in player's account, agent, characters and preferences on one page.
  if (isProfilePath(window.location.pathname)) {
    return (
      <Layout installerSigned={installerSigned} bare agent={<AgentPill agent={agent} />} account={account}>
        {session !== null && readyCheck !== null ? (
          <ReadyCheckOverlay
            key={readyCheck.id}
            readyCheck={readyCheck}
            client={client}
            onDeclined={() => setDeclinedCheck(readyCheck.id)}
          />
        ) : null}
        <ProfilePage
          session={session}
          client={client}
          agent={agent}
          pairing={
            <PairingSteps
              client={client}
              paired={false}
              downloadUrl={AGENT_DOWNLOAD_URL}
              installerSigned={installerSigned}
              onPaired={() => void refreshSite()}
            />
          }
          onRevoked={() => void refreshSite()}
          characters={boot.characters}
          onDeclared={() => void refreshCharacters()}
          onRegionChanged={(region) => {
            setBoot((current) =>
              current.status === 'ready' && current.session !== null
                ? { ...current, session: { ...current.session, region } }
                : current,
            );
          }}
          onSignedOut={() => {
            setBoot((current) =>
              current.status === 'ready'
                ? { ...current, session: null, agent: null, room: null, pairedNotice: false }
                : current,
            );
          }}
        />
      </Layout>
    );
  }
  return (
    <Layout
      installerSigned={installerSigned}
      wide={listShown}
      showDownload={!showPairing}
      agent={<AgentPill agent={agent} />}
      account={account}
      status={
        showPresence ? (
          <PresencePanel
            client={client}
            agent={agent}
            onRevoked={() => {
              // The agent is cut off: the site reads it again, and the answer ("no agent") shows the pairing form. A
              // failed read keeps what is on screen, as every read does.
              setBoot((current) =>
                current.status === 'ready' ? { ...current, pairedNotice: false } : current,
              );
              void refreshSite();
            }}
          />
        ) : null
      }
      pairing={
        showPairing ? (
          <PairingSteps
            client={client}
            paired={pairedNotice}
            downloadUrl={AGENT_DOWNLOAD_URL}
            installerSigned={installerSigned}
            onPaired={() => {
              setBoot((current) =>
                current.status === 'ready' ? { ...current, pairedNotice: true } : current,
              );
              void refreshSite();
            }}
          />
        ) : null
      }
    >
      {session !== null && readyCheck !== null ? (
        <ReadyCheckOverlay
          key={readyCheck.id}
          readyCheck={readyCheck}
          client={client}
          onDeclined={() => setDeclinedCheck(readyCheck.id)}
        />
      ) : null}
      {listShown ? (
        <QuickMatchNotices
          queueEnded={queueNotice}
          leaveAsked={leaveAsked}
          readyOutcome={readyOutcome}
          declinedHere={readyOutcome !== null && readyOutcome.id === declinedCheck}
          onDismissQueue={() =>
            setBoot((current) => (current.status === 'ready' ? { ...current, queueNotice: null } : current))
          }
          onDismissReady={() =>
            setBoot((current) => (current.status === 'ready' ? { ...current, readyOutcome: null } : current))
          }
        />
      ) : null}
      {listShown ? (
        <RoomListScreen
          list={roomList}
          endedNotice={endedRoomShown}
          characters={boot.characters}
          entry={{
            client,
            agentOnline: agentShownOnline,
            inRoom: room !== null && !isEndedRoom(room),
            onEntered: () => void refreshSite(),
          }}
          quickMatch={{
            onQuickMatch: ({ activity, difficulty, character }) =>
              setQuickMatchOpen({ filters: quickMatchFilters({ activity, difficulty }), character }),
            blockedReason: (character) => {
              const gate = characterGate(character ?? undefined);
              if (gate !== null) {
                // The profile is where ladder and era are declared: say so, rather than the queue form's older wording.
                return gate === 'undeclared' ? t('quickMatch.undeclared') : t(reasonKey(gate));
              }
              if (!agentShownOnline) {
                return t('queue.refusals.agent-offline');
              }
              return penaltyLeft === null ? null : t('queue.penalty', { time: formatWait(penaltyLeft) });
            },
            searchingText: t('quickMatch.searchingNow'),
            banner:
              queue === null ? null : (
                <SearchingBanner
                  ticket={queue}
                  client={client}
                  onLeaving={() => setLeaveAsked(true)}
                  onLeft={() => {
                    setBoot((current) =>
                      current.status === 'ready' ? { ...current, queue: null, queueNotice: null } : current,
                    );
                  }}
                />
              ),
          }}
        />
      ) : null}
      {listShown && quickMatchOpen !== null ? (
        <QuickMatchDialog
          open
          onClose={() => setQuickMatchOpen(null)}
          filters={quickMatchOpen.filters}
          character={quickMatchOpen.character ?? undefined}
          region={session.region}
          client={client}
          onJoined={async () => {
            setLeaveAsked(false);
            await refreshQueue();
            setQuickMatchOpen(null);
          }}
        />
      ) : null}
      {session !== null ? (
        <RoomArea room={room} you={session.accountId} client={client} onActed={() => void refreshSite()} />
      ) : null}
      {session !== null ? (
        <CharacterList
          characters={boot.characters}
          client={client}
          onDeclared={() => void refreshCharacters()}
        />
      ) : null}
      {session !== null && boot.config.stagingEndpoints ? (
        <StartTestMatchButton client={client} onStarted={() => void refreshSite()} />
      ) : null}
    </Layout>
  );
}
