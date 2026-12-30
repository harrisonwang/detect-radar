
import type { CollectorResult, NavigatorData } from '../types';

// Re-declare legacy fingerprint fields so TS DOM @deprecated hints do not fail strict checks.
type ExtendedNavigator = Omit<Navigator, 'platform' | 'plugins'> & {
  deviceMemory?: number;
  readonly platform: string;
  readonly plugins: { readonly length: number };
};

export const collectNavigator = async (): Promise<CollectorResult<NavigatorData>> => {
  const start = performance.now();

  try {
    const nav = window.navigator as ExtendedNavigator;

    return {
      status: 'success',
      data: {
        platform: nav.platform,
        language: nav.language,
        languages: Array.from(nav.languages || []),
        hardwareConcurrency: nav.hardwareConcurrency || 0,
        deviceMemory: nav.deviceMemory ?? null,
        maxTouchPoints: nav.maxTouchPoints || 0,
        webdriver: nav.webdriver,
        plugins_length: nav.plugins.length
      },
      timing: performance.now() - start
    };
  } catch (e) {
    return {
      status: 'error',
      error: (e as Error).message,
      timing: performance.now() - start
    };
  }
};
