import { useEffect, useRef, type RefObject } from 'react';

/**
 * Moves the focus to the screen's heading when the screen changes (room to in game, to an ended state), not on the first
 * render: a player who has just opened the page keeps the focus where the browser put it (RSC-22).
 */
export function useScreenFocus(screen: string, heading: RefObject<HTMLElement | null>): void {
  const previous = useRef(screen);
  useEffect(() => {
    if (previous.current === screen) return;
    previous.current = screen;
    heading.current?.focus();
  }, [screen, heading]);
}
