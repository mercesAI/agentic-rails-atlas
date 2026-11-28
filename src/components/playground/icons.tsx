import type { ReactNode, SVGProps } from 'react';

/** Small line icons for the playground kit. They inherit currentColor, scale with the text and are decorative. */
export type IconName =
  | 'check'
  | 'cross'
  | 'warn'
  | 'info'
  | 'flask'
  | 'clock'
  | 'repeat'
  | 'target'
  | 'wallet'
  | 'plug'
  | 'key'
  | 'bolt'
  | 'edit'
  | 'shield'
  | 'busy'
  | 'play'
  | 'reset'
  | 'copy'
  | 'minus'
  | 'plus'
  | 'arrow-up';

const PATHS: Record<IconName, ReactNode> = {
  check: <path d="M4.5 10.5l3.5 3.5 7.5-8" />,
  cross: <path d="M5.5 5.5l9 9M14.5 5.5l-9 9" />,
  warn: (
    <>
      <path d="M10 3.2l7.4 12.8H2.6z" />
      <path d="M10 8.2v3.6M10 14v.01" />
    </>
  ),
  info: (
    <>
      <circle cx="10" cy="10" r="7.2" />
      <path d="M10 9v4.6M10 6.4v.01" />
    </>
  ),
  flask: (
    <>
      <path d="M8 2.8h4M8.6 2.8v4.6L3.8 15.2A1.4 1.4 0 0 0 5 17.2h10a1.4 1.4 0 0 0 1.2-2L11.4 7.4V2.8" />
      <path d="M6 12.4h8" />
    </>
  ),
  clock: (
    <>
      <circle cx="10" cy="10" r="7.2" />
      <path d="M10 6v4.2l2.8 1.8" />
    </>
  ),
  repeat: (
    <>
      <path d="M4 9V8a3 3 0 0 1 3-3h8.5M13 2.6L15.5 5 13 7.4" />
      <path d="M16 11v1a3 3 0 0 1-3 3H4.5M7 17.4L4.5 15 7 12.6" />
    </>
  ),
  target: (
    <>
      <circle cx="10" cy="10" r="7.2" />
      <circle cx="10" cy="10" r="3.4" />
      <path d="M10 1.6v3M10 15.4v3M1.6 10h3M15.4 10h3" />
    </>
  ),
  wallet: (
    <>
      <path d="M3.4 6.2h12.2a1.2 1.2 0 0 1 1.2 1.2v7.4a1.2 1.2 0 0 1-1.2 1.2H4.6a1.2 1.2 0 0 1-1.2-1.2z" />
      <path d="M3.4 6.2l9.4-2.8v2.8M13.2 11.1h.01" />
    </>
  ),
  plug: (
    <>
      <path d="M7 2.8v3.6M13 2.8v3.6M5 6.4h10v2.4a5 5 0 0 1-10 0z" />
      <path d="M10 13.8v3.4M3 3l14 14" />
    </>
  ),
  key: (
    <>
      <circle cx="6.6" cy="13.4" r="3.4" />
      <path d="M9 11l7.4-7.4M13.6 6.4l2 2M11.6 8.4l1.6 1.6" />
    </>
  ),
  bolt: <path d="M11.2 2.4L4.6 11.2h5l-1 6.4 6.8-9h-5z" />,
  edit: (
    <>
      <path d="M12.6 3.6l3.8 3.8-8.8 8.8H3.8v-3.8z" />
      <path d="M10.8 5.4l3.8 3.8" />
    </>
  ),
  shield: (
    <>
      <path d="M10 2.6l6 2.2v4.4c0 3.8-2.6 6.6-6 8.2-3.4-1.6-6-4.4-6-8.2V4.8z" />
      <path d="M7.4 10l1.8 1.8 3.6-3.8" />
    </>
  ),
  busy: (
    <>
      <circle cx="10" cy="10" r="7.2" strokeOpacity="0.3" />
      <path d="M10 2.8a7.2 7.2 0 0 1 7.2 7.2" />
    </>
  ),
  play: <path d="M6.6 4.4l9 5.6-9 5.6z" />,
  reset: (
    <>
      <path d="M3.8 9.4a6.4 6.4 0 1 0 1.9-4.5" />
      <path d="M3.4 2.8v3.6H7" />
    </>
  ),
  copy: (
    <>
      <rect x="7" y="7" width="9.4" height="9.4" rx="1.6" />
      <path d="M4.6 12.6h-.4A1.2 1.2 0 0 1 3 11.4V4.2A1.2 1.2 0 0 1 4.2 3h7.2a1.2 1.2 0 0 1 1.2 1.2v.4" />
    </>
  ),
  minus: <path d="M4.6 10h10.8" />,
  plus: <path d="M4.6 10h10.8M10 4.6v10.8" />,
  'arrow-up': <path d="M10 15.6V4.6M5.4 9.2L10 4.6l4.6 4.6" />,
};

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: IconName;
}

/** A 20-unit line icon, 1.25em by default, hidden from assistive technology (the text next to it carries the meaning). */
export function Icon({ name, className, ...rest }: IconProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      width="1.25em"
      height="1.25em"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className ? `pg-icon ${className}` : 'pg-icon'}
      {...rest}
    >
      {PATHS[name]}
    </svg>
  );
}

/** An icon for a failure-injection choice, picked from words in its id: a shield for the happy path, a clock for time. */
export function faultIcon(id: string): IconName {
  const s = id.toLowerCase();
  if (s === 'none' || s === 'valid' || s.startsWith('no-change') || s === 'nochange') return 'shield';
  if (/expir|window|late|clock|time|stale/.test(s)) return 'clock';
  if (/replay|reuse|repeat|nonce|twice|again|double/.test(s)) return 'repeat';
  if (/key|sign|kid|jwk/.test(s)) return 'key';
  if (/down|timeout|unreach|offline|no-?mandate|no-?sig|missing|absent|omit/.test(s)) return 'plug';
  if (/payto|recipient|elsewhere|target|merchant|scope|origin|host|tag/.test(s)) return 'target';
  if (/amount|balance|price|budget|cart|cap|limit|deposit|total|insufficient/.test(s)) return 'wallet';
  if (/edit|tamper|change|swap|raise|lower|alter|path|body|wrong|mismatch/.test(s)) return 'edit';
  return 'bolt';
}

/** The icon of a status tone. */
export const TONE_ICON = { ok: 'check', fail: 'cross', warn: 'warn', info: 'info', idle: 'play', busy: 'busy' } as const satisfies Record<string, IconName>;
