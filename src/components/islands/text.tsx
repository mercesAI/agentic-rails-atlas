import { Fragment, type ReactNode } from 'react';
import { breakText } from '../../lib/break-points';

/**
 * Text for the islands, as ui/DatedText.astro renders it on the server: every YYYY-MM-DD date becomes a <time>
 * (`time { white-space: nowrap }` site-wide, so it never breaks at its hyphens), and long identifiers get break
 * opportunities between their parts (lib/break-points.ts breakText), so a narrow column never splits one mid-word.
 * With `breaks: false` only the dates are kept whole.
 */
export function richText(text: string, { breaks = true }: { breaks?: boolean } = {}): ReactNode {
  const parts = text.split(/(\d{4}-\d{2}-\d{2})/);
  if (parts.length === 1) return breaks ? withBreaks(text) : text;
  return parts.map((part, i) =>
    i % 2 ? (
      <time key={i} dateTime={part}>
        {part}
      </time>
    ) : (
      <Fragment key={i}>{breaks ? withBreaks(part) : part}</Fragment>
    ),
  );
}

function withBreaks(text: string): ReactNode {
  const pieces = breakText(text);
  return pieces.length < 2 ? text : pieces.flatMap((piece, i) => (i ? [<wbr key={i} />, piece] : [piece]));
}
