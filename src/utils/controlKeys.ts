import type { KeyboardEvent } from 'react';

export function handleRadioGroupKeys(event: KeyboardEvent<HTMLElement>): void {
  const keys = ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'Home', 'End'];
  if (!keys.includes(event.key)) return;

  const radios = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
    '[role="radio"]:not(:disabled):not([aria-disabled="true"])'
  ));
  const current = radios.findIndex((radio) => radio === event.target);
  if (current < 0) return;

  const offset = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
  const next = event.key === 'Home' ? radios[0] : event.key === 'End' ? radios.at(-1)
    : radios[(current + offset + radios.length) % radios.length];
  if (!next) return;
  event.preventDefault();
  next.focus({ preventScroll: true });
  if (next !== radios[current]) next.click();
}

export function sliderKeyValue(
  key: string, value: number, min: number, max: number, step: number, pageStep: number
): number | undefined {
  switch (key) {
    case 'Home': return min;
    case 'End': return max;
    case 'ArrowRight':
    case 'ArrowUp': return Math.min(max, value + step);
    case 'ArrowLeft':
    case 'ArrowDown': return Math.max(min, value - step);
    case 'PageUp': return Math.min(max, value + pageStep);
    case 'PageDown': return Math.max(min, value - pageStep);
    default: return undefined;
  }
}
