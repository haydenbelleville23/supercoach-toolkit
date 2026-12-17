import type { KeyboardEvent } from "react";

/**
 * Enter in a number box closes the phone keyboard: the box is blurred once
 * React has applied the value (a timer, as PlayerSelect does), and only if
 * it is still the focused element. Plain blur() works on iOS Safari and
 * Android Chrome alike.
 */
export function blurOnEnter(event: KeyboardEvent<HTMLInputElement>) {
  if (event.key !== "Enter") return;
  event.preventDefault();
  const input = event.currentTarget;
  window.setTimeout(() => {
    if (document.activeElement === input) input.blur();
  }, 0);
}
