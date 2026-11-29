// The run in progress (artboard 05; RSC-09…RSC-15): the run and its clock, the current game name, what the viewer's own
// agent saw, the next run's name before the host starts it, the party and the run history. Presence stays what the
// agents confirmed; there is no control for it.
import type { Ref } from 'react';
import { Panel } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';
import type { ApiClient } from '../../shared/api-client.ts';
import { RoomContext } from './RoomContext.tsx';
import { GameNameCard } from './GameNameCard.tsx';
import { NextRunCard } from './NextRunCard.tsx';
import { PartyList } from './PartyList.tsx';
import { RoomActions } from './RoomActions.tsx';
import { RunHistory } from './RunHistory.tsx';
import { formatClock, runClock } from './room-logic.ts';
import type { RoomShown } from './room-shown.ts';
import { useElapsed } from './use-elapsed.ts';
import styles from './InGameScreen.module.css';

export interface InGameScreenProps {
  room: RoomShown;
  /** The reader's own account id. */
  you: string;
  client: ApiClient;
  /** Called after an action went through, so the site reads its room again. */
  onActed: () => void;
  onLeaveRequested?: () => void;
  onLeaveRefused?: () => void;
  /** The heading, so the container can move the focus to it when the screen changes (RSC-22). */
  headingRef?: Ref<HTMLHeadingElement>;
}

export function InGameScreen({
  room,
  you,
  client,
  onActed,
  onLeaveRequested,
  onLeaveRefused,
  headingRef,
}: InGameScreenProps) {
  const { t } = useTranslation();
  const me = room.members.find((member) => member.accountId === you);
  const isHost = me?.role === 'host';
  const elapsed = useElapsed(room.serverNow);
  const openedAt = room.runs.find((run) => run.run === room.run)?.openedAt;
  const runSeconds = openedAt === undefined ? null : runClock(openedAt, room.serverNow, elapsed);
  const roomSeconds = room.openedAt === undefined ? null : runClock(room.openedAt, room.serverNow, elapsed);

  return (
    <section className={styles['screen']} aria-labelledby="room-heading">
      <header className={styles['head']}>
        <p className={styles['context']}>
          <RoomContext room={room} />
        </p>
        <div className={styles['runline']}>
          <h2 id="room-heading" className={styles['run']} tabIndex={-1} ref={headingRef}>
            {t('room.inGame.run', { run: room.run })}
          </h2>
          {runSeconds === null ? null : (
            <p className={styles['clock']}>
              <span className={styles['clocklabel']}>{t('room.inGame.clockLabel')}</span>{' '}
              <time>{formatClock(runSeconds)}</time>
            </p>
          )}
        </div>
      </header>

      <div className={styles['columns']}>
        <div className={styles['main']}>
          <GameNameCard gameName={room.gameName} heading={t('room.inGame.currentGame')} />
          <p className={styles['agent']}>
            {t(me?.confirmed === true ? 'room.inGame.agentConfirmed' : 'room.inGame.agentWaiting')}
          </p>
          <p className={styles['note']}>{t('room.inGame.agentNote')}</p>
          <PartyList members={room.members} you={you} showSlotNote />
        </div>
        <div className={styles['side']}>
          <NextRunCard
            roomId={room.roomId}
            nextGameName={room.nextGameName}
            isHost={isHost}
            canStart={room.stage === 'active'}
            client={client}
            onActed={onActed}
          />
          <Panel heading={t('room.inGame.runsHeading')} headingLevel={3}>
            {roomSeconds === null ? null : (
              <p className={styles['age']}>{t('room.inGame.roomAge', { time: formatClock(roomSeconds) })}</p>
            )}
            <RunHistory runs={room.runs} current={room.run} currentSeconds={runSeconds} />
          </Panel>
        </div>
      </div>

      <RoomActions
        roomId={room.roomId}
        isHost={isHost}
        client={client}
        onActed={onActed}
        {...(onLeaveRequested === undefined ? {} : { onLeaveRequested })}
        {...(onLeaveRefused === undefined ? {} : { onLeaveRefused })}
      />
    </section>
  );
}
