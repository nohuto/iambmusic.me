import { eventElement } from './dom.ts';
import { storageGet, storageSet } from './storage.ts';

const root = document.documentElement;

function applyRail(collapsed: boolean): void {
  const button =
    document.querySelector<HTMLButtonElement>('[data-rail-toggle]');
  root.dataset['rail'] = collapsed ? 'collapsed' : 'expanded';
  const label = collapsed
    ? button?.dataset['expand']
    : button?.dataset['collapse'];
  if (label) button?.setAttribute('aria-label', label);
}

type SourceGroup = 'music' | 'social';

function applySources(group: SourceGroup, expanded: boolean): void {
  const button = document.querySelector<HTMLButtonElement>(
    `[data-source-disclosure="${group}"]`,
  );
  root.dataset[`${group}Sources`] = expanded ? 'expanded' : 'collapsed';
  button?.setAttribute('aria-expanded', String(expanded));
}

document.addEventListener('click', (event) => {
  const target = eventElement(event);
  if (target?.closest('[data-rail-toggle]')) {
    const collapsed = root.dataset['rail'] !== 'collapsed';
    storageSet('iambmusic-rail', collapsed ? 'collapsed' : 'expanded');
    applyRail(collapsed);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document
        .querySelector('.rail .inner')
        ?.animate({ opacity: [0, 1] }, { duration: 200, easing: 'ease-out' });
    }
    return;
  }
  const group = target?.closest<HTMLButtonElement>('[data-source-disclosure]')
    ?.dataset['sourceDisclosure'] as SourceGroup | undefined;
  if (group) {
    const expanded = root.dataset[`${group}Sources`] === 'collapsed';
    storageSet(
      `iambmusic-${group}-sources`,
      expanded ? 'expanded' : 'collapsed',
    );
    applySources(group, expanded);
  }
});

document.addEventListener('focusout', (event) => {
  const next = event.relatedTarget;
  if (!(next instanceof Node)) return;
  for (const menu of document.querySelectorAll<HTMLElement>(
    '[data-anchored-menu]:popover-open',
  )) {
    const trigger = document.querySelector(`[popovertarget="${menu.id}"]`);
    if (!menu.contains(next) && !trigger?.contains(next)) menu.hidePopover();
  }
});

document.addEventListener(
  'beforetoggle',
  (event) => {
    root.toggleAttribute(
      'data-scrollable',
      root.scrollHeight > root.clientHeight,
    );
    // WebKit's anchor() is off by the scroll offset inside the fixed header.
    const menu = eventElement(event)?.closest<HTMLElement>(
      '.header-menu [popover]',
    );
    const bottom = menu?.parentElement?.getBoundingClientRect().bottom;
    menu?.style.setProperty('--menu-top', `${bottom}px`);
  },
  true,
);

let headerWatch: IntersectionObserver | null = null;

function watchHeader(): void {
  headerWatch?.disconnect();
  headerWatch = null;
  const sentinel = document.querySelector<HTMLElement>(
    '[data-header-sentinel]',
  );
  const header = document.querySelector<HTMLElement>('[data-app-header]');
  if (!sentinel || !header) return;
  headerWatch = new IntersectionObserver(([entry]) => {
    header.toggleAttribute('data-stuck', entry?.isIntersecting === false);
  });
  headerWatch.observe(sentinel);
}

function setup(): void {
  applyRail(
    (storageGet('iambmusic-rail') ?? root.dataset['rail']) === 'collapsed',
  );
  for (const group of ['music', 'social'] as const) {
    applySources(
      group,
      document.querySelector(`#${group}-sources [aria-current]`) !== null ||
        (storageGet(`iambmusic-${group}-sources`) ??
          root.dataset[`${group}Sources`]) !== 'collapsed',
    );
  }
  watchHeader();
}

setup();
addEventListener('pageshow', (event) => {
  if (event.persisted) setup();
});
document.addEventListener('astro:before-swap', (event) => {
  const incoming = event.newDocument.documentElement.dataset;
  for (const key of ['rail', 'musicSources', 'socialSources']) {
    const value = root.dataset[key];
    if (value) incoming[key] = value;
  }
});
document.addEventListener('astro:page-load', setup);
