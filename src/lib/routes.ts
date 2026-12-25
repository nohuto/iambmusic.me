import { profiles } from '../data/profiles/index.ts';
import type { Language, PageId, ProfileId } from '../data/types.ts';
import { languages, profileIds } from '../data/types.ts';
import { languageTags } from '../i18n/index.ts';

const defaultLanguage: Language = 'de';

export function routePath(
  lang: Language,
  profile: ProfileId,
  page: PageId,
): string {
  return page === 'home'
    ? `/${lang}/${profile}/`
    : `/${lang}/${profile}/${page}/`;
}

export function profileStaticPaths() {
  return languages.flatMap((lang) =>
    profileIds.map((id) => ({
      params: { lang, profile: id },
      props: { lang, profile: profiles[id] },
    })),
  );
}

export function alternateLinks(profile: ProfileId, page: PageId) {
  return [
    ...languages.map((lang) => ({
      hreflang: languageTags[lang],
      path: routePath(lang, profile, page),
    })),
    { hreflang: 'x-default', path: routePath(defaultLanguage, profile, page) },
  ];
}

export function absoluteUrl(path: string, site: URL | undefined): string {
  return site ? new URL(path, site).href : path;
}
