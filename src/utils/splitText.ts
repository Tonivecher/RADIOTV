import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';

gsap.registerPlugin(ScrollTrigger, SplitText);

export { SplitText };

export interface MaskedLinesSplitResult {
  split: SplitText;
  lines: HTMLElement[];
  wrappers: HTMLDivElement[];
  revert: () => void;
}

/**
 * Splits a heading element into `.line` rows and wraps each row in `.wrapper_line`
 * (`overflow: hidden; display: block`), matching Atoll Digital's `splittingLinesOverflow`.
 */
export function splitHeadingLinesWithMask(element: HTMLElement): MaskedLinesSplitResult {
  const split = new SplitText(element, {
    type: 'lines',
    linesClass: 'line',
  });

  const lines = (split.lines || []) as HTMLElement[];
  const wrappers: HTMLDivElement[] = [];

  for (const line of lines) {
    const parent = line.parentElement;
    if (parent && !parent.classList.contains('wrapper_line')) {
      const wrapper = document.createElement('div');
      wrapper.className = 'wrapper_line';
      parent.insertBefore(wrapper, line);
      wrapper.appendChild(line);
      wrappers.push(wrapper);
    }
  }

  const revert = () => {
    for (const wrapper of wrappers) {
      const parent = wrapper.parentNode;
      if (parent) {
        while (wrapper.firstChild) {
          parent.insertBefore(wrapper.firstChild, wrapper);
        }
        parent.removeChild(wrapper);
      }
    }
    wrappers.length = 0;
    split.revert();
  };

  return { split, lines, wrappers, revert };
}

interface ScrambleQueueItem {
  from: string;
  to: string;
  start: number;
  end: number;
  char?: string;
}

/**
 * Atoll Digital TextScramble decoder engine (`#text_scrumble` in `main.js`).
 */
export class TextScramble {
  private el: HTMLElement;
  private chars = '!<>-_\\/[]{}—=+*^?#________';
  private queue: ScrambleQueueItem[] = [];
  private frame = 0;
  private frameRequest = 0;
  private resolveFn: (() => void) | null = null;

  constructor(el: HTMLElement) {
    this.el = el;
    this.update = this.update.bind(this);
  }

  setText(newText: string): Promise<void> {
    const oldText = this.el.textContent || '';
    const length = Math.max(oldText.length, newText.length);
    const promise = new Promise<void>((resolve) => {
      this.resolveFn = resolve;
    });
    this.queue = [];

    for (let i = 0; i < length; i++) {
      const from = oldText[i] || '';
      const to = newText[i] || '';
      const start = Math.floor(Math.random() * 26);
      const end = start + Math.floor(Math.random() * 28);
      this.queue.push({ from, to, start, end });
    }

    window.cancelAnimationFrame(this.frameRequest);
    this.frame = 0;
    this.update();
    return promise;
  }

  destroy(): void {
    window.cancelAnimationFrame(this.frameRequest);
    this.frameRequest = 0;
  }

  private update(): void {
    let complete = 0;
    this.el.textContent = '';

    const frag = document.createDocumentFragment();
    for (let i = 0, n = this.queue.length; i < n; i++) {
      const item = this.queue[i];
      if (this.frame >= item.end) {
        complete++;
        if (item.to) {
          frag.appendChild(document.createTextNode(item.to));
        }
      } else if (this.frame >= item.start) {
        if (!item.char || Math.random() < 0.28) {
          item.char = this.chars[Math.floor(Math.random() * this.chars.length)];
        }
        const span = document.createElement('span');
        span.className = 'scramble-glyph';
        span.style.opacity = '0.6';
        span.textContent = item.char;
        frag.appendChild(span);
      } else if (item.from) {
        frag.appendChild(document.createTextNode(item.from));
      }
    }

    this.el.appendChild(frag);

    if (complete === this.queue.length) {
      this.resolveFn?.();
    } else {
      this.frameRequest = window.requestAnimationFrame(this.update);
      this.frame++;
    }
  }
}
