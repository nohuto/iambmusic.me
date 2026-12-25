import { access, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { fetchJson, isIsoTimestamp, toIsoTimestamp } from './util.mjs';
import { fetchInstagram, fetchTikTok } from './refresh-social.mjs';
import {
  createSoundCloudRequest,
  fetchSoundCloud,
} from './refresh-soundcloud.mjs';

const API_ROOT = 'https://www.googleapis.com/youtube/v3';
const PAGE_SIZE = 50;
const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const THUMBNAIL_PREFERENCE = [
  'medium',
  'high',
  'standard',
  'maxres',
  'default',
];
const KNOWN_PROFILES = ['aimb', 'iamb'];

const root = path.resolve(import.meta.dirname, '..');
const channelsPath = path.join(root, 'src/data/media-channels.json');
const mediaDir = path.join(root, 'src/data/generated/media');
const coverRoot = path.join(root, 'public/media');

function createRequest(apiKey) {
  return function request(resource, params) {
    const url = new URL(`${API_ROOT}/${resource}`);
    for (const [key, value] of Object.entries(params))
      url.searchParams.set(key, String(value));
    url.searchParams.set('key', apiKey);
    return fetchJson(`youtube ${resource}`, url);
  };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function hasExactKeys(value, keys) {
  const actual = Object.keys(value).sort();
  return (
    actual.length === keys.length &&
    actual.every((key, index) => key === keys[index])
  );
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function youtubeItems(resource, data) {
  assert(
    Array.isArray(data?.items) && data.items.every(isPlainObject),
    `youtube ${resource}: invalid items`,
  );
  return data.items;
}

async function resolveUploadsPlaylist(channelId, request) {
  const data = await request('channels', {
    part: 'contentDetails',
    id: channelId,
  });
  const items = youtubeItems('channels', data);
  const uploads = items[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (typeof uploads !== 'string' || uploads.length === 0) {
    throw new Error('youtube channels: uploads playlist could not be resolved');
  }
  return uploads;
}

async function fetchCandidates(playlistId, request) {
  const items = [];
  const tokens = new Set();
  let pageToken;
  do {
    const params = {
      part: 'snippet,contentDetails',
      playlistId,
      maxResults: PAGE_SIZE,
    };
    if (pageToken) params.pageToken = pageToken;
    const data = await request('playlistItems', params);
    items.push(...youtubeItems('playlistItems', data));
    pageToken = data.nextPageToken;
    if (pageToken != null) {
      assert(
        typeof pageToken === 'string' &&
          pageToken.trim() &&
          !tokens.has(pageToken),
        'youtube playlistItems: invalid or repeated page token',
      );
      tokens.add(pageToken);
    }
  } while (pageToken);

  if (items.length === 0)
    throw new Error('youtube playlistItems: response contained no items');
  return items;
}

function parseIsoDuration(value) {
  const match = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(
    value ?? '',
  );
  if (!match || match.slice(1).every((part) => part === undefined)) return null;
  const [days, hours, minutes, seconds] = match
    .slice(1)
    .map((part) => Number(part ?? 0));
  return days * 86400 + hours * 3600 + minutes * 60 + seconds;
}

async function fetchVideoDetails(videoIds, request) {
  const details = new Map();
  for (let start = 0; start < videoIds.length; start += PAGE_SIZE) {
    const batch = videoIds.slice(start, start + PAGE_SIZE);
    const data = await request('videos', {
      part: 'status,contentDetails',
      id: batch.join(','),
    });
    for (const item of youtubeItems('videos', data)) {
      assert(
        typeof item.id === 'string' &&
          batch.includes(item.id) &&
          isPlainObject(item.status),
        'youtube videos: invalid video details',
      );
      const status = item.status;
      details.set(item.id, {
        private: status?.privacyStatus === 'private',
        embeddable: status?.embeddable !== false,
        durationSeconds: parseIsoDuration(item.contentDetails?.duration),
      });
    }
  }
  return details;
}

function pickThumbnail(thumbnails) {
  if (!thumbnails || typeof thumbnails !== 'object') return null;
  for (const size of THUMBNAIL_PREFERENCE)
    if (typeof thumbnails[size]?.url === 'string') return thumbnails[size].url;
  return null;
}

function normalizeCandidates(items) {
  const normalized = [];
  for (const item of items) {
    const snippet = item?.snippet;
    const videoId =
      item?.contentDetails?.videoId ?? snippet?.resourceId?.videoId;
    const publishedAt = toIsoTimestamp(
      item?.contentDetails?.videoPublishedAt ?? snippet?.publishedAt,
    );
    const thumbnail = pickThumbnail(snippet?.thumbnails);
    const title = snippet?.title;

    assert(
      typeof videoId === 'string' &&
        VIDEO_ID_PATTERN.test(videoId) &&
        typeof title === 'string' &&
        title.trim(),
      'youtube playlistItems: invalid video',
    );
    if (publishedAt === null || thumbnail === null) continue;

    normalized.push({ videoId, title, publishedAt, thumbnail });
  }
  return normalized;
}

function countBySource(items) {
  const counts = {};
  for (const item of items)
    counts[item.source] = (counts[item.source] ?? 0) + 1;
  return counts;
}

const SOURCES = ['youtube', 'soundcloud', 'instagram', 'tiktok'];
const ITEM_KEYS = [
  'durationSeconds',
  'id',
  'playback',
  'publishedAt',
  'source',
  'thumbnail',
  'title',
  'url',
];

function validateMedia(feed, profileId) {
  const invalid = (message) =>
    assert(false, `generated media invalid: ${message}`);
  if (!isPlainObject(feed)) invalid('feed is not an object');
  if (!hasExactKeys(feed, ['items', 'profile', 'refreshedAt'])) {
    invalid('feed has unexpected keys');
  }
  if (feed.profile !== profileId)
    invalid(`feed belongs to ${feed.profile}, expected ${profileId}`);
  if (!isPlainObject(feed.refreshedAt)) invalid('refreshedAt is missing');
  for (const [source, stamp] of Object.entries(feed.refreshedAt)) {
    if (!SOURCES.includes(source))
      invalid(`unknown refreshed source: ${source}`);
    if (!isIsoTimestamp(stamp)) invalid(`refreshedAt.${source} is not ISO`);
  }
  if (!Array.isArray(feed.items) || feed.items.length === 0)
    invalid('items is empty');

  const seen = new Set();
  let previous = Number.POSITIVE_INFINITY;
  for (const item of feed.items) {
    if (!isPlainObject(item)) invalid('item is not an object');
    const { videoId, ...rest } = item;
    if (!hasExactKeys(rest, ITEM_KEYS))
      invalid(`item ${item.id} has unexpected keys`);
    if (!SOURCES.includes(item.source))
      invalid(`unknown source: ${item.source}`);
    if (!String(item.id).startsWith(`${item.source}:`))
      invalid(`id is not source-scoped: ${item.id}`);
    if (seen.has(item.id)) invalid(`duplicate id: ${item.id}`);
    seen.add(item.id);
    if (typeof item.title !== 'string' || item.title.trim().length === 0)
      invalid('title is empty');
    if (!/^https:\/\//.test(item.url)) invalid(`url is not https: ${item.id}`);
    if (!isIsoTimestamp(item.publishedAt)) invalid(`publishedAt: ${item.id}`);
    if (
      item.durationSeconds !== null &&
      !(Number.isFinite(item.durationSeconds) && item.durationSeconds >= 0)
    ) {
      invalid(`durationSeconds: ${item.id}`);
    }
    if (item.source === 'youtube') {
      if (!VIDEO_ID_PATTERN.test(videoId ?? '')) invalid(`videoId: ${item.id}`);
      if (!['youtube-embed', 'external'].includes(item.playback))
        invalid(`playback: ${item.id}`);
    } else if (item.source === 'soundcloud') {
      if ('videoId' in item) invalid(`${item.id} must not carry a videoId`);
      if (!['soundcloud-widget', 'external'].includes(item.playback)) {
        invalid(`playback: ${item.id}`);
      }
    } else {
      if ('videoId' in item) invalid(`${item.id} must not carry a videoId`);
      if (item.playback !== 'external') invalid(`playback: ${item.id}`);
    }
    if (
      item.thumbnail !== null &&
      !/^(https:\/\/|\/media\/)/.test(item.thumbnail)
    )
      invalid(`thumbnail: ${item.id}`);

    const published = Date.parse(item.publishedAt);
    if (published > previous) invalid('items are not newest first');
    previous = published;
  }
  return feed;
}

function mergeSource(previousItems, incoming, source) {
  const others = previousItems.filter((item) => item.source !== source);
  const existing = previousItems.filter((item) => item.source === source);
  const byId = new Map(existing.map((item) => [item.id, item]));

  const merged = incoming.map((item) => ({
    ...item,
    thumbnail: item.thumbnail ?? byId.get(item.id)?.thumbnail ?? null,
  }));

  if (source === 'instagram' || source === 'tiktok') {
    const seen = new Set(merged.map((item) => item.id));
    merged.push(...existing.filter((item) => !seen.has(item.id)));
  }

  return [...others, ...merged].sort(
    (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt),
  );
}

async function buildYouTubeItems(channelId, request) {
  const playlistId = await resolveUploadsPlaylist(channelId, request);
  const candidates = normalizeCandidates(
    await fetchCandidates(playlistId, request),
  );
  if (candidates.length === 0)
    throw new Error('youtube playlistItems: no usable video records');

  const details = await fetchVideoDetails(
    candidates.map((video) => video.videoId),
    request,
  );

  const items = [];
  for (const video of candidates) {
    const detail = details.get(video.videoId);
    if (!detail || detail.private) continue;
    items.push({
      id: `youtube:${video.videoId}`,
      source: 'youtube',
      url: `https://www.youtube.com/watch?v=${video.videoId}`,
      title: video.title,
      publishedAt: video.publishedAt,
      durationSeconds: detail.durationSeconds,
      thumbnail: video.thumbnail,
      videoId: video.videoId,
      playback: detail.embeddable ? 'youtube-embed' : 'external',
    });
  }
  if (items.length === 0)
    throw new Error('youtube videos: every candidate is private or missing');
  return items;
}

async function readMedia(profileId) {
  const file = path.join(mediaDir, `${profileId}.json`);
  return validateMedia(JSON.parse(await readFile(file, 'utf8')), profileId);
}

async function writeMedia(feed) {
  const file = path.join(mediaDir, `${feed.profile}.json`);
  await writeFile(`${file}.tmp`, `${JSON.stringify(feed, null, 2)}\n`);
  await rename(`${file}.tmp`, file);
}

async function refreshSource(feed, source, load, now, failures) {
  const label = `${feed.profile} ${source}`;
  let incoming = [];
  try {
    incoming = await load();
  } catch (error) {
    if (source !== 'instagram') failures.push(error);
    const cause = error.cause?.message;
    console.warn(`${label}: ${error.message}${cause ? ` (${cause})` : ''}`);
  }
  if (incoming.length === 0) {
    console.warn(`${label}: no usable records, keeping the previous cache`);
    return feed;
  }

  const items = mergeSource(feed.items, incoming, source);
  if (isDeepStrictEqual(feed.items, items)) {
    console.log(`${label}: unchanged`);
    return feed;
  }

  const next = validateMedia(
    {
      ...feed,
      items,
      refreshedAt: { ...feed.refreshedAt, [source]: now },
    },
    feed.profile,
  );
  await writeMedia(next);
  console.log(`${label}: ${incoming.length} records`);
  return next;
}

async function validateGeneratedCache() {
  const expected = KNOWN_PROFILES.map((profileId) => `${profileId}.json`);
  const entries = (await readdir(mediaDir)).sort();
  assert(
    entries.join() === expected.join(),
    `generated cache invalid: expected exactly ${expected.join(', ')}, found ${entries.join(', ') || 'nothing'}`,
  );

  for (const profileId of KNOWN_PROFILES) {
    const feed = await readMedia(profileId);
    for (const { thumbnail } of feed.items)
      if (thumbnail?.startsWith('/media/'))
        await access(path.join(coverRoot, thumbnail.slice('/media/'.length)));
    report(feed);
  }
}

function report(feed) {
  console.log(
    `${feed.profile}: ${feed.items.length} items`,
    countBySource(feed.items),
  );
}

async function main(argv) {
  if (argv.includes('--validate-cache')) return validateGeneratedCache();

  const channels = JSON.parse(await readFile(channelsPath, 'utf8'));
  const now = new Date().toISOString();
  const failures = [];

  const apiKey = process.env.YOUTUBE_API_KEY?.trim();
  if (!apiKey) failures.push(new Error('YOUTUBE_API_KEY is not set'));
  const youtube = apiKey && createRequest(apiKey);

  const { SOUNDCLOUD_CLIENT_ID: id, SOUNDCLOUD_CLIENT_SECRET: secret } =
    process.env;
  let soundcloud;
  if (argv.includes('--with-soundcloud')) {
    if (id && secret)
      soundcloud = await createSoundCloudRequest(id, secret).catch((error) => {
        failures.push(error);
      });
    else console.warn('soundcloud: credentials are not set');
  }
  const social = argv.includes('--with-social');

  for (const [profileId, channel] of Object.entries(channels)) {
    let feed = await readMedia(profileId);
    for (const [source, enabled, load] of [
      ['youtube', youtube, () => buildYouTubeItems(channel.youtube, youtube)],
      [
        'instagram',
        social && channel.instagram,
        () => fetchInstagram(channel.instagram),
      ],
      ['tiktok', social && channel.tiktok, () => fetchTikTok(channel.tiktok)],
      [
        'soundcloud',
        soundcloud && channel.soundcloud,
        () => fetchSoundCloud(channel.soundcloud, soundcloud),
      ],
    ])
      if (enabled)
        feed = await refreshSource(feed, source, load, now, failures);
    report(feed);
  }

  if (failures.length)
    throw new Error(failures.map((failure) => failure.message).join('; '));
}

main(process.argv.slice(2)).catch((error) => {
  console.error(`refresh-media failed: ${error.message}`);
  process.exitCode = 1;
});
