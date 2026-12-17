const STORAGE_KEY = 'detectradar:ip-hidden';

function readHiddenPreference(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeHiddenPreference(hidden: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (hidden) window.localStorage.setItem(STORAGE_KEY, '1');
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
  }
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
