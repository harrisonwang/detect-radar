
import { detectClientLocale, type Locale } from '../../../i18n';
import { evaluateIPv6, probeSingleStack, type StackExit } from '../../ipv6Check';
import type { CollectorResult, IPv6LeakData } from '../types';

export async function collectIPv6Leak(
  locale?: Locale,
  primaryFamilyPromise?: Promise<'4' | '6' | null>,
): Promise<CollectorResult<IPv6LeakData>> {
  const t0 = performance.now();
  const effectiveLocale = locale ?? detectClientLocale();
  try {
    const v6Promise = probeSingleStack('v6', 3000, effectiveLocale);
    let v4: StackExit | null = null;
    let v6: StackExit | null = null;

    if (primaryFamilyPromise) {
      const family = await primaryFamilyPromise;
      if (family === '6') {
        [v6, v4] = await Promise.all([
          v6Promise,
          probeSingleStack('v4', 4500, effectiveLocale),
        ]);
      } else if (family === '4') {
        v6 = await v6Promise;
      } else {
        v6 = await v6Promise;
        if (v6) {
          v4 = await probeSingleStack('v4', 4500, effectiveLocale);
        }
      }
    } else {
      [v6, v4] = await Promise.all([
        v6Promise,
        probeSingleStack('v4', 4500, effectiveLocale),
      ]);
    }

    const verdict = evaluateIPv6(v4, v6, effectiveLocale);
    return {
      status: 'success',
      data: {
        leaked: verdict.state === 'leaked',
        ipv6_address: v6?.ip ?? null,
        ipv4_address: v4?.ip ?? null,
        leaked_carrier: verdict.leakedCarrier || undefined,
        v6_exit: v6,
        v4_exit: v4,
      },
      timing: Math.round(performance.now() - t0),
    };
  } catch (err) {
    return {
      status: 'error',
      error: (err as Error)?.message ?? 'ipv6 probe failed',
      timing: Math.round(performance.now() - t0),
    };
  }
}
