import { safeLocalGet, safeLocalRemove, safeLocalSet } from './safeBrowser';

const STORAGE_KEY = 'detectradar:ip-hidden';

function readHiddenPreference(): boolean {
  return safeLocalGet(STORAGE_KEY) === '1';
}

function writeHiddenPreference(hidden: boolean): void {
  if (hidden) safeLocalSet(STORAGE_KEY, '1');
  else safeLocalRemove(STORAGE_KEY);
}

let revealed = $state(!readHiddenPreference());
let listenerAttached = false;

function ensureStorageSync(): void {
  if (listenerAttached || typeof window === 'undefined') return;
  listenerAttached = true;
  window.addEventListener('storage', (e) => {
    if (e.key === null) {
      revealed = true;
    } else if (e.key === STORAGE_KEY) {
      revealed = e.newValue !== '1';
    }
  });
  window.addEventListener('pageshow', () => {
    revealed = !readHiddenPreference();
  });
}

export const ipPrivacy = {
  get revealed(): boolean {
    return revealed;
  },
  setRevealed(next: boolean): void {
    ensureStorageSync();
    revealed = next;
    writeHiddenPreference(!next);
  },
  toggle(): void {
    ensureStorageSync();
    const next = !revealed;
    revealed = next;
    writeHiddenPreference(!next);
  },
  sync(): void {
    ensureStorageSync();
    revealed = !readHiddenPreference();
  },
};
