/**
 * The radar cards on /compare/ (RadarChart.tsx, static HTML): each card's six axis labels are a tab list with one
 * tab stop. Arrow keys, Home and End move between the axes; a click, a tap, focus or a resting pointer on a label
 * or on its point in the chart selects the axis, which shows its justification in the panel under the chart and
 * marks its spoke and point.
 */

function select(list: HTMLElement, axis: string, focus = false): void {
  const tabs = [...list.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const tab = tabs.find((t) => t.dataset.axis === axis);
  if (!tab || tab.disabled) return;
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    const panel = document.getElementById(t.getAttribute('aria-controls') ?? '');
    panel?.toggleAttribute('data-active', on);
  }
  for (const g of list.querySelectorAll<SVGGElement>('.cc-radar__pt, .cc-radar__spoke')) g.toggleAttribute('data-active', g.dataset.axis === axis);
  if (focus) tab.focus();
}

function bind(list: HTMLElement): void {
  if (list.dataset.bound) return;
  list.dataset.bound = '1';
  const hover = window.matchMedia('(hover: hover)');
  list.addEventListener('click', (e) => {
    const hit = (e.target as Element).closest<HTMLElement | SVGElement>('[data-axis]');
    if (hit?.dataset.axis) select(list, hit.dataset.axis);
  });
  list.addEventListener('focusin', (e) => {
    const tab = (e.target as Element).closest<HTMLElement>('[role="tab"]');
    if (tab?.dataset.axis) select(list, tab.dataset.axis);
  });
  list.addEventListener('pointerover', (e) => {
    if (!hover.matches || (e as PointerEvent).pointerType !== 'mouse') return;
    const hit = (e.target as Element).closest<HTMLElement | SVGElement>('[data-axis]');
    if (hit?.dataset.axis) select(list, hit.dataset.axis);
  });
  list.addEventListener('keydown', (e) => {
    const tabs = [...list.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)')];
    const i = tabs.findIndex((t) => t === document.activeElement);
    if (i < 0) return;
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % tabs.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const axis = tabs[next]?.dataset.axis;
    if (axis) select(list, axis, true);
  });
}

export function initRadarTabs(root: ParentNode = document): void {
  for (const list of root.querySelectorAll<HTMLElement>('[data-radar]')) bind(list);
}
