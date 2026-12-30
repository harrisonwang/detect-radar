import type { Locale } from '../../i18n';
import { renderSplitLandscapeCard } from './splitLandscape';
import { renderSplitPortraitCard } from './splitPortrait';
import type { SplitShareCardInput } from './splitShared';

export async function renderSplitShareCard(data: SplitShareCardInput): Promise<Blob> {
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
  const locale: Locale = data.locale || 'zh-CN';
  if (data.layout === 'portrait') {
    return renderSplitPortraitCard(data, locale);
  }
  return renderSplitLandscapeCard(data, locale);
}
