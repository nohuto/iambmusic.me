import aimb from '../data/generated/media/aimb.json';
import iamb from '../data/generated/media/iamb.json';
import type { ProfileId } from '../data/types.ts';

export type MediaSource = 'youtube' | 'soundcloud' | 'instagram' | 'tiktok';

export interface MediaItem {
  readonly id: string;
  readonly source: MediaSource;
  readonly url: string;
  readonly title: string;
  readonly publishedAt: string;
  readonly durationSeconds: number | null;
  readonly thumbnail: string | null;
  readonly videoId?: string;
  readonly playback: 'youtube-embed' | 'soundcloud-widget' | 'external';
}

export interface MediaLibrary {
  readonly profile: ProfileId;
  readonly refreshedAt: Partial<Record<MediaSource, string>>;
  readonly items: readonly MediaItem[];
}

export const mediaLibraries = { iamb, aimb } as Record<ProfileId, MediaLibrary>;
