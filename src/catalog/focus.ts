import { flushSync } from 'react-dom';

function visible(element: Element) {
  const rect = element.getBoundingClientRect();
  return rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight;
}

// Sample before each layout change so a late image never undoes a user's scroll away.
export function updateList(list: Element | null, change: () => void) {
  const target = document.activeElement;
  const keep = target && list?.contains(target) && visible(target);
  flushSync(change);
  if (!keep || target !== document.activeElement || !target.isConnected) return;

  // Center the whole link, including wrapped lines. Individual inline boxes can differ.
  const { top, bottom, height } = target.getBoundingClientRect();
  const viewport = window.innerHeight;
  if (top < 0 || bottom > viewport) {
    window.scrollBy({ top: top - Math.max(0, (viewport - height) / 2), behavior: 'instant' });
  }
}
