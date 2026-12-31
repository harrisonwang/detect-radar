import { safeLocalGet, safeLocalSet } from './safeBrowser';

type ThemeMode = 'dark' | 'light';

const STORAGE_KEY = 'detectradar:theme';
const THEME_META_COLOR: Record<ThemeMode, string> = {
  dark: '#020617',
  light: '#f7f7f8',
};

function readStoredTheme(): ThemeMode {
  return safeLocalGet(STORAGE_KEY) === 'light' ? 'light' : 'dark';
}

function applyThemeToDocument(next: ThemeMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = next;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_META_COLOR[next]);
}

let mode = $state<ThemeMode>(readStoredTheme());
let listenerAttached = false;

function ensureStorageSync(): void {
  if (listenerAttached || typeof window === 'undefined') return;
  listenerAttached = true;
  window.addEventListener('storage', (e) => {
    if (e.key === null || e.key === STORAGE_KEY) {
      mode = readStoredTheme();
      applyThemeToDocument(mode);
    }
  });
  window.addEventListener('pageshow', () => {
    mode = readStoredTheme();
    applyThemeToDocument(mode);
  });
}

export const themeStore = {
  get mode(): ThemeMode {
    return mode;
  },
  get isLight(): boolean {
    return mode === 'light';
  },
  set(next: ThemeMode): void {
    ensureStorageSync();
    mode = next;
    safeLocalSet(STORAGE_KEY, next);
    applyThemeToDocument(next);
  },
  toggle(): void {
    this.set(mode === 'light' ? 'dark' : 'light');
  },
  sync(): void {
    ensureStorageSync();
    mode = readStoredTheme();
    applyThemeToDocument(mode);
  },
};
