// The hero's art (SHM-02, SHM-03): original, drawn in code around the project's mascot. A token-coloured ground and glow,
// a bronze rune ring turning slowly behind the mascot, a gold halo that breathes, and embers that rise and fade. It is
// decorative (hidden from assistive technology) and uses no raster, video, font or game art. Every colour is a token
// read by the CSS module; the SVG carries geometry only. The motion lives in the CSS module, which switches it off
// under `prefers-reduced-motion: reduce`.
import type { CSSProperties } from 'react';
import styles from './HeroScene.module.css';

/** The mascot, the project's own drawing, served by the site (public/brand, a copy of docs/brand/logo/svg). */
export const MASCOT_SRC = '/brand/d2rmm-mascot-primary.svg';

interface Ember {
  x: number;
  y: number;
  radius: number;
  /** The place of the ember in the staggering of the rise: its delay is this many slow-motion steps. */
  step: number;
}

const EMBERS: readonly Ember[] = [
  { x: 150, y: 470, radius: 3, step: 0 },
  { x: 215, y: 520, radius: 2, step: 4 },
  { x: 270, y: 490, radius: 3.5, step: 9 },
  { x: 330, y: 540, radius: 2.5, step: 2 },
  { x: 385, y: 500, radius: 3, step: 7 },
  { x: 440, y: 530, radius: 2, step: 11 },
  { x: 120, y: 400, radius: 2.5, step: 5 },
  { x: 480, y: 440, radius: 3, step: 1 },
  { x: 175, y: 560, radius: 2, step: 8 },
  { x: 300, y: 575, radius: 3, step: 12 },
  { x: 420, y: 585, radius: 2.5, step: 6 },
  { x: 355, y: 455, radius: 2, step: 10 },
];

const CENTRE = 300;
const TICKS = 48;

export function HeroScene() {
  return (
    <div className={styles['scene']} aria-hidden="true" data-testid="hero-scene">
      <div className={styles['ground']} />
      <div className={styles['glow']} />
      <div className={styles['focus']}>
        <div className={styles['halo']} />
        <svg className={styles['art']} viewBox="0 0 600 600" focusable="false">
          <g className={styles['ring']}>
            <circle className={styles['outer']} cx={CENTRE} cy={CENTRE} r="280" />
            <circle className={styles['ticks']} cx={CENTRE} cy={CENTRE} r="262" pathLength={TICKS} />
            <circle className={styles['inner']} cx={CENTRE} cy={CENTRE} r="236" />
          </g>
          <g className={styles['embers']}>
            {EMBERS.map((ember) => (
              <circle
                key={`${ember.x}-${ember.y}`}
                className={styles['ember']}
                cx={ember.x}
                cy={ember.y}
                r={ember.radius}
                style={{ '--step': ember.step } as CSSProperties}
              />
            ))}
          </g>
        </svg>
        <img className={styles['mascot']} src={MASCOT_SRC} alt="" />
      </div>
      <div className={styles['scrim']} />
    </div>
  );
}
