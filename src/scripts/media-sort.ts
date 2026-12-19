import { eventElement } from './dom.ts';

type Direction = 'asc' | 'desc';

function items(panel: HTMLElement): HTMLElement[] {
  return [...panel.querySelectorAll<HTMLElement>('[data-media-row]')];
}

function renumber(panel: HTMLElement): void {
  let visible = 0;
  for (const item of items(panel)) {
    const cell = item.querySelector<HTMLElement>('[data-row-index]');
    if (!item.hidden) visible += 1;
    const index = item.hidden ? '' : String(visible);
    if (cell && cell.textContent !== index) cell.textContent = index;
  }
}

function sort(panel: HTMLElement, column: string, direction: Direction): void {
  const lang = document.documentElement.lang || 'de';
  const collator = new Intl.Collator(lang, {
    numeric: true,
    sensitivity: 'base',
  });
  const rows = items(panel);
  const list = rows[0]?.parentElement;
  if (!list) return;

  const order = (item: HTMLElement) => Number(item.dataset['sortOrder'] ?? 0);

  const sorted = rows.sort((a, b) => {
    if (column === 'title') {
      const result = collator.compare(
        a.dataset['sortTitle'] ?? '',
        b.dataset['sortTitle'] ?? '',
      );
      if (result !== 0) return direction === 'asc' ? result : -result;
      return order(a) - order(b);
    }

    const left = a.dataset['sortDate'] ?? '';
    const right = b.dataset['sortDate'] ?? '';
    if (!left && !right) return order(a) - order(b);
    if (!left) return 1;
    if (!right) return -1;
    const result = Date.parse(left) - Date.parse(right);
    if (result !== 0) return direction === 'asc' ? result : -result;
    return order(a) - order(b);
  });

  list.append(...sorted);
}

function mark(
  panel: HTMLElement,
  button: HTMLElement,
  direction: Direction,
): void {
  const head = button.closest<HTMLElement>('.media-head');
  for (const other of panel.querySelectorAll<HTMLElement>('[data-sort]')) {
    const state = other.querySelector('[data-sort-state]');
    if (other === button) {
      other.dataset['direction'] = direction;
      if (state)
        state.textContent =
          head?.dataset[direction === 'asc' ? 'sortAsc' : 'sortDesc'] ?? '';
    } else {
      delete other.dataset['direction'];
      if (state) state.textContent = '';
    }
  }
}

document.addEventListener('click', (event) => {
  const button = eventElement(event)?.closest<HTMLButtonElement>('[data-sort]');
  const panel = button?.closest<HTMLElement>('[data-sortable]');
  if (!button || !panel) return;

  const column = button.dataset['sort'];
  if (!column) return;
  const current = button.dataset['direction'];
  const direction: Direction =
    current === 'asc'
      ? 'desc'
      : current === 'desc'
        ? 'asc'
        : column === 'title'
          ? 'asc'
          : 'desc';

  mark(panel, button, direction);
  sort(panel, column, direction);
  const url = new URL(location.href);
  url.searchParams.set('sort', `${column}-${direction}`);
  history.replaceState(history.state, '', url);
  document.dispatchEvent(new CustomEvent('iamb:rows-changed'));
});

export function restoreSort(value: string | null): void {
  const match = /^(title|released)-(asc|desc)$/.exec(value ?? '');
  if (!match) return;
  const [, column = '', direction = 'asc'] = match;
  for (const panel of document.querySelectorAll<HTMLElement>(
    '[data-sortable]',
  )) {
    const button = panel.querySelector<HTMLElement>(`[data-sort="${column}"]`);
    if (!button) continue;
    mark(panel, button, direction as Direction);
    sort(panel, column, direction as Direction);
  }
}

document.addEventListener('iamb:rows-changed', () => {
  for (const panel of document.querySelectorAll<HTMLElement>('[data-sortable]'))
    renumber(panel);
});
