import type { Language } from '../data/types.ts';
import { languageTags } from '../i18n/index.ts';

export function formatDate(lang: Language, stamp: string): string {
  return new Intl.DateTimeFormat(languageTags[lang], {
    dateStyle: 'medium',
    timeZone: 'Europe/Berlin',
  }).format(new Date(stamp));
}
