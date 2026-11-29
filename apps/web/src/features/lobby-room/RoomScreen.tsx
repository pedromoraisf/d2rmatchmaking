// The room before the game (artboard 03b; RSC-01…RSC-08): the headline of the viewer's role and stage, the four-step
// stage, the game name with "No password", the three steps to do, the time left to create the game, the party and the
// ways out. It shows no control that confirms presence: each player's own agent does (LBR-12).
import type { Ref } from 'react';
import { Panel, Stepper, Tag, type StepperStep, type TagTone } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';
import type { ApiClient } from '../../shared/api-client.ts';
import { difficultyKey, stageKey } from '../../shared/labels.ts';
import { GameNameCard } from './GameNameCard.tsx';
import { PartyList } from './PartyList.tsx';
import { RoomActions } from './RoomActions.tsx';
import { formatClock, secondsLeft, STEPPER_STAGES, stepStateOf } from './room-logic.ts';
import type { RoomShown } from './room-shown.ts';
import { useElapsed } from './use-elapsed.ts';
import styles from './RoomScreen.module.css';

const ACCENT: TagTone = 'accent';

export interface RoomScreenProps {
  room: RoomShown;
  /** The reader's own account id. */
  you: string;
  client: ApiClient;
  /** Called after an action went through, so the site reads its room again. */
  onActed: () => void;
  onLeaveRequested?: () => void;
  /** The heading, so the container can move the focus to it when the screen changes (RSC-22). */
  headingRef?: Ref<HTMLHeadingElement>;
}

export function RoomScreen({ room, you, client, onActed, onLeaveRequested, headingRef }: RoomScreenProps) {
  const { t } = useTranslation();
  const isHost = room.members.some((member) => member.accountId === you && member.role === 'host');
  const role = isHost ? 'host' : 'member';
  const elapsed = useElapsed(room.serverNow, room.expiresAt !== null);
  const left = secondsLeft(room.expiresAt, room.serverNow, elapsed);

  const steps: StepperStep[] = STEPPER_STAGES.map((step) => ({
    id: step,
    label: t(stageKey(step)),
    state: stepStateOf(step, room.stage),
  }));
  const stateLabels = {
    reached: t('room.stateLabels.reached'),
    current: t('room.stateLabels.current'),
    upcoming: t('room.stateLabels.upcoming'),
  };
  const toDo = isHost
    ? [
        t('room.stepsHost.create', { name: room.gameName }),
        t('room.stepsHost.party'),
        t('room.stepsHost.expiry'),
      ]
    : [
        t('room.stepsMember.join', { name: room.gameName }),
        t('room.stepsMember.party'),
        t('room.stepsMember.update'),
      ];

  return (
    <section className={styles['screen']} aria-labelledby="room-heading">
      <header className={styles['head']}>
        <p className={styles['context']}>
          <Tag tone={ACCENT}>
            {t('room.context', {
              activity: t(`room.activities.${room.activity}`),
              difficulty: t(difficultyKey(room.difficulty)),
            })}
          </Tag>
        </p>
        <h2 id="room-heading" className={styles['headline']} tabIndex={-1} ref={headingRef}>
          {t(`room.headline.${role}.${room.stage}`)}
        </h2>
      </header>

      <Stepper label={t('room.stagesLabel')} steps={steps} stateLabels={stateLabels} />

      {left === null ? null : (
        <p className={styles['countdown']}>
          <span>{t('room.countdown.label')}</span>{' '}
          <time className={styles['time']}>{t('room.countdown.value', { time: formatClock(left) })}</time>
        </p>
      )}

      <GameNameCard gameName={room.gameName} />

      <Panel heading={t('room.stepsLabel')} headingLevel={3}>
        <ol className={styles['steps']} aria-label={t('room.stepsLabel')}>
          {toDo.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ol>
      </Panel>

      <PartyList members={room.members} you={you} />

      <RoomActions
        roomId={room.roomId}
        isHost={isHost}
        client={client}
        onActed={onActed}
        {...(onLeaveRequested === undefined ? {} : { onLeaveRequested })}
      />
    </section>
  );
}
