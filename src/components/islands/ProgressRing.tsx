import { useEffect, useState } from 'react';
import { getJSON, keysWithPrefix } from '../../lib/storage';

interface Props {
  /** Protocol slugs to count; empty means every stored atlas:read:* key. */
  slugs?: string[];
  /** Sections per protocol (20 for A to T). */
  sectionsPer?: number;
  size?: number;
  label?: string;
}

function countRead(slugs: string[]): number {
  const keys = slugs.length ? slugs.map((s) => `atlas:read:${s}`) : keysWithPrefix('atlas:read:');
  return keys.reduce((n, k) => {
    const v = getJSON<unknown>(k, []);
    return n + (Array.isArray(v) ? new Set(v.filter((x) => typeof x === 'string')).size : 0);
  }, 0);
}

/**
 * Sections read over sections total, from atlas:read:<slug> arrays, drawn as a ring inside a graduated rim:
 * a long tick per protocol (one protocol's sections) and a short tick every quarter of one. The figure carries
 * data-empty while nothing is read, so a page can keep an empty progress card out of sight.
 */
export default function ProgressRing({ slugs = [], sectionsPer = 20, size = 64, label = 'Sections read' }: Props) {
  const [read, setRead] = useState(0);
  const total = Math.max(slugs.length * sectionsPer, 0);
  const slugKey = slugs.join(',');

  useEffect(() => {
    const list = slugKey ? slugKey.split(',') : [];
    const update = () => setRead(countRead(list));
    update();
    window.addEventListener('storage', update);
    document.addEventListener('atlas:read', update);
    return () => {
      window.removeEventListener('storage', update);
      document.removeEventListener('atlas:read', update);
    };
  }, [slugKey]);

  const ratio = total > 0 ? Math.min(read / total, 1) : 0;
  const stroke = 4;
  const mid = size / 2;
  const rim = mid - 0.5;
  const r = mid - 7.5;
  const c = 2 * Math.PI * r;
  const text = total > 0 ? `${read} of ${total}` : `${read}`;
  // Ticks: four per protocol when the slugs are known, otherwise every 15 degrees; the first of each four is long.
  const count = slugs.length > 0 ? slugs.length * 4 : 24;
  const f = (v: number) => Math.round(v * 100) / 100;
  const ticks = Array.from({ length: count }, (_, i) => {
    const a = (i / count) * 2 * Math.PI - Math.PI / 2;
    const inner = i % 4 === 0 ? rim - 3.5 : rim - 2;
    return `M${f(mid + rim * Math.cos(a))} ${f(mid + rim * Math.sin(a))}L${f(mid + inner * Math.cos(a))} ${f(mid + inner * Math.sin(a))}`;
  }).join('');

  return (
    <figure className="progress-ring" aria-label={`${label}: ${text}`} data-empty={read === 0 ? '' : undefined}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" focusable="false">
        <path className="progress-ring__ticks" d={ticks} />
        <circle className="progress-ring__track" cx={mid} cy={mid} r={r} fill="none" strokeWidth={stroke} />
        {ratio > 0 && (
          <circle
            className="progress-ring__arc"
            cx={mid}
            cy={mid}
            r={r}
            fill="none"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${c * ratio} ${c}`}
            transform={`rotate(-90 ${mid} ${mid})`}
          />
        )}
      </svg>
      <figcaption>
        <span className="progress-ring__value">{text}</span>
        <span className="progress-ring__label">{label}</span>
      </figcaption>
    </figure>
  );
}
