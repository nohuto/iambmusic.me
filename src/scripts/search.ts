import { formatClock } from '../lib/clock.ts';
import { navigate } from 'astro:transitions/client';
import type { Playable } from '../lib/playable.ts';
import { sourceNames } from '../lib/sources.ts';
import { eventElement } from './dom.ts';

const normalise = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

let invoker: HTMLElement | null = null;

function bind(
  dialog: HTMLDialogElement,
  input: HTMLInputElement,
  results: HTMLUListElement,
): void {
  const form = document.querySelector<HTMLFormElement>('[data-search-form]');

  const payload =
    document.querySelector('[data-playables]')?.textContent ?? '[]';
  const entries: Playable[] = JSON.parse(payload);
  const none = dialog.dataset['none'] ?? '';
  const musicPath = dialog.dataset['musicPath'] ?? '';
  let matches: Playable[] = [];
  let active = -1;

  function select(entry: Playable): void {
    dialog.close();
    const filter = entry.kind === 'local' ? '' : `source=${entry.kind}&`;
    void navigate(
      `${musicPath}?${filter}focus=${encodeURIComponent(entry.id)}`,
    );
  }

  function setActive(next: number): void {
    if (matches.length === 0) return;
    active = Math.max(0, Math.min(next, matches.length - 1));
    const options = results.querySelectorAll<HTMLElement>('[role="option"]');
    for (const [index, option] of options.entries()) {
      option.setAttribute('aria-selected', String(index === active));
    }
    const option = options[active];
    if (!option) return;
    input.setAttribute('aria-activedescendant', option.id);
    option.scrollIntoView({ block: 'nearest' });
  }

  function moveActive(delta: number): void {
    setActive(
      active < 0 ? (delta > 0 ? 0 : matches.length - 1) : active + delta,
    );
  }

  function render(query: string): void {
    const needle = normalise(query);
    matches = needle
      ? entries
          .filter((entry) => normalise(entry.title).includes(needle))
          .slice(0, 30)
      : [];
    active = -1;
    input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-expanded', String(matches.length > 0));
    results.replaceChildren();
    if (!needle) return;

    if (matches.length === 0) {
      const empty = document.createElement('li');
      empty.textContent = none;
      empty.className = 'empty side';
      empty.setAttribute('role', 'option');
      empty.setAttribute('aria-disabled', 'true');
      results.append(empty);
      return;
    }

    for (const [index, entry] of matches.entries()) {
      const row = document.createElement('li');
      row.id = `search-result-${index}`;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', 'false');

      const thumbnail = entry.kind === 'local' ? null : entry.thumbnail;
      const art = document.createElement(thumbnail ? 'img' : 'span');
      art.className = 'art';
      if (thumbnail && art instanceof HTMLImageElement) {
        art.src = thumbnail;
        art.alt = '';
      }

      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = entry.title;

      const side = document.createElement('span');
      side.className = 'side';
      side.textContent =
        entry.kind !== 'local' && entry.durationSeconds === null
          ? sourceNames[entry.kind]
          : formatClock(entry.durationSeconds ?? 0);

      row.append(art, name, side);
      row.addEventListener('click', () => select(entry));
      row.addEventListener('pointermove', () => {
        if (index !== active) setActive(index);
      });
      results.append(row);
    }
  }

  form?.addEventListener('submit', (event) => event.preventDefault());
  form?.addEventListener('reset', () => render(''));
  input.addEventListener('input', () => render(input.value));
  input.addEventListener('keydown', (event) => {
    if (!dialog.open || event.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (matches.length === 0) return;
      event.preventDefault();
      moveActive(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Enter') {
      const match = matches[active];
      if (!match) return;
      event.preventDefault();
      select(match);
    }
  });
  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    dialog.close();
  });
  dialog.addEventListener('close', () => {
    if (dialog.open || !dialog.isConnected) return;
    form?.reset();
    invoker?.focus();
    invoker = null;
  });
  let pressed: EventTarget | null = null;
  dialog.addEventListener('pointerdown', ({ target }) => (pressed = target));
  dialog.addEventListener('click', (event) => {
    if (
      (event.target === dialog && pressed === dialog) ||
      eventElement(event)?.closest('[data-search-close]')
    )
      dialog.close();
  });
}

function openSearch(trigger: HTMLElement | null): void {
  const dialog = document.querySelector<HTMLDialogElement>(
    '[data-search-dialog]',
  );
  const input = dialog?.querySelector<HTMLInputElement>('[data-search-input]');
  const results = dialog?.querySelector<HTMLUListElement>(
    '[data-search-results]',
  );
  if (!dialog || !input || !results) return;
  if (dialog.dataset['searchReady'] !== 'yes') {
    dialog.dataset['searchReady'] = 'yes';
    bind(dialog, input, results);
  }

  input.form?.reset();
  if (!dialog.open) {
    invoker = trigger;
    dialog.showModal();
  }
  input.focus();
}

document.addEventListener('click', (event) => {
  const trigger =
    eventElement(event)?.closest<HTMLElement>('[data-search-open]');
  if (trigger) openSearch(trigger);
});

document.addEventListener('keydown', (event) => {
  if (
    event.key.toLowerCase() !== 'k' ||
    !(event.ctrlKey || event.metaKey) ||
    event.shiftKey ||
    event.altKey
  )
    return;
  event.preventDefault();
  openSearch(
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
});
