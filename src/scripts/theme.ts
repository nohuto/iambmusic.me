import { eventElement } from './dom.ts';
import { storageGet, storageRemove, storageSet } from './storage.ts';

type Theme = 'light' | 'dark';

const system = matchMedia('(prefers-color-scheme: dark)');
const systemTheme = (): Theme => (system.matches ? 'dark' : 'light');
const activeTheme = (): Theme => {
  const theme = document.documentElement.dataset.theme;
  return theme === 'dark' || theme === 'light' ? theme : systemTheme();
};

function restoreOverride(): void {
  document.documentElement.classList.add('has-js');
  const stored = storageGet('theme_override');
  const theme =
    stored === undefined ? document.documentElement.dataset.theme : stored;
  if (theme === 'dark' || theme === 'light')
    document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
  syncControls();
}

function syncThemeColor(): void {
  const override = document.documentElement.dataset.theme;
  for (const meta of document.querySelectorAll<HTMLMetaElement>(
    'meta[name="theme-color"]',
  )) {
    const scheme =
      override === 'dark' || override === 'light'
        ? override
        : meta.media.includes('dark')
          ? 'dark'
          : 'light';
    meta.content = meta.dataset[scheme] ?? meta.content;
  }
}

function syncControls(): void {
  syncThemeColor();
  const theme = activeTheme();
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    '[data-theme-toggle]',
  )) {
    const next =
      theme === 'dark'
        ? button.dataset['labelLight']
        : button.dataset['labelDark'];
    if (next) button.setAttribute('aria-label', next);
  }
}

document.addEventListener('click', (event) => {
  if (!eventElement(event)?.closest('[data-theme-toggle]')) return;
  const next = activeTheme() === 'dark' ? 'light' : 'dark';
  const override = next === systemTheme() ? null : next;
  if (override) document.documentElement.dataset.theme = override;
  else delete document.documentElement.dataset.theme;
  if (override) storageSet('theme_override', override);
  else storageRemove('theme_override');
  syncControls();
});

addEventListener('pageshow', (event) => {
  if (event.persisted) restoreOverride();
});
addEventListener('storage', (event) => {
  if (!event.key || event.key === 'theme_override') restoreOverride();
});

system.addEventListener('change', syncControls);
document.addEventListener('astro:before-swap', (event) => {
  const incoming = event.newDocument;
  const current = document.documentElement.dataset.theme;
  if (current === 'dark' || current === 'light')
    incoming.documentElement.dataset.theme = current;
  else delete incoming.documentElement.dataset.theme;
});
document.addEventListener('astro:after-swap', restoreOverride);
restoreOverride();
