import { fetchJson, toIsoTimestamp } from './util.mjs';

const API_ROOT = 'https://api.soundcloud.com/';
const TOKEN_URL = 'https://secure.soundcloud.com/oauth/token';

export async function createSoundCloudRequest(clientId, clientSecret) {
  const token = await fetchJson('soundcloud auth', TOKEN_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/json; charset=utf-8',
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  if (
    typeof token?.access_token !== 'string' ||
    token.access_token.length === 0
  ) {
    throw new Error('soundcloud auth: access token was missing');
  }

  return function request(resource) {
    const url = new URL(resource, API_ROOT);
    if (url.origin !== new URL(API_ROOT).origin)
      throw new Error(`soundcloud: unexpected origin ${url.origin}`);
    return fetchJson(`soundcloud ${url.pathname}`, url, {
      headers: {
        Accept: 'application/json; charset=utf-8',
        Authorization: `OAuth ${token.access_token}`,
      },
    });
  };
}

function normalizeSoundCloudTracks(tracks) {
  const items = [];
  for (const track of tracks) {
    const match = /^soundcloud:tracks:(.+)$/.exec(track?.urn ?? '');
    const publishedAt = toIsoTimestamp(track?.created_at);
    const artwork = track?.artwork_url ?? track?.user?.avatar_url;
    if (
      !match ||
      typeof track.title !== 'string' ||
      !track.title.trim() ||
      typeof track.permalink_url !== 'string' ||
      publishedAt === null
    )
      throw new Error('soundcloud tracks: invalid track');

    const playable =
      track.access === 'playable' &&
      track.streamable !== false &&
      track.embeddable_by === 'all';
    items.push({
      id: `soundcloud:${match[1]}`,
      source: 'soundcloud',
      url: track.permalink_url,
      title: track.title,
      publishedAt,
      durationSeconds: Number.isFinite(track.duration)
        ? Math.round(track.duration / 1000)
        : null,
      thumbnail:
        typeof artwork === 'string' && artwork.startsWith('https://')
          ? artwork
          : null,
      playback: playable ? 'soundcloud-widget' : 'external',
    });
  }
  return items;
}

async function widgetResolves(profileUrl) {
  try {
    const response = await fetch(
      `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(profileUrl)}`,
    );
    return response.ok || response.status === 429 || response.status >= 500;
  } catch {
    return true;
  }
}

export async function fetchSoundCloud(profileUrl, request) {
  const profile = await request(
    `/resolve?url=${encodeURIComponent(profileUrl)}`,
  );
  if (!/^soundcloud:users:.+$/.test(profile?.urn ?? '')) {
    throw new Error('soundcloud resolve: profile could not be resolved');
  }

  const tracks = [];
  const visited = new Set();
  let next = `/users/${encodeURIComponent(profile.urn)}/tracks?access=playable&limit=200&linked_partitioning=true`;
  while (next != null) {
    if (typeof next !== 'string' || !next.trim() || visited.has(next))
      throw new Error('soundcloud tracks: invalid or repeated page link');
    visited.add(next);
    const page = await request(next);
    const collection = Array.isArray(page) ? page : page?.collection;
    if (!Array.isArray(collection))
      throw new Error('soundcloud tracks: invalid collection');
    tracks.push(...collection);
    next = page.next_href;
  }
  const items = normalizeSoundCloudTracks(tracks);
  if (await widgetResolves(profileUrl)) return items;
  return items.map((item) => ({ ...item, playback: 'external' }));
}
