export function safeLocalGet(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    /* code-guard: allow-empty-catch -- Safari private mode / sandboxed iframe SecurityError */
    return null;
  }
}

export function safeLocalSet(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* code-guard: allow-empty-catch -- Safari private mode / QuotaExceededError */
  }
}

export function safeLocalRemove(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* code-guard: allow-empty-catch -- Safari private mode / sandboxed iframe SecurityError */
  }
}

export function safeSessionGet(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    /* code-guard: allow-empty-catch -- Safari private mode / sandboxed iframe SecurityError */
    return null;
  }
}

export function safeSessionSet(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    /* code-guard: allow-empty-catch -- Safari private mode / QuotaExceededError */
  }
}

export function safeUpdateCurrentUrl(mutator: (url: URL) => void): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    mutator(url);
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  } catch {
    /* code-guard: allow-empty-catch -- sandboxed webview URL/history SecurityError */
  }
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function isEditableTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

export function isRetestShortcut(e: KeyboardEvent, canRun: boolean): boolean {
  if (!canRun || (e.key !== 'r' && e.key !== 'R')) return false;
  if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return false;
  if (typeof document !== 'undefined' && document.querySelector('[aria-modal="true"]')) return false;
  return !isEditableTarget(e.target);
}
