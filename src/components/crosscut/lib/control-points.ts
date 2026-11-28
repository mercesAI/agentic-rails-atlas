/**
 * Control points on /controls/ (static HTML): stages across, protocols down. On phones the table shows one stage at
 * a time; the row of stage chips above it picks which (the other stages' cells get .cc-points__off, which only the
 * phone layout hides). Without JavaScript every stage stays in the sideways-scrolling table.
 */
function bind(root: HTMLElement): void {
  if (root.dataset.bound) return;
  root.dataset.bound = '1';
  const chips = [...root.querySelectorAll<HTMLButtonElement>('.cc-points__stages [data-stage]')];
  const show = (stage: string) => {
    for (const c of chips) c.setAttribute('aria-pressed', String(c.dataset.stage === stage));
    for (const cell of root.querySelectorAll<HTMLElement>('table [data-stage]')) cell.classList.toggle('cc-points__off', cell.dataset.stage !== stage);
  };
  for (const c of chips) c.addEventListener('click', () => show(c.dataset.stage ?? ''));
  const first = chips.find((c) => c.getAttribute('aria-pressed') === 'true') ?? chips[0];
  if (first?.dataset.stage) show(first.dataset.stage);
}

export function initControlPoints(root: ParentNode = document): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-points]')) bind(el);
}
