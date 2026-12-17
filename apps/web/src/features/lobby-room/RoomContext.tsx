import { Tag, type TagTone } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';
import { difficultyKey } from '../../shared/labels.ts';
import type { RoomShown } from './room-shown.ts';

const ACCENT: TagTone = 'accent';

/** The room's activity and difficulty as one tag; nothing while the room has not been read in full. */
export function RoomContext({ room }: { room: RoomShown }) {
  const { t } = useTranslation();
  if (room.activity === undefined || room.difficulty === undefined) return null;
  return (
    <Tag tone={ACCENT}>
      {t('room.context', {
        activity: t(`room.activities.${room.activity}`),
        difficulty: t(difficultyKey(room.difficulty)),
      })}
    </Tag>
  );
}
