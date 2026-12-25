import type { de } from '../i18n/de.ts';

export const languages = ['de', 'en'] as const;
export type Language = (typeof languages)[number];

export const profileIds = ['iamb', 'aimb'] as const;
export type ProfileId = (typeof profileIds)[number];

export type PageId = 'home' | 'music' | 'social' | 'about' | 'contact';

export type LocalizedText = Readonly<Record<Language, string>>;

interface Track {
  readonly id: string;
  readonly title: string;
  readonly durationSeconds: number;
  readonly src: string;
}

type PlatformId =
  | 'youtube'
  | 'tiktok'
  | 'instagram'
  | 'spotify'
  | 'applemusic'
  | 'amazonmusic'
  | 'soundcloud'
  | 'beatport'
  | 'traxsource'
  | 'qobuz'
  | 'bandlab'
  | 'bandcamp';

type PlatformCategory = 'listening' | 'social';

export interface PlatformLink {
  readonly id: PlatformId;
  readonly name: string;
  readonly url: string;
  readonly category: PlatformCategory;
}

type PageMeta = Readonly<Record<PageId, LocalizedText>>;

export interface TimelineEntry {
  readonly period: LocalizedText;
  readonly text: LocalizedText;
}

export interface StudioSetup {
  readonly software: LocalizedText;
  readonly hardware: LocalizedText;
}

export interface Inspiration {
  readonly name: string;
  readonly url: string;
  readonly image: ImageMetadata;
}

export interface Profile {
  readonly id: ProfileId;
  readonly name: string;
  readonly shortName: string;
  readonly tint: { readonly light: string; readonly dark: string };
  readonly meta: PageMeta;
  readonly lead: LocalizedText;
  readonly logo: ImageMetadata;
  readonly tracks: readonly Track[];
  readonly platforms: readonly PlatformLink[];
}

export type UiDictionary = typeof de;
