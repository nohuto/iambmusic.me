import type { Profile } from '../data/types.ts';
import { displayTitle } from './display-title.ts';
import { mediaLibraries, type MediaItem } from './media.ts';

interface PlayableStream {
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly thumbnail: string | null;
  readonly durationSeconds: number | null;
}

export interface PlayableTrack {
  readonly kind: 'local';
  readonly id: string;
  readonly title: string;
  readonly durationSeconds: number;
  readonly src: string;
}

export interface PlayableVideo extends PlayableStream {
  readonly kind: 'youtube';
  readonly videoId: string;
}

export interface PlayableSoundCloud extends PlayableStream {
  readonly kind: 'soundcloud';
}

export type Playable = PlayableTrack | PlayableVideo | PlayableSoundCloud;

export function getPlayables(profile: Profile): Playable[] {
  const { items } = mediaLibraries[profile.id];
  const stream = (item: MediaItem): PlayableStream => ({
    id: item.id,
    title: displayTitle(profile.name, item.title),
    url: item.url,
    thumbnail: item.thumbnail,
    durationSeconds: item.durationSeconds,
  });
  return [
    ...profile.tracks.map((track) => ({
      ...track,
      kind: 'local' as const,
      id: `local:${track.id}`,
    })),
    ...items
      .filter((item) => item.playback === 'youtube-embed')
      .map((item) => ({
        ...stream(item),
        kind: 'youtube' as const,
        videoId: item.videoId ?? '',
      })),
    ...items
      .filter((item) => item.playback === 'soundcloud-widget')
      .map((item) => ({ ...stream(item), kind: 'soundcloud' as const })),
  ];
}
