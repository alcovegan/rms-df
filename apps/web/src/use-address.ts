import { useSyncExternalStore } from 'react';

const ADDRESS_CHANGED = 'rms:address-changed';

function subscribe(onChange: () => void): () => void {
  // The first one is for the buttons "back" and "forward" of the browser.
  window.addEventListener('popstate', onChange);
  window.addEventListener(ADDRESS_CHANGED, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener(ADDRESS_CHANGED, onChange);
  };
}

export function useAddress(): string {
  return useSyncExternalStore(subscribe, () => window.location.pathname);
}

/** Goes to another page without loading the whole interface again. */
export function openAddress(address: string): void {
  if (address === window.location.pathname) return;
  window.history.pushState(null, '', address);
  window.scrollTo(0, 0);
  window.dispatchEvent(new Event(ADDRESS_CHANGED));
}

/** Another address for what the person wanted to open: «back» does not lead to the one before. */
export function replaceAddress(address: string): void {
  window.history.replaceState(null, '', address);
  window.dispatchEvent(new Event(ADDRESS_CHANGED));
}
