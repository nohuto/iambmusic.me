import type { PageId, Profile } from '../data/types.ts';
import { displayTitle, tidyTitle } from './display-title.ts';
import { mediaLibraries, type MediaItem, type MediaSource } from './media.ts';

export type SocialSource = 'tiktok' | 'instagram';
export type MusicSource = 'youtube' | 'soundcloud';
export type LibrarySource = MediaSource | 'local';

export interface LibraryRow {
  readonly id: string;
  readonly source: LibrarySource;
  readonly title: string;
  readonly publishedAt: string | null;
  readonly durationSeconds: number | null;
  readonly thumbnail: string | null;
  readonly url: string | null;
  readonly playable: boolean;
}

function fromMedia(profile: Profile, item: MediaItem): LibraryRow {
  return {
    id: item.id,
    source: item.source,
    title:
      item.source === 'youtube' || item.source === 'soundcloud'
        ? displayTitle(profile.name, item.title)
        : tidyTitle(item.title),
    publishedAt: item.publishedAt,
    durationSeconds: item.durationSeconds,
    thumbnail: item.thumbnail,
    url: item.url,
    playable: item.playback !== 'external',
  };
}

export function getMusicRows(profile: Profile): readonly LibraryRow[] {
  const local: LibraryRow[] = profile.tracks.map((track) => ({
    id: `local:${track.id}`,
    source: 'local',
    title: track.title,
    publishedAt: null,
    durationSeconds: track.durationSeconds,
    thumbnail: null,
    url: null,
    playable: true,
  }));

  const streams = mediaLibraries[profile.id].items
    .filter((item) => item.playback !== 'external')
    .map((item) => fromMedia(profile, item));

  return [...local, ...streams];
}

export function getMusicSources(profile: Profile): readonly MusicSource[] {
  const rows = mediaLibraries[profile.id].items;
  return (['youtube', 'soundcloud'] as const).filter(
    (source) =>
      profile.platforms.some((platform) => platform.id === source) ||
      rows.some((row) => row.source === source),
  );
}

export function getSocialRows(profile: Profile): readonly LibraryRow[] {
  return mediaLibraries[profile.id].items
    .filter((item) => item.source === 'tiktok' || item.source === 'instagram')
    .map((item) => fromMedia(profile, item));
}

export function getSocialSources(profile: Profile): readonly SocialSource[] {
  const rows = getSocialRows(profile);
  return (['tiktok', 'instagram'] as const).filter((source) =>
    rows.some((row) => row.source === source),
  );
}

export function hasPage(profile: Profile, page: PageId): boolean {
  return page !== 'social' || getSocialSources(profile).length > 0;
}
