import { embedUrl } from '../lib/youtube.ts';
import type {
  Playable,
  PlayableSoundCloud,
  PlayableTrack,
  PlayableVideo,
} from '../lib/playable.ts';
import {
  soundcloudApi,
  youtubeApi,
  type SoundCloudApi,
  type SoundCloudProgress,
  type SoundCloudWidget,
  type YouTubePlayer,
} from './player-apis.ts';
import { formatClock } from '../lib/clock.ts';
import {
  isLastIn,
  neighbourIn,
  playOrder,
  type RepeatMode,
} from './player-queue.ts';
import { readSession, writeSession } from './player-session.ts';
import { sourceNames } from '../lib/sources.ts';
import { eventElement } from './dom.ts';
import { copyText } from './clipboard.ts';

const PROGRESS_TICK_MS = 500;
const SOUNDCLOUD_START_TIMEOUT_MS = 8000;

function initPlayer(dock: HTMLElement, audio: HTMLAudioElement): void {
  const stage = document.querySelector<HTMLDialogElement>(
    '[data-video-dialog]',
  );
  const frame = document.querySelector<HTMLElement>('[data-video-frame]');
  const pick = <T extends HTMLElement>(selector: string): T | null =>
    dock.querySelector<T>(selector);

  const payload = dock.querySelector('[data-playables]')?.textContent ?? '[]';
  const playables: Playable[] = JSON.parse(payload);
  const items = new Map(playables.map((item) => [item.id, item]));
  const tracks = playables.filter(
    (item): item is PlayableTrack => item.kind === 'local',
  );
  const firstTrack = tracks[0];
  if (!firstTrack) return;

  const titleEl = pick('[data-player-title]');
  const artEl = pick('[data-player-art]');
  const sourceEl = pick('[data-player-source]');
  const soundcloudFrame = pick<HTMLIFrameElement>('[data-soundcloud-frame]');
  const toggle = pick<HTMLButtonElement>('[data-player-toggle]');
  const previous = pick<HTMLButtonElement>('[data-player-previous]');
  const next = pick<HTMLButtonElement>('[data-player-next]');
  const seek = pick<HTMLInputElement>('[data-player-seek]');
  const volume = pick<HTMLInputElement>('[data-player-volume]');
  const mute = pick<HTMLButtonElement>('[data-player-mute]');
  const elapsed = pick('[data-player-elapsed]');
  const duration = pick('[data-player-duration]');
  const error = pick('[data-player-error]');
  const stageToggle = pick<HTMLButtonElement>('[data-player-stage]');
  const stageClose =
    document.querySelector<HTMLButtonElement>('[data-video-close]');
  const shuffle = pick<HTMLButtonElement>('[data-player-shuffle]');
  const repeat = pick<HTMLButtonElement>('[data-player-repeat]');
  const status = pick('[data-player-status]');
  const artToggle = pick<HTMLButtonElement>('[data-player-art-toggle]');
  const artHtml = artEl?.innerHTML ?? '';

  const storageKey = `iambmusic-player-${dock.dataset['profile'] ?? ''}`;
  let current: Playable = firstTrack;
  let youtube: YouTubePlayer | null = null;
  let player: YouTubePlayer | null = null;
  let soundcloudPlayer: SoundCloudWidget | null = null;
  let remotePosition = 0;
  let remoteDuration = 0;
  let playbackWanted = false;
  let localRequest = 0;
  let soundcloudStartTimer = 0;
  let starting = false;
  let youtubeStarted = false;
  let soundcloudSource = '';
  let soundcloudReady = false;
  let soundcloudStalled = false;
  let soundcloudSounds: number[] = [];
  let soundcloudSound = 0;
  let soundcloudAt = 0;
  let soundcloudPlayed = false;
  let soundcloudSeek: number | null = null;
  let request = 0;
  let ticker = 0;
  let resumeLocal = 0;
  let muted = false;
  let switching = false;
  let shuffled = false;
  let repeatMode: RepeatMode = 'off';
  let sequence = visibleSequence();
  if (!sequence.length) sequence = playables.map((item) => item.id);
  let order: string[];
  let queueContextLocked = false;
  let manualQueue: string[] = [];
  let listAt: string | null = null;
  let selectedId: string | null = null;
  let scrubbing = false;

  const clock = (seconds: number): string => {
    if (!Number.isFinite(seconds)) return '0:00';
    return formatClock(seconds);
  };

  function setFill(input: HTMLInputElement | null): void {
    if (!input) return;
    const max = Number(input.max) || 1;
    input.style.setProperty('--fill', `${(Number(input.value) / max) * 100}%`);
  }

  function setState(playing: boolean): void {
    dock.dataset['state'] = playing ? 'playing' : 'paused';
    const label = playing ? toggle?.dataset['pause'] : toggle?.dataset['play'];
    if (label) toggle?.setAttribute('aria-label', label);
    syncRows();
  }

  function setSkipAvailable(enabled: boolean): void {
    previous?.toggleAttribute('hidden', !enabled);
    next?.toggleAttribute('hidden', !enabled);
  }

  function setProgress(current: number, total: number): void {
    if (elapsed && !scrubbing) elapsed.textContent = clock(current);
    if (duration) duration.textContent = clock(total);
    if (seek && !scrubbing) {
      seek.max = String(total || 0);
      seek.value = String(current);
      setFill(seek);
    }
  }

  function identify(
    item: { title: string; thumbnail?: string | null; url?: string },
    source: 'youtube' | 'soundcloud' | null,
  ): void {
    if (titleEl) titleEl.textContent = item.title;
    sourceEl?.toggleAttribute('hidden', source === null);
    if (sourceEl instanceof HTMLAnchorElement && source) {
      sourceEl.href = item.url ?? '#';
      const label = sourceEl.querySelector<HTMLElement>(
        '[data-player-source-label]',
      );
      if (label) label.textContent = sourceNames[source];
      for (const icon of sourceEl.querySelectorAll<HTMLElement>(
        '[data-player-source-icon]',
      )) {
        icon.style.display =
          icon.dataset['playerSourceIcon'] === source ? 'block' : 'none';
      }
    }
    if (!artEl) return;
    if (source && item.thumbnail) {
      const image = document.createElement('img');
      image.src = item.thumbnail;
      image.alt = '';
      artEl.replaceChildren(image);
    } else {
      artEl.innerHTML = artHtml;
      syncArtSizes();
    }
  }

  function syncArtSizes(): void {
    artEl
      ?.querySelector('img[sizes]')
      ?.setAttribute(
        'sizes',
        dock.dataset['art'] !== 'expanded'
          ? '2.5rem'
          : document.documentElement.dataset['rail'] === 'collapsed'
            ? '4.25rem'
            : '14.5rem',
      );
  }

  function announce(message: string | undefined): void {
    if (!status || !message) return;
    status.textContent = message;
  }

  function syncRows(): void {
    const playingId = dock.dataset['state'] === 'playing' ? current.id : null;
    for (const row of document.querySelectorAll<HTMLElement>('[data-row-id]')) {
      const id = row.dataset['rowId'];
      const active = id === playingId;
      row.dataset['rowState'] = active ? 'playing' : 'paused';
      const selected = id === selectedId;
      row.toggleAttribute('data-row-selected', selected);
      row
        .querySelector('[data-row-select]')
        ?.setAttribute('aria-pressed', String(selected));
      const button = row.querySelector<HTMLButtonElement>('[data-row-play]');
      const label = active ? button?.dataset['pause'] : button?.dataset['play'];
      if (label) button?.setAttribute('aria-label', label);
    }
  }

  function applyVolume(): void {
    const level = Number(volume?.value ?? 0.5);
    audio.volume = level;
    audio.muted = muted;
    if (player) {
      player.setVolume(Math.round(level * 100));
      if (muted) player.mute();
      else player.unMute();
    }
    soundcloudPlayer?.setVolume(muted ? 0 : Math.round(level * 100));
    dock.dataset['volume'] =
      muted || level === 0 ? 'muted' : level < 0.5 ? 'low' : 'high';
    const label = muted ? mute?.dataset['unmute'] : mute?.dataset['mute'];
    if (label) mute?.setAttribute('aria-label', label);
    setFill(volume);
  }

  function showError(message: string | undefined): void {
    if (!error || !message) return;
    error.textContent = message;
    error.removeAttribute('hidden');
  }

  function failPlayback(message: string | undefined): void {
    playbackWanted = false;
    starting = false;
    setState(false);
    showError(message);
    remember();
  }

  function currentTime(): number {
    if (current.kind === 'youtube')
      return player ? player.getCurrentTime() : remotePosition;
    if (current.kind === 'soundcloud') return remotePosition;
    return resumeLocal || audio.currentTime;
  }

  function remember(): void {
    writeSession(storageKey, {
      itemId: current.id,
      time: currentTime(),
      shuffled,
      repeatMode,
      sequence: queueContextLocked ? sequence : undefined,
      order,
      manualQueue,
      listAt,
    });
  }

  function stopTicker(): void {
    clearInterval(ticker);
    ticker = 0;
  }

  function startTicker(): void {
    stopTicker();
    ticker = window.setInterval(() => {
      if (!player) return;
      setProgress(player.getCurrentTime(), player.getDuration());
    }, PROGRESS_TICK_MS);
  }

  function releasePlayer(): void {
    stopTicker();
    request += 1;
    youtubeStarted = false;
    starting = false;
    youtube?.destroy();
    youtube = null;
    player = null;
    frame?.replaceChildren();
  }

  function hideStage(): void {
    stageToggle?.setAttribute('hidden', '');
    if (stage?.open) {
      switching = true;
      stage.close();
    }
    stage?.removeAttribute('data-mode');
  }

  function clearVideo(): void {
    releasePlayer();
    hideStage();
  }

  function clearSoundCloud(
    resetProgress = current.kind === 'soundcloud',
  ): void {
    window.clearTimeout(soundcloudStartTimer);
    starting = false;
    soundcloudPlayer?.pause();
    if (resetProgress) {
      remotePosition = 0;
      remoteDuration = 0;
    }
  }

  function closeVideo(): void {
    playbackWanted = false;
    starting = false;
    const at = player?.getCurrentTime();
    if (typeof at === 'number' && Number.isFinite(at) && at >= 0)
      remotePosition = at;
    releasePlayer();
    hideStage();
    setState(false);
    setProgress(remotePosition, current.durationSeconds ?? 0);
    remember();
  }

  function setCurrent(
    item: Playable,
    startSeconds: number,
    shouldPlay: boolean,
  ): void {
    current = item;
    playbackWanted = shouldPlay;
    starting = shouldPlay && item.kind !== 'local';
    remotePosition = startSeconds;
    remoteDuration = item.durationSeconds ?? 0;
    identify(item, item.kind === 'local' ? null : item.kind);
    error?.setAttribute('hidden', '');
    setProgress(startSeconds, remoteDuration);
    setState(false);
    remember();
  }

  function loadTrack(
    track: PlayableTrack,
    play: boolean,
    startSeconds = 0,
  ): void {
    clearVideo();
    clearSoundCloud();

    const fresh = audio.networkState === HTMLMediaElement.NETWORK_EMPTY;
    audio.replaceChildren(
      ...track.sources.map((source) => {
        const element = document.createElement('source');
        element.src = source.src;
        element.type = source.mimeType;
        return element;
      }),
    );
    if (!fresh) audio.load();
    resumeLocal = startSeconds;
    setCurrent(track, startSeconds, play);
    if (play) playLocal();
  }

  function playLocal(): void {
    const id = current.id;
    const request = ++localRequest;
    error?.setAttribute('hidden', '');
    if (audio.networkState === HTMLMediaElement.NETWORK_NO_SOURCE) audio.load();
    void audio.play().catch(() => {
      if (
        current.kind !== 'local' ||
        current.id !== id ||
        request !== localRequest ||
        !playbackWanted
      )
        return;
      failPlayback(error?.dataset['track']);
    });
  }

  function showStage(expanded: boolean): void {
    if (!stage) return;
    if (stage.open) {
      switching = true;
      stage.close();
    }
    stage.dataset['mode'] = expanded ? 'expanded' : 'compact';
    if (expanded) stage.showModal();
    else stage.show();
    const label = expanded
      ? stageToggle?.dataset['collapse']
      : stageToggle?.dataset['expand'];
    if (label) stageToggle?.setAttribute('aria-label', label);
  }

  function selectVideo(
    item: PlayableVideo,
    startSeconds: number,
    shouldPlay = false,
  ): void {
    audio.pause();
    clearSoundCloud();
    setCurrent(item, startSeconds, shouldPlay);
  }

  async function playVideo(
    item: PlayableVideo,
    expanded = false,
    startSeconds = 0,
  ): Promise<void> {
    if (!stage || !frame) return;
    releasePlayer();
    selectVideo(item, startSeconds, true);
    stageToggle?.removeAttribute('hidden');
    showStage(expanded);

    const token = request;
    const iframe = document.createElement('iframe');
    iframe.src = embedUrl(item.videoId, location.origin);
    iframe.title = item.title;
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.allow =
      'accelerometer; autoplay; encrypted-media; picture-in-picture; web-share';
    iframe.allowFullscreen = true;
    frame.append(iframe);

    try {
      const api = await youtubeApi();
      if (token !== request) return;

      youtube = new api.Player(iframe, {
        events: {
          onReady: () => {
            if (token !== request || current.kind !== 'youtube') return;
            player = youtube;
            applyVolume();
            if (remotePosition > 0) player?.seekTo(remotePosition, true);
            if (playbackWanted) {
              player?.playVideo();
              starting = false;
            }
          },
          onStateChange: (event) => {
            if (token !== request || current.kind !== 'youtube' || !player)
              return;
            const started = event.data === api.PlayerState.PLAYING;
            const buffering = event.data === api.PlayerState.BUFFERING;
            if (started) {
              starting = false;
              playbackWanted = true;
              youtubeStarted = true;
            } else if (buffering) {
              starting = false;
            } else if (event.data === api.PlayerState.PAUSED && !starting) {
              playbackWanted = false;
            }
            setState(playbackWanted && (started || buffering));
            setProgress(player.getCurrentTime(), player.getDuration());
            if (started) startTicker();
            else if (!buffering) {
              stopTicker();
              remember();
              if (event.data === api.PlayerState.ENDED) advance();
            }
          },
          onError: () => {
            if (token !== request || current.kind !== 'youtube') return;
            failVideo();
          },
        },
      });
    } catch {
      if (token !== request) return;
      failVideo();
    }
  }

  function failVideo(): void {
    const refocus = stage?.contains(document.activeElement) ?? false;
    clearVideo();
    failPlayback(error?.dataset['video']);
    if (refocus) toggle?.focus();
  }

  function selectSoundCloud(
    item: PlayableSoundCloud,
    startSeconds: number,
    shouldPlay = false,
  ): void {
    audio.pause();
    clearVideo();
    clearSoundCloud();
    setCurrent(item, startSeconds, shouldPlay);
  }

  const soundcloudOptions = {
    buying: false,
    sharing: false,
    download: false,
    show_artwork: false,
    show_playcount: false,
    show_user: false,
    auto_play: true,
  };

  function soundcloudUrl(url: string, startTrack: number): string {
    const embed = new URL('https://w.soundcloud.com/player/');
    embed.searchParams.set('url', url);
    for (const [key, value] of Object.entries(soundcloudOptions))
      embed.searchParams.set(key, String(value));
    embed.searchParams.set('start_track', String(startTrack));
    return embed.href;
  }

  function soundId(item: PlayableSoundCloud): number {
    return Number(item.id.slice(item.id.indexOf(':') + 1));
  }

  function soundcloudProfile(item: PlayableSoundCloud): string {
    const url = new URL(item.url);
    return `${url.origin}/${url.pathname.split('/')[1] ?? ''}`;
  }

  function profileIndex(item: PlayableSoundCloud): number {
    const profile = soundcloudProfile(item);
    return playables
      .filter(
        (entry): entry is PlayableSoundCloud =>
          entry.kind === 'soundcloud' && soundcloudProfile(entry) === profile,
      )
      .findIndex((entry) => entry.id === item.id);
  }

  function wantedSound(): number {
    return current.kind === 'soundcloud' && playbackWanted
      ? soundId(current)
      : 0;
  }

  function isCurrentSound(data?: SoundCloudProgress): boolean {
    return current.kind === 'soundcloud' && data?.soundId === soundId(current);
  }

  function waitForSoundCloudProgress(id: number): void {
    window.clearTimeout(soundcloudStartTimer);
    soundcloudStartTimer = window.setTimeout(() => {
      if (wantedSound() !== id || playing()) return;
      soundcloudPlayer?.pause();
      soundcloudStalled = !soundcloudReady;
      failPlayback(soundcloudReady ? undefined : error?.dataset['track']);
    }, SOUNDCLOUD_START_TIMEOUT_MS);
  }

  function atSoundEnd(data?: SoundCloudProgress): boolean {
    const at = data?.currentPosition;
    const share = data?.relativePosition;
    if (typeof at !== 'number' || typeof share !== 'number' || share <= 0)
      return false;
    return at / share - at < 1000;
  }

  function loadSoundCloud(
    widget: SoundCloudWidget,
    url: string,
    startTrack: number,
  ): void {
    soundcloudSource = url;
    soundcloudReady = false;
    soundcloudSound = 0;
    widget.load(url, { ...soundcloudOptions, start_track: startTrack });
  }

  function cueSoundCloud(widget: SoundCloudWidget): void {
    const id = wantedSound();
    if (!id || current.kind !== 'soundcloud') return;
    waitForSoundCloudProgress(id);
    if (soundcloudSound === id) {
      if (
        soundcloudSeek !== null &&
        Math.abs(soundcloudSeek - soundcloudAt) <= 1
      )
        soundcloudSeek = null;
      if (soundcloudSeek !== null && soundcloudPlayed) {
        widget.seekTo(soundcloudSeek * 1000);
        soundcloudSeek = null;
      }
      widget.play();
      return;
    }
    const index = soundcloudSounds.indexOf(id);
    if (index >= 0) {
      widget.skip(index);
      return;
    }
    const profile = soundcloudProfile(current);
    if (soundcloudSource !== profile)
      loadSoundCloud(widget, profile, Math.max(0, profileIndex(current)));
    else loadSoundCloud(widget, current.url, 0);
  }

  function bindSoundCloud(api: SoundCloudApi, widget: SoundCloudWidget): void {
    const events = api.Widget.Events;

    widget.bind(events.READY, () => {
      applyVolume();
      widget.getSounds((sounds) => {
        soundcloudSounds = sounds.map((sound) => sound.id);
        widget.getCurrentSound((sound) => {
          soundcloudSound = sound?.id ?? 0;
          soundcloudAt = 0;
          soundcloudPlayed = false;
          soundcloudReady = true;
          cueSoundCloud(widget);
        });
      });
    });
    widget.bind(events.PLAY, (data) => {
      if (data?.soundId !== soundcloudSound) soundcloudPlayed = false;
      soundcloudSound = data?.soundId ?? 0;
      soundcloudAt = (data?.currentPosition ?? 0) / 1000;
      widget.getSounds((sounds) => {
        soundcloudSounds = sounds.map((sound) => sound.id);
      });
      const wanted = wantedSound();
      if (soundcloudSound !== wanted) {
        const index = soundcloudSounds.indexOf(wanted);
        if (wanted && index >= 0) widget.skip(index);
        else widget.pause();
        return;
      }
      widget.getDuration((milliseconds) => {
        if (wantedSound() !== wanted) return;
        remoteDuration = milliseconds / 1000 || current.durationSeconds || 0;
        setProgress(remotePosition, remoteDuration);
      });
    });
    widget.bind(events.PAUSE, (data) => {
      if (!isCurrentSound(data) || atSoundEnd(data)) return;
      if (!starting) playbackWanted = false;
      if (!playbackWanted) window.clearTimeout(soundcloudStartTimer);
      setState(false);
      remember();
    });
    widget.bind(events.PLAY_PROGRESS, (data) => {
      if (typeof data?.currentPosition !== 'number') return;
      if (data.soundId === soundcloudSound) {
        soundcloudAt = data.currentPosition / 1000;
        soundcloudPlayed = true;
      }
      if (!isCurrentSound(data)) return;
      window.clearTimeout(soundcloudStartTimer);
      if (soundcloudSeek !== null) {
        const target = soundcloudSeek;
        soundcloudSeek = null;
        if (Math.abs(target - soundcloudAt) > 1) {
          widget.seekTo(target * 1000);
          return;
        }
      }
      if (playbackWanted) {
        starting = false;
        if (!playing()) setState(true);
      }
      remotePosition = data.currentPosition / 1000;
      setProgress(
        remotePosition,
        remoteDuration || current.durationSeconds || 0,
      );
    });
    widget.bind(events.FINISH, (data) => {
      if (!isCurrentSound(data)) return;
      window.clearTimeout(soundcloudStartTimer);
      soundcloudSound = 0;
      advance();
    });
    widget.bind(events.ERROR, () => {
      if (current.kind !== 'soundcloud') return;
      window.clearTimeout(soundcloudStartTimer);
      soundcloudSource = '';
      soundcloudStalled = !soundcloudReady;
      failPlayback(error?.dataset['track']);
    });
  }

  async function startSoundCloud(
    item: PlayableSoundCloud,
    startSeconds: number,
  ): Promise<void> {
    soundcloudSeek = startSeconds;
    if (soundcloudPlayer) {
      if (soundcloudReady) cueSoundCloud(soundcloudPlayer);
      else {
        if (soundcloudStalled && soundcloudFrame) {
          soundcloudStalled = false;
          soundcloudFrame.src = soundcloudUrl(
            soundcloudProfile(item),
            Math.max(0, profileIndex(item)),
          );
        }
        waitForSoundCloudProgress(soundId(item));
      }
      return;
    }
    if (!soundcloudFrame) return;
    if (soundcloudSource) {
      waitForSoundCloudProgress(soundId(item));
      return;
    }
    const profile = soundcloudProfile(item);
    soundcloudSource = profile;
    soundcloudFrame.src = soundcloudUrl(
      profile,
      Math.max(0, profileIndex(item)),
    );
    waitForSoundCloudProgress(soundId(item));

    try {
      const api = window.SC?.Widget ? window.SC : await soundcloudApi();
      soundcloudPlayer = api.Widget(soundcloudFrame);
      bindSoundCloud(api, soundcloudPlayer);
    } catch {
      soundcloudSource = '';
      soundcloudFrame.removeAttribute('src');
      window.clearTimeout(soundcloudStartTimer);
      if (current.kind === 'soundcloud') failPlayback(error?.dataset['track']);
    }
  }

  async function playSoundCloud(
    item: PlayableSoundCloud,
    startSeconds = 0,
  ): Promise<void> {
    selectSoundCloud(item, startSeconds, true);
    await startSoundCloud(item, startSeconds);
  }

  function pauseCurrent(): void {
    playbackWanted = false;
    starting = false;
    window.clearTimeout(soundcloudStartTimer);
    if (current.kind === 'youtube') player?.pauseVideo();
    else if (current.kind === 'soundcloud') soundcloudPlayer?.pause();
    else audio.pause();
    setState(false);
  }

  function resumeCurrent(): void {
    adoptVisibleSequence(current.id);
    playbackWanted = true;
    starting = current.kind !== 'local';
    error?.setAttribute('hidden', '');
    if (current.kind === 'youtube') {
      if (!player || !youtubeStarted)
        void playVideo(current, false, remotePosition);
      else player.playVideo();
    } else if (current.kind === 'soundcloud') {
      void startSoundCloud(current, remotePosition);
    } else {
      playLocal();
    }
  }

  toggle?.addEventListener('click', () => {
    if (playing()) pauseCurrent();
    else resumeCurrent();
  });

  function playing(): boolean {
    return dock.dataset['state'] === 'playing';
  }

  function rebuildOrder(): void {
    order = playOrder(sequence, listAt ?? current.id, shuffled);
    setSkipAvailable(order.length > 1);
  }

  function visibleSequence(): string[] {
    return [
      ...document.querySelectorAll<HTMLElement>('[data-row-id][data-playable]'),
    ]
      .filter((row) => !row.closest<HTMLElement>('[data-media-row]')?.hidden)
      .map((row) => row.dataset['rowId'] ?? '')
      .filter((id, at, ids) => items.has(id) && ids.indexOf(id) === at);
  }

  function syncSequence(): void {
    if (queueContextLocked) return;
    const visible = visibleSequence();
    if (visible.length === 0) return;
    sequence = visible;
    rebuildOrder();
  }

  function adoptVisibleSequence(id: string): void {
    if (!queueContextLocked) lockVisibleSequence(id);
  }

  function lockVisibleSequence(id: string): void {
    const visible = visibleSequence();
    if (!visible.includes(id)) return;
    sequence = visible;
    queueContextLocked = true;
    rebuildOrder();
    remember();
  }

  function neighbour(delta: number): string | undefined {
    return neighbourIn(order, listAt ?? current.id, delta);
  }

  function syncModes(): void {
    shuffle?.setAttribute('aria-pressed', String(shuffled));
    const shuffleLabel = shuffle?.dataset[shuffled ? 'on' : 'off'];
    if (shuffleLabel) shuffle?.setAttribute('aria-label', shuffleLabel);
    repeat?.setAttribute('data-repeat', repeatMode);
    const repeatLabel = repeat?.dataset[repeatMode];
    if (repeatLabel) repeat?.setAttribute('aria-label', repeatLabel);
  }

  function selectById(id: string, play: boolean): void {
    const item = items.get(id);
    if (item) selectItem(item, play);
  }

  function selectItem(item: Playable, play: boolean): void {
    if (item.kind === 'local') {
      loadTrack(item, play);
      return;
    }
    if (item.kind === 'soundcloud') {
      if (play) void playSoundCloud(item);
      else selectSoundCloud(item, 0);
      return;
    }
    if (play && player && stage?.open) {
      playbackWanted = true;
      starting = true;
      current = item;
      remotePosition = 0;
      remoteDuration = item.durationSeconds ?? 0;
      const iframe = frame?.querySelector<HTMLIFrameElement>('iframe');
      if (iframe) iframe.title = item.title;
      youtubeStarted = false;
      identify(item, 'youtube');
      setProgress(0, remoteDuration);
      syncRows();
      player.loadVideoById(item.videoId);
      remember();
      return;
    }
    if (play) {
      void playVideo(item);
      return;
    }
    clearVideo();
    selectVideo(item, 0);
  }

  function takeQueued(): string | undefined {
    for (
      let id = manualQueue.shift();
      id !== undefined;
      id = manualQueue.shift()
    ) {
      if (items.has(id)) {
        listAt ??= current.id;
        remember();
        return id;
      }
    }
    return undefined;
  }

  function step(delta: number): void {
    const queued = delta > 0 ? takeQueued() : undefined;
    const target = queued ?? (delta < 0 ? listAt : null) ?? neighbour(delta);
    if (target === undefined) return;
    if (queued === undefined) listAt = null;
    selectById(target, playbackWanted);
  }

  function advance(): void {
    if (!playbackWanted) {
      setState(false);
      return;
    }
    if (repeatMode === 'one') {
      selectById(current.id, true);
      return;
    }
    const queued = takeQueued();
    if (queued !== undefined) {
      selectById(queued, true);
      return;
    }
    const from = listAt ?? current.id;
    const target = neighbour(1) ?? (repeatMode === 'all' ? from : undefined);
    listAt = null;
    if (
      target === undefined ||
      (repeatMode === 'off' && isLastIn(order, from))
    ) {
      playbackWanted = false;
      setState(false);
      return;
    }
    selectById(target, true);
  }

  previous?.addEventListener('click', () => step(-1));
  next?.addEventListener('click', () => step(1));

  shuffle?.addEventListener('click', () => {
    shuffled = !shuffled;
    rebuildOrder();
    syncModes();
    remember();
  });
  repeat?.addEventListener('click', () => {
    repeatMode =
      repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off';
    syncModes();
    remember();
  });

  stageToggle?.addEventListener('click', () => {
    if (current.kind !== 'youtube') return;
    showStage(stage?.dataset['mode'] !== 'expanded');
  });

  document
    .querySelector('[data-video-collapse]')
    ?.addEventListener('click', () => {
      if (current.kind !== 'youtube') return;
      showStage(false);
      stageToggle?.focus();
    });

  stageClose?.addEventListener('click', () => {
    closeVideo();
    toggle?.focus();
  });

  stage?.addEventListener('close', () => {
    if (switching) {
      switching = false;
      return;
    }
    closeVideo();
    toggle?.focus();
  });

  audio.addEventListener('play', () => {
    if (current.kind !== 'local') return;
    if (!playbackWanted) {
      audio.pause();
      return;
    }
    setState(true);
  });
  audio.addEventListener('pause', () => {
    if (current.kind === 'local') setState(false);
  });
  audio.addEventListener('ended', () => {
    if (current.kind === 'local') advance();
  });
  audio.addEventListener(
    'error',
    (event) => {
      if (current.kind !== 'local' || !playbackWanted) return;
      if (event.target !== audio && event.target !== audio.lastElementChild)
        return;
      failPlayback(error?.dataset['track']);
    },
    true,
  );

  audio.addEventListener('loadedmetadata', () => {
    if (current.kind !== 'local') return;
    if (resumeLocal > 0) {
      audio.currentTime = resumeLocal;
      resumeLocal = 0;
    }
    setProgress(audio.currentTime, audio.duration);
  });

  audio.addEventListener('timeupdate', () => {
    if (current.kind !== 'local') return;
    setProgress(audio.currentTime, audio.duration);
  });

  seek?.addEventListener('pointerdown', () => {
    scrubbing = true;
  });

  seek?.addEventListener('input', () => {
    scrubbing = true;
    setFill(seek);
    if (elapsed) elapsed.textContent = clock(Number(seek.value));
    if (current.kind !== 'local') return;
    if (audio.readyState === HTMLMediaElement.HAVE_NOTHING)
      resumeLocal = Number(seek.value);
    else audio.currentTime = Number(seek.value);
  });

  seek?.addEventListener('change', () => {
    scrubbing = false;
    if (current.kind === 'youtube') {
      remotePosition = Number(seek.value);
      player?.seekTo(remotePosition, true);
    }
    if (current.kind === 'soundcloud') {
      remotePosition = Number(seek.value);
      if (soundcloudPlayed && soundcloudSound === soundId(current)) {
        soundcloudAt = remotePosition;
        soundcloudPlayer?.seekTo(remotePosition * 1000);
      } else soundcloudSeek = remotePosition;
    }
  });

  for (const event of [
    'pointerup',
    'pointercancel',
    'keyup',
    'blur',
  ] as const) {
    seek?.addEventListener(event, () => {
      scrubbing = false;
    });
  }

  volume?.addEventListener('input', () => {
    if (Number(volume.value) > 0) muted = false;
    applyVolume();
  });

  mute?.addEventListener('click', () => {
    muted = !muted;
    applyVolume();
  });

  function overlayOpen(): boolean {
    return document.querySelector('dialog:modal, :popover-open') !== null;
  }

  function blocksPlayerShortcut(target: EventTarget | null): boolean {
    if (overlayOpen()) return true;
    return (
      target instanceof Element &&
      target.closest(
        'input, textarea, select, [contenteditable], [role="textbox"], [role="option"]',
      ) !== null
    );
  }

  function changeVolume(delta: number): void {
    if (!volume) return;
    const level = Math.max(
      0,
      Math.min(1, Math.round((Number(volume.value) + delta) * 20) / 20),
    );
    volume.value = String(level);
    if (level > 0) muted = false;
    applyVolume();
    announce(
      `${volume.getAttribute('aria-label') ?? ''}: ${Math.round(level * 100)}%`,
    );
  }

  dock.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.repeat) return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
      return;
    const target = event.target instanceof Element ? event.target : null;
    if (event.code === 'Space' && !target?.closest('button, a')) {
      event.preventDefault();
      toggle?.click();
    } else if (event.key.toLowerCase() === 'm') {
      event.preventDefault();
      mute?.click();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || blocksPlayerShortcut(event.target)) return;
    const command = event.ctrlKey || event.metaKey;

    if (command && !event.altKey && !event.shiftKey) {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        if (!event.repeat) step(event.key === 'ArrowLeft' ? -1 : 1);
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        changeVolume(event.key === 'ArrowUp' ? 0.05 : -0.05);
      }
    }
  });

  addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented || overlayOpen())
      return;
    if (current.kind !== 'youtube') return;
    if (stage?.dataset['mode'] !== 'compact') return;
    closeVideo();
  });

  new MutationObserver(syncArtSizes).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-rail'],
  });

  addEventListener('pagehide', () => {
    remember();
    if (current.kind === 'youtube') remotePosition = currentTime();
    if (current.kind !== 'local') pauseCurrent();
    clearVideo();
    clearSoundCloud(false);
  });

  function startById(id: string): void {
    if (!items.has(id)) return;
    selectedId = id;
    listAt = null;
    selectById(id, true);
    lockVisibleSequence(id);
  }

  function setArt(expanded: boolean): void {
    dock.dataset['art'] = expanded ? 'expanded' : 'compact';
    syncArtSizes();
    artToggle?.setAttribute('aria-expanded', String(expanded));
    const label = expanded
      ? artToggle?.dataset['collapse']
      : artToggle?.dataset['expand'];
    if (label) artToggle?.setAttribute('aria-label', label);
  }

  artToggle?.addEventListener('click', () =>
    setArt(dock.dataset['art'] !== 'expanded'),
  );

  const wideShell = matchMedia('(min-width: 60rem)');
  wideShell.addEventListener('change', (event) => {
    if (!event.matches) setArt(false);
  });
  matchMedia('(max-height: 34rem)').addEventListener('change', (event) => {
    if (event.matches) setArt(false);
  });

  document.addEventListener('click', (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0)
      return;
    const target = eventElement(event);

    const id =
      target?.closest<HTMLElement>('[data-row-play]')?.dataset['rowPlay'];
    if (id) {
      selectedId = id;
      syncRows();
      if (id === current.id) toggle?.click();
      else startById(id);
      return;
    }

    const enqueue = target?.closest<HTMLElement>('[data-row-enqueue]');
    const queuedId = enqueue?.dataset['rowEnqueue'];
    if (enqueue && queuedId) {
      manualQueue.push(queuedId);
      remember();
      announce(dock.dataset['queued']);
      enqueue.closest<HTMLElement>('[popover]')?.hidePopover();
      return;
    }

    const copy = target?.closest<HTMLElement>('[data-row-copy]');
    const link = copy?.dataset['rowCopy'];
    if (copy && link) {
      void copyText(link).then((copied) =>
        announce(dock.dataset[copied ? 'copied' : 'copyFailed']),
      );
      copy.closest<HTMLElement>('[popover]')?.hidePopover();
      return;
    }

    const selected =
      target?.closest<HTMLElement>('[data-row-select]')?.dataset['rowSelect'];
    if (selected) {
      selectedId = selected;
      syncRows();
    }
  });

  document.addEventListener('dblclick', (event) => {
    const selected =
      eventElement(event)?.closest<HTMLElement>('[data-row-select]')?.dataset[
        'rowSelect'
      ];
    if (!selected) return;
    event.preventDefault();
    startById(selected);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const selected =
      eventElement(event)?.closest<HTMLElement>('[data-row-select]')?.dataset[
        'rowSelect'
      ];
    if (!selected) return;
    event.preventDefault();
    selectedId = selected;
    syncRows();
  });

  function readId(value: unknown): string | null {
    if (typeof value === 'string' && items.has(value)) return value;
    if (typeof value === 'number' && Number.isInteger(value))
      return playables[value]?.id ?? null;
    return null;
  }

  const saved = readSession(storageKey, readId);
  const restored = saved?.itemId ? items.get(saved.itemId) : undefined;
  const savedTime = restored ? (saved?.time ?? 0) : 0;
  const savedSequence = saved?.sequence ?? null;
  const savedOrder = saved?.order ?? null;
  if (saved) {
    shuffled = saved.shuffled;
    repeatMode = saved.repeatMode;
    manualQueue = saved.manualQueue;
  }

  const savedListAt = saved?.listAt ?? null;
  if (
    savedSequence &&
    restored &&
    savedSequence.includes(savedListAt ?? restored.id)
  ) {
    sequence = savedSequence;
    queueContextLocked = true;
    listAt = savedListAt;
  }

  current = restored ?? firstTrack;
  if (
    shuffled &&
    savedOrder?.length === sequence.length &&
    savedOrder.every((id) => sequence.includes(id))
  ) {
    order = savedOrder;
    setSkipAvailable(order.length > 1);
  } else {
    rebuildOrder();
  }

  applyVolume();
  syncModes();
  if (current.kind === 'youtube') {
    selectVideo(current, savedTime);
  } else if (current.kind === 'soundcloud') {
    selectSoundCloud(current, savedTime);
  } else {
    loadTrack(current, false, savedTime);
  }

  document.addEventListener('iamb:rows-changed', syncSequence);
  document.addEventListener('astro:after-swap', syncRows);
}

const playerDock = document.querySelector<HTMLElement>('[data-player]');
const playerAudio = document.querySelector<HTMLAudioElement>(
  '[data-player-audio]',
);
if (playerDock && playerAudio) initPlayer(playerDock, playerAudio);
