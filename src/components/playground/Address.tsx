import { cx } from './cx';
import { Icon } from './icons';
import './kit.css';

/** Characters kept at the end when a long value is cut in the middle. */
const TAIL = 6;

/**
 * A long value (an address, a key id) that shows its start and end with an ellipsis between them when the line is
 * short, plus a Copy button. The whole value stays in the text, so copying, finding and reading it aloud get all of
 * it; the page script copies it (the data-copy-target contract) and shows "Copied".
 */
export function Address({ value, id, what, className }: { value: string; id: string; what: string; className?: string }) {
  const head = value.length > TAIL * 2 ? value.slice(0, -TAIL) : value;
  const tail = value.length > TAIL * 2 ? value.slice(-TAIL) : '';
  return (
    <span className={cx('pg-addr', className)}>
      <code className="pg-addr__value" id={id}>
        <span className="pg-addr__head">{head}</span>
        {tail ? <span className="pg-addr__tail">{tail}</span> : null}
      </code>
      <button type="button" className="btn btn--ghost btn--sm pg-addr__copy" data-copy-target={id} data-copy-what={what} aria-label={`Copy the ${what.toLowerCase()}`}>
        <Icon name="copy" />
        Copy
      </button>
    </span>
  );
}
