import { eventElement } from './dom.ts';
import { restoreSort } from './media-sort.ts';

const FOCUS_HIGHLIGHT_MS = 3500;

function apply(requested: string): void {
  const rows = [...document.querySelectorAll<HTMLElement>('[data-media-row]')];
  const empty = document.querySelector<HTMLElement>('[data-media-empty]');
  const links = [
    ...document.querySelectorAll<HTMLAnchorElement>('[data-source-link]'),
  ].filter((link) => link.pathname === location.pathname);
  const source = links.some((link) => link.dataset['sourceLink'] === requested)
    ? requested
    : '';
  const factsEl = document.querySelector<HTMLElement>('[data-banner-facts]');
  const countEl = document.querySelector<HTMLElement>('[data-facts-count]');
  const dotEl = document.querySelector<HTMLElement>('[data-facts-dot]');
  const updatedEl = document.querySelector<HTMLElement>('[data-facts-updated]');
  const dates: Record<string, string | null> = JSON.parse(
    factsEl?.dataset['dates'] ?? '{}',
  );

  let visible = 0;
  for (const row of rows) {
    const match = source === '' || row.dataset['source'] === source;
    row.hidden = !match;
    if (match) visible += 1;
  }
  empty?.toggleAttribute('hidden', visible > 0);

  const date = dates[source];
  if (countEl)
    countEl.textContent = `${visible} ${countEl.dataset['label'] ?? ''}`;
  if (updatedEl) {
    const label = updatedEl.dataset['label'] ?? '';
    updatedEl.textContent = date ? `${label} ${date}` : '';
    updatedEl.toggleAttribute('hidden', !date);
  }
  dotEl?.toggleAttribute('hidden', !date);
  document
    .querySelector('[data-lead-note]')
    ?.toggleAttribute('hidden', source !== '' && source !== 'soundcloud');

  for (const link of links) {
    const isActive = (link.dataset['sourceLink'] ?? '') === source;
    if (isActive) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  }

  document.dispatchEvent(new CustomEvent('iamb:rows-changed'));
}

function focusRow(id: string): void {
  const target = [
    ...document.querySelectorAll<HTMLElement>('[data-media-row]'),
  ].find((row) => row.dataset['mediaId'] === id);
  const action = target?.querySelector<HTMLElement>('a, button');
  if (!target || !action) return;
  const instant = matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({
    block: 'center',
    behavior: instant ? 'auto' : 'smooth',
  });
  action.focus({ preventScroll: true });
  target.setAttribute('data-media-focus', '');
  setTimeout(
    () => target.removeAttribute('data-media-focus'),
    FOCUS_HIGHLIGHT_MS,
  );
}

function applyFromUrl(): void {
  if (!document.querySelector('[data-sortable]')) return;
  const params = new URLSearchParams(location.search);
  restoreSort(params.get('sort'));
  if (document.querySelector('[data-media-surface]'))
    apply(params.get('source') ?? '');
  else document.dispatchEvent(new CustomEvent('iamb:rows-changed'));
}

function focusFromUrl(): void {
  const url = new URL(location.href);
  const focus = url.searchParams.get('focus');
  if (!focus) return;
  focusRow(focus);
  url.searchParams.delete('focus');
  history.replaceState(history.state, '', url);
}

let navigating = false;
document.addEventListener('astro:before-preparation', () => {
  navigating = true;
});
document.addEventListener('astro:after-swap', () => {
  navigating = false;
  applyFromUrl();
});

document.addEventListener(
  'click',
  (event) => {
    if (
      navigating ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    )
      return;
    const link =
      eventElement(event)?.closest<HTMLAnchorElement>('[data-source-link]');
    if (!link || link.pathname !== location.pathname) return;
    event.preventDefault();
    const source = link.dataset['sourceLink'] ?? '';
    const url = new URL(link.href);
    const sort = new URLSearchParams(location.search).get('sort');
    if (sort) url.searchParams.set('sort', sort);
    history.replaceState(history.state, '', url);
    apply(source);
  },
  { capture: true },
);

applyFromUrl();
document.addEventListener('astro:page-load', focusFromUrl);
